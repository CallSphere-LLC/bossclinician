import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import {
  getBreakdown,
  getConversions,
  getLandingPages,
  getLeadQuality,
  getSummary,
  getTimeToConvert,
  parseDays,
  parseDimension,
  parseKind,
  parseModel,
} from "../../services/traffic/attribution";

/**
 * Website Traffic → Lead conversion & attribution. Mounted by the traffic hub
 * at /api/admin/traffic/attribution (requireAuth + the reports module gate).
 * Read-only: nothing here writes.
 *
 *   GET /summary?days=28                      funnel, previous period, daily series
 *   GET /breakdown?days&model&dimension       by channel/source/medium/campaign/landing/referrer/company
 *   GET /quality?days&model&dimension         lead-source quality (cohort)
 *   GET /landing-pages?days&model             conversion rate per landing page
 *   GET /time-to-convert?days                 time-to-convert distributions
 *   GET /conversions?days&kind&q&limit&offset conversions list with touches + score
 *
 * `model` is first|last, `dimension` one of DIMENSIONS; both are whitelisted
 * and only ever select fixed SQL fragments.
 */
export const adminTrafficAttributionRouter = Router();

adminTrafficAttributionRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    res.json(await getSummary(parseDays(req.query.days)));
  }),
);

adminTrafficAttributionRouter.get(
  "/breakdown",
  asyncHandler(async (req, res) => {
    res.json(await getBreakdown(parseDays(req.query.days), parseModel(req.query.model), parseDimension(req.query.dimension)));
  }),
);

adminTrafficAttributionRouter.get(
  "/quality",
  asyncHandler(async (req, res) => {
    res.json(await getLeadQuality(parseDays(req.query.days), parseModel(req.query.model), parseDimension(req.query.dimension)));
  }),
);

adminTrafficAttributionRouter.get(
  "/landing-pages",
  asyncHandler(async (req, res) => {
    res.json(await getLandingPages(parseDays(req.query.days), parseModel(req.query.model)));
  }),
);

adminTrafficAttributionRouter.get(
  "/time-to-convert",
  asyncHandler(async (req, res) => {
    res.json(await getTimeToConvert(parseDays(req.query.days)));
  }),
);

adminTrafficAttributionRouter.get(
  "/conversions",
  asyncHandler(async (req, res) => {
    const limitRaw = Number.parseInt(String(req.query.limit ?? ""), 10);
    const offsetRaw = Number.parseInt(String(req.query.offset ?? ""), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 100;
    const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    res.json(
      await getConversions({
        days: parseDays(req.query.days),
        kind: parseKind(req.query.kind),
        q,
        limit,
        offset,
      }),
    );
  }),
);
