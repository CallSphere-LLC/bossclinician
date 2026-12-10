import { Router } from "express";
import { z } from "zod";
import sanitizeHtml from "sanitize-html";
import { pool } from "../../db/pool";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, conflict } from "../../utils/httpError";
import { requirePermission } from "../../services/permissions";
import { isWebsitePageKey } from "../../services/websitePublications";
import { buildOfferView, loadPublishedOffer } from "../public/offers";

const surfaces = new Set(["sales", "checkout", "confirmation", "email"]);

function draftKey(page: string, surface: string) {
  if (!isWebsitePageKey(page) || !surfaces.has(surface) || (page.startsWith("custom:") && surface !== "sales")) {
    throw badRequest("Unknown website draft");
  }
  return page + "/" + surface;
}
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i).optional();
const websiteColors = z.object({
  background: hexColor,
  text: hexColor,
  heading: hexColor,
  buttonBackground: hexColor,
  buttonText: hexColor,
  border: hexColor,
});
const pageColors = websiteColors.extend({ titleBackground: hexColor, titleText: hexColor });

const sectionSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(["text", "html", "image", "gallery", "video", "offer", "roadmap", "resources", "faq", "button", "calculator"]),
  heading: z.string().max(200),
  body: z.string().max(200000),
  media: z.string().max(4000),
  alt: z.string().max(300),
  label: z.string().max(120),
  destination: z.string().max(2000),
  appearance: z.enum(["ivory", "tinted", "dark"]).optional(),
  colors: websiteColors.optional(),
}).refine((section) => section.kind === "html" || section.body.length <= 6000, {
  path: ["body"], message: "Section text must be at most 6000 characters",
});
const saveSchema = z.object({
  revision: z.number().int().min(0),
  title: z.string().max(200),
  placement: z.enum(["before", "after", "replace"]).optional(),
  colors: pageColors.optional(),
  sections: z.array(sectionSchema).max(40).refine(
    (sections) => new Set(sections.map((section) => section.id)).size === sections.length,
    "Section IDs must be unique",
  ),
});

const publicationFields = 'published_revision AS "publishedRevision", published_at AS "publishedAt"';

export const websiteDraftsRouter = Router();
websiteDraftsRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

websiteDraftsRouter.get("/", asyncHandler(async (_req, res) => {
  const result = await pool.query(
    `SELECT split_part(draft_key, '/', 1) AS page, document->>'title' AS title
       FROM website_drafts WHERE draft_key LIKE 'custom:%/sales' ORDER BY draft_key`,
  );
  res.json(result.rows);
}));

websiteDraftsRouter.get("/:page/:surface", asyncHandler(async (req, res) => {
  const key = draftKey(req.params.page, req.params.surface);
  const result = await pool.query(
    `SELECT document, revision, updated_at AS "updatedAt", ${publicationFields} FROM website_drafts WHERE draft_key = $1`,
    [key],
  );
  const row = result.rows[0];
  res.json(row ? draftResponse(row) : null);
}));

websiteDraftsRouter.put("/:page/:surface", asyncHandler(async (req, res) => {
  const key = draftKey(req.params.page, req.params.surface);
  const payload = saveSchema.safeParse(req.body);
  if (!payload.success) throw badRequest("Invalid website draft");
  const { revision, ...document } = payload.data;
  const result = revision === 0
    ? await pool.query(
      `INSERT INTO website_drafts (draft_key, document) VALUES ($1, $2)
       ON CONFLICT (draft_key) DO NOTHING RETURNING revision, updated_at AS "updatedAt", ${publicationFields}`,
      [key, JSON.stringify(document)],
    )
    : await pool.query(
      `UPDATE website_drafts SET document = $2, revision = revision + 1, updated_at = now()
       WHERE draft_key = $1 AND revision = $3 RETURNING revision, updated_at AS "updatedAt", ${publicationFields}`,
      [key, JSON.stringify(document), revision],
    );
  if (!result.rows[0]) throw conflict("This draft changed in another session. Reload it before saving.");
  res.json({ ...document, ...result.rows[0] });
}));

function draftResponse(row: {
  document: Record<string, unknown>;
  revision: number;
  updatedAt: string;
  publishedRevision: number | null;
  publishedAt: string | null;
}) {
  const { document, ...metadata } = row;
  return { ...document, ...metadata };
}

