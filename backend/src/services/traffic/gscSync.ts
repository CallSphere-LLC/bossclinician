import { pool } from "../../db/pool";
import { listSitemaps, requireGscSite, searchAnalyticsQuery, type SaRow } from "./searchConsole";

/**
 * Search Console Search Analytics → Postgres, plus the read side the admin
 * page uses.
 *
 * Five reports, all keyed by day: site totals (no dimension), query, page,
 * country, device. GSC revises the most recent ~3 days, so every run re-pulls a
 * trailing window and upserts. On the first run the job also walks back 16
 * months (GSC's retention) in 30-day chunks, resumable across runs, so the
 * history is there without anyone pressing a button.
 *
 * searchanalytics.query is not metered against the URL Inspection quota, so
 * this sync and the coverage crawler never compete for budget.
 */

export const DEFAULT_LOOKBACK_DAYS = 5;
/** Days newer than this hold no (or almost no) data yet. */
export const REPORTING_LAG_DAYS = 2;
/** GSC keeps 16 months. */
export const BACKFILL_DAYS = 486;
export const BACKFILL_CHUNK_DAYS = 30;
const ROW_LIMIT = 5000;
const MAX_PAGES_PER_DAY = 4;
const DAY_CONCURRENCY = 3;
const DB_RETRIES = 3;
/** Arbitrary constant for pg_try_advisory_lock — one sync at a time per database. */
const SYNC_LOCK_KEY = 247_001;

/* ---------------------------------------------------------------- pure */

export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
}

/** Inclusive list of YYYY-MM-DD between two dates (empty when start > end). */
export function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let cur = start; cur <= end; cur = addDays(cur, 1)) out.push(cur);
  return out;
}

/** Today's calendar date in a zone (GSC reports in Pacific time). */
export function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts; // en-CA formats as YYYY-MM-DD
}

/** The trailing window an incremental run re-pulls. */
export function incrementalWindow(
  today: string,
  lookbackDays = DEFAULT_LOOKBACK_DAYS,
  lagDays = REPORTING_LAG_DAYS,
): { startDate: string; endDate: string } {
  const endDate = addDays(today, -lagDays);
  return { startDate: addDays(endDate, -(Math.max(1, lookbackDays) - 1)), endDate };
}

/**
 * Next backfill chunk walking backwards from `cursor` (exclusive) to `target`
 * (inclusive), or null when the target is reached.
 */
export function nextBackfillChunk(
  cursor: string,
  target: string,
  chunkDays = BACKFILL_CHUNK_DAYS,
): { startDate: string; endDate: string } | null {
  const endDate = addDays(cursor, -1);
  if (endDate < target) return null;
  const start = addDays(endDate, -(chunkDays - 1));
  return { startDate: start < target ? target : start, endDate };
}

export interface MetricRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

/**
 * Collapses rows sharing a key before a bulk `INSERT … ON CONFLICT` (Postgres
 * refuses to update one row twice in a statement). Clicks and impressions sum;
 * position is impression-weighted (plain mean when nothing was shown); CTR is
 * recomputed. First-seen order is preserved.
 */
export function aggregateRows(rows: MetricRow[]): MetricRow[] {
  const byKey = new Map<string, { clicks: number; impressions: number; weighted: number; plain: number; n: number }>();
  for (const r of rows) {
    const a = byKey.get(r.key) ?? { clicks: 0, impressions: 0, weighted: 0, plain: 0, n: 0 };
    a.clicks += r.clicks;
    a.impressions += r.impressions;
    a.weighted += r.position * r.impressions;
    a.plain += r.position;
    a.n += 1;
    byKey.set(r.key, a);
  }
  return [...byKey].map(([key, a]) => ({
    key,
    clicks: a.clicks,
    impressions: a.impressions,
    ctr: a.impressions > 0 ? a.clicks / a.impressions : 0,
    position: a.impressions > 0 ? a.weighted / a.impressions : a.n > 0 ? a.plain / a.n : 0,
  }));
}

