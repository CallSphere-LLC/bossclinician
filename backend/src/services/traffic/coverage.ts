import { env } from "../../config/env";
import { pool } from "../../db/pool";
import { inspectUrl, isQuotaError, requireGscSite, type InspectionResult } from "./searchConsole";

/**
 * Index coverage, approximated.
 *
 * GSC has no bulk Index Coverage endpoint. We read the public sitemap
 * (`/sitemap.xml`, served by routes/public/seo.ts — a flat <urlset>, but a
 * <sitemapindex> one level deep is followed too) and walk its URLs through the
 * URL Inspection API inside a daily budget, storing each verdict. Order of work:
 * never-inspected URLs, then stored ERROR rows, then the oldest results older
 * than the refresh floor.
 *
 * A quota rejection ends the run and is never stored — it says nothing about
 * the URL, and storing it would poison the report.
 */

export const DEFAULT_BUDGET = 400;
export const DEFAULT_MIN_AGE_DAYS = 14;
const CONCURRENCY = 5;
const INTER_BATCH_DELAY_MS = 250;
const MAX_SITEMAP_URLS = 20_000;

/* ---------------------------------------------------------------- pure */

/** `<loc>` values on the site's host (apex and www treated as one). */
export function extractLocs(xml: string, siteOrigin: string): string[] {
  let host: string;
  try {
    host = new URL(siteOrigin).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return [];
  }
  const out: string[] = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const raw = m[1]!.replace(/&amp;/g, "&");
    try {
      const u = new URL(raw);
      if (u.hostname.replace(/^www\./, "").toLowerCase() === host) out.push(u.toString());
    } catch {
      /* not a URL */
    }
  }
  return out;
}

export function isSitemapIndex(xml: string): boolean {
  return /<sitemapindex[\s>]/i.test(xml);
}

export interface StoredInspection {
  url: string;
  inspectedAt: Date;
  coverageState: string;
}

/**
 * Pure: the next URLs to inspect. Never-seen first, then ERROR rows (oldest
 * first, ignoring the refresh floor), then results older than `minAgeMs`.
 */
export function pickNextChunk(
  allUrls: string[],
  stored: StoredInspection[],
  size: number,
  minAgeMs: number,
  now = Date.now(),
): string[] {
  if (allUrls.length === 0 || size <= 0) return [];
  const seen = new Map(stored.map((s) => [s.url, s]));
  const unseen = allUrls.filter((u) => !seen.has(u));
  const byAge = (a: string, b: string) => seen.get(a)!.inspectedAt.getTime() - seen.get(b)!.inspectedAt.getTime();
  const errors = allUrls.filter((u) => seen.get(u)?.coverageState === "ERROR").sort(byAge);
  const staleBefore = now - minAgeMs;
  const stale = allUrls
    .filter((u) => {
      const row = seen.get(u);
      return row !== undefined && row.coverageState !== "ERROR" && row.inspectedAt.getTime() < staleBefore;
    })
    .sort(byAge);
  return [...new Set([...unseen, ...errors, ...stale])].slice(0, size);
}

/* ------------------------------------------------------------- sitemap */

/**
 * The pod cannot reach the site's own public address (cluster egress refuses the
 * hairpin), and this process serves /sitemap.xml itself (routes/public/seo.ts),
 * so a sitemap on the public origin is read over loopback. Anything else is
 * fetched as given.
 */
