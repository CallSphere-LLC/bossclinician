import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, conflict, forbidden, notFound, serviceUnavailable } from "../../utils/httpError";
import { can } from "../../services/permissions";
import { recordAdminAction } from "../../services/adminAudit";
import {
  adsConfigured,
  addCampaignNegativeKeyword,
  classifySearchTerm,
  conversionActionId,
  errorMessage,
  maxDailyBudget,
  missingAdsEnv,
  setCampaignDailyBudget,
  setCampaignStatus,
  type KeywordMatchType,
} from "../../services/traffic/googleAds";
import { listSyncRuns, resolveClickKeywords, runGoogleAdsSync, SyncAlreadyRunningError } from "../../services/traffic/googleAdsSync";
import { getConversionImportStatus, uploadPendingConversions } from "../../services/traffic/googleAdsConversions";
import { cachedAdsOutcome, clampDays, clearAdsOutcomeCache, maskCustomerId } from "../../services/traffic/googleAdsOutcome";
import {
  getAction,
  insertProposal,
  latestRecommendation,
  listActions,
  runAdsAgent,
  validateProposedAction,
} from "../../services/traffic/googleAdsAgent";
import { trafficEnv } from "../../services/traffic/googleAuth";

/**
 * Website Traffic → Google Ads — mounted by the traffic hub at
 * /api/admin/traffic/google-ads (behind requireAuth + moduleGate("reports")).
 *
 *   GET  /                      outcome dashboard (?days=7..365, &fresh=1)
 *   GET  /status                connection status: missing env names, last sync, uploads on/off
 *   POST /sync                  run the spend sync now        (marketing.manage | owner/admin)
 *   GET  /sync-runs             recent sync runs
 *   GET  /search-terms          synced search terms with junk flags (?days, &junk=1)
 *   GET  /conversions           offline-upload status card
 *   POST /conversions/upload    upload pending conversions now (marketing.manage | owner/admin)
 *   POST /resolve-keywords      resolve gclid → keyword now     (marketing.manage | owner/admin)
 *   POST /agent                 run the AI review, store proposals (marketing.manage | owner/admin)
 *   GET  /recommendations       latest (or ?id=) AI review with its proposals
 *   GET  /actions               proposal / action log (?status=)
 *   POST /actions               propose a manual action, e.g. "block this term" (marketing.manage | owner/admin)
 *   POST /actions/:id/approve   APPLY a stored proposal to the live account  (owner/admin ONLY)
 *   POST /actions/:id/dismiss   dismiss a proposal (marketing.manage | owner/admin)
 *
 * Writes to Google happen ONLY in /actions/:id/approve, which applies the
 * stored type/campaign/params — never anything from the request body — and is
 * audit-logged whether it succeeds or fails. The account id is env-only.
 */
export const adminTrafficGoogleAdsRouter = Router();

const isOwnerOrAdmin = (req: Request) => req.user?.role === "owner" || req.user?.role === "admin";

function requireMarketingManage(req: Request, _res: Response, next: NextFunction): void {
  const role = req.user?.role ?? "";
  if (isOwnerOrAdmin(req) || can(role, "marketing.manage")) return next();
  next(forbidden("Your account doesn't have access to that."));
}

function requireOwnerOrAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (isOwnerOrAdmin(req)) return next();
  next(forbidden("Only an owner or admin can change the live Google Ads account."));
}

function requireAdsConnected(): void {
  if (!adsConfigured()) {
    throw serviceUnavailable(`Google Ads is not connected. Missing: ${missingAdsEnv().join(", ")}`);
  }
}

const actorOf = (req: Request) => (req.user?.email ?? "").slice(0, 320) || null;

/* ================================ reads ================================ */

adminTrafficGoogleAdsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const outcome = await cachedAdsOutcome(req.query.days, req.query.fresh === "1");
    res.json(outcome);
  }),
);

adminTrafficGoogleAdsRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const runs = await listSyncRuns(1).catch(() => []);
    const env = trafficEnv();
    res.json({
      service: "google_ads",
      configured: adsConfigured(),
      missing: missingAdsEnv(),
      optional: {
        TRAFFIC_GOOGLE_ADS_LOGIN_CUSTOMER_ID: Boolean(env.adsLoginCustomerId),
        TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID: conversionActionId() !== null,
        TRAFFIC_GOOGLE_ADS_API_VERSION: env.adsApiVersion,
      },
      customerIdMasked: maskCustomerId(env.adsCustomerId),
      conversionUploadsOn: conversionActionId() !== null,
      lastSync: runs[0] ?? null,
      syncEndpoint: "/api/admin/traffic/google-ads/sync",
    });
  }),
);

