import { adsConfigured } from "../services/traffic/googleAds";
import { resolveClickKeywords, runGoogleAdsSync, SyncAlreadyRunningError } from "../services/traffic/googleAdsSync";
import { uploadPendingConversions } from "../services/traffic/googleAdsConversions";
import { cachedAdsOutcome, clearAdsOutcomeCache } from "../services/traffic/googleAdsOutcome";
import { runAdsAgent } from "../services/traffic/googleAdsAgent";
import { readTrafficSettings } from "../services/traffic/settings";

/**
 * Google Ads background jobs (schedules seeded by migration 245).
 *
 * The parent wires these into jobs/handlers.ts:
 *   registerHandler("googleAds.sync", googleAdsSyncJob);
 *   registerHandler("googleAds.uploadConversions", googleAdsUploadConversionsJob);
 *   registerHandler("googleAds.resolveKeywords", googleAdsResolveKeywordsJob);
 *   registerHandler("googleAds.agent", googleAdsAgentJob);
 *
 * Every handler is a quiet no-op (never a throw) when Google Ads is not
 * connected, uploads are off, or a sync is already running — the schedules
 * fire from the moment the migration lands, long before credentials exist, and
 * a throw would only fill the dead-letter list.
 */

const LOG = "[google-ads-jobs]";

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

/** payload: { lookbackDays?: number } — rolling re-pull window, default 30. */
export async function googleAdsSyncJob(payload: Record<string, unknown>): Promise<void> {
  if (!adsConfigured()) return;
  try {
    const result = await runGoogleAdsSync({ lookbackDays: num(payload?.lookbackDays), triggeredBy: "job" });
    clearAdsOutcomeCache();
    console.info(`${LOG} sync ${result.status}: ${result.rowsWritten} rows ${result.range.startDate}..${result.range.endDate}`);
    if (result.status === "failed") console.warn(`${LOG} sync errors: ${result.errors.slice(0, 3).join(" | ")}`);
  } catch (err) {
    if (err instanceof SyncAlreadyRunningError) return;
    // The run row records the failure; a Google outage must not dead-letter the schedule.
    console.error(`${LOG} sync crashed:`, err instanceof Error ? err.message : err);
  }
}

/** payload: { limit?: number } — max conversions per run, default 200. */
export async function googleAdsUploadConversionsJob(payload: Record<string, unknown>): Promise<void> {
  try {
    if (!adsConfigured()) return;
    // Owner opt-in (Traffic Settings → "Send conversions to Google Ads"); the
    // "Upload now" button on the Google Ads page works regardless.
    const settings = await readTrafficSettings().catch(() => null);
    if (!settings?.adsAutoUploadConversions) return;
    const result = await uploadPendingConversions({ limit: num(payload?.limit) ?? 200 });
    if (result.status === "skipped") {
      // Unset action id / not connected are expected; anything else (e.g. a DB error) is worth a line.
      if (result.reason && !/not connected|Uploads are off/.test(result.reason)) console.warn(`${LOG} conversions skipped: ${result.reason}`);
      return;
    }
    if (result.considered > 0 || result.status === "error") {
      console.info(
        `${LOG} conversions ${result.status}: uploaded=${result.uploaded} failed=${result.failed} skipped=${result.skipped}` +
          (result.reason ? ` (${result.reason})` : ""),
      );
    }
  } catch (err) {
    console.error(`${LOG} conversion upload crashed:`, err instanceof Error ? err.message : err);
  }
}

/** payload: { lookbackDays?: number } — gclid age window (max 88, click_view retention). */
export async function googleAdsResolveKeywordsJob(payload: Record<string, unknown>): Promise<void> {
  if (!adsConfigured()) return;
  try {
    const result = await resolveClickKeywords({ lookbackDays: num(payload?.lookbackDays) });
    if (result.scanned > 0) console.info(`${LOG} keywords resolved ${result.resolved}/${result.scanned}`);
  } catch (err) {
    console.error(`${LOG} keyword resolve crashed:`, err instanceof Error ? err.message : err);
  }
}

/**
 * payload: { days?: number } — optional scheduled AI review (proposals only;
 * nothing is applied without an owner/admin approval). Runs only when Traffic
 * Settings → "Run the AI review automatically" is on; the seeded schedule
 * starts disabled and the settings switch enables it.
 */
export async function googleAdsAgentJob(payload: Record<string, unknown>): Promise<void> {
  try {
    if (!adsConfigured()) return;
    const settings = await readTrafficSettings().catch(() => null);
    if (!settings?.aiAgentAutoRun) return;
    const outcome = await cachedAdsOutcome(num(payload?.days) ?? 30, true);
    if (outcome.spendCents === 0) return; // nothing to review
    const result = await runAdsAgent(outcome, { createdBy: "scheduled review" });
    if (!result.ok) console.warn(`${LOG} AI review failed: ${result.error}`);
  } catch (err) {
    console.error(`${LOG} AI review crashed:`, err instanceof Error ? err.message : err);
  }
}
