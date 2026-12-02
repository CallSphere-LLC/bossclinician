import { pool } from "../../db/pool";
import type { TrafficConnections } from "./settings";

/**
 * Truthful connection status for the three Google sources.
 *
 * "Configured" (the server settings exist) is not the same as "connected":
 * Google can still refuse every call. So the state shown to the owner comes
 * from configuration AND the latest import attempt — the newest finished sync
 * run, or a newer failed import job (a job can fail before it records a run):
 *
 *   not_connected  server settings missing
 *   waiting        configured, no import has finished yet
 *   needs_access   the latest import was refused (permission / not verified)
 *   failing        the latest import failed for another reason
 *   connected      the latest import succeeded (or partly succeeded)
 *
 * Raw Google errors are kept for a collapsed "Technical details" only; the
 * owner sees a short plain-English message and what to do next.
 */

export type Service = "ga4" | "gsc" | "ads";
export type ConnectionState = "not_connected" | "waiting" | "connected" | "needs_access" | "failing";

export interface SyncHealth {
  state: ConnectionState;
  label: string;
  message: string;
  action: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  technical: string | null;
  missing: string[];
}

const SERVICE_NAME: Record<Service, string> = {
  ga4: "Google Analytics",
  gsc: "Search Console",
  ads: "Google Ads",
};

const RUN_TABLE: Record<Service, string> = {
  ga4: "ga_sync_runs",
  gsc: "gsc_sync_runs",
  ads: "google_ads_sync_runs",
};

/** The import job kind per service (the one that writes the run table). */
export const IMPORT_JOB_KIND: Record<Service, string> = {
  ga4: "traffic.ga4Sync",
  gsc: "seo.gscSync",
  ads: "googleAds.sync",
};

/** Which Google service a traffic job depends on; null when none. */
export function jobService(kind: string): Service | null {
  if (kind.startsWith("googleAds.")) return "ads";
  if (kind === "traffic.ga4Sync" || kind.startsWith("ga4.")) return "ga4";
  if (kind === "seo.gscSync" || kind === "seo.coverageCrawl" || kind.startsWith("gsc.")) return "gsc";
  return null;
}

export type GoogleErrorKind = "access" | "auth" | "quota" | "timeout" | "other";

const ACCESS_RE =
  /\b403\b|PERMISSION_DENIED|sufficient permission|not a verified|not verified|not have permission|access denied|forbidden|USER_PERMISSION|CUSTOMER_NOT_ENABLED|NOT_ADS_USER|\b404\b.*(site|property|sc-domain|customer)|(site|property|customer).*\b404\b/i;
const AUTH_RE = /invalid_grant|\b401\b|UNAUTHENTICATED|invalid_client|unauthorized_client|token.*(expired|revoked)/i;
const QUOTA_RE = /\b429\b|RESOURCE_EXHAUSTED|quota|rate limit/i;
const TIMEOUT_RE = /timed? ?out|timeout|ETIMEDOUT|ECONNRESET|socket hang up/i;

export function classifyGoogleError(raw: string | null | undefined): GoogleErrorKind | null {
  if (!raw) return null;
  if (ACCESS_RE.test(raw)) return "access";
  if (AUTH_RE.test(raw)) return "auth";
  if (QUOTA_RE.test(raw)) return "quota";
  if (TIMEOUT_RE.test(raw)) return "timeout";
  return "other";
}

/** Short owner-facing sentence for a raw Google / job error. */
export function friendlyGoogleError(raw: string | null | undefined): string | null {
  switch (classifyGoogleError(raw)) {
    case null:
      return null;
    case "access":
      return "Google hasn't granted access yet.";
    case "auth":
      return "Google didn't accept the saved sign-in. It needs to be reconnected.";
    case "quota":
      return "Google's usage limit was reached. It will try again later.";
    case "timeout":
      return "Google took too long to answer. It will try again later.";
    default:
      return "The last run didn't finish. Your developer can see why under Technical details.";
  }
}

function accessAction(service: Service, email: string | null): string {
  const who = email ?? "the Boss Clinician service account";
  if (service === "gsc") return `Add ${who} as a Full user in Search Console (Settings → Users and permissions).`;
  if (service === "ga4") return `Add ${who} as a Viewer in Google Analytics (Admin → Property access management).`;
  return "Ask your developer to reconnect Google Ads with a Google account that can see the ad account.";
}

export interface LatestAttempt {
  /** 'success' | 'partial' | 'failed' (sync run) or 'failed' / 'dead' (job). */
  status: string;
  at: Date | null;
  error: string | null;
}

