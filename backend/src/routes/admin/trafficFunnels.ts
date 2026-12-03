import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, notFound } from "../../utils/httpError";
import { parseDays } from "../../services/traffic/attribution";
import {
  getOfferFunnels,
  getOfferSources,
  getRegistrations,
  parseBool,
  parseFunnelModel,
} from "../../services/traffic/funnels";

/**
 * Website Traffic → Product Funnels. Mounted by the traffic hub at
 * /api/admin/traffic/funnels (requireAuth + the reports module gate, the same
 * as every other traffic sub-router). Read-only: nothing here writes.
 *
 *   GET /offers?days=30&all=0                 per-offer funnel, current + previous period
 *   GET /offers/:offerId/sources?days&model   one offer's purchases + revenue by source/campaign
 *   GET /registrations?days&model             lead magnets: forms and event sign-ups
 *
 * `model` is last (default) | first and only picks which stored touch is read.
 */
export const adminTrafficFunnelsRouter = Router();

const DEFAULT_DAYS = 30;

adminTrafficFunnelsRouter.get(
  "/offers",
  asyncHandler(async (req, res) => {
    res.json(await getOfferFunnels({ days: parseDays(req.query.days, DEFAULT_DAYS), all: parseBool(req.query.all) }));
  }),
);

adminTrafficFunnelsRouter.get(
  "/offers/:offerId/sources",
  asyncHandler(async (req, res) => {
    const offerId = Number.parseInt(String(req.params.offerId ?? ""), 10);
    if (!Number.isInteger(offerId) || offerId < 1 || offerId > 2_147_483_647) throw badRequest("That offer id doesn't look right.");
    const result = await getOfferSources({
      offerId,
      days: parseDays(req.query.days, DEFAULT_DAYS),
      model: parseFunnelModel(req.query.model),
    });
    if (!result) throw notFound("No offer by that id.");
    res.json(result);
  }),
);

adminTrafficFunnelsRouter.get(
  "/registrations",
  asyncHandler(async (req, res) => {
    res.json(await getRegistrations({ days: parseDays(req.query.days, DEFAULT_DAYS), model: parseFunnelModel(req.query.model) }));
  }),
);