adminTrafficGoogleAdsRouter.get(
  "/sync-runs",
  asyncHandler(async (req, res) => {
    res.json({ runs: await listSyncRuns(Number(req.query.limit) || 20) });
  }),
);

adminTrafficGoogleAdsRouter.get(
  "/search-terms",
  asyncHandler(async (req, res) => {
    const days = clampDays(req.query.days);
    const outcome = await cachedAdsOutcome(days);
    const junkOnly = req.query.junk === "1";
    res.json({
      range: outcome.range,
      terms: junkOnly ? outcome.searchTerms.filter((t) => t.junk) : outcome.searchTerms,
    });
  }),
);

adminTrafficGoogleAdsRouter.get(
  "/conversions",
  asyncHandler(async (_req, res) => {
    res.json(await getConversionImportStatus());
  }),
);

adminTrafficGoogleAdsRouter.get(
  "/recommendations",
  asyncHandler(async (req, res) => {
    const id = req.query.id ? Number(req.query.id) : undefined;
    if (id !== undefined && !(Number.isInteger(id) && id > 0)) throw badRequest("Invalid id");
    res.json({ recommendation: await latestRecommendation(id) });
  }),
);

adminTrafficGoogleAdsRouter.get(
  "/actions",
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    if (status && !["proposed", "applying", "applied", "failed", "dismissed"].includes(status)) throw badRequest("Invalid status");
    res.json({ actions: await listActions({ status, limit: Number(req.query.limit) || 50 }) });
  }),
);

/* ======================= manage (no Google writes) ======================= */

const syncSchema = z.object({
  lookbackDays: z.number().int().min(1).max(400).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

adminTrafficGoogleAdsRouter.post(
  "/sync",
  requireMarketingManage,
  asyncHandler(async (req, res) => {
    requireAdsConnected();
    const body = syncSchema.parse(req.body ?? {});
    try {
      const result = await runGoogleAdsSync({ ...body, triggeredBy: "admin" });
      clearAdsOutcomeCache();
      res.json(result);
    } catch (err) {
      if (err instanceof SyncAlreadyRunningError) throw conflict(err.message);
      throw err;
    }
  }),
);

adminTrafficGoogleAdsRouter.post(
  "/conversions/upload",
  requireMarketingManage,
  asyncHandler(async (_req, res) => {
    const result = await uploadPendingConversions({ limit: 200 });
    res.json(result);
  }),
);

adminTrafficGoogleAdsRouter.post(
  "/resolve-keywords",
  requireMarketingManage,
  asyncHandler(async (_req, res) => {
    requireAdsConnected();
    res.json(await resolveClickKeywords({ lookbackDays: 88 }));
  }),
);

const agentSchema = z.object({
  days: z.number().int().min(7).max(365).optional(),
  question: z.string().trim().max(1000).optional(),
});

adminTrafficGoogleAdsRouter.post(
  "/agent",
  requireMarketingManage,
  asyncHandler(async (req, res) => {
    const body = agentSchema.parse(req.body ?? {});
    const outcome = await cachedAdsOutcome(body.days ?? 30);
    if (outcome.spendCents === 0 && outcome.campaigns.length === 0 && !outcome.firstParty.available) {
      throw badRequest("There is no Google Ads or first-party data in this range for the AI to review yet.");
    }
    const result = await runAdsAgent(outcome, { question: body.question, createdBy: actorOf(req) ?? undefined });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ recommendation: await latestRecommendation(result.recommendationId) });
  }),
);

const manualActionSchema = z.object({
  type: z.enum(["add_negative_keyword", "pause_campaign", "enable_campaign", "set_campaign_budget"]),
  campaignId: z.string().regex(/^\d+$/),
  params: z
    .object({
      text: z.string().max(80).optional(),
      matchType: z.enum(["EXACT", "PHRASE", "BROAD"]).optional(),
      dailyBudget: z.number().positive().optional(),
    })
    .default({}),
  rationale: z.string().max(1500).default(""),
});

/** Known campaigns = every campaign ever synced for the env customer. */
async function knownCampaigns(): Promise<Map<string, string>> {
  const customerId = trafficEnv().adsCustomerId;
  if (!customerId) return new Map();
  const res = await pool.query<{ campaign_id: string; campaign_name: string }>(
    `SELECT DISTINCT ON (campaign_id) campaign_id, campaign_name
       FROM google_ads_daily_campaign_stats WHERE customer_id = $1
      ORDER BY campaign_id, date DESC`,
    [customerId],
  );
  return new Map(res.rows.map((r) => [r.campaign_id, r.campaign_name]));
}

