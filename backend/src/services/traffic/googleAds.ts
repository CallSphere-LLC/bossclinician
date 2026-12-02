import { adsConfigured, getAdsAccessToken, trafficEnv } from "./googleAuth";

/**
 * Google Ads REST client for the Website Traffic → Google Ads screen.
 *
 * Talks to the Ads REST API with fetch (no googleapis dependency): an OAuth
 * access token minted from the refresh token in env (googleAuth.ts), plus the
 * developer token and login-customer-id headers. The account read and mutated
 * is TRAFFIC_GOOGLE_ADS_CUSTOMER_ID — env only, never a request parameter.
 *
 * Read:  runGAQL() streams GAQL rows (searchStream).
 * Write: the mutate helpers (negative keyword, pause/enable, budget) change a
 *        LIVE ad account, so only the approve route calls them, after an
 *        owner/admin clicked Approve on a stored proposal.
 *
 * Also home to the pure helpers the rest of the feature shares (micros → cents,
 * impression-share aggregation, GAQL error parsing, junk search-term rules), so
 * they can be unit-tested without a network.
 */

/* ================================ env ================================ */

/** Every env var the Ads half needs, in the order the settings page lists them. */
export const ADS_REQUIRED_ENV = [
  "TRAFFIC_GOOGLE_ADS_CLIENT_ID",
  "TRAFFIC_GOOGLE_ADS_CLIENT_SECRET",
  "TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN",
  "TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN",
  "TRAFFIC_GOOGLE_ADS_CUSTOMER_ID",
] as const;

/** Names (never values) of the required Ads env vars that are unset. */
export function missingAdsEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return ADS_REQUIRED_ENV.filter((name) => !(env[name] ?? "").trim());
}

/** Digits-only conversion action id for offline uploads, or null when uploads are off. */
export function conversionActionId(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = (env.TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID ?? "").trim();
  // Accept either the bare id or a full resource name ("customers/1/conversionActions/2").
  const id = raw.split("/").pop()?.replace(/[^0-9]/g, "") ?? "";
  return id || null;
}

/** Daily budget ceiling (whole currency units) for any approved budget change. */
export function maxDailyBudget(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.TRAFFIC_GOOGLE_ADS_MAX_DAILY_BUDGET ?? "");
  return Number.isFinite(n) && n > 0 ? n : 500;
}

export { adsConfigured };

export function getCustomerId(): string {
  const id = trafficEnv().adsCustomerId;
  if (!id) throw new Error("TRAFFIC_GOOGLE_ADS_CUSTOMER_ID is not set");
  return id;
}

function apiBase(): string {
  return `https://googleads.googleapis.com/${trafficEnv().adsApiVersion}`;
}

/* ============================ pure helpers ============================ */

