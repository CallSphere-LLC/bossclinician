import { env } from "../../config/env";
import { getServiceAccountToken, serviceAccountConfigured, trafficEnv } from "./googleAuth";

/**
 * Google Search Console REST client (no googleapis dependency).
 *
 * The property comes from `TRAFFIC_GSC_SITE_URL` only (pinned in the k8s
 * Secret), never from the UI. Auth is the shared traffic service account; it
 * must be added as a user on the property in Search Console (Full user to
 * resubmit sitemaps, Restricted is enough for reading).
 */

const API = "https://searchconsole.googleapis.com";
export const GSC_READ_SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly"];
/** Sitemap submission is a write. */
export const GSC_WRITE_SCOPES = ["https://www.googleapis.com/auth/webmasters"];

const REQUEST_TIMEOUT_MS = 30_000;

export class GscApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string | null,
  ) {
    super(message);
    this.name = "GscApiError";
  }
}

export interface GscConnection {
  configured: boolean;
  siteUrl: string | null;
  serviceAccountEmail: string | null;
  /** Env var names that are missing (never their values). */
  missing: string[];
}

export function gscConnection(): GscConnection {
  const t = trafficEnv();
  const missing: string[] = [];
  if (!serviceAccountConfigured()) missing.push("TRAFFIC_GA_SERVICE_ACCOUNT_JSON");
  if (!t.gscSiteUrl) missing.push("TRAFFIC_GSC_SITE_URL");
  return {
    configured: missing.length === 0,
    siteUrl: t.gscSiteUrl,
    serviceAccountEmail: t.serviceAccountEmail,
    missing,
  };
}

/** The configured property, or a thrown error naming what is missing. */
export function requireGscSite(): string {
  const c = gscConnection();
  if (!c.configured || !c.siteUrl) {
    throw new Error(`Search Console not configured (missing ${c.missing.join(", ")})`);
  }
  return c.siteUrl;
}

/** `sc-domain:` and URL-prefix properties both go into the path encoded. */
export function sitePath(siteUrl: string): string {
  return `/webmasters/v3/sites/${encodeURIComponent(siteUrl)}`;
}

/**
 * Detects the daily-quota rejection (HTTP 429 / RESOURCE_EXHAUSTED / "Quota
 * exceeded"). Once one URL Inspection call fails this way every further call
 * today will too, so callers stop and store nothing.
 */
export function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { message?: unknown; status?: unknown; reason?: unknown };
  if (e.status === 429) return true;
  const msg = typeof e.message === "string" ? e.message : String(err);
  return /quota exceeded/i.test(msg) || /RESOURCE_EXHAUSTED/i.test(msg) || e.reason === "RESOURCE_EXHAUSTED";
}

async function gscFetch<T>(
  path: string,
  init: { method?: string; body?: unknown; scopes?: string[] } = {},
): Promise<T> {
  const token = await getServiceAccountToken(init.scopes ?? GSC_READ_SCOPES);
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const err = (json as { error?: { message?: string; status?: string } } | null)?.error;
    throw new GscApiError(
      `Search Console ${res.status}: ${(err?.message ?? text ?? "").slice(0, 300) || "request failed"}`,
      res.status,
      err?.status ?? null,
    );
  }
  return json as T;
}

/* ------------------------------------------------------------ site access */

export interface SiteAccess {
  ok: boolean;
  permissionLevel: string | null;
  error: string | null;
  /** 403/404: the property exists in env but the service account is not a user on it. */
  needsGrant: boolean;
}

let accessCache: { at: number; site: string; value: SiteAccess } | null = null;
const ACCESS_TTL_MS = 5 * 60_000;

/** Live check that the service account can read the property. Cached 5 minutes. */
export async function checkSiteAccess(force = false): Promise<SiteAccess> {
  const site = requireGscSite();
  if (!force && accessCache && accessCache.site === site && Date.now() - accessCache.at < ACCESS_TTL_MS) {
    return accessCache.value;
  }
  let value: SiteAccess;
  try {
    const r = await gscFetch<{ permissionLevel?: string }>(sitePath(site));
    const level = r?.permissionLevel ?? null;
    value = {
      ok: level !== null && level !== "siteUnverifiedUser",
      permissionLevel: level,
      error: level === "siteUnverifiedUser" ? "The service account is not a verified user of this property." : null,
      needsGrant: level === "siteUnverifiedUser",
    };
  } catch (err) {
    const status = err instanceof GscApiError ? err.status : 0;
    value = {
      ok: false,
      permissionLevel: null,
      error: err instanceof Error ? err.message : String(err),
      needsGrant: status === 403 || status === 404,
    };
  }
  accessCache = { at: Date.now(), site, value };
  return value;
}

/* ------------------------------------------------------ search analytics */

