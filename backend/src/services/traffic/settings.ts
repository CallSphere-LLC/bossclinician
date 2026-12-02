import { readSetting, writeSetting } from "../settings";
import { serviceAccountConfigured, adsConfigured, trafficEnv } from "./googleAuth";

/**
 * Website Traffic settings: the DB-stored switches (settings key `traffic`,
 * group `traffic`, declared in services/settings.ts) and the env-only Google
 * connection status.
 *
 * Other traffic services should read switches through `readTrafficSettings()`
 * so the field names live in one place.
 */

export interface TrafficSettings {
  /** Record new visits at all (beacon endpoint). */
  trackingEnabled: boolean;
  /** Keep `is_bot` sessions out of every figure. */
  botFiltering: boolean;
  /** Keep contacts with `is_internal = true` out of every figure. */
  excludeInternalContacts: boolean;
  /** Upload gclid conversions to Google Ads automatically. Default off. */
  adsAutoUploadConversions: boolean;
  /** Ads AI agent may run on its schedule (recommendations only). Default off. */
  aiAgentAutoRun: boolean;
  /** Retention for raw visit rows, months. Default 13. */
  retentionMonths: number;
  /** Parsed `excludedIps` (one per line; exact or prefix). */
  excludedIps: string[];
  /** Parsed `excludedPaths` (one per line; path prefix). */
  excludedPaths: string[];
  /** Always true: IPs are stored truncated (/24, /48). Not configurable. */
  ipTruncation: true;
}

export const TRAFFIC_SETTINGS_KEY = "traffic";

function lines(value: unknown): string[] {
  return String(value ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 500);
}

export async function readTrafficSettings(): Promise<TrafficSettings> {
  const raw = await readSetting(TRAFFIC_SETTINGS_KEY);
  const months = Number(raw.retentionMonths);
  return {
    trackingEnabled: raw.trackingEnabled !== false,
    botFiltering: raw.botFiltering !== false,
    excludeInternalContacts: raw.excludeInternalContacts !== false,
    adsAutoUploadConversions: raw.adsAutoUploadConversions === true,
    aiAgentAutoRun: raw.aiAgentAutoRun === true,
    retentionMonths: Number.isFinite(months) && months >= 1 ? Math.min(25, Math.round(months)) : 13,
    excludedIps: lines(raw.excludedIps),
    excludedPaths: lines(raw.excludedPaths).filter((p) => p.startsWith("/")),
    ipTruncation: true,
  };
}

/** True when `ip` matches an excluded entry (exact or prefix). */
export function isExcludedIp(ip: string | null | undefined, settings: Pick<TrafficSettings, "excludedIps">): boolean {
  if (!ip) return false;
  return settings.excludedIps.some((entry) => ip === entry || ip.startsWith(entry));
}

/** True when `path` is an excluded page or beneath one. */
export function isExcludedPath(path: string | null | undefined, settings: Pick<TrafficSettings, "excludedPaths">): boolean {
  if (!path) return false;
  return settings.excludedPaths.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`));
}

/** Fields the PUT accepts (anything else is refused by the settings registry). */
export const EDITABLE_TRAFFIC_FIELDS = [
  "trackingEnabled",
  "botFiltering",
  "excludeInternalContacts",
  "adsAutoUploadConversions",
  "aiAgentAutoRun",
  "retentionMonths",
  "excludedIps",
  "excludedPaths",
] as const;

export async function writeTrafficSettings(patch: Record<string, unknown>): Promise<TrafficSettings> {
  await writeSetting(TRAFFIC_SETTINGS_KEY, patch);
  return readTrafficSettings();
}

/* ------------------------------------------------------------ connections */

function envSet(name: string): boolean {
  const v = process.env[name];
  return typeof v === "string" && v.trim() !== "";
}

export const SA_ENV = "TRAFFIC_GA_SERVICE_ACCOUNT_JSON";
export const GA4_ENV = ["TRAFFIC_GA_SERVICE_ACCOUNT_JSON", "TRAFFIC_GA4_PROPERTY_ID"] as const;
export const GSC_ENV = ["TRAFFIC_GA_SERVICE_ACCOUNT_JSON", "TRAFFIC_GSC_SITE_URL"] as const;
export const ADS_ENV = [
  "TRAFFIC_GOOGLE_ADS_CLIENT_ID",
  "TRAFFIC_GOOGLE_ADS_CLIENT_SECRET",
  "TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN",
  "TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN",
  "TRAFFIC_GOOGLE_ADS_CUSTOMER_ID",
] as const;
export const OPTIONAL_ENV = [
  "TRAFFIC_GOOGLE_ADS_LOGIN_CUSTOMER_ID",
  "TRAFFIC_GOOGLE_ADS_API_VERSION",
  "TRAFFIC_GOOGLE_SITE_VERIFICATION",
] as const;

export interface ConnectionStatus {
  connected: boolean;
  /** Env var names that are not set (names only, never values). */
  missing: string[];
  /** Set but unusable, e.g. service-account JSON that does not parse. */
  problem: string | null;
}

export interface TrafficConnections {
  ga4: ConnectionStatus;
  gsc: ConnectionStatus;
  ads: ConnectionStatus;
  serviceAccountEmail: string | null;
  siteVerification: boolean;
}

function status(names: readonly string[], extraOk: boolean, problem: string | null): ConnectionStatus {
  const missing = names.filter((n) => !envSet(n));
  return { connected: missing.length === 0 && extraOk && problem === null, missing, problem };
}

/**
 * Which Google services are configured. Booleans and env NAMES only — never
 * env values (no account ids either). The one value returned is the service
 * account's email, which the owner must grant access to in GA4/Search Console.
 * Server code that needs the ids reads `trafficEnv()` directly.
 */
export function trafficConnections(): TrafficConnections {
  const env = trafficEnv();
  const saSet = envSet(SA_ENV);
  const saOk = serviceAccountConfigured();
  const saProblem = saSet && !saOk ? `${SA_ENV} is set but is not a valid service-account key` : null;
  return {
    ga4: status(GA4_ENV, saOk && env.ga4PropertyId !== null, saProblem),
    gsc: status(GSC_ENV, saOk && env.gscSiteUrl !== null, saProblem),
    ads: status(ADS_ENV, adsConfigured(), null),
    serviceAccountEmail: env.serviceAccountEmail,
    siteVerification: envSet("TRAFFIC_GOOGLE_SITE_VERIFICATION"),
  };
}

/** Every TRAFFIC_* env var the section reads → whether it is set. */
export function trafficEnvPresence(): Record<string, boolean> {
  const names = [...new Set<string>([SA_ENV, ...GA4_ENV, ...GSC_ENV, ...ADS_ENV, ...OPTIONAL_ENV])];
  return Object.fromEntries(names.map((n) => [n, envSet(n)]));
}
