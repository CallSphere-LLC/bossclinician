import { z } from "zod";
import { env, voiceEnabled } from "../../config/env";
import { pool } from "../../db/pool";
import { backendModel } from "../voice/liveConfig";
import { loadBusinessDetails } from "../businessIdentity";

/**
 * Citations, two kinds.
 *
 * 1. Directory citations (ported from the CallSphere admin): a manual tracker
 *    of the directories the business should be listed in, with the name /
 *    address / phone each one shows and a mismatch flag against the business
 *    details in Settings.
 *
 * 2. AI answer-engine citations: a list of prompts a prospective client might
 *    ask, put to OpenAI with the web-search tool on a schedule. "Cited" is true
 *    only when a URL the model actually returned as a source is on our host;
 *    "mentioned" when the brand name appears in the answer text. A model is
 *    never asked from memory whether it "knows" the site — that number would
 *    be made up.
 */

/* ======================================================= directory listings */

export const LISTING_STATUSES = [
  "not_started",
  "account_created",
  "submitted",
  "pending_verification",
  "claimed",
  "live",
  "rejected",
  "not_applicable",
] as const;
export const LISTING_CATEGORIES = ["general", "local", "professional", "social", "review", "podcast", "navigation"] as const;

const url = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), "Must start with http:// or https://");

export const listingCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.enum(LISTING_CATEGORIES).default("general"),
  importance: z.number().int().min(0).max(100).default(50),
  submissionUrl: url.nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
});

export const listingUpdateSchema = z.object({
  status: z.enum(LISTING_STATUSES).optional(),
  liveUrl: url.nullable().optional(),
  napShownName: z.string().trim().max(300).nullable().optional(),
  napShownAddress: z.string().trim().max(500).nullable().optional(),
  napShownPhone: z.string().trim().max(60).nullable().optional(),
  importance: z.number().int().min(0).max(100).optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
});

export interface CanonicalNap {
  name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
}

