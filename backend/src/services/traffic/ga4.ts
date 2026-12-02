import { getServiceAccountToken, serviceAccountConfigured, trafficEnv } from "./googleAuth";

/**
 * GA4 Data API (v1beta) over plain REST — `googleapis` is not a dependency.
 *
 * Ported from CallSphere's lib/google-analytics.ts (gRPC client), with the
 * differences REST brings: the `date` dimension arrives as `YYYYMMDD`, and
 * failures are HTTP JSON (`error.status` / `error.message`) rather than gRPC
 * codes. Credentials and the property id come from env only (googleAuth.ts).
 */

export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const API_BASE = "https://analyticsdata.googleapis.com/v1beta";

/* ------------------------------------------------------------------ types */

export interface GaDateRange {
  startDate: string;
  endDate: string;
}

export interface GaFilterExpression {
  andGroup?: { expressions: GaFilterExpression[] };
  orGroup?: { expressions: GaFilterExpression[] };
  notExpression?: GaFilterExpression;
  filter?: {
    fieldName: string;
    stringFilter?: { matchType: string; value: string; caseSensitive?: boolean };
    inListFilter?: { values: string[]; caseSensitive?: boolean };
    numericFilter?: { operation: string; value: { int64Value?: string; doubleValue?: number } };
  };
}

export interface RunReportRequest {
  dateRanges?: GaDateRange[];
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  dimensionFilter?: GaFilterExpression;
  metricFilter?: GaFilterExpression;
  orderBys?: Array<{ metric?: { metricName: string }; dimension?: { dimensionName: string }; desc?: boolean }>;
  limit?: number;
  offset?: number;
  keepEmptyRows?: boolean;
}

export interface GaRow {
  dimensionValues?: Array<{ value?: string | null }>;
  metricValues?: Array<{ value?: string | null }>;
}

export interface RunReportResponse {
  rows?: GaRow[];
  rowCount?: number;
  dimensionHeaders?: Array<{ name: string }>;
  metricHeaders?: Array<{ name: string; type?: string }>;
}

/** Thrown for any Data API failure; `hint` says what to fix when we can tell. */
export class Ga4Error extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly googleStatus: string | null,
    readonly hint?: string,
  ) {
    super(message);
    this.name = "Ga4Error";
  }
}

/* ------------------------------------------------------------- config */

export interface Ga4Status {
  connected: boolean;
  propertyId: string | null;
  serviceAccountEmail: string | null;
  /** Env var names still missing — empty when connected. */
  missing: string[];
}

export function ga4Status(): Ga4Status {
  const env = trafficEnv();
  const missing: string[] = [];
  if (!serviceAccountConfigured()) missing.push("TRAFFIC_GA_SERVICE_ACCOUNT_JSON");
  if (!env.ga4PropertyId) missing.push("TRAFFIC_GA4_PROPERTY_ID");
  return {
    connected: missing.length === 0,
    propertyId: env.ga4PropertyId,
    serviceAccountEmail: env.serviceAccountEmail,
    missing,
  };
}

export function requirePropertyId(): string {
  const id = trafficEnv().ga4PropertyId;
  if (!id) throw new Ga4Error("GA4 is not configured (TRAFFIC_GA4_PROPERTY_ID is not set).", 503, null);
  return id;
}

/* ------------------------------------------------------- pure helpers */

export function toNum(v: string | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function dim(row: GaRow, i: number): string {
  return row?.dimensionValues?.[i]?.value ?? "";
}

export function met(row: GaRow, i: number): number {
  return toNum(row?.metricValues?.[i]?.value);
}

/** GA4 `20261201` → `2026-12-01`; anything else is returned unchanged. */
export function isoDate(gaDate: string): string {
  return /^\d{8}$/.test(gaDate) ? `${gaDate.slice(0, 4)}-${gaDate.slice(4, 6)}-${gaDate.slice(6, 8)}` : gaDate;
}

const ABSOLUTE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RELATIVE_DATE_RE = /^\d{1,3}daysAgo$|^today$|^yesterday$/;

export function isValidGaDate(d: string): boolean {
  return ABSOLUTE_DATE_RE.test(d) || RELATIVE_DATE_RE.test(d);
}

/** Days in a range → the current and the immediately preceding GA4 ranges (today inclusive). */
export function rangesForDays(days: number): { current: GaDateRange; previous: GaDateRange } {
  const d = Math.max(1, Math.floor(days));
  return {
    current: { startDate: d === 1 ? "today" : `${d - 1}daysAgo`, endDate: "today" },
    previous: { startDate: `${2 * d - 1}daysAgo`, endDate: `${d}daysAgo` },
  };
}

/** Fractional change, or null when the previous value is zero (no meaningful %). */
export function deltaOf(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return (current - previous) / previous;
}

/**
 * Optional "people only" exclusions (automation / bot sources), as
 * `NOT (field == value)` filters. Empty by default; configured per deploy via
 * env `TRAFFIC_GA4_EXCLUDE` as `field=value` pairs separated by `;`, e.g.
 * `country=Exampleland;sessionSource=bot.example`. Nothing site-specific lives
 * in code.
 */
export interface TrafficExclusion {
  fieldName: string;
  value: string;
}

const EXCLUDABLE_FIELDS = new Set(["country", "sessionSource", "city", "region", "browser", "operatingSystem"]);

export function parseExclusions(raw: string | null | undefined): TrafficExclusion[] {
  if (!raw) return [];
  const out: TrafficExclusion[] = [];
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const fieldName = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!EXCLUDABLE_FIELDS.has(fieldName) || !value || value.length > 200) continue;
    out.push({ fieldName, value });
  }
  return out.slice(0, 10);
}