const publicationSchema = z.object({
  revision: z.number().int().positive(),
  publishedRevision: z.number().int().positive().nullable(),
  action: z.enum(["publish", "withdraw"]),
});

type CheckoutPrice = {
  amountCents: number;
  depositCents: number;
  billing: { planTotalCents?: number; finalInstallmentCents?: number };
};

/** Compare the Club's website price cards against public checkout quotes. */
async function assertClubPricesMatchCheckout(revision: number): Promise<void> {
  const result = await pool.query<{ document: z.infer<typeof saveSchema> }>(
    "SELECT document FROM website_drafts WHERE draft_key = 'club/sales' AND revision = $1",
    [revision],
  );
  const document = result.rows[0]?.document;
  if (document?.placement !== "replace") return;
  const cards = document.sections.flatMap(section => {
    if (section.kind !== "html") return [];
    return [...section.body.matchAll(/<article\b([^>]*)>([\s\S]*?)<\/article\s*>/gi)]
      .filter(([, attrs]) => /\bclass\s*=\s*["'][^"']*\bbc-pricecard\b[^"']*["']/i.test(attrs))
      .map(([, , html]) => {
        const text = sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} });
        return [...text.matchAll(/\$\s*(\d[\d,]*(?:\.\d{1,2})?)/g)]
          .map(([, amount]) => Math.round(Number(amount.replace(/,/g, "")) * 100));
      })
      .filter(amounts => amounts.length > 0);
  });
  if (!cards.length) return;
  const offer = await loadPublishedOffer("the-club");
  const view = offer && await buildOfferView(offer, null);
  const options = (view?.pricingOptions ?? []) as CheckoutPrice[];
  const matches = cards.every(card => options.some(option => card.every(amount =>
    [option.amountCents, option.depositCents, option.billing.planTotalCents, option.billing.finalInstallmentCents].includes(amount),
  )));
  if (!matches) {
    throw conflict("The Club sales-page prices differ from live checkout. Compare the payment options in Preview checkout before publishing.");
  }
}

websiteDraftsRouter.post(
  "/:page/sales/publication",
  requirePermission("website.publish"),
  asyncHandler(async (req, res) => {
    const payload = publicationSchema.safeParse(req.body);
    if (!isWebsitePageKey(req.params.page) || !payload.success) throw badRequest("Invalid publication request");
    const { revision, publishedRevision, action } = payload.data;
    const publish = action === "publish";
    if (publish && req.params.page === "club") await assertClubPricesMatchCheckout(revision);
    const result = await pool.query(
      `UPDATE website_drafts SET
         published_document = CASE WHEN $4 THEN document ELSE NULL END,
         published_revision = CASE WHEN $4 THEN revision ELSE NULL END,
         published_at = CASE WHEN $4 THEN now() ELSE NULL END
       WHERE draft_key = $1 AND revision = $2 AND published_revision IS NOT DISTINCT FROM $3::integer
         AND (NOT $4 OR (length(btrim(document->>'title')) > 0 AND jsonb_array_length(document->'sections') > 0))
       RETURNING document, revision, updated_at AS "updatedAt", ${publicationFields}`,
      [req.params.page + "/sales", revision, publishedRevision, publish],
    );
    if (!result.rows[0]) throw conflict("Reload the draft before publishing, and make sure it has a title and at least one section.");
    res.json(draftResponse(result.rows[0]));
  }),
);

websiteDraftsRouter.get("/:page/sales/history", asyncHandler(async (req, res) => {
  const key = draftKey(req.params.page, "sales");
  const result = await pool.query(
    `SELECT revision, published_at AS "publishedAt" FROM website_publication_history
     WHERE draft_key = $1 ORDER BY revision DESC`, [key],
  );
  res.json(result.rows);
}));

websiteDraftsRouter.get("/:page/sales/history/:revision", asyncHandler(async (req, res) => {
  const key = draftKey(req.params.page, "sales");
  const revision = z.coerce.number().int().positive().max(2147483647).safeParse(req.params.revision);
  if (!revision.success) throw badRequest("Invalid revision");
  const result = await pool.query(
    "SELECT document FROM website_publication_history WHERE draft_key = $1 AND revision = $2",
    [key, revision.data],
  );
  if (!result.rows.length) throw badRequest("Unknown published version");
  res.json(result.rows[0].document);
}));