export async function canonicalNap(): Promise<CanonicalNap> {
  const details = await loadBusinessDetails();
  const contact = await pool.query<{ phone: string | null }>(
    `SELECT COALESCE(value->>'phone', '') AS phone FROM settings WHERE key = 'contact'`,
  );
  const business = await pool.query<{ phone: string | null }>(
    `SELECT COALESCE(value->>'phone', '') AS phone FROM settings WHERE key = 'business'`,
  );
  return {
    name: details.name,
    address: details.addressLines.join(", "),
    phone: (business.rows[0]?.phone || contact.rows[0]?.phone || "").trim(),
    email: details.email,
    website: env.publicSiteUrl,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Pure: why a directory's shown NAP disagrees with the canonical one. Only
 * fields that were both recorded and are known in Settings are compared.
 */
export function napMismatchReasons(
  shown: { name?: string | null; address?: string | null; phone?: string | null },
  canonical: Pick<CanonicalNap, "name" | "address" | "phone">,
): string[] {
  const reasons: string[] = [];
  if (shown.name && canonical.name && !norm(shown.name).includes(norm(canonical.name))) {
    reasons.push(`name does not contain "${canonical.name}"`);
  }
  if (shown.address && canonical.address) {
    const zip = /\b\d{5}(?:-\d{4})?\b/.exec(canonical.address)?.[0];
    if (zip && !shown.address.includes(zip.slice(0, 5))) reasons.push(`address missing postal code ${zip.slice(0, 5)}`);
    const firstLine = canonical.address.split(",")[0]?.trim() ?? "";
    const number = /^\d+/.exec(firstLine)?.[0];
    if (number && !new RegExp(`\\b${number}\\b`).test(shown.address)) {
      reasons.push(`address missing street number ${number}`);
    }
  }
  if (shown.phone && canonical.phone) {
    const a = digits(shown.phone).slice(-10);
    const b = digits(canonical.phone).slice(-10);
    if (b.length >= 7 && a !== b) reasons.push(`phone differs from ${canonical.phone}`);
  }
  return reasons;
}

const LISTING_SELECT = `SELECT id, name, category, importance, submission_url AS "submissionUrl", live_url AS "liveUrl",
                               status, nap_shown_name AS "napShownName", nap_shown_address AS "napShownAddress",
                               nap_shown_phone AS "napShownPhone", nap_mismatch AS "napMismatch",
                               mismatch_reason AS "mismatchReason", last_checked_at AS "lastCheckedAt",
                               submitted_at AS "submittedAt", live_at AS "liveAt", notes
                          FROM seo_citation_listings`;

export async function listListings() {
  const [rows, canonical] = await Promise.all([
    pool.query<{ status: string; napMismatch: boolean }>(`${LISTING_SELECT} ORDER BY importance DESC, name`),
    canonicalNap(),
  ]);
  const listings = rows.rows;
  const inProgress = new Set(["account_created", "submitted", "pending_verification", "claimed"]);
  return {
    listings,
    canonical,
    summary: {
      total: listings.length,
      notStarted: listings.filter((l) => l.status === "not_started").length,
      inProgress: listings.filter((l) => inProgress.has(l.status)).length,
      live: listings.filter((l) => l.status === "live").length,
      rejected: listings.filter((l) => l.status === "rejected").length,
      napMismatches: listings.filter((l) => l.napMismatch).length,
    },
  };
}

export async function getListing(id: number) {
  const r = await pool.query(`${LISTING_SELECT} WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

export async function createListing(input: z.infer<typeof listingCreateSchema>) {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO seo_citation_listings (name, category, importance, submission_url, notes)
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [input.name, input.category, input.importance, input.submissionUrl ?? null, input.notes ?? null],
  );
  return getListing(Number(r.rows[0]!.id));
}

export async function updateListing(id: number, patch: z.infer<typeof listingUpdateSchema>) {
  const existing = await pool.query<{
    nap_shown_name: string | null;
    nap_shown_address: string | null;
    nap_shown_phone: string | null;
  }>(`SELECT nap_shown_name, nap_shown_address, nap_shown_phone FROM seo_citation_listings WHERE id = $1`, [id]);
  const row = existing.rows[0];
  if (!row) return null;
  const shown = {
    name: patch.napShownName !== undefined ? patch.napShownName : row.nap_shown_name,
    address: patch.napShownAddress !== undefined ? patch.napShownAddress : row.nap_shown_address,
    phone: patch.napShownPhone !== undefined ? patch.napShownPhone : row.nap_shown_phone,
  };
  const reasons = napMismatchReasons(shown, await canonicalNap());

  const sets = [
    "updated_at = now()",
    "last_checked_at = now()",
    "nap_shown_name = $2",
    "nap_shown_address = $3",
    "nap_shown_phone = $4",
    "nap_mismatch = $5",
    "mismatch_reason = $6",
  ];
  const params: unknown[] = [id, shown.name, shown.address, shown.phone, reasons.length > 0, reasons.join("; ") || null];
  const push = (col: string, v: unknown) => {
    params.push(v);
    sets.push(`${col} = $${params.length}`);
  };
  if (patch.status !== undefined) {
    push("status", patch.status);
    if (patch.status === "submitted") sets.push("submitted_at = COALESCE(submitted_at, now())");
    if (patch.status === "live") sets.push("live_at = COALESCE(live_at, now())");
  }
  if (patch.liveUrl !== undefined) push("live_url", patch.liveUrl);
  if (patch.importance !== undefined) push("importance", patch.importance);
  if (patch.notes !== undefined) push("notes", patch.notes);
  await pool.query(`UPDATE seo_citation_listings SET ${sets.join(", ")} WHERE id = $1`, params);
  return getListing(id);
}

export async function deleteListing(id: number): Promise<boolean> {
  const r = await pool.query(`DELETE FROM seo_citation_listings WHERE id = $1`, [id]);
  return (r.rowCount ?? 0) > 0;
}

/* ============================================================ AI citations */

export const MAX_ACTIVE_PROMPTS = 25;
export const promptSchema = z.object({ prompt: z.string().trim().min(8).max(500) });
export const promptUpdateSchema = z.object({
  prompt: z.string().trim().min(8).max(500).optional(),
  active: z.boolean().optional(),
});

export const aiCitationsModel = (): string => process.env.TRAFFIC_AI_CITATIONS_MODEL?.trim() || backendModel();

export function aiCitationsConfigured(): { configured: boolean; missing: string[] } {
  return voiceEnabled() ? { configured: true, missing: [] } : { configured: false, missing: ["OPENAI_API_KEY"] };
}

export function siteHost(origin = env.publicSiteUrl): string {
  try {
    return new URL(origin).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function hostOf(u: string): string | null {
  try {
    return new URL(u).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

export interface ParsedAnswer {
  text: string;
  /** Every source URL the response returned: url_citation annotations and web_search_call sources. */
  sourceUrls: string[];
  searched: boolean;
}

/** Pure: pulls answer text and source URLs out of a Responses API `output` array. */
export function parseResponsesOutput(output: unknown): ParsedAnswer {
  let text = "";
  const urls: string[] = [];
  let searched = false;
  for (const item of Array.isArray(output) ? output : []) {
    if (!item || typeof item !== "object") continue;
    const it = item as {
      type?: string;
      content?: unknown[];
      action?: { sources?: unknown[] };
    };
    if (it.type === "web_search_call") {
      searched = true;
      for (const s of Array.isArray(it.action?.sources) ? it.action!.sources! : []) {
        const u = (s as { url?: unknown })?.url;
        if (typeof u === "string") urls.push(u);
      }
    }
    if (it.type === "message") {
      for (const part of Array.isArray(it.content) ? it.content : []) {
        const p = part as { type?: string; text?: string; annotations?: unknown[] };
        if (p?.type !== "output_text") continue;
        if (typeof p.text === "string") text += p.text;
        for (const a of Array.isArray(p.annotations) ? p.annotations : []) {
          const ann = a as { type?: string; url?: unknown };
          if (ann?.type === "url_citation" && typeof ann.url === "string") urls.push(ann.url);
        }
      }
    }
  }
  return { text, sourceUrls: [...new Set(urls)], searched };
}

/** Pure: did the answer cite / mention us? */
export function scoreAnswer(
  parsed: ParsedAnswer,
  host: string,
  brandTerms: string[],
): { cited: boolean; citedUrls: string[]; mentioned: boolean; sourceHosts: string[] } {
  const ours = (h: string | null) => !!h && !!host && (h === host || h.endsWith(`.${host}`));
  const citedUrls = parsed.sourceUrls.filter((u) => ours(hostOf(u)));
  const sourceHosts = [...new Set(parsed.sourceUrls.map(hostOf).filter((h): h is string => !!h))];
  const lower = parsed.text.toLowerCase();
  const mentioned = brandTerms.some((t) => t.trim().length >= 3 && lower.includes(t.trim().toLowerCase()));
  return { cited: citedUrls.length > 0, citedUrls, mentioned, sourceHosts };
}

async function askWithSearch(prompt: string): Promise<{ ok: true; parsed: ParsedAnswer } | { ok: false; error: string }> {
  let res: Response;
  try {
    res = await fetch(`${env.openai.baseUrl}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.openai.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: aiCitationsModel(),
        input: prompt,
        tools: [{ type: "web_search" }],
        // "required" forces the search: an answer from model memory is not a citation.
        tool_choice: "required",
        include: ["web_search_call.action.sources"],
        max_output_tokens: 4000,
        store: false,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    return { ok: false, error: `request failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  const body = (await res.json().catch(() => null)) as { output?: unknown; error?: { message?: string } } | null;
  if (!res.ok) return { ok: false, error: `OpenAI ${res.status}: ${body?.error?.message?.slice(0, 300) ?? "no detail"}` };
  return { ok: true, parsed: parseResponsesOutput(body?.output) };
}

export async function runAiCitationChecks(opts: { promptIds?: number[] } = {}): Promise<{
  checked: number;
  cited: number;
  errors: number;
  skipped?: string;
}> {
  if (!aiCitationsConfigured().configured) return { checked: 0, cited: 0, errors: 0, skipped: "OPENAI_API_KEY not set" };
  const prompts = await pool.query<{ id: string; prompt: string }>(
    opts.promptIds && opts.promptIds.length
      ? `SELECT id, prompt FROM seo_ai_prompts WHERE id = ANY($1::bigint[]) ORDER BY id LIMIT ${MAX_ACTIVE_PROMPTS}`
      : `SELECT id, prompt FROM seo_ai_prompts WHERE active ORDER BY id LIMIT ${MAX_ACTIVE_PROMPTS}`,
    opts.promptIds && opts.promptIds.length ? [opts.promptIds] : [],
  );
  if (prompts.rows.length === 0) return { checked: 0, cited: 0, errors: 0, skipped: "no active prompts" };

  const host = siteHost();
  const details = await loadBusinessDetails().catch(() => null);
  const brandTerms = [...new Set(["Boss Clinician", details?.name ?? "", host].filter(Boolean))];
  const model = aiCitationsModel();
  let cited = 0;
  let errors = 0;
  for (const p of prompts.rows) {
    const r = await askWithSearch(p.prompt);
    if (!r.ok) {
      errors++;
      await pool.query(
        `INSERT INTO seo_ai_citation_checks (prompt_id, model, status, error) VALUES ($1, $2, 'error', $3)`,
        [p.id, model, r.error.slice(0, 1000)],
      );
      continue;
    }
    if (!r.parsed.searched) {
      // Stored but kept out of every rate: without a search the answer is memory.
      errors++;
      await pool.query(
        `INSERT INTO seo_ai_citation_checks (prompt_id, model, status, answer_excerpt, error)
         VALUES ($1, $2, 'no_search', $3, 'the model answered without running a web search')`,
        [p.id, model, r.parsed.text.slice(0, 1500)],
      );
      continue;
    }
    const s = scoreAnswer(r.parsed, host, brandTerms);
    if (s.cited) cited++;
    await pool.query(
      `INSERT INTO seo_ai_citation_checks (prompt_id, model, status, mentioned, cited, cited_urls, source_hosts,
                                           answer_excerpt, error)
       VALUES ($1, $2, 'ok', $3, $4, $5, $6, $7, $8)`,
      [
        p.id,
        model,
        s.mentioned,
        s.cited,
        s.citedUrls.slice(0, 20),
        s.sourceHosts.slice(0, 40),
        r.parsed.text.slice(0, 1500),
        null,
      ],
    );
  }
  return { checked: prompts.rows.length, cited, errors };
}

export async function aiCitationsReport() {
  const [prompts, trend, competitors] = await Promise.all([
    pool.query(
      `SELECT p.id, p.prompt, p.active, p.created_at AS "createdAt",
              c.checked_at AS "lastCheckedAt", c.status AS "lastStatus", c.cited AS "lastCited",
              c.mentioned AS "lastMentioned", c.cited_urls AS "lastCitedUrls", c.source_hosts AS "lastSourceHosts",
              c.answer_excerpt AS "lastAnswer", c.error AS "lastError", c.model AS "lastModel",
              (SELECT count(*)::int FROM seo_ai_citation_checks x WHERE x.prompt_id = p.id AND x.status = 'ok') AS "checks",
              (SELECT count(*)::int FROM seo_ai_citation_checks x WHERE x.prompt_id = p.id AND x.cited) AS "citedChecks"
         FROM seo_ai_prompts p
         LEFT JOIN LATERAL (
           SELECT * FROM seo_ai_citation_checks c WHERE c.prompt_id = p.id ORDER BY checked_at DESC LIMIT 1
         ) c ON true
        ORDER BY p.active DESC, p.id`,
    ),
    pool.query(
      `SELECT date_trunc('week', checked_at)::date::text AS week,
              count(*)::int AS checks,
              count(*) FILTER (WHERE cited)::int AS cited,
              count(*) FILTER (WHERE mentioned)::int AS mentioned
         FROM seo_ai_citation_checks
        WHERE status = 'ok' AND checked_at >= now() - interval '180 days'
        GROUP BY 1 ORDER BY 1`,
    ),
    pool.query(
      `SELECT h AS host, count(*)::int AS answers
         FROM seo_ai_citation_checks c, unnest(c.source_hosts) AS h
        WHERE c.status = 'ok' AND c.checked_at >= now() - interval '30 days'
        GROUP BY h ORDER BY answers DESC LIMIT 15`,
    ),
  ]);
  return {
    ...aiCitationsConfigured(),
    model: aiCitationsModel(),
    host: siteHost(),
    maxActivePrompts: MAX_ACTIVE_PROMPTS,
    prompts: prompts.rows,
    trend: trend.rows,
    topSourceHosts: competitors.rows,
  };
}

export async function countActivePrompts(): Promise<number> {
  const r = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM seo_ai_prompts WHERE active`);
  return Number(r.rows[0]?.n ?? 0);
}