/** Pure: turn configuration + the latest attempt into the status shown to the owner. */
export function deriveHealth(
  service: Service,
  configured: boolean,
  missing: string[],
  problem: string | null,
  latest: LatestAttempt | null,
  lastSuccessAt: Date | null,
  serviceAccountEmail: string | null,
): SyncHealth {
  const name = SERVICE_NAME[service];
  const base = {
    lastRunAt: latest?.at ? latest.at.toISOString() : null,
    lastSuccessAt: lastSuccessAt ? lastSuccessAt.toISOString() : null,
    missing,
  };
  if (!configured) {
    return {
      ...base,
      state: "not_connected",
      label: "Not connected",
      message:
        service === "ads"
          ? "There is no Google Ads account linked to Boss Clinician yet. When you start running ads, ask your developer to connect it."
          : `${name} isn't linked to Boss Clinician yet. Ask your developer to connect it.`,
      action: null,
      technical: problem,
    };
  }
  if (!latest) {
    return {
      ...base,
      state: "waiting",
      label: "Waiting for first import",
      message: `${name} is set up. Figures appear after the first daily import runs.`,
      action: null,
      technical: null,
    };
  }
  const failed = latest.status === "failed" || latest.status === "dead";
  const kind = classifyGoogleError(latest.error);
  if (kind === "access" && (failed || latest.status === "partial")) {
    return {
      ...base,
      state: "needs_access",
      label: "Needs access",
      message: `Google hasn't granted Boss Clinician access to ${name} yet, so nothing can be imported.`,
      action: accessAction(service, serviceAccountEmail),
      technical: latest.error,
    };
  }
  if (failed) {
    return {
      ...base,
      state: "failing",
      label: "Import failing",
      message: `The last ${name} import didn't work. ${friendlyGoogleError(latest.error) ?? ""}`.trim(),
      action: kind === "auth" ? `Ask your developer to reconnect ${name}.` : null,
      technical: latest.error,
    };
  }
  return {
    ...base,
    state: "connected",
    label: "Connected",
    message:
      latest.status === "partial"
        ? `${name} is connected. Some parts of the last import didn't finish; they are retried on the next run.`
        : `${name} is connected and importing daily.`,
    action: null,
    technical: latest.status === "partial" ? latest.error : null,
  };
}

async function safeRows<T extends Record<string, unknown>>(sql: string, params: unknown[]): Promise<T[]> {
  try {
    return (await pool.query<T>(sql, params)).rows;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "42P01" || code === "42703") return [];
    throw err;
  }
}

async function latestFor(service: Service): Promise<{ latest: LatestAttempt | null; lastSuccessAt: Date | null }> {
  const table = RUN_TABLE[service];
  const [runs, success, jobs] = await Promise.all([
    safeRows<{ status: string; at: Date | null; error_message: string | null }>(
      `SELECT status, COALESCE(completed_at, started_at) AS at, error_message
         FROM ${table} WHERE status <> 'running' ORDER BY started_at DESC LIMIT 1`,
      [],
    ),
    safeRows<{ at: Date | null }>(
      `SELECT max(COALESCE(completed_at, started_at)) AS at FROM ${table} WHERE status IN ('success', 'partial')`,
      [],
    ),
    safeRows<{ status: string; at: Date | null; last_error: string | null }>(
      `SELECT status, finished_at AS at, NULLIF(last_error, '') AS last_error
         FROM jobs WHERE kind = $1 AND status IN ('succeeded', 'failed', 'dead') AND finished_at IS NOT NULL
        ORDER BY finished_at DESC LIMIT 1`,
      [IMPORT_JOB_KIND[service]],
    ),
  ]);
  const run = runs[0];
  const job = jobs[0];
  let latest: LatestAttempt | null = run ? { status: run.status, at: run.at, error: run.error_message } : null;
  // A failed job newer than the last run (e.g. refused before a run row was written).
  if (job && job.status !== "succeeded" && job.at && (!latest?.at || job.at.getTime() > latest.at.getTime() + 60_000)) {
    latest = { status: job.status, at: job.at, error: job.last_error };
  }
  return { latest, lastSuccessAt: success[0]?.at ?? null };
}

/** Health for all three services, from configuration + the latest import attempt. */
export async function trafficHealth(connections: TrafficConnections): Promise<Record<Service, SyncHealth>> {
  const services: Service[] = ["ga4", "gsc", "ads"];
  const out = {} as Record<Service, SyncHealth>;
  await Promise.all(
    services.map(async (service) => {
      const c = connections[service];
      const { latest, lastSuccessAt } = c.connected ? await latestFor(service) : { latest: null, lastSuccessAt: null };
      out[service] = deriveHealth(
        service,
        c.connected,
        c.missing,
        c.problem,
        latest,
        lastSuccessAt,
        service === "ads" ? null : connections.serviceAccountEmail,
      );
    }),
  );
  return out;
}
