import { ga4Status } from "../services/traffic/ga4";
import { hasSyncedData, runGaSync, SyncAlreadyRunningError } from "../services/traffic/ga4Sync";
import { pool } from "../db/pool";

/**
 * Google Analytics 4 jobs (Website Traffic).
 *
 * Kind `traffic.ga4Sync` — seeded daily at 04:30 site time by migration 246.
 *   payload: `{ days?: number }` (optional, 1–400) to force a window.
 *   - Not connected (env missing): returns quietly, so the schedule can exist
 *     before the Secret does without failing every day.
 *   - First run for the property (no daily rows yet): backfills 90 days.
 *   - Otherwise re-syncs the trailing 4 days, because GA4 keeps revising the
 *     last ~48 hours after the fact.
 *   - Also takes a realtime snapshot and prunes sync-run history older than
 *     180 days.
 *
 * The parent wires it in jobs/handlers.ts:
 *   registerHandler("traffic.ga4Sync", (payload) => ga4SyncJob(payload));
 */

export const GA4_SYNC_KIND = "traffic.ga4Sync";
const BACKFILL_DAYS = 90;
const TRAILING_DAYS = 4;

export async function ga4SyncJob(payload: Record<string, unknown> = {}): Promise<void> {
  const status = ga4Status();
  if (!status.connected || !status.propertyId) {
    console.info(`[ga4-sync] skipped: not connected (missing ${status.missing.join(", ")})`);
    return;
  }
  const forced = Math.floor(Number(payload.days));
  const days =
    Number.isFinite(forced) && forced >= 1
      ? Math.min(forced, 400)
      : (await hasSyncedData(status.propertyId))
        ? TRAILING_DAYS
        : BACKFILL_DAYS;

  try {
    const result = await runGaSync({ startDate: `${days - 1}daysAgo`, endDate: "today", triggeredBy: "cron" });
    console.info(
      `[ga4-sync] run=${result.runId} status=${result.status} rows=${result.rowsWritten} ms=${result.durationMs}`,
    );
    if (result.status === "failed") {
      // Throw so the queue records the failure and retries with backoff.
      throw new Error(`GA4 sync failed: ${result.errors.slice(0, 3).join(" | ")}`);
    }
  } catch (err) {
    if (err instanceof SyncAlreadyRunningError) {
      console.info("[ga4-sync] skipped: another sync is running");
      return;
    }
    throw err;
  }

  await pool.query(`DELETE FROM ga_sync_runs WHERE started_at < now() - interval '180 days'`);
}