function loopbackFor(url: string): string {
  try {
    const u = new URL(url);
    if (u.origin !== new URL(env.publicSiteUrl).origin) return url;
    return `http://127.0.0.1:${env.port}${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

async function fetchXml(url: string): Promise<string> {
  const res = await fetch(loopbackFor(url), {
    headers: { Accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`sitemap ${res.status} for ${url}`);
  return res.text();
}

/** Every page URL the public sitemap lists, de-duplicated. */
export async function fetchSitemapUrls(origin = env.publicSiteUrl): Promise<string[]> {
  const rootXml = await fetchXml(`${origin}/sitemap.xml`);
  if (!isSitemapIndex(rootXml)) return [...new Set(extractLocs(rootXml, origin))].slice(0, MAX_SITEMAP_URLS);
  const children = extractLocs(rootXml, origin).slice(0, 50);
  const pages = await Promise.all(children.map(async (child) => extractLocs(await fetchXml(child), origin)));
  return [...new Set(pages.flat())].slice(0, MAX_SITEMAP_URLS);
}

/* --------------------------------------------------------------- crawl */

async function persist(site: string, url: string, r: InspectionResult | null, error: string | null): Promise<void> {
  const v = r ?? {
    verdict: "ERROR",
    coverageState: "ERROR",
    indexingState: "ERROR",
    robotsTxtState: null,
    pageFetchState: null,
    lastCrawlTime: null,
    googleCanonical: null,
    userCanonical: null,
    referringUrls: [],
  };
  await pool.query(
    `INSERT INTO gsc_url_inspections (url, site_url, verdict, coverage_state, indexing_state, robots_txt_state,
                                      page_fetch_state, last_crawl_time, google_canonical, user_canonical,
                                      referring_urls, in_sitemap, error, inspected_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12,now())
     ON CONFLICT (url) DO UPDATE SET site_url = EXCLUDED.site_url, verdict = EXCLUDED.verdict,
       coverage_state = EXCLUDED.coverage_state, indexing_state = EXCLUDED.indexing_state,
       robots_txt_state = EXCLUDED.robots_txt_state, page_fetch_state = EXCLUDED.page_fetch_state,
       last_crawl_time = EXCLUDED.last_crawl_time, google_canonical = EXCLUDED.google_canonical,
       user_canonical = EXCLUDED.user_canonical, referring_urls = EXCLUDED.referring_urls,
       in_sitemap = true, error = EXCLUDED.error, inspected_at = now()`,
    [
      url,
      site,
      v.verdict,
      v.coverageState,
      v.indexingState,
      v.robotsTxtState,
      v.pageFetchState,
      v.lastCrawlTime,
      v.googleCanonical,
      v.userCanonical,
      v.referringUrls,
      error ? error.slice(0, 1000) : null,
    ],
  );
}

export interface CrawlOptions {
  budget?: number;
  minAgeDays?: number;
  triggeredBy?: string;
  maxMinutes?: number;
}

export interface CrawlOutcome {
  crawlId: number;
  sitemapUrls: number;
  inspected: number;
  errors: number;
  quotaExhausted: boolean;
  stopReason: string;
}

const CRAWL_LOCK_KEY = 247_002;

/** One crawl at a time (manual + scheduled could otherwise spend quota on the same URLs twice). */
export async function runCoverageCrawl(opts: CrawlOptions = {}): Promise<CrawlOutcome | null> {
  const client = await pool.connect();
  try {
    const got = await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock($1) AS ok`, [CRAWL_LOCK_KEY]);
    if (!got.rows[0]?.ok) return null;
    try {
      return await crawlOnce(opts);
    } finally {
      await client.query(`SELECT pg_advisory_unlock($1)`, [CRAWL_LOCK_KEY]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}

async function crawlOnce(opts: CrawlOptions): Promise<CrawlOutcome> {
  const site = requireGscSite();
  const budget = Math.min(Math.max(Math.floor(opts.budget ?? DEFAULT_BUDGET), 1), 1900);
  const minAgeMs = Math.max(0, opts.minAgeDays ?? DEFAULT_MIN_AGE_DAYS) * 86_400_000;
  const deadline = Date.now() + (opts.maxMinutes ?? 45) * 60_000;

  const crawl = await pool.query<{ id: string }>(
    `INSERT INTO gsc_coverage_crawls (status, budget, triggered_by) VALUES ('running', $1, $2) RETURNING id`,
    [budget, opts.triggeredBy ?? "schedule"],
  );
  const crawlId = Number(crawl.rows[0]!.id);
  let inspected = 0;
  let errors = 0;
  let quotaExhausted = false;
  let stopReason = "budget spent";
  let sitemapUrls = 0;

  try {
    const urls = await fetchSitemapUrls();
    sitemapUrls = urls.length;
    if (urls.length === 0) throw new Error("the sitemap listed no URLs on the site's host");

    // URLs that dropped out of the sitemap stay in the archive, flagged.
    await pool.query(`UPDATE gsc_url_inspections SET in_sitemap = (url = ANY($1::text[]))`, [urls]);

    const stored = await pool.query<{ url: string; inspected_at: Date; coverage_state: string }>(
      `SELECT url, inspected_at, coverage_state FROM gsc_url_inspections WHERE url = ANY($1::text[])`,
      [urls],
    );
    const chunk = pickNextChunk(
      urls,
      stored.rows.map((r) => ({ url: r.url, inspectedAt: new Date(r.inspected_at), coverageState: r.coverage_state })),
      budget,
      minAgeMs,
    );
    if (chunk.length === 0) stopReason = "nothing due (every URL was inspected within the refresh window)";

    for (let i = 0; i < chunk.length; i += CONCURRENCY) {
      if (Date.now() > deadline) {
        stopReason = "time limit reached";
        break;
      }
      const batch = chunk.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (url) => {
          try {
            return { url, result: await inspectUrl(site, url), error: null as string | null, quota: false };
          } catch (err) {
            return {
              url,
              result: null,
              error: err instanceof Error ? err.message : String(err),
              quota: isQuotaError(err),
            };
          }
        }),
      );
      for (const r of results) {
        if (r.quota) {
          quotaExhausted = true;
          continue;
        }
        inspected++;
        if (r.error) errors++;
        await persist(site, r.url, r.result, r.error);
      }
      if (quotaExhausted) {
        stopReason = "URL Inspection daily quota exhausted — the rest wait for the next run";
        break;
      }
      // Mostly errors means something systemic (access revoked, property
      // unverified): stop rather than fill the report with ERROR rows.
      if (inspected >= 10 && errors / inspected > 0.5) {
        stopReason = `stopped: ${errors} of ${inspected} inspections failed`;
        break;
      }
      if (i + CONCURRENCY < chunk.length) await new Promise((r) => setTimeout(r, INTER_BATCH_DELAY_MS));
    }

    await pool.query(
      `UPDATE gsc_coverage_crawls SET status = 'completed', completed_at = now(), sitemap_urls = $2,
              inspected_urls = $3, error_urls = $4, quota_exhausted = $5, stop_reason = $6
        WHERE id = $1`,
      [crawlId, sitemapUrls, inspected, errors, quotaExhausted, stopReason],
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stopReason = `failed: ${message}`;
    await pool.query(
      `UPDATE gsc_coverage_crawls SET status = 'failed', completed_at = now(), sitemap_urls = $2,
              inspected_urls = $3, error_urls = $4, quota_exhausted = $5, error_message = $6, stop_reason = $7
        WHERE id = $1`,
      [crawlId, sitemapUrls, inspected, errors, quotaExhausted, message.slice(0, 1000), stopReason.slice(0, 1000)],
    );
  }

  return { crawlId, sitemapUrls, inspected, errors, quotaExhausted, stopReason };
}

/* --------------------------------------------------------------- reads */

const VERDICTS = ["PASS", "NEUTRAL", "PARTIAL", "FAIL", "ERROR", "UNKNOWN", "VERDICT_UNSPECIFIED"];

export async function coverageReport(opts: { page?: number; q?: string; verdict?: string; state?: string }) {
  const page = Math.max(1, Math.min(100_000, Math.floor(opts.page ?? 1)));
  const where: string[] = ["in_sitemap"];
  const params: unknown[] = [];
  if (opts.q && opts.q.trim()) {
    params.push(`%${opts.q.trim().slice(0, 200).replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`url ILIKE $${params.length}`);
  }
  if (opts.verdict && VERDICTS.includes(opts.verdict)) {
    params.push(opts.verdict);
    where.push(`verdict = $${params.length}`);
  }
  if (opts.state && opts.state.trim()) {
    params.push(opts.state.trim().slice(0, 200));
    where.push(`coverage_state = $${params.length}`);
  }
  const w = `WHERE ${where.join(" AND ")}`;
  const [rows, total, byVerdict, byState, latest, notInSitemap] = await Promise.all([
    pool.query(
      `SELECT url, verdict, coverage_state AS "coverageState", indexing_state AS "indexingState",
              robots_txt_state AS "robotsTxtState", page_fetch_state AS "pageFetchState",
              last_crawl_time AS "lastCrawlTime", google_canonical AS "googleCanonical",
              user_canonical AS "userCanonical", error, inspected_at AS "inspectedAt"
         FROM gsc_url_inspections ${w}
        ORDER BY (verdict = 'PASS'), inspected_at DESC, url
        LIMIT 50 OFFSET ${(page - 1) * 50}`,
      params,
    ),
    pool.query<{ n: string }>(`SELECT count(*) AS n FROM gsc_url_inspections ${w}`, params),
    pool.query<{ verdict: string; n: string }>(
      `SELECT verdict, count(*) AS n FROM gsc_url_inspections WHERE in_sitemap GROUP BY verdict ORDER BY n DESC`,
    ),
    pool.query<{ state: string; n: string }>(
      `SELECT coverage_state AS state, count(*) AS n FROM gsc_url_inspections WHERE in_sitemap
        GROUP BY coverage_state ORDER BY n DESC`,
    ),
    pool.query(
      `SELECT id, started_at AS "startedAt", completed_at AS "completedAt", status, sitemap_urls AS "sitemapUrls",
              budget, inspected_urls AS "inspectedUrls", error_urls AS "errorUrls",
              quota_exhausted AS "quotaExhausted", triggered_by AS "triggeredBy", stop_reason AS "stopReason",
              error_message AS "errorMessage"
         FROM gsc_coverage_crawls ORDER BY started_at DESC LIMIT 5`,
    ),
    pool.query<{ n: string }>(`SELECT count(*) AS n FROM gsc_url_inspections WHERE NOT in_sitemap`),
  ]);
  const totalN = Number(total.rows[0]?.n ?? 0);
  return {
    records: rows.rows,
    total: totalN,
    page,
    pages: Math.max(1, Math.ceil(totalN / 50)),
    byVerdict: byVerdict.rows.map((r) => ({ verdict: r.verdict, count: Number(r.n) })),
    byState: byState.rows.map((r) => ({ state: r.state, count: Number(r.n) })),
    crawls: latest.rows,
    droppedFromSitemap: Number(notInSitemap.rows[0]?.n ?? 0),
  };
}
