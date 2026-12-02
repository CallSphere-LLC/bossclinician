import { pool } from "../db/pool";
import { readTrafficSettings } from "../services/traffic/settings";

/**
 * First-party tracking housekeeping. Both kinds are seeded in job_schedules by
 * migration 244 and are idempotent, so running them twice is harmless.
 *
 * Wiring (jobs/handlers.ts):
 *   registerHandler("traffic.closeSessions", (payload) => trafficCloseSessions(payload));
 *   registerHandler("traffic.retention", (payload) => trafficRetention(payload));
 */

export const TRAFFIC_CLOSE_SESSIONS_KIND = "traffic.closeSessions";
export const TRAFFIC_RETENTION_KIND = "traffic.retention";

/** Matches the browser's 30-minute idle session (frontend/src/lib/trafficTracker.ts). */
const IDLE_MINUTES = 30;
/** Org lookups are re-done after this; older rows are dropped rather than kept forever. */
const ORG_CACHE_DAYS = 60;

/**
 * Every 15 minutes: stamp `ended_at` on sessions idle for 30 minutes and settle
 * their duration. payload: {} (ignored).
 */
export async function trafficCloseSessions(_payload: unknown): Promise<void> {
  await pool.query(
    `UPDATE traffic_sessions
        SET ended_at = last_seen_at,
            duration_seconds = GREATEST(duration_seconds, EXTRACT(EPOCH FROM last_seen_at - started_at)::int)
      WHERE ended_at IS NULL
        AND last_seen_at < now() - ($1::int * interval '1 minute')`,
    [IDLE_MINUTES],
  );
}

/**
 * Daily: delete raw visit rows older than the retention window (Traffic
 * Settings `retentionMonths`, default 13), visitors with no remaining sessions
 * and no conversion, and stale org-cache rows. Conversions are business
 * records and are kept; their visitor/session links fall to NULL.
 * payload: { months?: number } overrides the setting (1-25).
 */
export async function trafficRetention(payload: unknown): Promise<void> {
  let months = 13;
  try {
    months = (await readTrafficSettings()).retentionMonths;
  } catch {
    months = 13;
  }
  const override = Number((payload as { months?: unknown } | null)?.months);
  if (Number.isFinite(override) && override >= 1 && override <= 25) months = Math.round(override);

  const cutoff = `now() - ($1::int * interval '1 month')`;
  await pool.query(`DELETE FROM traffic_pageviews WHERE occurred_at < ${cutoff}`, [months]);
  await pool.query(`DELETE FROM traffic_events WHERE occurred_at < ${cutoff}`, [months]);
  await pool.query(`DELETE FROM traffic_sessions WHERE started_at < ${cutoff}`, [months]);
  await pool.query(
    `DELETE FROM traffic_visitors v
      WHERE v.last_seen_at < ${cutoff}
        AND NOT EXISTS (SELECT 1 FROM traffic_sessions s WHERE s.visitor_id = v.id)
        AND NOT EXISTS (SELECT 1 FROM traffic_conversions c WHERE c.visitor_id = v.id)`,
    [months],
  );
  await pool.query(`DELETE FROM traffic_org_cache WHERE resolved_at < now() - ($1::int * interval '1 day')`, [ORG_CACHE_DAYS]);
}
