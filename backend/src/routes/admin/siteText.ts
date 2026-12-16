import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, conflict, notFound } from "../../utils/httpError";
import { requirePermission } from "../../services/permissions";
import { recordAdminAction } from "../../services/adminAudit";
import {
  countChanges,
  invalidateSiteTextCache,
  isSiteTextPage,
  validateOverrides,
} from "../../services/siteText";

/**
 * Admin > Website > Website text.
 *
 *   GET    /                       every page: changes waiting, last publish
 *   GET    /:page                  the working copy, the live copy, the history
 *   PUT    /:page                  save the working copy (never touches the site)
 *   POST   /:page/publish          put the working copy live
 *   POST   /:page/restore/:id      put an earlier version live again ("undo");
 *                                   `original` puts back the words the site shipped with
 *   DELETE /:page                  throw the working copy away
 *
 * Mounted behind requireAuth + moduleGate("website"); going live additionally
 * needs `website.publish`, the same rule as the page builder.
 */
export const siteTextAdminRouter = Router();
siteTextAdminRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

function pageParam(value: string): string {
  if (!isSiteTextPage(value)) throw notFound("That page can't be edited here yet.");
  return value;
}

function adminEmail(req: { user?: { email?: string } }): string {
  return (req.user?.email ?? "").slice(0, 320);
}

siteTextAdminRouter.get("/", asyncHandler(async (_req, res) => {
  const result = await pool.query(
    `SELECT p.page_key AS page,
            d.revision, d.updated_at AS "draftUpdatedAt",
            COALESCE((SELECT count(*) FROM jsonb_object_keys(d.overrides)), 0)::int AS "draftChanges",
            v.published_at AS "publishedAt", COALESCE(v.change_count, 0) AS "publishedChanges",
            (d.overrides IS DISTINCT FROM COALESCE(v.overrides, '{}'::jsonb)) AND d.page_key IS NOT NULL AS "hasUnpublished"
       FROM (SELECT page_key FROM site_text_drafts UNION SELECT page_key FROM site_text_versions) p
       LEFT JOIN site_text_drafts d ON d.page_key = p.page_key
       LEFT JOIN LATERAL (
         SELECT overrides, published_at, change_count FROM site_text_versions
          WHERE page_key = p.page_key ORDER BY id DESC LIMIT 1
       ) v ON true
      ORDER BY p.page_key`,
  );
  res.json(result.rows);
}));

async function pageState(page: string) {
  const [draft, versions] = await Promise.all([
    pool.query(
      `SELECT overrides, revision, updated_at AS "updatedAt", updated_by AS "updatedBy"
         FROM site_text_drafts WHERE page_key = $1`,
      [page],
    ),
    pool.query(
      `SELECT id, overrides, change_count AS "changeCount", published_at AS "publishedAt",
              published_by AS "publishedBy", restored_from AS "restoredFrom"
         FROM site_text_versions WHERE page_key = $1 ORDER BY id DESC LIMIT 30`,
      [page],
    ),
  ]);
  const live = versions.rows[0] ?? null;
  return {
    page,
    draft: draft.rows[0] ?? { overrides: live?.overrides ?? {}, revision: 0, updatedAt: null, updatedBy: null },
    live: live ? { id: live.id, overrides: live.overrides, publishedAt: live.publishedAt } : null,
    history: versions.rows.map(({ overrides: _overrides, ...row }) => row),
  };
}

siteTextAdminRouter.get("/:page", asyncHandler(async (req, res) => {
  res.json(await pageState(pageParam(req.params.page)));
}));

const saveSchema = z.object({
  revision: z.number().int().min(0),
  overrides: z.record(z.string(), z.unknown()),
});

siteTextAdminRouter.put("/:page", asyncHandler(async (req, res) => {
  const page = pageParam(req.params.page);
  const body = saveSchema.safeParse(req.body);
  if (!body.success) throw badRequest("The changes could not be read. Reload the page and try again.");
  const checked = validateOverrides(body.data.overrides);
  if (!checked.ok) throw badRequest(checked.error);
  const json = JSON.stringify(checked.overrides);
  const result = body.data.revision === 0
    ? await pool.query(
      `INSERT INTO site_text_drafts (page_key, overrides, updated_by) VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (page_key) DO NOTHING RETURNING revision`,
      [page, json, adminEmail(req)],
    )
    : await pool.query(
      `UPDATE site_text_drafts SET overrides = $2::jsonb, revision = revision + 1, updated_at = now(), updated_by = $3
        WHERE page_key = $1 AND revision = $4 RETURNING revision`,
      [page, json, adminEmail(req), body.data.revision],
    );
  if (!result.rows[0]) {
    throw conflict("These words were changed in another window. Reload the page to see the latest before saving.");
  }
  res.json(await pageState(page));
}));

