import { enqueue } from "./queue";
import { gscConnection } from "../services/traffic/searchConsole";
import { runGscSync } from "../services/traffic/gscSync";
import { runCoverageCrawl } from "../services/traffic/coverage";
import { runAiCitationChecks } from "../services/traffic/citations";

/**
 * Organic search jobs. Wired in jobs/handlers.ts by the parent:
 *
 *   registerHandler("seo.gscSync", (p) => seoGscSync(p));
 *   registerHandler("seo.coverageCrawl", (p) => seoCoverageCrawl(p));
 *   registerHandler("seo.aiCitations", (p) => seoAiCitations(p));
 *
 * Each is a logged no-op while its credentials are missing, so the schedules
 * in migration 247 can stay enabled before the Secret is filled in.
 */

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** payload: { triggeredBy?, lookbackDays?, backfillOnly?, maxBackfillMinutes? } */
export async function seoGscSync(payload: Record<string, unknown> = {}): Promise<void> {
  const c = gscConnection();
  if (!c.configured) {
    console.info(`[seo] gscSync skipped: missing ${c.missing.join(", ")}`);
    return;
  }
  const out = await runGscSync({
    triggeredBy: typeof payload.triggeredBy === "string" ? payload.triggeredBy : "schedule",
    lookbackDays: num(payload.lookbackDays),
    backfillOnly: payload.backfillOnly === true,
    maxBackfillMinutes: num(payload.maxBackfillMinutes),
  });
  console.info(
    `[seo] gscSync ${out.skipped ?? "done"}: incremental=${out.incremental?.status ?? "-"} ` +
      `rows=${out.incremental?.rowsWritten ?? 0} backfillChunks=${out.backfill.chunks} ` +
      `backfillComplete=${out.backfill.complete} cursor=${out.backfill.cursor ?? "-"}`,
  );
  if (out.incremental?.status === "failed") {
    // Throwing marks the job failed in the queue, which is where an operator looks.
    throw new Error(`Search Console sync failed: ${out.incremental.errors.join(" | ").slice(0, 500)}`);
  }
  // First-run history not finished inside this run's time cap: continue in a
  // follow-up job rather than holding one job for an hour.
  if (!out.skipped && !out.backfill.complete && !out.backfill.stoppedOnError && out.backfill.chunks > 0) {
    await enqueue({
      kind: "seo.gscSync",
      payload: { backfillOnly: true, triggeredBy: "backfill" },
      // Keyed by cursor: this job may itself be the running backfill job, and a
      // fixed key would collide with it and silently drop the continuation.
      dedupeKey: `seo.gscSync:backfill:${out.backfill.cursor ?? "start"}`,
      runAt: new Date(Date.now() + 60_000),
      maxAttempts: 2,
    });
  }
}

/** payload: { budget?: number (default 400), minAgeDays?: number (default 14), triggeredBy? } */
export async function seoCoverageCrawl(payload: Record<string, unknown> = {}): Promise<void> {
  const c = gscConnection();
  if (!c.configured) {
    console.info(`[seo] coverageCrawl skipped: missing ${c.missing.join(", ")}`);
    return;
  }
  const out = await runCoverageCrawl({
    budget: num(payload.budget),
    minAgeDays: num(payload.minAgeDays),
    triggeredBy: typeof payload.triggeredBy === "string" ? payload.triggeredBy : "schedule",
  });
  if (!out) {
    console.info("[seo] coverageCrawl skipped: another crawl is running");
    return;
  }
  console.info(
    `[seo] coverageCrawl #${out.crawlId}: sitemap=${out.sitemapUrls} inspected=${out.inspected} ` +
      `errors=${out.errors} quota=${out.quotaExhausted} — ${out.stopReason}`,
  );
}

/** payload: { promptIds?: number[] } — omitted means every active prompt. */
export async function seoAiCitations(payload: Record<string, unknown> = {}): Promise<void> {
  const ids = Array.isArray(payload.promptIds)
    ? payload.promptIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    : undefined;
  const out = await runAiCitationChecks({ promptIds: ids });
  console.info(
    `[seo] aiCitations ${out.skipped ? `skipped: ${out.skipped}` : `checked=${out.checked} cited=${out.cited} errors=${out.errors}`}`,
  );
}