export function toMetricRow(row: SaRow): MetricRow | null {
  const key = row.keys?.[0];
  if (!key) return null;
  return {
    key,
    clicks: Math.round(row.clicks ?? 0),
    impressions: Math.round(row.impressions ?? 0),
    ctr: row.ctr ?? 0,
    position: row.position ?? 0,
  };
}

/** Collects every page of a startRow/rowLimit API, up to `maxPages`. */
export async function collectPaginated<T>(
  fetchPage: (startRow: number, rowLimit: number) => Promise<readonly T[]>,
  rowLimit: number,
  maxPages: number,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const batch = await fetchPage(rows.length, rowLimit);
    rows.push(...batch);
    if (batch.length < rowLimit) break;
  }
  return rows;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= DB_RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 500 * 3 ** (attempt - 1)));
    }
  }
}

/* --------------------------------------------------------------- writes */

type BreakdownDim = "query" | "page" | "country" | "device";

const BREAKDOWN_TABLE: Record<BreakdownDim, { table: string; column: string }> = {
  query: { table: "gsc_query_stats", column: "query" },
  page: { table: "gsc_page_stats", column: "page" },
  country: { table: "gsc_country_stats", column: "country" },
  device: { table: "gsc_device_stats", column: "device" },
};

async function upsertBreakdown(site: string, date: string, dim: BreakdownDim, rows: MetricRow[]): Promise<number> {
  const deduped = aggregateRows(rows);
  if (deduped.length === 0) return 0;
  const { table, column } = BREAKDOWN_TABLE[dim];
  // unnest keeps it one statement per day/dimension regardless of row count.
  await withRetry(() =>
    pool.query(
      `INSERT INTO ${table} (site_url, date, ${column}, clicks, impressions, ctr, position, synced_at)
       SELECT $1, $2::date, k, c, i, r, p, now()
         FROM unnest($3::text[], $4::int[], $5::int[], $6::float8[], $7::float8[]) AS t(k, c, i, r, p)
       ON CONFLICT (site_url, date, ${column}) DO UPDATE SET
         clicks = EXCLUDED.clicks, impressions = EXCLUDED.impressions,
         ctr = EXCLUDED.ctr, position = EXCLUDED.position, synced_at = now()`,
      [
        site,
        date,
        deduped.map((r) => r.key),
        deduped.map((r) => r.clicks),
        deduped.map((r) => r.impressions),
        deduped.map((r) => r.ctr),
        deduped.map((r) => r.position),
      ],
    ),
  );
  return deduped.length;
}

async function upsertDaily(site: string, date: string, row: SaRow): Promise<void> {
  await withRetry(() =>
    pool.query(
      `INSERT INTO gsc_daily_stats (site_url, date, clicks, impressions, ctr, position, synced_at)
       VALUES ($1, $2::date, $3, $4, $5, $6, now())
       ON CONFLICT (site_url, date) DO UPDATE SET
         clicks = EXCLUDED.clicks, impressions = EXCLUDED.impressions,
         ctr = EXCLUDED.ctr, position = EXCLUDED.position, synced_at = now()`,
      [site, date, Math.round(row.clicks ?? 0), Math.round(row.impressions ?? 0), row.ctr ?? 0, row.position ?? 0],
    ),
  );
}

/* ----------------------------------------------------------------- sync */

export interface WindowResult {
  runId: number;
  status: "success" | "partial" | "failed";
  rowsWritten: number;
  reportCounts: Record<string, number>;
  errors: string[];
}