siteTextAdminRouter.delete("/:page", asyncHandler(async (req, res) => {
  const page = pageParam(req.params.page);
  await pool.query("DELETE FROM site_text_drafts WHERE page_key = $1", [page]);
  res.json(await pageState(page));
}));

const publishSchema = z.object({ revision: z.number().int().min(1) });

siteTextAdminRouter.post(
  "/:page/publish",
  requirePermission("website.publish"),
  asyncHandler(async (req, res) => {
    const page = pageParam(req.params.page);
    const body = publishSchema.safeParse(req.body);
    if (!body.success) throw badRequest("Save your changes before publishing.");
    const client = await pool.connect();
    let before: unknown = null;
    let after: unknown = null;
    try {
      await client.query("BEGIN");
      const draft = await client.query(
        "SELECT overrides FROM site_text_drafts WHERE page_key = $1 AND revision = $2 FOR UPDATE",
        [page, body.data.revision],
      );
      if (!draft.rows[0]) {
        throw conflict("These words were changed in another window. Reload the page before publishing.");
      }
      // Re-checked at publish: a draft saved under an older rule never goes live unchecked.
      const checked = validateOverrides(draft.rows[0].overrides);
      if (!checked.ok) throw badRequest(checked.error);
      const previous = await client.query(
        "SELECT overrides FROM site_text_versions WHERE page_key = $1 ORDER BY id DESC LIMIT 1",
        [page],
      );
      before = previous.rows[0]?.overrides ?? {};
      after = checked.overrides;
      await client.query(
        `INSERT INTO site_text_versions (page_key, overrides, change_count, published_by)
         VALUES ($1, $2::jsonb, $3, $4)`,
        [page, JSON.stringify(checked.overrides), countChanges(checked.overrides), adminEmail(req)],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    invalidateSiteTextCache();
    await recordAdminAction({ req, action: "website_text.publish", entityType: "website_text", entityId: page, before, after });
    res.json(await pageState(page));
  }),
);

siteTextAdminRouter.post(
  "/:page/restore/:versionId",
  requirePermission("website.publish"),
  asyncHandler(async (req, res) => {
    const page = pageParam(req.params.page);
    // "original" puts back the words the site ships with: a version with no edits.
    const original = req.params.versionId === "original";
    const versionId = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).safeParse(req.params.versionId);
    if (!original && !versionId.success) throw badRequest("Unknown version");
    const source = original
      ? { rows: [{ overrides: {} }] }
      : await pool.query(
        "SELECT overrides FROM site_text_versions WHERE page_key = $1 AND id = $2",
        [page, versionId.data],
      );
    if (!source.rows[0]) throw notFound("That version no longer exists.");
    const checked = validateOverrides(source.rows[0].overrides);
    if (!checked.ok) throw badRequest(checked.error);
    const json = JSON.stringify(checked.overrides);
    const previous = await pool.query(
      "SELECT overrides FROM site_text_versions WHERE page_key = $1 ORDER BY id DESC LIMIT 1",
      [page],
    );
    await pool.query(
      `INSERT INTO site_text_versions (page_key, overrides, change_count, published_by, restored_from)
       VALUES ($1, $2::jsonb, $3, $4, $5)`,
      [page, json, countChanges(checked.overrides), adminEmail(req), original ? null : versionId.data],
    );
    // The working copy follows the restore, so the next edit starts from what is live.
    await pool.query(
      `INSERT INTO site_text_drafts (page_key, overrides, updated_by) VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (page_key) DO UPDATE SET overrides = EXCLUDED.overrides, revision = site_text_drafts.revision + 1,
         updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [page, json, adminEmail(req)],
    );
    invalidateSiteTextCache();
    await recordAdminAction({
      req, action: "website_text.restore", entityType: "website_text", entityId: page,
      before: previous.rows[0]?.overrides ?? {}, after: checked.overrides,
    });
    res.json(await pageState(page));
  }),
);
