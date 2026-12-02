import { Request, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, notFound } from "../../utils/httpError";
import { can } from "../../services/permissions";
import {
  loadCompanies,
  loadOverview,
  loadPeople,
  loadSessions,
  loadVisitorDetail,
  redactPeople,
} from "../../services/traffic/visitorIntel";

/**
 * Website Traffic → Visitors — mounted by routes/admin/traffic.ts at
 * /api/admin/traffic/visitors (requireAuth + moduleGate("reports") upstream).
 *
 *   GET /overview?days=        KPIs, trend, funnel, intent outcomes, segments, opportunities
 *   GET /people?...            engaged visitors, scored, filterable
 *   GET /companies?...         network-identified organisations, rolled up
 *   GET /sessions?...          raw session list
 *   GET /:id                   one visitor's journey (sessions + timeline)
 *
 * Read-only. Visitor keys never leave the server; rows are addressed by the
 * numeric traffic_visitors.id. Contact emails and names are shown only to a
 * role that may view contacts.
 */
export const adminTrafficVisitorsRouter = Router();

const days = z.coerce.number().int().min(1).max(400).default(30);
const page = z.coerce.number().int().min(1).max(10000).default(1);
const pageSize = z.coerce.number().int().min(10).max(200).default(50);
const text = (max: number) => z.string().trim().max(max).default("");
const all = z.string().trim().max(40).default("all");
const bool = z
  .union([z.literal("1"), z.literal("0"), z.literal("true"), z.literal("false")])
  .optional()
  .transform((v) => v === "1" || v === "true");

function parse<T extends z.ZodTypeAny>(schema: T, query: unknown): z.infer<T> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) throw badRequest("Invalid filters", parsed.error.flatten());
  return parsed.data;
}

function canSeeContacts(req: Request): boolean {
  return can(req.user?.role ?? "", "contacts.view");
}

adminTrafficVisitorsRouter.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const q = parse(z.object({ days }), req.query);
    const data = await loadOverview(q.days);
    const see = canSeeContacts(req);
    res.json({
      ...data,
      recentConversions: data.recentConversions.map((c) => redactPeople(c, see)),
      opportunities: see
        ? data.opportunities
        : data.opportunities.map((o) => (o.identityState === "person" ? { ...o, name: o.companyName ?? `Visitor #${o.visitorId}` } : o)),
    });
  }),
);

const peopleQuery = z.object({
  days,
  identity: z.enum(["all", "person", "company", "anonymous"]).default("all"),
  band: z.enum(["all", "hot", "warm", "cool", "cold"]).default("all"),
  orgType: all,
  country: all,
  channel: all,
  converted: z.enum(["all", "yes", "no"]).default("all"),
  q: text(120),
  sort: z.enum(["recent", "intent", "pageviews", "first_seen", "value"]).default("intent"),
  page,
  pageSize,
  includeBots: bool,
});

adminTrafficVisitorsRouter.get(
  "/people",
  asyncHandler(async (req, res) => {
    const q = parse(peopleQuery, req.query);
    const see = canSeeContacts(req);
    // A role that cannot see contacts must not be able to find them by searching either.
    const data = await loadPeople({ ...q, searchContacts: see });
    res.json({ ...data, rows: data.rows.map((r) => redactPeople(r, see)) });
  }),
);

adminTrafficVisitorsRouter.get(
  "/companies",
  asyncHandler(async (req, res) => {
    const q = parse(z.object({ days, q: text(120), orgType: all, page, pageSize }), req.query);
    res.json(await loadCompanies(q));
  }),
);

adminTrafficVisitorsRouter.get(
  "/sessions",
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({ days, channel: all, converted: z.enum(["all", "yes", "no"]).default("all"), q: text(100), page, pageSize, includeBots: bool }),
      req.query,
    );
    const see = canSeeContacts(req);
    const data = await loadSessions({ ...q, searchContacts: see });
    res.json({ ...data, rows: data.rows.map((r) => redactPeople(r, see)) });
  }),
);

adminTrafficVisitorsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid visitor id");
    const detail = await loadVisitorDetail(id);
    if (!detail) throw notFound("Visitor not found");
    res.json(redactPeople(detail, canSeeContacts(req)));
  }),
);
