import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { LINK_IN_BIO_PREVIEW, loadPublicLinkInBio } from "../../services/linkInBio";

/**
 * GET /api/link-in-bio[?preview=v2] — the same shape the SSR loader embeds in
 * /link-in-bio (services/linkInBio.ts). Visible buttons only; nothing of the
 * new design until it is published or previewed. Short public cache: the
 * page itself is server-rendered, this only serves client-side navigation.
 */
export const linkInBioRouter = Router();

linkInBioRouter.get("/link-in-bio", asyncHandler(async (req, res) => {
  const preview = req.query.preview === LINK_IN_BIO_PREVIEW;
  res.set("Cache-Control", preview ? "private, no-store" : "public, max-age=60");
  res.json(await loadPublicLinkInBio(preview));
}));
