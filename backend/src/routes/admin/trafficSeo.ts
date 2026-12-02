import { Router, type Request } from "express";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, conflict, notFound, serviceUnavailable } from "../../utils/httpError";
import { requirePermission } from "../../services/permissions";
import { recordAdminAction } from "../../services/adminAudit";
import { enqueue } from "../../jobs/queue";
import { pool } from "../../db/pool";
import {
  checkSiteAccess,
  defaultSitemapUrl,
  gscConnection,
  isAllowedSitemapUrl,
  submitSitemap,
} from "../../services/traffic/searchConsole";
import { gscBreakdown, gscOpportunities, gscSummary, refreshSitemaps } from "../../services/traffic/gscSync";
import { coverageReport } from "../../services/traffic/coverage";
import {
  backlinkCreateSchema,
  backlinkUpdateSchema,
  createBacklink,
  deleteBacklink,
  getBacklink,
  listBacklinks,
  referringSites,
  updateBacklink,
} from "../../services/traffic/backlinks";
import {
  aiCitationsConfigured,
  aiCitationsReport,
  countActivePrompts,
  createListing,
  deleteListing,
  getListing,
  listingCreateSchema,
  listingUpdateSchema,
  listListings,
  MAX_ACTIVE_PROMPTS,
  promptSchema,
  promptUpdateSchema,
  updateListing,
} from "../../services/traffic/citations";

/**
 * Website Traffic → Organic search. Mounted at /api/admin/traffic/seo (the
 * parent router applies requireAuth + the reports module gate). Every write
 * needs `marketing.manage` and is audit-logged.
 *
 * Google panels answer `{ connected: false, missing: [...] }` rather than
 * zeros when the property or service account is not set, so the page can say
 * exactly what is missing.
 */
export const adminTrafficSeoRouter = Router();

const manage = requirePermission("marketing.manage");

function days(req: Request, fallback = 28): number {
  const n = Math.floor(Number(req.query.days));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, 480);
}

function idParam(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Invalid id.");
  return id;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** `null` when Search Console is not configured: the caller returns the not-connected payload. */
function gscSiteOrNull(): string | null {
  const c = gscConnection();
  return c.configured ? c.siteUrl : null;
}

function notConnected() {
  const c = gscConnection();
  return { connected: false, missing: c.missing, serviceAccountEmail: c.serviceAccountEmail };
}

/* ----------------------------------------------------------- status */

adminTrafficSeoRouter.get(
  "/status",
  asyncHandler(async (req, res) => {
    const c = gscConnection();
    const access = c.configured ? await checkSiteAccess(req.query.refresh === "1") : null;
    res.json({
      searchConsole: {
        configured: c.configured,
        connected: c.configured && access?.ok === true,
        siteUrl: c.siteUrl,
        serviceAccountEmail: c.serviceAccountEmail,
        missing: c.missing,
        access,
      },
      aiCitations: aiCitationsConfigured(),
      siteVerification: {
        configured: Boolean((process.env.TRAFFIC_GOOGLE_SITE_VERIFICATION ?? "").trim()),
        env: "TRAFFIC_GOOGLE_SITE_VERIFICATION",
      },
      // IndexNow needs a key file at the site root (nginx sends unknown root
      // paths to the static frontend) and the key must not be committed to the
      // public repo; deliberately not wired.
      indexNow: { supported: false },
    });
  }),
);

/* ---------------------------------------------------- performance */

adminTrafficSeoRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const site = gscSiteOrNull();
    if (!site) return void res.json(notConnected());
    res.json({ connected: true, siteUrl: site, days: days(req), ...(await gscSummary(site, days(req))) });
  }),
);

const DIMS = { queries: "query", pages: "page", countries: "country", devices: "device" } as const;

for (const [path, dim] of Object.entries(DIMS)) {
  adminTrafficSeoRouter.get(
    `/${path}`,
    asyncHandler(async (req, res) => {
      const site = gscSiteOrNull();
      if (!site) return void res.json(notConnected());
      const sortQ = str(req.query.sort);
      const sort = sortQ === "impressions" || sortQ === "ctr" || sortQ === "position" ? sortQ : "clicks";
      const result = await gscBreakdown(site, dim, days(req), {
        q: str(req.query.q),
        limit: Number(req.query.limit) || 100,
        sort,
      });
      res.json({ connected: true, ...result });
    }),
  );
}

