import { Router } from "express";
import type { ZodTypeAny, z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, conflict, notFound } from "../../utils/httpError";
import { requirePermission } from "../../services/permissions";
import { recordAdminAction } from "../../services/adminAudit";
import {
  buttonInputSchema,
  buttonUpdateSchema,
  createButton,
  deleteButton,
  discardDraft,
  DraftConflict,
  DraftInvalid,
  getDraft,
  getPage,
  listButtons,
  orderSchema,
  pageUpdateSchema,
  publishDraft,
  reorderButtons,
  updateButton,
  updatePage,
} from "../../services/linkInBio";

/**
 * Admin > Website > Link in bio (migration 291).
 *
 *   GET    /               live page + buttons, the draft (or a copy of live) and hasDraft
 *   PUT    /page           { headline?, design? }            -> draft
 *   PUT    /publish        { published }: the site-wide switch; website.publish (audited)
 *   POST   /draft/publish  copy the draft live, clear it; website.publish (audited)
 *   DELETE /draft          discard unpublished changes (audited)
 *   POST   /buttons        add a button (end of the list)    -> draft
 *   PUT    /buttons/order  { ids } in display order          -> draft
 *   PUT    /buttons/:id    label, description, url, visible, featured -> draft
 *   DELETE /buttons/:id                                      -> draft
 *
 * Mounted behind requireAuth + moduleGate("website"). Edits (migration 292)
 * never touch the live page: they show at /link-in-bio?preview=v2 until
 * "Publish changes".
 */
export const linkInBioAdminRouter = Router();
linkInBioAdminRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

function adminEmail(req: { user?: { email?: string } }): string {
  return (req.user?.email ?? "").slice(0, 320);
}

function parse<S extends ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest("Please check the highlighted fields.", { fieldErrors: result.error.flatten().fieldErrors });
  return result.data;
}

function idParam(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw notFound("That button no longer exists.");
  return id;
}

linkInBioAdminRouter.get("/", asyncHandler(async (_req, res) => {
  const [page, buttons] = await Promise.all([getPage(), listButtons()]);
  const draft = page.draft ?? (await getDraft());
  const { draft: _stored, ...live } = page;
  res.json({ page: live, buttons, draft, hasDraft: page.draft !== null });
}));

linkInBioAdminRouter.put("/page", asyncHandler(async (req, res) => {
  const { headline, design } = parse(pageUpdateSchema.pick({ headline: true, design: true }), req.body);
  res.json(await updatePage({ headline, design }, adminEmail(req)));
}));

// Going live (or back) is a publish: the same permission as Website text.
linkInBioAdminRouter.put("/publish", requirePermission("website.publish"), asyncHandler(async (req, res) => {
  const { published } = parse(pageUpdateSchema.required({ published: true }).pick({ published: true }), req.body);
  const before = await getPage();
  const page = await updatePage({ published }, adminEmail(req));
  if (before.published !== page.published) {
    await recordAdminAction({
      req,
      action: page.published ? "link_in_bio.publish" : "link_in_bio.unpublish",
      entityType: "link_in_bio",
      entityId: "page",
      before: { published: before.published },
      after: { published: page.published },
    });
  }
  res.json(page);
}));

linkInBioAdminRouter.post("/draft/publish", requirePermission("website.publish"), asyncHandler(async (req, res) => {
  let result;
  try {
    result = await publishDraft(adminEmail(req));
  } catch (err) {
    if (err instanceof DraftInvalid) throw badRequest(err.message);
    if ((err as { code?: string }).code === "23514") throw badRequest("One of the buttons has a value the page can't accept. Please check each button.");
    throw err;
  }
  if (!result) throw conflict("There are no unpublished changes.");
  await recordAdminAction({
    req,
    action: "link_in_bio.publish_changes",
    entityType: "link_in_bio",
    entityId: "page",
    before: result.before,
    after: result.after,
  });
  res.json(await getPage());
}));

linkInBioAdminRouter.delete("/draft", asyncHandler(async (req, res) => {
  const before = (await getPage()).draft;
  if (!(await discardDraft(adminEmail(req)))) throw conflict("There are no unpublished changes.");
  await recordAdminAction({
    req,
    action: "link_in_bio.discard_changes",
    entityType: "link_in_bio",
    entityId: "page",
    before,
    after: null,
  });
  res.status(204).end();
}));

linkInBioAdminRouter.post("/buttons", asyncHandler(async (req, res) => {
  const input = parse(buttonInputSchema, req.body);
  try {
    res.status(201).json(await createButton(input, adminEmail(req)));
  } catch (err) {
    if (err instanceof DraftConflict) throw conflict(err.message);
    throw err;
  }
}));

linkInBioAdminRouter.put("/buttons/order", asyncHandler(async (req, res) => {
  const { ids } = parse(orderSchema, req.body);
  if (new Set(ids).size !== ids.length) throw badRequest("Each button can appear once.");
  res.json(await reorderButtons(ids, adminEmail(req)));
}));

linkInBioAdminRouter.put("/buttons/:id", asyncHandler(async (req, res) => {
  const button = await updateButton(idParam(req.params.id), parse(buttonUpdateSchema, req.body), adminEmail(req));
  if (!button) throw notFound("That button no longer exists.");
  res.json(button);
}));

linkInBioAdminRouter.delete("/buttons/:id", asyncHandler(async (req, res) => {
  if (!(await deleteButton(idParam(req.params.id), adminEmail(req)))) throw notFound("That button no longer exists.");
  res.status(204).end();
}));