export type GscDimension = "date" | "query" | "page" | "country" | "device";

export interface SaRow {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
}

export interface SaRequest {
  startDate: string;
  endDate: string;
  dimensions: GscDimension[];
  rowLimit?: number;
  startRow?: number;
  dataState?: "all" | "final";
  dimensionFilterGroups?: unknown[];
}

export async function searchAnalyticsQuery(siteUrl: string, req: SaRequest): Promise<SaRow[]> {
  const r = await gscFetch<{ rows?: SaRow[] }>(`${sitePath(siteUrl)}/searchAnalytics/query`, {
    method: "POST",
    body: {
      startDate: req.startDate,
      endDate: req.endDate,
      dimensions: req.dimensions,
      type: "web",
      rowLimit: req.rowLimit ?? 5000,
      startRow: req.startRow ?? 0,
      dataState: req.dataState ?? "all",
      ...(req.dimensionFilterGroups ? { dimensionFilterGroups: req.dimensionFilterGroups } : {}),
    },
  });
  return r?.rows ?? [];
}

/* --------------------------------------------------------------- sitemaps */

export interface GscSitemap {
  path: string;
  type?: string;
  isPending?: boolean;
  isSitemapsIndex?: boolean;
  lastSubmitted?: string;
  lastDownloaded?: string;
  warnings?: string;
  errors?: string;
  contents?: { type?: string; submitted?: string; indexed?: string }[];
}

export async function listSitemaps(siteUrl: string): Promise<GscSitemap[]> {
  const r = await gscFetch<{ sitemap?: GscSitemap[] }>(`${sitePath(siteUrl)}/sitemaps`);
  return r?.sitemap ?? [];
}

export async function submitSitemap(siteUrl: string, feedpath: string): Promise<void> {
  await gscFetch<unknown>(`${sitePath(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`, {
    method: "PUT",
    scopes: GSC_WRITE_SCOPES,
  });
}

/** The public site's own sitemap — the default (and only allowed host) for resubmits. */
export function defaultSitemapUrl(): string {
  return `${env.publicSiteUrl}/sitemap.xml`;
}

/** Only sitemaps on the public site's host may be submitted from the admin. */
export function isAllowedSitemapUrl(candidate: string): boolean {
  try {
    const u = new URL(candidate);
    const site = new URL(env.publicSiteUrl);
    const bare = (h: string) => h.replace(/^www\./, "").toLowerCase();
    return (u.protocol === "https:" || u.protocol === "http:") && bare(u.hostname) === bare(site.hostname);
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------- URL inspection */

export interface InspectionResult {
  verdict: string;
  coverageState: string;
  indexingState: string;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  referringUrls: string[];
}

/** Pure: pulls the index-status fields out of an inspect response. */
export function parseInspection(raw: unknown): InspectionResult {
  const r =
    (raw as { inspectionResult?: { indexStatusResult?: Record<string, unknown> } } | null)?.inspectionResult
      ?.indexStatusResult ?? {};
  const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
  return {
    verdict: str(r.verdict) ?? "UNKNOWN",
    coverageState: str(r.coverageState) ?? "UNKNOWN",
    indexingState: str(r.indexingState) ?? "UNKNOWN",
    robotsTxtState: str(r.robotsTxtState),
    pageFetchState: str(r.pageFetchState),
    lastCrawlTime: str(r.lastCrawlTime),
    googleCanonical: str(r.googleCanonical),
    userCanonical: str(r.userCanonical),
    referringUrls: Array.isArray(r.referringUrls)
      ? (r.referringUrls as unknown[]).filter((u): u is string => typeof u === "string").slice(0, 50)
      : [],
  };
}

export async function inspectUrl(siteUrl: string, inspectionUrl: string): Promise<InspectionResult> {
  const raw = await gscFetch<unknown>(`/v1/urlInspection/index:inspect`, {
    method: "POST",
    body: { inspectionUrl, siteUrl },
  });
  return parseInspection(raw);
}

/* ---------------------------------------------------- site verification */

/**
 * The `<meta name="google-site-verification">` tag for the SSR head, or "" when
 * `TRAFFIC_GOOGLE_SITE_VERIFICATION` is unset or not a plausible token. Not
 * marked `data-bc-seo`, so the browser's head manager leaves it alone.
 */
export function siteVerificationMetaTag(): string {
  const raw = (process.env.TRAFFIC_GOOGLE_SITE_VERIFICATION ?? "").trim();
  // Accept either the bare token or the whole tag pasted from Search Console.
  const fromTag = /content\s*=\s*["']([^"']+)["']/i.exec(raw)?.[1];
  const token = (fromTag ?? raw).trim();
  if (!token || !/^[A-Za-z0-9_-]{10,200}$/.test(token)) return "";
  return `<meta name="google-site-verification" content="${token}" />\n    `;
}