async function syncWindow(
  site: string,
  startDate: string,
  endDate: string,
  kind: "incremental" | "backfill",
  triggeredBy: string,
): Promise<WindowResult> {
  const started = Date.now();
  const run = await pool.query<{ id: string }>(
    `INSERT INTO gsc_sync_runs (site_url, kind, start_date, end_date, status, triggered_by)
     VALUES ($1, $2, $3::date, $4::date, 'running', $5) RETURNING id`,
    [site, kind, startDate, endDate, triggeredBy],
  );
  const runId = Number(run.rows[0]!.id);
  const days = dateRange(startDate, endDate);
  const errors: string[] = [];
  const counts: Record<string, number> = { daily: 0, query: 0, page: 0, country: 0, device: 0 };

  // 1. Totals. No row means GSC has nothing for that day — writing a zero would
  //    later read as a traffic cliff, so skip it.
  try {
    await mapLimit(days, DAY_CONCURRENCY, async (date) => {
      const rows = await searchAnalyticsQuery(site, { startDate: date, endDate: date, dimensions: [], rowLimit: 1 });
      if (rows[0]) {
        await upsertDaily(site, date, rows[0]);
        counts.daily! += 1;
      }
    });
  } catch (err) {
    errors.push(`daily: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 2. Breakdowns, per day.
  for (const dim of ["query", "page", "country", "device"] as BreakdownDim[]) {
    try {
      await mapLimit(days, DAY_CONCURRENCY, async (date) => {
        const raw = await collectPaginated(
          (startRow, rowLimit) =>
            searchAnalyticsQuery(site, { startDate: date, endDate: date, dimensions: [dim], rowLimit, startRow }),
          ROW_LIMIT,
          dim === "query" || dim === "page" ? MAX_PAGES_PER_DAY : 1,
        );
        const rows = raw.map(toMetricRow).filter((r): r is MetricRow => r !== null);
        counts[dim]! += await upsertBreakdown(site, date, dim, rows);
      });
    } catch (err) {
      errors.push(`${dim}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const rowsWritten = Object.values(counts).reduce((a, b) => a + b, 0);
  const status: WindowResult["status"] =
    errors.length === 0 ? "success" : rowsWritten > 0 ? "partial" : "failed";
  await pool.query(
    `UPDATE gsc_sync_runs SET status = $2, completed_at = now(), duration_ms = $3, rows_written = $4,
            error_message = $5, report_counts = $6::jsonb
      WHERE id = $1`,
    [
      runId,
      status,
      Date.now() - started,
      rowsWritten,
      errors.length ? errors.join(" | ").slice(0, 1000) : null,
      JSON.stringify(counts),
    ],
  );
  return { runId, status, rowsWritten, reportCounts: counts, errors };
}

/** Stores the live sitemap list (best effort). */
export async function refreshSitemaps(site?: string): Promise<number> {
  const siteUrl = site ?? requireGscSite();
  const maps = await listSitemaps(siteUrl);
  for (const m of maps) {
    await pool.query(
      `INSERT INTO gsc_sitemaps (path, site_url, type, is_pending, is_sitemaps_index, last_submitted,
                                 last_downloaded, warnings, errors, contents, synced_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, now())
       ON CONFLICT (path) DO UPDATE SET site_url = EXCLUDED.site_url, type = EXCLUDED.type,
         is_pending = EXCLUDED.is_pending, is_sitemaps_index = EXCLUDED.is_sitemaps_index,
         last_submitted = EXCLUDED.last_submitted, last_downloaded = EXCLUDED.last_downloaded,
         warnings = EXCLUDED.warnings, errors = EXCLUDED.errors, contents = EXCLUDED.contents, synced_at = now()`,
      [
        m.path,
        siteUrl,
        m.type ?? null,
        m.isPending ?? null,
        m.isSitemapsIndex ?? null,
        m.lastSubmitted ?? null,
        m.lastDownloaded ?? null,
        m.warnings != null ? Number(m.warnings) : null,
        m.errors != null ? Number(m.errors) : null,
        JSON.stringify(m.contents ?? []),
      ],
    );
  }
  // Sitemaps removed in Search Console disappear here too.
  await pool.query(`DELETE FROM gsc_sitemaps WHERE site_url = $1 AND NOT (path = ANY($2::text[]))`, [
    siteUrl,
    maps.map((m) => m.path),
  ]);
  return maps.length;
}

/** Runs `fn` holding a session advisory lock; returns null if another holder exists. */
async function withSyncLock<T>(fn: () => Promise<T>): Promise<T | null> {
  const client = await pool.connect();
  try {
    const got = await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock($1) AS ok`, [SYNC_LOCK_KEY]);
    if (!got.rows[0]?.ok) return null;
    try {
      return await fn();
    } finally {
      await client.query(`SELECT pg_advisory_unlock($1)`, [SYNC_LOCK_KEY]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}

export interface GscSyncOptions {
  triggeredBy?: string;
  lookbackDays?: number;
  /** Skip the trailing window and only continue the history backfill. */
  backfillOnly?: boolean;
  /** Wall-clock cap for the backfill part of this run. */
  maxBackfillMinutes?: number;
}

export interface GscSyncOutcome {
  skipped?: string;
  incremental?: WindowResult;
  sitemaps?: number | string;
  backfill: { chunks: number; complete: boolean; cursor: string | null; target: string | null; stoppedOnError?: string };
}

export async function runGscSync(opts: GscSyncOptions = {}): Promise<GscSyncOutcome> {
  const site = requireGscSite();
  const triggeredBy = opts.triggeredBy ?? "schedule";
  const result = await withSyncLock(async (): Promise<GscSyncOutcome> => {
    const today = todayIn("America/Los_Angeles");
    const win = incrementalWindow(today, opts.lookbackDays);
    const out: GscSyncOutcome = { backfill: { chunks: 0, complete: false, cursor: null, target: null } };

    if (!opts.backfillOnly) {
      out.incremental = await syncWindow(site, win.startDate, win.endDate, "incremental", triggeredBy);
      try {
        out.sitemaps = await refreshSitemaps(site);
      } catch (err) {
        out.sitemaps = `failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    // History backfill, resumable.
    const target = addDays(win.endDate, -(BACKFILL_DAYS - 1));
    await pool.query(
      `INSERT INTO gsc_sync_state (site_url, backfill_target, backfill_cursor)
       VALUES ($1, $2::date, $3::date) ON CONFLICT (site_url) DO NOTHING`,
      [site, target, win.startDate],
    );
    const st = await pool.query<{ cursor: string | null; completed: Date | null }>(
      `SELECT backfill_cursor::text AS cursor, backfill_completed_at AS completed
         FROM gsc_sync_state WHERE site_url = $1`,
      [site],
    );
    let cursor = st.rows[0]?.cursor ?? win.startDate;
    out.backfill = { chunks: 0, complete: st.rows[0]?.completed != null, cursor, target };
    if (out.backfill.complete) return out;

    const deadline = Date.now() + (opts.maxBackfillMinutes ?? 20) * 60_000;
    while (Date.now() < deadline) {
      const chunk = nextBackfillChunk(cursor, target);
      if (!chunk) {
        await pool.query(
          `UPDATE gsc_sync_state SET backfill_completed_at = now(), updated_at = now() WHERE site_url = $1`,
          [site],
        );
        out.backfill.complete = true;
        break;
      }
      const r = await syncWindow(site, chunk.startDate, chunk.endDate, "backfill", triggeredBy);
      if (r.errors.length > 0) {
        // Keep the cursor where it is so the failed chunk is retried next run.
        out.backfill.stoppedOnError = r.errors[0]?.slice(0, 300);
        break;
      }
      cursor = chunk.startDate;
      out.backfill.chunks += 1;
      out.backfill.cursor = cursor;
      await pool.query(
        `UPDATE gsc_sync_state SET backfill_cursor = $2::date, updated_at = now() WHERE site_url = $1`,
        [site, cursor],
      );
    }
    return out;
  });
  return result ?? { skipped: "another Search Console sync is already running", backfill: { chunks: 0, complete: false, cursor: null, target: null } };
}

/* ---------------------------------------------------------------- reads */

export interface Totals {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

/** The latest day with data, or null. Ranges are anchored on it, not on today. */
export async function latestDataDate(site: string): Promise<string | null> {
  const r = await pool.query<{ d: string | null }>(
    `SELECT max(date)::text AS d FROM gsc_daily_stats WHERE site_url = $1`,
    [site],
  );
  return r.rows[0]?.d ?? null;
}

async function totalsBetween(site: string, start: string, end: string): Promise<Totals> {
  const r = await pool.query<{ clicks: string; impressions: string; pos: number | null }>(
    `SELECT COALESCE(sum(clicks),0) AS clicks, COALESCE(sum(impressions),0) AS impressions,
            sum(position * impressions) / NULLIF(sum(impressions),0) AS pos
       FROM gsc_daily_stats WHERE site_url = $1 AND date BETWEEN $2::date AND $3::date`,
    [site, start, end],
  );
  const clicks = Number(r.rows[0]?.clicks ?? 0);
  const impressions = Number(r.rows[0]?.impressions ?? 0);
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    position: r.rows[0]?.pos != null ? Number(r.rows[0].pos) : 0,
  };
}

export async function gscSummary(site: string, days: number) {
  const end = await latestDataDate(site);
  const [lastRun, state, sitemaps] = await Promise.all([
    pool.query(
      `SELECT id, kind, start_date::text AS "startDate", end_date::text AS "endDate", status,
              started_at AS "startedAt", completed_at AS "completedAt", rows_written AS "rowsWritten",
              error_message AS "errorMessage"
         FROM gsc_sync_runs WHERE site_url = $1 ORDER BY started_at DESC LIMIT 1`,
      [site],
    ),
    pool.query(
      `SELECT backfill_target::text AS target, backfill_cursor::text AS cursor,
              backfill_completed_at AS "completedAt"
         FROM gsc_sync_state WHERE site_url = $1`,
      [site],
    ),
    pool.query<{ n: string }>(`SELECT count(*) AS n FROM gsc_sitemaps WHERE site_url = $1`, [site]),
  ]);
  const base = {
    lastRun: lastRun.rows[0] ?? null,
    backfill: state.rows[0] ?? null,
    sitemapCount: Number(sitemaps.rows[0]?.n ?? 0),
  };
  if (!end) return { ...base, hasData: false, range: null, totals: null, previous: null, series: [] };

  const start = addDays(end, -(days - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  const [totals, previous, series] = await Promise.all([
    totalsBetween(site, start, end),
    totalsBetween(site, prevStart, prevEnd),
    pool.query(
      `SELECT date::text AS date, clicks, impressions, ctr, position
         FROM gsc_daily_stats WHERE site_url = $1 AND date BETWEEN $2::date AND $3::date ORDER BY date`,
      [site, start, end],
    ),
  ]);
  return {
    ...base,
    hasData: true,
    range: { start, end, prevStart, prevEnd },
    totals,
    previous,
    series: series.rows,
  };
}

export async function gscBreakdown(
  site: string,
  dim: BreakdownDim,
  days: number,
  opts: { q?: string; limit?: number; sort?: "clicks" | "impressions" | "ctr" | "position" } = {},
): Promise<{ range: { start: string; end: string } | null; rows: MetricRow[] }> {
  const end = await latestDataDate(site);
  if (!end) return { range: null, rows: [] };
  const start = addDays(end, -(days - 1));
  const { table, column } = BREAKDOWN_TABLE[dim];
  const sort = opts.sort ?? "clicks";
  const order =
    sort === "position"
      ? "position ASC NULLS LAST, impressions DESC"
      : sort === "ctr"
        ? "ctr DESC, impressions DESC"
        : sort === "impressions"
          ? "impressions DESC, clicks DESC"
          : "clicks DESC, impressions DESC";
  const params: unknown[] = [site, start, end, Math.min(Math.max(opts.limit ?? 100, 1), 1000)];
  let filter = "";
  if (opts.q && opts.q.trim()) {
    params.push(`%${opts.q.trim().slice(0, 200).replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    filter = ` AND ${column} ILIKE $5`;
  }
  const r = await pool.query<{ key: string; clicks: string; impressions: string; position: number | null }>(
    `SELECT key, clicks, impressions, ctr, position FROM (
       SELECT ${column} AS key, sum(clicks) AS clicks, sum(impressions) AS impressions,
              sum(clicks)::float8 / NULLIF(sum(impressions),0) AS ctr,
              sum(position * impressions) / NULLIF(sum(impressions),0) AS position
         FROM ${table}
        WHERE site_url = $1 AND date BETWEEN $2::date AND $3::date${filter}
        GROUP BY ${column}
     ) t ORDER BY ${order} LIMIT $4`,
    params,
  );
  return {
    range: { start, end },
    rows: r.rows.map((row) => {
      const clicks = Number(row.clicks);
      const impressions = Number(row.impressions);
      return {
        key: row.key,
        clicks,
        impressions,
        ctr: impressions > 0 ? clicks / impressions : 0,
        position: row.position != null ? Number(row.position) : 0,
      };
    }),
  };
}

/* -------------------------------------------------------- opportunities */

/**
 * Typical organic CTR by rounded position (industry curves, conservative).
 * Used only to rank opportunities, never shown as a measured number.
 */
export function expectedCtr(position: number): number {
  const curve = [0, 0.28, 0.16, 0.11, 0.08, 0.06, 0.045, 0.035, 0.028, 0.023, 0.02];
  const p = Math.max(1, Math.round(position));
  if (p <= 10) return curve[p]!;
  if (p <= 20) return 0.01;
  return 0.005;
}

export interface Opportunity extends MetricRow {
  expectedCtr: number;
  /** Clicks gained per window if CTR reached the typical value for this position. */
  missedClicks: number;
}

export interface OpportunityOptions {
  minImpressions?: number;
  minPosition?: number;
  maxPosition?: number;
  /** A row only qualifies when its CTR is below this share of the typical CTR. */
  ctrRatio?: number;
  limit?: number;
}

/** Pure: high impressions, low CTR, average position 4–20, ranked by clicks left on the table. */
export function findOpportunities(rows: MetricRow[], opts: OpportunityOptions = {}): Opportunity[] {
  const minImpressions = opts.minImpressions ?? 50;
  const minPosition = opts.minPosition ?? 4;
  const maxPosition = opts.maxPosition ?? 20;
  const ratio = opts.ctrRatio ?? 0.7;
  return rows
    .filter((r) => r.impressions >= minImpressions && r.position >= minPosition && r.position <= maxPosition)
    .map((r) => {
      const exp = expectedCtr(r.position);
      return { ...r, expectedCtr: exp, missedClicks: Math.max(0, Math.round(r.impressions * exp - r.clicks)) };
    })
    .filter((r) => r.ctr < r.expectedCtr * ratio)
    .sort((a, b) => b.missedClicks - a.missedClicks || b.impressions - a.impressions)
    .slice(0, opts.limit ?? 100);
}

export async function gscOpportunities(site: string, days: number, opts: OpportunityOptions = {}) {
  const [queries, pages] = await Promise.all([
    gscBreakdown(site, "query", days, { limit: 1000, sort: "impressions" }),
    gscBreakdown(site, "page", days, { limit: 1000, sort: "impressions" }),
  ]);
  return {
    range: queries.range,
    criteria: {
      minImpressions: opts.minImpressions ?? 50,
      minPosition: opts.minPosition ?? 4,
      maxPosition: opts.maxPosition ?? 20,
      ctrRatio: opts.ctrRatio ?? 0.7,
    },
    queries: findOpportunities(queries.rows, opts),
    pages: findOpportunities(pages.rows, opts),
  };
}