/** Google returns int64 counters as decimal strings; tolerate numbers and junk. */
export function toNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function toOptNum(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Micros (1/1,000,000 of a currency unit) → integer cents, rounded half away from zero. */
export function microsToCents(micros: unknown): number {
  const n = toNum(micros);
  return Math.round(n / 10_000);
}

/** Whole currency units (e.g. dollars) → micros, as the mutate API wants a budget. */
export function unitsToMicros(units: number): number {
  return Math.round(units * 1_000_000);
}

/**
 * Account-level search impression share from per-campaign-day rows.
 *
 * A plain average of daily shares is wrong (a 10-impression day would weigh the
 * same as a 10,000-impression day), and reading only the first row is wronger.
 * Share = impressions / eligible impressions, so eligible = impressions / share,
 * and the aggregate is Σimpressions / Σ(impressions / share) over rows that
 * actually report a share. Lost-IS and top-IS shares are weighted the same way
 * (by eligible impressions), which is what Google's own account roll-up does.
 */
export interface ImpressionShareRow {
  impressions: number;
  searchImpressionShare: number | null;
  searchBudgetLostIs: number | null;
  searchRankLostIs: number | null;
  searchTopIs: number | null;
  searchAbsTopIs: number | null;
}

export interface ImpressionShare {
  search: number;
  lostBudget: number;
  lostRank: number;
  top: number;
  absTop: number;
}

export function aggregateImpressionShare(rows: ImpressionShareRow[]): ImpressionShare | null {
  let impressions = 0;
  let eligible = 0;
  let lostBudget = 0;
  let lostRank = 0;
  let top = 0;
  let absTop = 0;
  for (const r of rows) {
    const share = r.searchImpressionShare;
    if (share == null || !(share > 0) || !(r.impressions > 0)) continue;
    const e = r.impressions / share;
    impressions += r.impressions;
    eligible += e;
    lostBudget += (r.searchBudgetLostIs ?? 0) * e;
    lostRank += (r.searchRankLostIs ?? 0) * e;
    // Top/abs-top shares are fractions of eligible TOP impressions; weighting by
    // eligible impressions is the close, conventional approximation.
    top += (r.searchTopIs ?? 0) * e;
    absTop += (r.searchAbsTopIs ?? 0) * e;
  }
  if (eligible <= 0) return null;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return {
    search: clamp(impressions / eligible),
    lostBudget: clamp(lostBudget / eligible),
    lostRank: clamp(lostRank / eligible),
    top: clamp(top / eligible),
    absTop: clamp(absTop / eligible),
  };
}

/**
 * A useful message out of a Google Ads error body. searchStream errors arrive
 * as a one-element ARRAY (`[{error}]`), unary mutate errors as `{error}`; the
 * nested GoogleAdsFailure carries the actionable enum + sentence.
 */
export function describeAdsError(json: unknown, status: number): string {
  const envelope = (Array.isArray(json) ? json[0] : json) as
    | {
        error?: {
          message?: string;
          details?: Array<{ errors?: Array<{ message?: string; errorCode?: Record<string, string> }> }>;
        };
      }
    | undefined;
  const err = envelope?.error;
  const first = err?.details?.find((d) => d.errors?.length)?.errors?.[0];
  if (first?.message) {
    const code = first.errorCode ? Object.values(first.errorCode)[0] : undefined;
    return code ? `${code}: ${first.message}` : first.message;
  }
  return err?.message || `Google Ads API ${status}`;
}

/** "YYYY-MM-DD HH:MM:SS+00:00" — the conversion_date_time format (UTC). */
export function formatConversionDateTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(
    d.getUTCMinutes(),
  )}:${p(d.getUTCSeconds())}+00:00`;
}

/** Today's calendar date (YYYY-MM-DD) in an IANA zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** YYYY-MM-DD shifted by whole days (calendar arithmetic, no timezone). */
export function shiftDay(day: string, days: number): string {
  const t = new Date(`${day}T00:00:00Z`).getTime() + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export const isYmd = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s);

/* ======================= junk search-term rules ======================= */

/**
 * Search terms that cannot become a Boss Clinician customer.
 *
 * Boss-specific rules (not ported from anywhere): the site sells
 * practice-building courses, coaching and memberships to licensed clinicians.
 * A person searching for therapy for themselves, a job, a free download, a
 * login page or a licensing exam is paying for a click that will not convert.
 * Evaluated at read time over the synced search terms, so changing a rule
 * re-flags history without a re-sync. Advisory only: flagged terms get a
 * "Block" button that creates a proposal, which still needs approval.
 */
export type JunkReason =
  | "job_seeker"
  | "free_seeker"
  | "patient_seeking_care"
  | "login_navigation"
  | "education_exam"
  | "diy_template"
  | "competitor_platform";

interface JunkRule {
  reason: JunkReason;
  label: string;
  pattern: RegExp;
  /** A term that also matches this is NOT junk for this rule. */
  unless?: RegExp;
}

export const JUNK_RULES: JunkRule[] = [
  {
    reason: "job_seeker",
    label: "Job seeker",
    pattern:
      /\b(jobs?|hiring|careers?|salary|salaries|wages?|pay ?scale|how much (do|does) .* (make|earn)|internships?|employment|vacanc(y|ies)|resume|cv)\b/i,
  },
  {
    reason: "free_seeker",
    label: "Looking for free",
    pattern: /\b(free|freebie|no cost|torrent|pdf download|download free|crack(ed)?)\b/i,
    // "Insurance-free practice" is the core buyer phrase, not a freebie hunt.
    unless: /\b(insurance|panel)[- ]free\b/i,
  },
  {
    reason: "patient_seeking_care",
    label: "Seeking therapy, not a business",
    pattern:
      /\b(therapists? near me|counsel(l)?ors? near me|psychiatrists? near me|find a therapist|therapy near me|for my (child|son|daughter|kid|wife|husband)|i need (a )?therap(y|ist)|crisis|suicid\w*|hotline|emergency)\b/i,
  },
  {
    reason: "login_navigation",
    label: "Login / navigation",
    pattern: /\b(log ?in|sign ?in|password|customer service|phone number|contact number|unsubscribe|cancel(lation)? (my )?(account|subscription))\b/i,
  },
  {
    reason: "education_exam",
    label: "Licensing exam / school",
    pattern:
      /\b(exam|practice test|ceus? free|nce|ncmhce|aswb|study guide|degree|masters? program|msw program|phd program|university|college|course credit|ceu credits? free)\b/i,
  },
  {
    reason: "diy_template",
    label: "DIY / template hunt",
    pattern: /\b(template|sample|example|wikipedia|definition|what is|meaning of)\b/i,
  },
  {
    reason: "competitor_platform",
    label: "Another platform",
    pattern: /\b(betterhelp|talkspace|headway|alma|rula|grow therapy|psychology today|simplepractice|therapynotes|cerebral)\b/i,
  },
];

export interface JunkVerdict {
  junk: boolean;
  reasons: JunkReason[];
  labels: string[];
}

export function classifySearchTerm(term: string): JunkVerdict {
  const t = (term ?? "").trim();
  const hits = t ? JUNK_RULES.filter((r) => r.pattern.test(t) && !(r.unless && r.unless.test(t) && !r.pattern.test(t.replace(r.unless, "")))) : [];
  return { junk: hits.length > 0, reasons: hits.map((h) => h.reason), labels: hits.map((h) => h.label) };
}

/* ============================== transport ============================== */

export class GoogleAdsError extends Error {
  status: number;
  detail: unknown;
  constructor(message: string, status: number, detail: unknown) {
    super(message);
    this.name = "GoogleAdsError";
    this.status = status;
    this.detail = detail;
  }
}

async function headers(): Promise<Record<string, string>> {
  const token = await getAdsAccessToken();
  const developerToken = (process.env.TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN ?? "").trim();
  const env = trafficEnv();
  const login = env.adsLoginCustomerId || env.adsCustomerId || "";
  const h: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "developer-token": developerToken,
    "Content-Type": "application/json",
  };
  if (login) h["login-customer-id"] = login;
  return h;
}

const REQUEST_TIMEOUT_MS = 60_000;

async function postJson(path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${apiBase()}/${path}`, {
    method: "POST",
    headers: await headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) throw new GoogleAdsError(describeAdsError(json, res.status), res.status, json);
  return json;
}

