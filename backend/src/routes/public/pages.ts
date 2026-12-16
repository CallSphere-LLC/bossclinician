import { loadPublishedSiteText } from "../../services/siteText";
import { loadWebsitePublication, isWebsitePageKey } from "../../services/websitePublications";
import { Router } from "express";
import { pool } from "../../db/pool";
import { rowToCamel } from "../../utils/case";
import { asyncHandler } from "../../utils/asyncHandler";
import { notFound } from "../../utils/httpError";
import { Page } from "../../types";

export const pagesRouter = Router();

pagesRouter.get(
  "/pages/:slug",
  asyncHandler(async (req, res) => {
    const res_ = await pool.query("SELECT * FROM pages WHERE slug = $1", [req.params.slug]);
    if (res_.rows.length === 0) throw notFound("Page not found");
    res.json(rowToCamel<Page>(res_.rows[0]));
  })
);

pagesRouter.get(
  "/website-publications/:page",
  asyncHandler(async (req, res) => {
    if (!isWebsitePageKey(req.params.page)) throw notFound("Page not found");
    res.set("Cache-Control", "public, max-age=0, must-revalidate");
    res.json(await loadWebsitePublication(req.params.page));
  })
);

/**
 * The owner's published "Website text" edits, for a public page the server did
 * not render. Server-rendered pages carry the same object in their payload.
 */
pagesRouter.get(
  "/site-text",
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "public, max-age=0, must-revalidate");
    res.json(await loadPublishedSiteText());
  })
);
