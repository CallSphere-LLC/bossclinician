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
  getPage,
  listButtons,
  orderSchema,
  pageUpdateSchema,
  reorderButtons,
  updateButton,
  updatePage,
} from "../../services/linkInBio";

/**
 * Admin > Website > Link in bio (migration 291).
 *
 *   GET    /             headline, publish state and every button (hidden ones too)
 *   PUT    /page         { headline }
 *   PUT    /publish      { published }; needs website.publish (audited)
 *   POST   /buttons      add a button (goes to the end)
 *   PUT    /buttons/order  { ids } in display order
 *   PUT    /buttons/:id  label, description, url, visible, featured
 *   DELETE /buttons/:id
 *
 * Mounted behind requireAuth + moduleGate("website"). Until the page is
 * published, edits only show at /link-in-bio?preview=v2; after, they are live.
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
  res.json({ page, buttons });
}));

linkInBioAdminRouter.put("/page", asyncHandler(async (req, res) => {
  const { headline } = parse(pageUpdateSchema.pick({ headline: true }), req.body);
  res.json(await updatePage({ headline }, adminEmail(req)));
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

linkInBioAdminRouter.post("/buttons", asyncHandler(async (req, res) => {
  const input = parse(buttonInputSchema, req.body);
  try {
    res.status(201).json(await createButton(input));
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw conflict("Another button already uses that key.");
    throw err;
  }
}));

linkInBioAdminRouter.put("/buttons/order", asyncHandler(async (req, res) => {
  const { ids } = parse(orderSchema, req.body);
  if (new Set(ids).size !== ids.length) throw badRequest("Each button can appear once.");
  res.json(await reorderButtons(ids));
}));

linkInBioAdminRouter.put("/buttons/:id", asyncHandler(async (req, res) => {
  const button = await updateButton(idParam(req.params.id), parse(buttonUpdateSchema, req.body));
  if (!button) throw notFound("That button no longer exists.");
  res.json(button);
}));

linkInBioAdminRouter.delete("/buttons/:id", asyncHandler(async (req, res) => {
  if (!(await deleteButton(idParam(req.params.id)))) throw notFound("That button no longer exists.");
  res.status(204).end();
}));