adminTrafficSeoRouter.get(
  "/opportunities",
  asyncHandler(async (req, res) => {
    const site = gscSiteOrNull();
    if (!site) return void res.json(notConnected());
    const minImpressions = Number(req.query.minImpressions);
    res.json({
      connected: true,
      ...(await gscOpportunities(site, days(req), {
        minImpressions: Number.isFinite(minImpressions) && minImpressions > 0 ? Math.floor(minImpressions) : undefined,
      })),
    });
  }),
);

adminTrafficSeoRouter.get(
  "/sync-runs",
  asyncHandler(async (_req, res) => {
    const r = await pool.query(
      `SELECT id, kind, start_date::text AS "startDate", end_date::text AS "endDate", status,
              started_at AS "startedAt", completed_at AS "completedAt", duration_ms AS "durationMs",
              rows_written AS "rowsWritten", error_message AS "errorMessage", triggered_by AS "triggeredBy"
         FROM gsc_sync_runs ORDER BY started_at DESC LIMIT 30`,
    );
    res.json({ runs: r.rows });
  }),
);

adminTrafficSeoRouter.post(
  "/sync",
  manage,
  asyncHandler(async (req, res) => {
    if (!gscSiteOrNull()) throw serviceUnavailable("Search Console isn't connected yet.");
    const jobId = await enqueue({
      kind: "seo.gscSync",
      payload: { triggeredBy: "admin" },
      dedupeKey: "seo.gscSync:manual",
      maxAttempts: 1,
    });
    await recordAdminAction({ req, action: "seo.sync", entityType: "search_console", entityId: "sync" });
    res.status(202).json({ queued: jobId !== null, jobId, alreadyQueued: jobId === null });
  }),
);

/* ---------------------------------------------------------- coverage */

adminTrafficSeoRouter.get(
  "/coverage",
  asyncHandler(async (req, res) => {
    const site = gscSiteOrNull();
    const report = await coverageReport({
      page: Number(req.query.page) || 1,
      q: str(req.query.q),
      verdict: str(req.query.verdict),
      state: str(req.query.state),
    });
    // The archive is readable even if credentials were removed later.
    res.json({ connected: site !== null, ...(site ? {} : notConnected()), ...report });
  }),
);

adminTrafficSeoRouter.post(
  "/coverage/run",
  manage,
  asyncHandler(async (req, res) => {
    if (!gscSiteOrNull()) throw serviceUnavailable("Search Console isn't connected yet.");
    const budget = Math.min(Math.max(Math.floor(Number(req.body?.budget) || 200), 1), 1000);
    const jobId = await enqueue({
      kind: "seo.coverageCrawl",
      // minAgeDays 0: a person asked, so the oldest results are refreshed too.
      payload: { budget, minAgeDays: 0, triggeredBy: "admin" },
      dedupeKey: "seo.coverageCrawl:manual",
      maxAttempts: 1,
    });
    await recordAdminAction({
      req,
      action: "seo.coverage_crawl",
      entityType: "search_console",
      entityId: "coverage",
      after: { budget },
    });
    res.status(202).json({ queued: jobId !== null, jobId, alreadyQueued: jobId === null });
  }),
);

/* ---------------------------------------------------------- sitemaps */

adminTrafficSeoRouter.get(
  "/sitemaps",
  asyncHandler(async (_req, res) => {
    const site = gscSiteOrNull();
    if (!site) return void res.json({ ...notConnected(), defaultSitemap: defaultSitemapUrl() });
    const r = await pool.query(
      `SELECT path, type, is_pending AS "isPending", is_sitemaps_index AS "isSitemapsIndex",
              last_submitted AS "lastSubmitted", last_downloaded AS "lastDownloaded",
              warnings, errors, contents, synced_at AS "syncedAt"
         FROM gsc_sitemaps WHERE site_url = $1 ORDER BY path`,
      [site],
    );
    res.json({
      connected: true,
      siteUrl: site,
      defaultSitemap: defaultSitemapUrl(),
      sitemaps: r.rows.map((row) => ({
        ...row,
        warnings: row.warnings != null ? Number(row.warnings) : null,
        errors: row.errors != null ? Number(row.errors) : null,
      })),
    });
  }),
);