adminTrafficGoogleAdsRouter.post(
  "/actions",
  requireMarketingManage,
  asyncHandler(async (req, res) => {
    const body = manualActionSchema.parse(req.body ?? {});
    const v = validateProposedAction(
      { ...body, campaignName: "", estimatedImpact: "", risk: body.type === "add_negative_keyword" ? "low" : "medium" },
      await knownCampaigns(),
      maxDailyBudget(),
    );
    if (!v.ok) throw badRequest(`That action can't be proposed: ${v.reason}.`);
    if (v.action.type === "add_negative_keyword" && !v.action.rationale) {
      const verdict = classifySearchTerm(String(v.action.params.text));
      v.action.rationale = verdict.junk ? `Flagged as: ${verdict.labels.join(", ")}.` : "Added from the search-terms table.";
    }
    const id = await insertProposal(pool, v.action, { recommendationId: null, source: "manual", createdBy: actorOf(req) });
    await recordAdminAction({ req, action: "google_ads.propose", entityType: "google_ads_action", entityId: id, after: v.action });
    res.status(201).json({ action: await getAction(id) });
  }),
);

adminTrafficGoogleAdsRouter.post(
  "/actions/:id/dismiss",
  requireMarketingManage,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid id");
    const upd = await pool.query(
      `UPDATE google_ads_actions SET status = 'dismissed', decided_by = $2, decided_at = now()
        WHERE id = $1 AND (status IN ('proposed', 'failed')
               OR (status = 'applying' AND decided_at < now() - interval '10 minutes')) RETURNING id`,
      [id, actorOf(req)],
    );
    if (upd.rowCount === 0) {
      if (!(await getAction(id))) throw notFound("No such proposal");
      throw conflict("That proposal has already been decided.");
    }
    await recordAdminAction({ req, action: "google_ads.dismiss", entityType: "google_ads_action", entityId: id });
    res.json({ action: await getAction(id) });
  }),
);

/* ====================== the ONLY Google Ads write path ====================== */

adminTrafficGoogleAdsRouter.post(
  "/actions/:id/approve",
  requireOwnerOrAdmin,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid id");
    requireAdsConnected();

    // Atomic claim: a double click (or two admins) cannot apply the same row twice.
    // A failed attempt may be retried by approving again.
    const claimed = await pool.query(
      `UPDATE google_ads_actions SET status = 'applying', decided_by = $2, decided_at = now()
        WHERE id = $1 AND (status IN ('proposed', 'failed')
               OR (status = 'applying' AND decided_at < now() - interval '10 minutes'))
        RETURNING id`,
      [id, actorOf(req)],
    );
    if (claimed.rowCount === 0) {
      if (!(await getAction(id))) throw notFound("No such proposal");
      throw conflict("That proposal is already applied, being applied, or dismissed.");
    }
    let status: "applied" | "failed" = "applied";
    let result = "";
    let before: unknown = undefined;
    let action: Awaited<ReturnType<typeof getAction>> = null;
    // Everything after the claim runs inside the try, so the row always ends as
    // applied or failed — never stuck in 'applying'.
    try {
      action = await getAction(id);
      if (!action) throw new Error("Proposal disappeared");
      // Re-validate the stored row against today's campaigns and ceiling.
      const v = validateProposedAction(
        { ...action, params: action.params ?? {} },
        await knownCampaigns(),
        maxDailyBudget(),
      );
      if (!v.ok) throw new Error(`Proposal no longer valid: ${v.reason}`);
      const a = v.action;
      if (a.type === "add_negative_keyword") {
        result = await addCampaignNegativeKeyword(a.campaignId, String(a.params.text), String(a.params.matchType) as KeywordMatchType);
      } else if (a.type === "pause_campaign") {
        result = await setCampaignStatus(a.campaignId, "PAUSED");
      } else if (a.type === "enable_campaign") {
        result = await setCampaignStatus(a.campaignId, "ENABLED");
      } else if (a.type === "set_campaign_budget") {
        const r = await setCampaignDailyBudget(a.campaignId, Number(a.params.dailyBudget));
        before = { dailyBudget: r.previousAmount };
        result = r.resourceName;
      }
      if (!result) result = "applied";
    } catch (err) {
      status = "failed";
      result = errorMessage(err).slice(0, 1000);
    }

    await pool.query(`UPDATE google_ads_actions SET status = $2, result = $3 WHERE id = $1`, [id, status, result]);
    await recordAdminAction({
      req,
      action: status === "applied" ? "google_ads.apply" : "google_ads.apply_failed",
      entityType: "google_ads_action",
      entityId: id,
      before,
      after: action
        ? { type: action.type, campaignId: action.campaignId, campaignName: action.campaignName, params: action.params, status, result }
        : { status, result },
    });
    clearAdsOutcomeCache();

    const fresh = await getAction(id);
    if (status === "failed") {
      res.status(502).json({ error: `Google Ads refused the change: ${result}`, action: fresh });
      return;
    }
    res.json({ action: fresh });
  }),
);