/** Run a GAQL query against the configured customer and return the flattened rows. */
export async function runGAQL<T = Record<string, unknown>>(query: string): Promise<T[]> {
  const cid = getCustomerId();
  const out = (await postJson(`customers/${cid}/googleAds:searchStream`, { query })) as Array<{ results?: T[] }> | null;
  const rows: T[] = [];
  for (const batch of out ?? []) {
    if (batch?.results) rows.push(...batch.results);
  }
  return rows;
}

/** GAQL with retries for the transient failures Google produces mid-deprecation (400/429/5xx). */
export async function gaqlWithRetry<T>(query: string, attempts = 3): Promise<T[]> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await runGAQL<T>(query);
    } catch (err) {
      last = err;
      const status = err instanceof GoogleAdsError ? err.status : 0;
      const retryable = status === 400 || status === 429 || status >= 500;
      if (!retryable || i === attempts - 1) break;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw last;
}

export function errorMessage(err: unknown): string {
  if (err instanceof GoogleAdsError) return `${err.message} (HTTP ${err.status})`;
  return err instanceof Error ? err.message : String(err);
}

/* ======== mutations — only via the approve route (human in the loop) ======== */

export type KeywordMatchType = "EXACT" | "PHRASE" | "BROAD";

function assertNumericId(id: string, what: string): void {
  // Ids are interpolated into resource names and GAQL, so they must be bare digits.
  if (!/^\d+$/.test(id)) throw new GoogleAdsError(`Invalid ${what}`, 400, { [what]: id });
}

/** Add a campaign-level negative keyword. */
export async function addCampaignNegativeKeyword(
  campaignId: string,
  text: string,
  matchType: KeywordMatchType,
): Promise<string> {
  assertNumericId(campaignId, "campaignId");
  const cid = getCustomerId();
  const result = (await postJson(`customers/${cid}/campaignCriteria:mutate`, {
    operations: [
      { create: { campaign: `customers/${cid}/campaigns/${campaignId}`, negative: true, keyword: { text, matchType } } },
    ],
  })) as { results?: Array<{ resourceName?: string }> };
  return result.results?.[0]?.resourceName ?? "";
}