adminTrafficSeoRouter.post(
  "/sitemaps/refresh",
  manage,
  asyncHandler(async (_req, res) => {
    const site = gscSiteOrNull();
    if (!site) throw serviceUnavailable("Search Console isn't connected yet.");
    try {
      res.json({ ok: true, count: await refreshSitemaps(site) });
    } catch (err) {
      throw serviceUnavailable(`Search Console refused the request: ${err instanceof Error ? err.message : String(err)}`);
    }
  }),
);

adminTrafficSeoRouter.post(
  "/sitemaps/resubmit",
  manage,
  asyncHandler(async (req, res) => {
    const site = gscSiteOrNull();
    if (!site) throw serviceUnavailable("Search Console isn't connected yet.");
    const feed = str(req.body?.path)?.trim() || defaultSitemapUrl();
    if (!isAllowedSitemapUrl(feed)) throw badRequest("Only sitemaps on this website can be submitted.");
    try {
      await submitSitemap(site, feed);
    } catch (err) {
      throw serviceUnavailable(
        `Search Console refused the submission (the service account needs Full or Owner permission): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
    await recordAdminAction({ req, action: "seo.sitemap_resubmit", entityType: "sitemap", entityId: feed });
    let count: number | null = null;
    try {
      count = await refreshSitemaps(site);
    } catch {
      /* the submission itself succeeded */
    }
    res.json({ ok: true, path: feed, sitemaps: count });
  }),
);

/* ---------------------------------------------------------- backlinks */

adminTrafficSeoRouter.get(
  "/backlinks",
  asyncHandler(async (req, res) => {
    const [tracker, referrals] = await Promise.all([listBacklinks(), referringSites(days(req, 90))]);
    res.json({ ...tracker, referrals });
  }),
);

adminTrafficSeoRouter.post(
  "/backlinks",
  manage,
  asyncHandler(async (req, res) => {
    const parsed = backlinkCreateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Please check the details.", z.flattenError(parsed.error));
    const row = await createBacklink(parsed.data);
    await recordAdminAction({ req, action: "seo.backlink.create", entityType: "seo_backlink", entityId: row?.id ?? "?", after: row });
    res.status(201).json(row);
  }),
);

adminTrafficSeoRouter.patch(
  "/backlinks/:id",
  manage,
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const parsed = backlinkUpdateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Please check the details.", z.flattenError(parsed.error));
    const before = await getBacklink(id);
    if (!before) throw notFound("That backlink no longer exists.");
    const after = await updateBacklink(id, parsed.data);
    await recordAdminAction({ req, action: "seo.backlink.update", entityType: "seo_backlink", entityId: id, before, after });
    res.json(after);
  }),
);

adminTrafficSeoRouter.delete(
  "/backlinks/:id",
  manage,
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const before = await getBacklink(id);
    if (!before || !(await deleteBacklink(id))) throw notFound("That backlink no longer exists.");
    await recordAdminAction({ req, action: "seo.backlink.delete", entityType: "seo_backlink", entityId: id, before });
    res.status(204).end();
  }),
);

/* ---------------------------------------------- directory citations */

adminTrafficSeoRouter.get(
  "/citations",
  asyncHandler(async (_req, res) => {
    res.json(await listListings());
  }),
);

adminTrafficSeoRouter.post(
  "/citations",
  manage,
  asyncHandler(async (req, res) => {
    const parsed = listingCreateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Please check the details.", z.flattenError(parsed.error));
    const row = await createListing(parsed.data);
    await recordAdminAction({ req, action: "seo.citation.create", entityType: "seo_citation_listing", entityId: row?.id ?? "?", after: row });
    res.status(201).json(row);
  }),
);

adminTrafficSeoRouter.patch(
  "/citations/:id",
  manage,
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const parsed = listingUpdateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Please check the details.", z.flattenError(parsed.error));
    const before = await getListing(id);
    if (!before) throw notFound("That listing no longer exists.");
    const after = await updateListing(id, parsed.data);
    await recordAdminAction({ req, action: "seo.citation.update", entityType: "seo_citation_listing", entityId: id, before, after });
    res.json(after);
  }),
);

adminTrafficSeoRouter.delete(
  "/citations/:id",
  manage,
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const before = await getListing(id);
    if (!before || !(await deleteListing(id))) throw notFound("That listing no longer exists.");
    await recordAdminAction({ req, action: "seo.citation.delete", entityType: "seo_citation_listing", entityId: id, before });
    res.status(204).end();
  }),
);

/* ---------------------------------------------------- AI citations */

adminTrafficSeoRouter.get(
  "/ai-citations",
  asyncHandler(async (_req, res) => {
    res.json(await aiCitationsReport());
  }),
);

adminTrafficSeoRouter.post(
  "/ai-citations/prompts",
  manage,
  asyncHandler(async (req, res) => {
    const parsed = promptSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("A prompt needs 8 to 500 characters.", z.flattenError(parsed.error));
    if ((await countActivePrompts()) >= MAX_ACTIVE_PROMPTS) {
      throw conflict(`Up to ${MAX_ACTIVE_PROMPTS} prompts can be tracked. Pause one first.`);
    }
    const r = await pool.query<{ id: string }>(`INSERT INTO seo_ai_prompts (prompt) VALUES ($1) RETURNING id`, [
      parsed.data.prompt,
    ]);
    const id = Number(r.rows[0]!.id);
    await recordAdminAction({ req, action: "seo.ai_prompt.create", entityType: "seo_ai_prompt", entityId: id, after: parsed.data });
    res.status(201).json({ id, prompt: parsed.data.prompt, active: true });
  }),
);

adminTrafficSeoRouter.patch(
  "/ai-citations/prompts/:id",
  manage,
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const parsed = promptUpdateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Please check the prompt.", z.flattenError(parsed.error));
    const before = await pool.query<{ prompt: string; active: boolean }>(
      `SELECT prompt, active FROM seo_ai_prompts WHERE id = $1`,
      [id],
    );
    if (!before.rows[0]) throw notFound("That prompt no longer exists.");
    if (parsed.data.active === true && !before.rows[0].active && (await countActivePrompts()) >= MAX_ACTIVE_PROMPTS) {
      throw conflict(`Up to ${MAX_ACTIVE_PROMPTS} prompts can be tracked. Pause one first.`);
    }
    const r = await pool.query(
      `UPDATE seo_ai_prompts SET prompt = COALESCE($2, prompt), active = COALESCE($3, active), updated_at = now()
        WHERE id = $1 RETURNING id, prompt, active`,
      [id, parsed.data.prompt ?? null, parsed.data.active ?? null],
    );
    await recordAdminAction({
      req,
      action: "seo.ai_prompt.update",
      entityType: "seo_ai_prompt",
      entityId: id,
      before: before.rows[0],
      after: r.rows[0],
    });
    res.json(r.rows[0]);
  }),
);

adminTrafficSeoRouter.delete(
  "/ai-citations/prompts/:id",
  manage,
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const r = await pool.query(`DELETE FROM seo_ai_prompts WHERE id = $1 RETURNING prompt`, [id]);
    if (!r.rows[0]) throw notFound("That prompt no longer exists.");
    await recordAdminAction({ req, action: "seo.ai_prompt.delete", entityType: "seo_ai_prompt", entityId: id, before: r.rows[0] });
    res.status(204).end();
  }),
);

adminTrafficSeoRouter.post(
  "/ai-citations/run",
  manage,
  asyncHandler(async (req, res) => {
    if (!aiCitationsConfigured().configured) throw serviceUnavailable("OpenAI isn't set up on this server (OPENAI_API_KEY).");
    const promptId = Number(req.body?.promptId);
    const jobId = await enqueue({
      kind: "seo.aiCitations",
      payload: Number.isInteger(promptId) && promptId > 0 ? { promptIds: [promptId] } : {},
      dedupeKey: Number.isInteger(promptId) && promptId > 0 ? `seo.aiCitations:${promptId}` : "seo.aiCitations:manual",
      maxAttempts: 1,
    });
    await recordAdminAction({
      req,
      action: "seo.ai_citations.run",
      entityType: "seo_ai_prompt",
      entityId: Number.isInteger(promptId) && promptId > 0 ? promptId : "all",
    });
    res.status(202).json({ queued: jobId !== null, jobId, alreadyQueued: jobId === null });
  }),
);