export function configuredExclusions(): TrafficExclusion[] {
  return parseExclusions(process.env.TRAFFIC_GA4_EXCLUDE);
}

export function buildExclusionFilter(
  exclusions: readonly TrafficExclusion[],
  existing?: GaFilterExpression,
): GaFilterExpression | undefined {
  const expressions: GaFilterExpression[] = exclusions.map((e) => ({
    notExpression: {
      filter: { fieldName: e.fieldName, stringFilter: { matchType: "EXACT", value: e.value, caseSensitive: false } },
    },
  }));
  if (existing) expressions.push(existing);
  if (expressions.length === 0) return undefined;
  if (expressions.length === 1) return expressions[0];
  return { andGroup: { expressions } };
}

/** Plain-language hint for the common setup failures. */
export function hintFor(message: string, status?: string | null): string | undefined {
  const m = `${status ?? ""} ${message}`;
  if (/SERVICE_DISABLED|has not been used|is disabled/i.test(m)) {
    return "Enable the Google Analytics Data API in the Google Cloud project that owns the service account, then wait 1–2 minutes.";
  }
  if (/PERMISSION_DENIED|sufficient permissions/i.test(m)) {
    return "Add the service account email as a Viewer in GA4 → Admin → Property access management.";
  }
  if (/NOT_FOUND|not found/i.test(m)) {
    return "Check TRAFFIC_GA4_PROPERTY_ID — it must be the numeric GA4 property id (GA4 → Admin → Property details).";
  }
  if (/RESOURCE_EXHAUSTED|quota/i.test(m)) {
    return "The GA4 Data API quota for this property is used up for now. Try again in an hour.";
  }
  if (/token exchange failed|invalid_grant/i.test(m)) {
    return "The service-account key was refused by Google. Re-create the key and update TRAFFIC_GA_SERVICE_ACCOUNT_JSON.";
  }
  return undefined;
}

/* ---------------------------------------------------------- transport */

const RETRYABLE_HTTP = new Set([429, 500, 502, 503, 504]);

async function callOnce(path: string, body: unknown): Promise<unknown> {
  const token = await getServiceAccountToken([GA4_SCOPE]);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    throw new Ga4Error(
      `Could not reach the GA4 Data API (${err instanceof Error ? err.message : String(err)}).`,
      502,
      "UNAVAILABLE",
    );
  }
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* non-JSON */
  }
  if (!res.ok) {
    const e = (json.error ?? {}) as { message?: string; status?: string };
    const msg = e.message?.trim() || `GA4 Data API returned HTTP ${res.status}`;
    throw new Ga4Error(msg, res.status, e.status ?? null, hintFor(msg, e.status));
  }
  return json;
}

async function callWithRetry(path: string, body: unknown, attempts = 3): Promise<unknown> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await callOnce(path, body);
    } catch (err) {
      last = err;
      const retryable = err instanceof Ga4Error && (RETRYABLE_HTTP.has(err.status) || err.googleStatus === "UNAVAILABLE");
      if (!retryable || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i + Math.random() * 250));
    }
  }
  throw last;
}

export async function runReport(req: RunReportRequest, propertyId = requirePropertyId()): Promise<RunReportResponse> {
  return (await callWithRetry(`properties/${propertyId}:runReport`, req)) as RunReportResponse;
}

/**
 * Every row of a report, following `rowCount` with `offset` (the Data API caps
 * a page at 250k rows; we page at `pageSize`). Bounded by `maxPages` so a
 * pathological property cannot run away with quota.
 */
export async function runReportAll(
  req: RunReportRequest,
  { pageSize = 10_000, maxPages = 20, propertyId = requirePropertyId() } = {},
): Promise<GaRow[]> {
  const rows: GaRow[] = [];
  for (let page = 0; page < maxPages; page++) {
    const resp = await runReport({ ...req, limit: pageSize, offset: page * pageSize }, propertyId);
    const got = resp.rows ?? [];
    rows.push(...got);
    const total = toNum(resp.rowCount);
    if (got.length < pageSize || rows.length >= total) return rows;
  }
  console.warn(`[ga4] report truncated at ${rows.length} rows (maxPages=${maxPages})`);
  return rows;
}

export interface RealtimeRequest {
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  limit?: number;
  orderBys?: RunReportRequest["orderBys"];
}

export async function runRealtimeReport(req: RealtimeRequest, propertyId = requirePropertyId()): Promise<RunReportResponse> {
  return (await callWithRetry(`properties/${propertyId}:runRealtimeReport`, req)) as RunReportResponse;
}

/** Message safe to show an admin (never contains a token). */
export function gaErrorMessage(err: unknown): { error: string; hint?: string } {
  if (err instanceof Ga4Error) return { error: err.message, hint: err.hint };
  const msg = err instanceof Error ? err.message : String(err);
  return { error: msg || "GA4 request failed.", hint: hintFor(msg) };
}