/** Pause or enable a campaign. */
export async function setCampaignStatus(campaignId: string, status: "PAUSED" | "ENABLED"): Promise<string> {
  assertNumericId(campaignId, "campaignId");
  const cid = getCustomerId();
  const result = (await postJson(`customers/${cid}/campaigns:mutate`, {
    operations: [{ updateMask: "status", update: { resourceName: `customers/${cid}/campaigns/${campaignId}`, status } }],
  })) as { results?: Array<{ resourceName?: string }> };
  return result.results?.[0]?.resourceName ?? "";
}

/** Set a campaign's daily budget, in whole currency units. Returns the budget resource and the old amount. */
export async function setCampaignDailyBudget(
  campaignId: string,
  amount: number,
): Promise<{ resourceName: string; previousAmount: number | null }> {
  assertNumericId(campaignId, "campaignId");
  const rows = await runGAQL<{ campaignBudget?: { resourceName?: string; amountMicros?: string } }>(
    `SELECT campaign_budget.resource_name, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${campaignId}`,
  );
  const budgetRn = rows[0]?.campaignBudget?.resourceName;
  if (!budgetRn) throw new GoogleAdsError("Campaign budget not found", 404, { campaignId });
  const previousMicros = toOptNum(rows[0]?.campaignBudget?.amountMicros);
  const cid = getCustomerId();
  const result = (await postJson(`customers/${cid}/campaignBudgets:mutate`, {
    operations: [{ updateMask: "amount_micros", update: { resourceName: budgetRn, amountMicros: unitsToMicros(amount) } }],
  })) as { results?: Array<{ resourceName?: string }> };
  return {
    resourceName: result.results?.[0]?.resourceName ?? "",
    previousAmount: previousMicros == null ? null : previousMicros / 1_000_000,
  };
}

/* ===================== offline click-conversion upload ===================== */

export interface ClickConversion {
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  conversionAction: string;
  conversionDateTime: string;
  conversionValue?: number;
  currencyCode?: string;
  orderId?: string;
}

export interface UploadResult {
  uploaded: number;
  failed: number;
  errors: string[];
  /** Index-aligned with the input: true only for a populated per-row result. */
  succeeded: boolean[];
}

/**
 * Under partialFailure Google keeps index alignment and returns an EMPTY object
 * for each rejected row, so `{}` must count as a failure; a missing `results`
 * array means we learned nothing and every row is treated as failed.
 */
export function readUploadResults(count: number, response: { results?: unknown[]; partialFailureError?: { message?: string } }): UploadResult {
  const results = response.results ?? [];
  const succeeded = Array.from({ length: count }, (_, i) => {
    const r = results[i];
    return typeof r === "object" && r !== null && Object.keys(r).length > 0;
  });
  const uploaded = succeeded.filter(Boolean).length;
  const errors = response.partialFailureError?.message ? [response.partialFailureError.message] : [];
  return { uploaded, failed: count - uploaded, errors, succeeded };
}

/**
 * ConversionUploadService.UploadClickConversions (partial-failure tolerant).
 *
 * NOTE: Google has been limiting this service to accounts that already used it
 * ("CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE"; the Data Manager API is the
 * replacement for new integrations). An account-level rejection is thrown as a
 * GoogleAdsError so the caller leaves the rows pending and shows the error.
 */
export async function uploadClickConversions(conversions: ClickConversion[]): Promise<UploadResult> {
  if (conversions.length === 0) return { uploaded: 0, failed: 0, errors: [], succeeded: [] };
  const cid = getCustomerId();
  const res = (await postJson(`customers/${cid}:uploadClickConversions`, {
    partialFailure: true,
    conversions: conversions.map((c) => ({
      // Exactly one click id per row.
      ...(c.gclid ? { gclid: c.gclid } : c.gbraid ? { gbraid: c.gbraid } : c.wbraid ? { wbraid: c.wbraid } : {}),
      conversionAction: c.conversionAction,
      conversionDateTime: c.conversionDateTime,
      ...(c.conversionValue != null ? { conversionValue: c.conversionValue } : {}),
      ...(c.currencyCode ? { currencyCode: c.currencyCode } : {}),
      ...(c.orderId ? { orderId: c.orderId } : {}),
    })),
  })) as { results?: unknown[]; partialFailureError?: { message?: string } };
  return readUploadResults(conversions.length, res ?? {});
}
