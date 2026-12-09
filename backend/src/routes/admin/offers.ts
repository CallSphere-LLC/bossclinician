import { Router } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { partialUpdate } from "../../validation/partialUpdate";
import { pool } from "../../db/pool";
import { rowToCamel, rowsToCamel } from "../../utils/case";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, notFound } from "../../utils/httpError";
import { deliverManualGrant } from "../../services/purchaseDelivery";
import { recordAdminAction } from "../../services/adminAudit";
import { readSetting } from "../../services/settings";
import { env } from "../../config/env";
import { grantOfferAccess, revokeOfferAccess } from "../../services/access";
import {
  SALE_DEADLINE_LINK_REASON,
  createOfferPaymentLink,
  deactivateOfferPaymentLink,
  deactivateRepricedPaymentLinks,
  listOfferPaymentLinks,
  paymentLinkSupport,
} from "../../services/paymentLinks";
import {
  deadlinePassed,
  formatEndsLabel,
  offerCheckoutPath,
  offerDeadline,
  safeSitePath,
} from "../../services/offerDeadline";
import { siteTimeZone } from "../../services/siteTime";
import { tierForSlug, type PricePhase } from "../../services/loungeSeats";
import { REPORTABLE_ORDER } from "../../services/reports/orderExclusion";
import type { BillingInterval, PricingType } from "../../services/pricing";
import {
  bumpCreateSchema,
  bumpUpdateSchema,
  idParamSchema,
  offerCreateSchema,
  offerGrantSchema,
  offerListQuerySchema,
  offerPricingIssue,
  offerProductAttachSchema,
  offerRevokeSchema,
  offerUpdateSchema,
  upsellCreateSchema,
  upsellUpdateSchema,
  type CommerceIssue,
  type OfferPricingShape,
} from "../../validation/commerceSchemas";

/**
 * Offers — a product at a price. Mounted at /admin/offers.
 *
 * Kajabi runs this business on 20 products behind 57 offers, and everything here
 * exists to make that one-to-many real: the same Fully Booked Toolkit sold at
 * full price, inside a bundle, on a payment plan and as a Black Friday deal is
 * four rows in this table pointing at one row in `products`.
 */
export const adminOffersRouter = Router();

/* ------------------------------------------------------------------- shared */

// A type alias rather than an interface so a row can be handed straight to
// rowToCamel — only aliases carry the implicit index signature it asks for.
type OfferRow = {
  id: number;
  title: string;
  /** Kajabi's "Internal Title" — admin-only; '' means the list shows `title`. */
  internal_title: string;
  slug: string;
  status: string;
  description: string;
  checkout_headline: string;
  thumbnail_url: string;
  currency: string;
  pricing_type: PricingType;
  amount_cents: number;
  base_price_active?: boolean;
  deposit_cents: number;
  sales_start_at?: string | null;
  /** The offer's sale deadline (migration 231). Null: no deadline. */
  sales_end_at?: string | null;
  /** Where visitors go once the sale has ended: another offer, or a path on this site. */
  after_close_offer_id?: number | null;
  after_close_path?: string;
  show_countdown?: boolean;
  min_amount_cents: number;
  interval: BillingInterval | null;
  interval_count: number;
  installment_count: number | null;
  trial_days: number;
  collect_tax: boolean;
  collect_address: boolean;
  collect_phone: boolean;
  custom_fields: unknown;
  terms_url: string;
  require_terms: boolean;
  redirect_url: string;
  thank_you_page_id: string | null;
  access_expires_after_days: number | null;
  send_welcome_email: boolean;
  allow_gifting: boolean;
  show_in_cart: boolean;
  welcome_next_steps: string;
  stripe_price_id: string | null;
  stripe_product_id: string | null;
  created_at: string;
  updated_at: string;
};

type PricingOptionRow = {
  id: number;
  offer_id: number;
  label: string;
  pricing_type: PricingType;
  amount_cents: number;
  deposit_cents: number;
  plan_total_cents?: number | null;
  balance_due_by?: string | null;
  sales_start_at?: string | null;
  sales_end_at?: string | null;
  min_amount_cents: number;
  currency: string;
  interval: BillingInterval | null;
  interval_count: number;
  installment_count: number | null;
  trial_days: number;
  recommended: boolean;
  active: boolean;
  price_phase?: PricePhase | null;
  stripe_price_id: string | null;
  stripe_product_id: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
};

const OFFER_COLUMNS = `o.id, o.title, o.internal_title, o.slug, o.status, o.description, o.checkout_headline,
       o.thumbnail_url, o.currency, o.pricing_type, o.amount_cents, o.base_price_active, o.deposit_cents, o.min_amount_cents,
       o.interval, o.interval_count, o.installment_count, o.trial_days, o.collect_tax,
       o.collect_address, o.collect_phone, o.custom_fields, o.terms_url, o.require_terms,
       o.redirect_url, o.thank_you_page_id, o.access_expires_after_days,
       o.send_welcome_email, o.welcome_next_steps, o.allow_gifting, o.show_in_cart,
       o.stripe_price_id, o.stripe_product_id, o.created_at, o.updated_at,
       o.sales_end_at, o.after_close_offer_id, o.after_close_path, o.show_countdown`;

/* ------------------------------------------------- sale deadline (mig. 231) */

/**
 * The offer's "Sale deadline and countdown" card. Parsed here, beside the
 * shared offer schema (validation/commerceSchemas.ts), which strips keys it
 * does not know: `salesEndAt`, `afterCloseOfferId`, `afterClosePath` and
 * `showCountdown`. Absent means unchanged; null or '' clears.
 *
 * `salesEndAt` must name an exact instant (ISO with "Z" or an offset). The
 * editor works in the site time zone and sends the instant; a bare
 * "2026-12-04T23:59" would be read in the server's zone, which is nobody's.
 */
const saleDeadlineSchema = z.object({
  salesEndAt: z
    .union([z.string().trim().max(64), z.null()])
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) return undefined;
      if (value === null || value === "") return null;
      const instant = new Date(value);
      if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(value) || Number.isNaN(instant.getTime())) {
        ctx.addIssue({ code: "custom", message: "Enter the date and time the sale ends." });
        return z.NEVER;
      }
      return instant.toISOString();
    }),
  afterCloseOfferId: z.number().int().positive().nullable().optional(),
  afterClosePath: z.string().trim().max(500).optional(),
  showCountdown: z.boolean().optional(),
});
type SaleDeadlinePatch = z.infer<typeof saleDeadlineSchema>;

function parseSaleDeadline(body: unknown): SaleDeadlinePatch {
  const source = (body ?? {}) as Record<string, unknown>;
  const parsed = saleDeadlineSchema.safeParse({
    salesEndAt: source.salesEndAt,
    afterCloseOfferId: source.afterCloseOfferId,
    afterClosePath: source.afterClosePath,
    showCountdown: source.showCountdown,
  });
  if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
  return parsed.data;
}

/**
 * Where visitors go after the sale: a page on this site or another offer,
 * never another website and never the offer itself. `offer` is null on create,
 * when there is no id or saved slug to compare against yet.
 */
async function assertSaleDeadlineValid(
  patch: SaleDeadlinePatch,
  offer: { id: number; slug: string } | null,
  slug: string,
): Promise<void> {
  const path = patch.afterClosePath;
  if (path !== undefined && path !== "") {
    if (safeSitePath(path) !== path) {
      throw issueError({
        field: "afterClosePath",
        message: 'Enter a page on this site, starting with "/" (for example /store). Links to other websites are not allowed here.',
      });
    }
    const ownCheckouts = [slug, offer?.slug].filter(Boolean).flatMap((own) => [`/checkout/${own}`, offerCheckoutPath(own as string)]);
    if (ownCheckouts.includes(path.split(/[?#]/)[0])) {
      throw issueError({
        field: "afterClosePath",
        message: "That is this offer's own checkout, which will be closed. Choose a different page.",
      });
    }
  }
  const fallbackId = patch.afterCloseOfferId;
  if (fallbackId !== undefined && fallbackId !== null) {
    if (offer && fallbackId === offer.id) {
      throw issueError({
        field: "afterCloseOfferId",
        message: "An offer cannot send visitors to itself once it ends. Choose a different offer.",
      });
    }
    const found = await pool.query(`SELECT 1 FROM offers WHERE id = $1`, [fallbackId]);
    if ((found.rows ?? []).length === 0) {
      throw issueError({ field: "afterCloseOfferId", message: "That offer no longer exists. Choose a different one." });
    }
  }
}

function instantOrNull(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * `salesEndLabel` ("Friday, December 4 at 11:59 PM PST", site time zone, ''
 * when none) and `saleClosed` beside each offer's raw `salesEndAt`, so the
 * list, the offer pickers and the email composer's countdown button all print
 * the same words the customer is shown.
 */
async function withSaleLabels<T extends Record<string, unknown>>(rows: T[]): Promise<(T & { salesEndLabel: string; saleClosed: boolean })[]> {
  // The zone is only looked up when some offer actually has a deadline.
  const timeZone = rows.some((row) => instantOrNull(row.salesEndAt as string | Date | null)) ? await siteTimeZone() : "";
  const now = new Date();
  return rows.map((row) => {
    const end = instantOrNull(row.salesEndAt as string | Date | null);
    return { ...row, salesEndLabel: end ? formatEndsLabel(end, timeZone) : "", saleClosed: deadlinePassed(end, now) };
  });
}

/**
 * Only orders that settled. A pending row is a checkout somebody started, and
 * counting those as purchases makes the offer nobody completes look like the
 * best seller on the site.
 *
 * Sales made on Kajabi before the move are `purchases` rows (source 'kajabi')
 * and never had an order here, so they are added on top: without them an offer
 * that sold dozens of times on Kajabi reads "Nobody yet". Counted per person,
 * because a Kajabi grant and a later payment are two cards for one buyer.
 */
const PURCHASE_COUNT = `((SELECT COUNT(*)::int FROM orders ord
                           WHERE ord.offer_id = o.id AND ord.status = 'paid'
                             AND ${REPORTABLE_ORDER("ord")})
                        + (SELECT COUNT(DISTINCT pur.contact_id)::int FROM purchases pur
                           WHERE pur.offer_id = o.id AND pur.source = 'kajabi')) AS purchase_count`;

/**
 * Nested JSON is built with camelCase keys in the query itself: `rowToCamel` is
 * shallow and would leave `thumbnail_url` untouched inside an aggregate.
 */
const OFFER_PRODUCTS_JSON = `COALESCE((
  SELECT json_agg(json_build_object(
           'id', p.id, 'slug', p.slug, 'title', p.title, 'kind', p.kind,
           'status', p.status, 'thumbnailUrl', p.thumbnail_url, 'sort', op.sort
         ) ORDER BY op.sort, p.title)
    FROM offer_products op
    JOIN products p ON p.id = op.product_id
   WHERE op.offer_id = o.id
), '[]'::json) AS products`;

function parseId(raw: string, label = "offer"): number {
  const parsed = idParamSchema.safeParse(raw);
  if (!parsed.success) throw badRequest(`Invalid ${label} id`);
  return parsed.data;
}

/** Answers a cross-field problem in the shape zod's own `flatten()` produces. */
function issueError(issue: CommerceIssue) {
  return badRequest(issue.message, { formErrors: [], fieldErrors: { [issue.field]: [issue.message] } });
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "23505";
}

/** Escapes the characters LIKE reads as syntax; the pattern is still a bind parameter. */
function likeLiteral(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

async function loadOffer(id: number, lockedClient?: PoolClient): Promise<OfferRow> {
  const result = await (lockedClient ?? pool).query<OfferRow>(
    `SELECT ${OFFER_COLUMNS} FROM offers o WHERE o.id = $1${lockedClient ? " FOR UPDATE" : ""}`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw notFound("Offer not found");
  return row;
}

/** In an edit, `undefined` means "unchanged" and `null` means "clear it". */
function patched<T>(incoming: T | undefined, current: T): T {
  return incoming === undefined ? current : incoming;
}

async function assertProductExists(productId: number): Promise<{ id: number; title: string }> {
  const found = await pool.query<{ id: number; title: string }>(
    `SELECT id, title FROM products WHERE id = $1`,
    [productId],
  );
  const row = found.rows[0];
  if (!row) throw issueError({ field: "productId", message: "That product no longer exists." });
  return row;
}

async function assertThankYouPageExists(slug: string | null): Promise<void> {
  if (slug === null) return;
  const found = await pool.query(`SELECT 1 FROM pages WHERE slug = $1`, [slug]);
  if (found.rowCount === 0) {
    throw issueError({ field: "thankYouPageId", message: `There is no page with the address "${slug}".` });
  }
}

/**
 * The title of a product this offer already hands over, or null.
 *
 * Bundles are expanded one level, matching what `grantOfferAccess` actually
 * delivers — looking only at the direct attachments would miss the common case,
 * where the offer sells a bundle and the bump sells something already inside it.
 */
async function grantedProductTitle(offerId: number, productId: number): Promise<string | null> {
  const result = await pool.query<{ title: string }>(
    `SELECT p.title
       FROM products p
      WHERE p.id = $2
        AND (EXISTS (SELECT 1 FROM offer_products op
                      WHERE op.offer_id = $1 AND op.product_id = p.id)
          OR EXISTS (SELECT 1 FROM offer_products op
                       JOIN product_bundle_items bi ON bi.bundle_product_id = op.product_id
                      WHERE op.offer_id = $1 AND bi.product_id = p.id))`,
    [offerId, productId],
  );
  return result.rows[0]?.title ?? null;
}

/** The same clash from the other side: a bump that already sells what is being attached. */
async function bumpedProductTitle(offerId: number, productId: number): Promise<string | null> {
  const result = await pool.query<{ title: string }>(
    `SELECT p.title
       FROM offer_bumps b
       JOIN products p ON p.id = b.product_id
      WHERE b.offer_id = $1
        AND (b.product_id = $2
          OR b.product_id IN (SELECT bi.product_id
                                FROM product_bundle_items bi
                               WHERE bi.bundle_product_id = $2))
      LIMIT 1`,
    [offerId, productId],
  );
  return result.rows[0]?.title ?? null;
}

const doubleChargeMessage = (title: string) =>
  `This offer already includes "${title}", so an order bump for it would charge the customer twice ` +
  `for the same thing. Remove it from one place or the other.`;

async function attachedProductCount(offerId: number): Promise<number> {
  const result = await pool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM offer_products WHERE offer_id = $1`,
    [offerId],
  );
  return result.rows[0]?.count ?? 0;
}

/**
 * Everything that has to be true before a customer can be shown a price.
 *
 * The product check is the one that matters. An offer with nothing attached is a
 * working checkout that takes money and grants nothing, and it looks entirely
 * normal in the editor until the first customer pays. The pricing rules are
 * re-run here as well as on write, because a draft can predate a tightened rule
 * and going live is the last moment before a real customer meets the price.
 */
async function assertPublishable(offerId: number, title: string, pricing: OfferPricingShape, basePriceActive = true): Promise<void> {
  if ((await attachedProductCount(offerId)) === 0) {
    throw badRequest(
      `"${title}" does not include any products yet, so a customer would pay and receive nothing. ` +
        `Add at least one product before publishing it.`,
    );
  }

  if (!basePriceActive) {
    await assertAlternativeCheckoutPrice(offerId);
    return;
  }
  const issue = offerPricingIssue(pricing);
  if (issue) throw issueError(issue);
}

function pricingShapeOf(row: OfferRow): OfferPricingShape {
  return {
    pricingType: row.pricing_type,
    amountCents: row.amount_cents,
    depositCents: row.deposit_cents,
    minAmountCents: row.min_amount_cents,
    interval: row.interval,
    installmentCount: row.installment_count,
    trialDays: row.trial_days,
  };
}

/* -------------------------------------------------------------------- reads */

adminOffersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = offerListQuerySchema.safeParse(req.query);
    if (!parsed.success) throw badRequest("Invalid query", parsed.error.flatten());
    const { q, status, pricingType } = parsed.data;

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (q) {
      params.push(`%${likeLiteral(q)}%`);
      clauses.push(
        `(o.title ILIKE $${params.length} OR o.internal_title ILIKE $${params.length} OR o.slug ILIKE $${params.length})`,
      );
    }
    if (status) {
      params.push(status);
      clauses.push(`o.status = $${params.length}`);
    }
    if (pricingType) {
      params.push(pricingType);
      clauses.push(`o.pricing_type = $${params.length}`);
    }

    const result = await pool.query(
      `SELECT ${OFFER_COLUMNS}, ${PURCHASE_COUNT}, ${OFFER_PRODUCTS_JSON}
         FROM offers o
         ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
        ORDER BY o.created_at DESC`,
      params,
    );

    // Each row carries salesEndAt, afterCloseOfferId, afterClosePath and
    // showCountdown, plus salesEndLabel and saleClosed: `?status=published` is
    // the list the "after it ends" picker and the email countdown picker read.
    res.json(await withSaleLabels(rowsToCamel(result.rows)));
  }),
);

adminOffersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);

    const result = await pool.query(
      `SELECT ${OFFER_COLUMNS}, ${PURCHASE_COUNT}, ${OFFER_PRODUCTS_JSON}
         FROM offers o WHERE o.id = $1`,
      [id],
    );
    const offer = result.rows[0];
    if (!offer) throw notFound("Offer not found");

    const [bumps, upsells, pricingOptions] = await Promise.all([
      pool.query(
        `SELECT b.id, b.offer_id, b.product_id, b.title, b.description, b.amount_cents,
                b.sort, b.created_at, b.updated_at, p.title AS product_title, p.kind AS product_kind
           FROM offer_bumps b
           JOIN products p ON p.id = b.product_id
          WHERE b.offer_id = $1
          ORDER BY b.sort, b.id`,
        [id],
      ),
      pool.query(
        `SELECT u.id, u.offer_id, u.step, u.upsell_offer_id, u.downsell_offer_id,
                u.headline, u.body, u.created_at, u.updated_at,
                up.title AS upsell_offer_title, down.title AS downsell_offer_title
           FROM offer_upsells u
           JOIN offers up        ON up.id = u.upsell_offer_id
           LEFT JOIN offers down ON down.id = u.downsell_offer_id
          WHERE u.offer_id = $1
          ORDER BY u.step`,
        [id],
      ),
      pool.query(
        `SELECT * FROM offer_pricing_options WHERE offer_id = $1 ORDER BY sort, id`,
        [id],
      ),
    ]);

    // Sale deadline card (migration 231): the deadline as a customer is shown
    // it, the fallback offer's name for the picker, and the zone the "Sale
    // ends" field is entered and displayed in.
    const fallbackId = (offer as OfferRow).after_close_offer_id ?? null;
    const [saleDeadline, afterCloseOffer, timeZone] = await Promise.all([
      offerDeadline(id, { anyStatus: true }),
      fallbackId === null
        ? Promise.resolve(null)
        : pool
            .query(`SELECT id, slug, title, status, sales_end_at FROM offers WHERE id = $1`, [fallbackId])
            .then((found) => (found.rows[0] ? rowToCamel(found.rows[0]) : null)),
      siteTimeZone(),
    ]);

    res.json({
      ...rowToCamel(offer),
      bumps: rowsToCamel(bumps.rows),
      upsells: rowsToCamel(upsells.rows),
      pricingOptions: rowsToCamel(pricingOptions.rows),
      saleDeadline,
      afterCloseOffer,
      siteTimeZone: timeZone,
      ...(await paymentLinksJson(id, offer as OfferRow, pricingOptions.rows as PricingOptionRow[])),
    });
  }),
);

/* ------------------------------------------------------ pricing options */

const pricingOptionSchema = z.object({
  label: z.string().trim().min(1).max(120),
  pricingType: z.enum(["one_time", "subscription", "payment_plan", "free", "pwyw"]),
  // The same $999,999.99 cap as the offer itself; the INT column would
  // otherwise answer a larger figure with a 500 instead of a field message.
  amountCents: z.number().int().min(0).max(99_999_999),
  depositCents: z.number().int().min(0).max(99_999_999).default(0),
  salesStartAt: z.string().datetime().nullable().default(null),
  salesEndAt: z.string().datetime().nullable().default(null),
  planTotalCents:z.number().int().min(1).max(99_999_999).nullable().default(null),
  balanceDueBy:z.iso.date().nullable().default(null),
  minAmountCents: z.number().int().min(0).max(99_999_999).default(0),
  interval: z.enum(["day", "week", "month", "year"]).nullable().default(null),
  intervalCount: z.number().int().min(1).max(365).default(1),
  installmentCount: z.number().int().min(2).max(60).nullable().default(null),
  trialDays: z.number().int().min(0).max(365).default(0),
  recommended: z.boolean().default(false),
  active: z.boolean().default(true),
  pricePhase: z.enum(["founding", "standard"]).nullable().default(null),
  sort: z.number().int().min(0).max(9999).default(0),
});

function assertPricingOption(input: z.infer<typeof pricingOptionSchema>): void {
  if (input.salesStartAt && input.salesEndAt && new Date(input.salesEndAt).getTime() <= new Date(input.salesStartAt).getTime()) throw badRequest("The closing date must be after the opening date.");
  if(input.planTotalCents !== null || input.balanceDueBy !== null) {
    if(!input.planTotalCents || !input.balanceDueBy || input.planTotalCents<=input.depositCents || input.depositCents<=0 || input.pricingType!=="payment_plan" || input.interval!=="month" || input.intervalCount!==1 || input.trialDays!==0) throw badRequest("A deadline plan needs a positive deposit, total above the deposit, payoff date, and monthly billing without a trial.");
    if(!input.salesEndAt || input.salesEndAt.slice(0,10)>=input.balanceDueBy) throw badRequest("Close new payment-plan enrollment before its payoff date.");
  }
  const issue = offerPricingIssue(input);
  if (issue) throw issueError(issue);
}

async function loadPricingOption(offerId: number, optionId: number, client: PoolClient): Promise<PricingOptionRow> {
  const result = await client.query<PricingOptionRow>(
    `SELECT * FROM offer_pricing_options WHERE id = $1 AND offer_id = $2`,
    [optionId, offerId],
  );
  if (!result.rows[0]) throw notFound("Payment option not found");
  return result.rows[0];
}

async function assertAlternativeCheckoutPrice(
  offerId: number,
  db: Pick<PoolClient, "query"> = pool,
  excludedOptionId: number | null = null,
  phase: PricePhase | null = null,
): Promise<void> {
  const result = await db.query(
    `SELECT id FROM offer_pricing_options
      WHERE offer_id = $1 AND id IS DISTINCT FROM $2::int AND active
        AND ($3::text IS NULL OR price_phase = $3)
        AND (sales_start_at IS NULL OR sales_start_at <= now())
        AND (sales_end_at IS NULL OR sales_end_at > now())
      LIMIT 1`,
    [offerId, excludedOptionId, phase],
  );
  if (result.rows.length) return;
  if (phase) throw badRequest(`Add another active ${phase} option before retiring the last one for that phase.`);
  throw badRequest("Keep one payment option available at checkout, or turn the main price back on.");
}

function assertLoungePrice(input: z.infer<typeof pricingOptionSchema>): void {
  const monthly = input.pricingType === "subscription" && input.interval === "month" && input.intervalCount === 1;
  if ((!monthly && input.pricingType !== "one_time") || input.trialDays || input.depositCents) {
    throw badRequest("Lounge options must be annual pay-in-full or monthly memberships with no trial or deposit.");
  }
}

function checkoutPriceInWindow(active: boolean, start?: string | null, end?: string | null): boolean {
  const now = Date.now();
  return active && (!start || new Date(start).getTime() <= now) && (!end || new Date(end).getTime() > now);
}

adminOffersRouter.post(
  "/:id/pricing-options",
  asyncHandler(async (req, res) => {
    const offerId = parseId(req.params.id);
    const parsed = pricingOptionSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payment option", parsed.error.flatten());
    assertPricingOption(parsed.data);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const offer = await loadOffer(offerId, client);
      const phased = tierForSlug(offer.slug) !== null;
      if (phased && !parsed.data.pricePhase) throw badRequest("Choose the founding or standard pricing phase.");
      if (!phased && parsed.data.pricePhase) throw badRequest("Only seat-managed Lounge offers use pricing phases.");
      if (phased) assertLoungePrice(parsed.data);
      if (parsed.data.recommended && parsed.data.active) {
        await client.query(
          `UPDATE offer_pricing_options SET recommended = false, updated_at = now()
            WHERE offer_id = $1 AND recommended = true`,
          [offerId],
        );
      }
      const result = await client.query<PricingOptionRow>(
        `INSERT INTO offer_pricing_options
           (offer_id, label, pricing_type, amount_cents, min_amount_cents, currency,
            interval, interval_count, installment_count, trial_days, recommended, active, sort, deposit_cents, sales_start_at, sales_end_at, plan_total_cents, balance_due_by, price_phase, minimum_months)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
        [offerId, parsed.data.label, parsed.data.pricingType, parsed.data.amountCents,
         parsed.data.minAmountCents, offer.currency, parsed.data.interval,
         parsed.data.intervalCount, parsed.data.installmentCount, parsed.data.trialDays,
         parsed.data.recommended && parsed.data.active, parsed.data.active, parsed.data.sort, parsed.data.depositCents, parsed.data.salesStartAt, parsed.data.salesEndAt, parsed.data.planTotalCents, parsed.data.balanceDueBy,
         parsed.data.pricePhase, phased && parsed.data.pricingType === "subscription" ? 6 : null],
      );
      await client.query("COMMIT");
      await recordAdminAction({ req, action: "offer.pricing_option_create", entityType: "offer", entityId: offerId, after: rowToCamel(result.rows[0]) });
      res.status(201).json(rowToCamel(result.rows[0]));
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

adminOffersRouter.put(
  "/:id/pricing-options/:optionId",
  asyncHandler(async (req, res) => {
    const offerId = parseId(req.params.id);
    const optionId = parseId(req.params.optionId, "payment option");
    const patch = partialUpdate(pricingOptionSchema).safeParse(req.body);
    if (!patch.success) throw badRequest("Invalid payment option", patch.error.flatten());
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const offer = await loadOffer(offerId, client);
      const before = await loadPricingOption(offerId, optionId, client);
      const phase = before.price_phase ?? null;
      if (patch.data.pricePhase !== undefined && patch.data.pricePhase !== phase) {
        throw badRequest("Create a new option to change the pricing phase.");
      }
      const next = pricingOptionSchema.parse({
        label: patch.data.label ?? before.label,
        pricingType: patch.data.pricingType ?? before.pricing_type,
        amountCents: patch.data.amountCents ?? before.amount_cents,
        depositCents: patch.data.depositCents ?? before.deposit_cents ?? 0,
        salesStartAt: patch.data.salesStartAt === undefined ? (before.sales_start_at ? new Date(before.sales_start_at).toISOString() : null) : patch.data.salesStartAt,
        salesEndAt: patch.data.salesEndAt === undefined ? (before.sales_end_at ? new Date(before.sales_end_at).toISOString() : null) : patch.data.salesEndAt,
        planTotalCents:patch.data.planTotalCents===undefined ? before.plan_total_cents ?? null : patch.data.planTotalCents,
        balanceDueBy:patch.data.balanceDueBy===undefined ? (before.balance_due_by ? new Date(before.balance_due_by).toISOString().slice(0,10) : null) : patch.data.balanceDueBy,
        minAmountCents: patch.data.minAmountCents ?? before.min_amount_cents,
        interval: patch.data.interval === undefined ? before.interval : patch.data.interval,
        intervalCount: patch.data.intervalCount ?? before.interval_count,
        installmentCount: patch.data.installmentCount === undefined ? before.installment_count : patch.data.installmentCount,
        trialDays: patch.data.trialDays ?? before.trial_days,
        recommended: patch.data.recommended ?? before.recommended,
        active: patch.data.active ?? before.active,
        sort: patch.data.sort ?? before.sort,
      });
      assertPricingOption(next);
      const repriced = next.pricingType !== before.pricing_type || next.amountCents !== before.amount_cents ||
        next.interval !== before.interval || next.intervalCount !== before.interval_count || next.depositCents !== before.deposit_cents ||
        next.installmentCount !== before.installment_count || next.trialDays !== before.trial_days ||
        next.planTotalCents !== (before.plan_total_cents ?? null) ||
        next.balanceDueBy !== (before.balance_due_by ? new Date(before.balance_due_by).toISOString().slice(0, 10) : null) ||
        next.salesStartAt !== (before.sales_start_at ? new Date(before.sales_start_at).toISOString() : null) ||
        next.salesEndAt !== (before.sales_end_at ? new Date(before.sales_end_at).toISOString() : null);

      if (phase && repriced) {
        if (next.pricingType !== before.pricing_type) throw badRequest("Create a new option to change the billing type.");
        assertLoungePrice(next);
      }
      if ((offer.base_price_active === false || phase) &&
          checkoutPriceInWindow(before.active, before.sales_start_at, before.sales_end_at) &&
          !checkoutPriceInWindow(next.active, next.salesStartAt, next.salesEndAt)) {
        await assertAlternativeCheckoutPrice(offerId, client, optionId, phase);
      }
      if (next.recommended && next.active) {
        await client.query(
          `UPDATE offer_pricing_options SET recommended = false, updated_at = now()
            WHERE offer_id = $1 AND id <> $2 AND recommended = true`,
          [offerId, optionId],
        );
      }
      const result = await client.query<PricingOptionRow>(
        `UPDATE offer_pricing_options SET
           label = $3, pricing_type = $4, amount_cents = $5, min_amount_cents = $6,
           interval = $7, interval_count = $8, installment_count = $9, trial_days = $10,
           recommended = $11, active = $12, sort = $13,
           deposit_cents = $15, sales_start_at = $16, sales_end_at = $17, plan_total_cents=$18, balance_due_by=$19,
           stripe_price_id = CASE WHEN $14 THEN NULL ELSE stripe_price_id END,
           updated_at = now()
         WHERE id = $1 AND offer_id = $2 RETURNING *`,
        [optionId, offerId, next.label, next.pricingType, next.amountCents, next.minAmountCents,
         next.interval, next.intervalCount, next.installmentCount, next.trialDays,
         next.recommended && next.active, next.active, next.sort, repriced, next.depositCents, next.salesStartAt, next.salesEndAt, next.planTotalCents, next.balanceDueBy],
      );
      await client.query("COMMIT");
      await recordAdminAction({ req, action: "offer.pricing_option_update", entityType: "offer", entityId: offerId, before: rowToCamel(before), after: rowToCamel(result.rows[0]) });
      // A Stripe payment link for this option still sells the old figure, or a
      // price taken off the checkout. Best effort; see services/paymentLinks.ts.
      if (repriced || (before.active && !next.active)) {
        await deactivateRepricedPaymentLinks(offerId, optionId);
      }
      res.json(rowToCamel(result.rows[0]));
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

adminOffersRouter.delete(
  "/:id/pricing-options/:optionId",
  asyncHandler(async (req, res) => {
    const offerId = parseId(req.params.id);
    const optionId = parseId(req.params.optionId, "payment option");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const offer = await loadOffer(offerId, client);
      const before = await loadPricingOption(offerId, optionId, client);
      const phase = before.price_phase ?? null;
      if ((offer.base_price_active === false || phase) &&
          checkoutPriceInWindow(before.active, before.sales_start_at, before.sales_end_at)) {
        await assertAlternativeCheckoutPrice(offerId, client, optionId, phase);
      }
      // Order history and Stripe reconciliation retain the option ID.
      const result = await client.query<PricingOptionRow>(
        `UPDATE offer_pricing_options SET active = false, recommended = false, updated_at = now()
          WHERE id = $1 AND offer_id = $2 RETURNING *`,
        [optionId, offerId],
      );
      await client.query("COMMIT");
      await recordAdminAction({ req, action: "offer.pricing_option_retire", entityType: "offer", entityId: offerId, before: rowToCamel(before), after: rowToCamel(result.rows[0]) });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await deactivateRepricedPaymentLinks(offerId, optionId);
    res.status(204).end();
  }),
);

/* ------------------------------------------------------------------- writes */

adminOffersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = offerCreateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const data = parsed.data;
    const sale = parseSaleDeadline(req.body);

    await assertThankYouPageExists(data.thankYouPageId);
    await assertSaleDeadlineValid(sale, null, data.slug);

    let created: OfferRow | undefined;
    try {
      const result = await pool.query<OfferRow>(
        `INSERT INTO offers AS o
           (title, slug, status, description, checkout_headline, thumbnail_url, currency,
            pricing_type, amount_cents, min_amount_cents, interval, interval_count,
            installment_count, trial_days, collect_tax, collect_address, collect_phone,
            custom_fields, terms_url, require_terms, redirect_url, thank_you_page_id,
            access_expires_after_days, stripe_price_id, stripe_product_id,
            send_welcome_email, welcome_next_steps, allow_gifting, internal_title, deposit_cents, show_in_cart,
            sales_end_at, after_close_offer_id, after_close_path, show_countdown)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
                 $17, $18::jsonb, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31,
                 $32, $33, $34, $35)
         RETURNING ${OFFER_COLUMNS}`,
        [
          data.title,
          data.slug,
          data.status,
          data.description,
          data.checkoutHeadline,
          data.thumbnailUrl,
          data.currency,
          data.pricingType,
          data.amountCents,
          data.minAmountCents,
          data.interval,
          data.intervalCount,
          data.installmentCount,
          data.trialDays,
          data.collectTax,
          data.collectAddress,
          data.collectPhone,
          JSON.stringify(data.customFields),
          data.termsUrl,
          data.requireTerms,
          data.redirectUrl,
          data.thankYouPageId,
          data.accessExpiresAfterDays,
          data.stripePriceId,
          data.stripeProductId,
          data.sendWelcomeEmail,
          data.welcomeNextSteps,
          data.allowGifting,
          data.internalTitle,
          data.depositCents,
          data.showInCart,
          sale.salesEndAt ?? null,
          sale.afterCloseOfferId ?? null,
          sale.afterClosePath ?? "",
          sale.showCountdown ?? true,
        ],
      );
      created = result.rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw issueError({
          field: "slug",
          message: `The web address "${data.slug}" is already taken by another offer.`,
        });
      }
      throw err;
    }

    if (!created) throw badRequest("Offer could not be saved");
    const json = rowToCamel(created);

    await recordAdminAction({
      req,
      action: "offer.create",
      entityType: "offer",
      entityId: created.id,
      after: json,
    });

    res.status(201).json(json);
  }),
);

adminOffersRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = offerUpdateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const patch = parsed.data;
    const sale = parseSaleDeadline(req.body);

    const before = await loadOffer(id);
    await assertSaleDeadlineValid(sale, { id, slug: before.slug }, patched(patch.slug, before.slug));

    // Validated against the row the edit produces, not the fields it carries:
    // switching a one-time offer to a payment plan sends `pricingType` alone, and
    // it has to be checked against the installment count already on the row.
    const pricing = {
      pricingType: patched(patch.pricingType, before.pricing_type),
      amountCents: patched(patch.amountCents, before.amount_cents),
      depositCents: patched(patch.depositCents, before.deposit_cents),
      minAmountCents: patched(patch.minAmountCents, before.min_amount_cents),
      interval: patched(patch.interval, before.interval),
      installmentCount: patched(patch.installmentCount, before.installment_count),
      trialDays: patched(patch.trialDays, before.trial_days),
    };
    // Only when the edit touches the price. A live offer that predates a
    // tightened rule has to stay switchable back to a draft with `{ status }`
    // alone — refusing that would leave it selling at the price being objected
    // to. Going live still re-checks everything through `assertPublishable`.
    const touchesPricing =
      patch.pricingType !== undefined ||
      patch.amountCents !== undefined ||
      patch.depositCents !== undefined ||
      patch.minAmountCents !== undefined ||
      patch.interval !== undefined ||
      patch.installmentCount !== undefined ||
      patch.trialDays !== undefined;
    const issue = touchesPricing ? offerPricingIssue(pricing) : null;
    if (issue) throw issueError(issue);

    const currency = patched(patch.currency, before.currency);
    const intervalCount = patched(patch.intervalCount, before.interval_count);

    // A `stripe_price_id` is the price *in Stripe*, and it is the figure a
    // subscription is actually billed against; the columns above are only what
    // the sales page promises. The moment the two can disagree they do — edit a
    // $99/mo offer to $149 and the page, the quote, `orders.total_cents` and the
    // receipt all say $149 while Stripe collects $99 every month, forever.
    // Reverse the edit and every later subscriber is undercharged instead.
    //
    // So any change to the money or the billing shape releases the pinned Price,
    // and the next sale mints one that matches the page. `duplicate` below drops
    // the same ids for the same reason.
    //
    // Customers already subscribed keep the Price they signed up on. That
    // asymmetry is deliberate and not an oversight: a live subscription is a
    // price somebody agreed to, and an edit in this screen is not their consent
    // to a different one. Moving existing subscribers is a separate, explicit
    // act with its own notice period.
    //
    // `stripe_product_id` is kept. A Product carries the name, not the amount,
    // so reusing it keeps one entry in the Stripe catalogue per offer rather
    // than one per price change.
    const repriced =
      pricing.pricingType !== before.pricing_type ||
      pricing.amountCents !== before.amount_cents ||
      pricing.depositCents !== before.deposit_cents ||
      pricing.installmentCount !== before.installment_count ||
      pricing.interval !== before.interval ||
      intervalCount !== before.interval_count ||
      currency !== before.currency;

    // An offer wired to a Price built in the Stripe dashboard names it in the
    // same request, and that naming wins over the release.
    const stripePriceId =
      patch.stripePriceId !== undefined
        ? patch.stripePriceId
        : repriced
          ? null
          : before.stripe_price_id;

    const thankYouPageId = patched(patch.thankYouPageId, before.thank_you_page_id);
    if (patch.thankYouPageId !== undefined) await assertThankYouPageExists(thankYouPageId);

    // Going live through the status field has to clear the same bar as the
    // publish button, or the guard is one dropdown away from being bypassed.
    const status = patched(patch.status, before.status);
    const wasBasePriceActive = before.base_price_active !== false;
    const basePriceActive = patch.basePriceActive ?? wasBasePriceActive;
    const basePriceChange = basePriceActive === wasBasePriceActive ? null : basePriceActive;
    if (status === "published" && before.status !== "published") {
      await assertPublishable(id, patched(patch.title, before.title), pricing, basePriceActive);
    }

    let after: OfferRow | undefined;
    const pricingClient = basePriceChange === false ? await pool.connect() : null;
    const db = pricingClient ?? pool;
    try {
      if (pricingClient) {
        await pricingClient.query("BEGIN");
        await loadOffer(id, pricingClient);
        await assertAlternativeCheckoutPrice(id, pricingClient);
      }
      const result = await db.query<OfferRow>(
        `UPDATE offers AS o
            SET title                     = $1,
                slug                      = $2,
                status                    = $3,
                description               = $4,
                checkout_headline         = $5,
                thumbnail_url             = $6,
                currency                  = $7,
                pricing_type              = $8,
                amount_cents              = $9,
                min_amount_cents          = $10,
                interval                  = $11,
                interval_count            = $12,
                installment_count         = $13,
                trial_days                = $14,
                collect_tax               = $15,
                collect_address           = $16,
                collect_phone             = $17,
                custom_fields             = $18::jsonb,
                terms_url                 = $19,
                require_terms             = $20,
                redirect_url              = $21,
                thank_you_page_id         = $22,
                access_expires_after_days = $23,
                stripe_price_id           = $24,
                stripe_product_id         = $25,
                send_welcome_email        = $26,
                welcome_next_steps        = $27,
                allow_gifting             = $29,
                internal_title            = $30,
                deposit_cents             = $31,
                show_in_cart              = $32,
                sales_end_at              = $33,
                after_close_offer_id      = $34,
                after_close_path          = $35,
                show_countdown            = $36,
                base_price_active         = COALESCE($37, o.base_price_active),
                updated_at                = now()
          WHERE o.id = $28
         RETURNING ${OFFER_COLUMNS}`,
        [
          patched(patch.title, before.title),
          patched(patch.slug, before.slug),
          status,
          patched(patch.description, before.description),
          patched(patch.checkoutHeadline, before.checkout_headline),
          patched(patch.thumbnailUrl, before.thumbnail_url),
          currency,
          pricing.pricingType,
          pricing.amountCents,
          pricing.minAmountCents,
          pricing.interval,
          intervalCount,
          pricing.installmentCount,
          pricing.trialDays,
          patched(patch.collectTax, before.collect_tax),
          patched(patch.collectAddress, before.collect_address),
          patched(patch.collectPhone, before.collect_phone),
          JSON.stringify(patch.customFields ?? before.custom_fields),
          patched(patch.termsUrl, before.terms_url),
          patched(patch.requireTerms, before.require_terms),
          patched(patch.redirectUrl, before.redirect_url),
          thankYouPageId,
          patched(patch.accessExpiresAfterDays, before.access_expires_after_days),
          stripePriceId,
          patched(patch.stripeProductId, before.stripe_product_id),
          patched(patch.sendWelcomeEmail, before.send_welcome_email),
          patched(patch.welcomeNextSteps, before.welcome_next_steps),
          id,
          patched(patch.allowGifting, before.allow_gifting),
          patched(patch.internalTitle, before.internal_title),
          pricing.depositCents,
          patched(patch.showInCart, before.show_in_cart),
          sale.salesEndAt === undefined ? before.sales_end_at ?? null : sale.salesEndAt,
          sale.afterCloseOfferId === undefined ? before.after_close_offer_id ?? null : sale.afterCloseOfferId,
          sale.afterClosePath === undefined ? before.after_close_path ?? "" : sale.afterClosePath,
          sale.showCountdown === undefined ? before.show_countdown ?? true : sale.showCountdown,
          basePriceChange,
        ],
      );
      after = result.rows[0];
      if (currency !== before.currency) {
        await db.query(
          `UPDATE offer_pricing_options
              SET currency = $2, stripe_price_id = NULL, updated_at = now()
            WHERE offer_id = $1`,
          [id, currency],
        );
      }
      await pricingClient?.query("COMMIT");
    } catch (err) {
      await pricingClient?.query("ROLLBACK");
      if (isUniqueViolation(err)) {
        throw issueError({ field: "slug", message: "That web address is already taken by another offer." });
      }
      throw err;
    } finally {
      pricingClient?.release();
    }

    if (!after) throw notFound("Offer not found");
    // Stripe payment links (services/paymentLinks.ts), best effort: a new price
    // retires the link selling the old one, a new currency retires every price's
    // link (the options were repriced above), and an offer taken off sale stops
    // selling through Stripe as well as through the checkout.
    //
    // A sale deadline does the same (migration 231): Stripe's page never asks
    // this server whether the sale is still on, so a live link would keep
    // taking money after the deadline. Setting or moving the deadline switches
    // off every link on the offer, and no new one can be made while it has one
    // (createOfferPaymentLink).
    const deadlineSet = sale.salesEndAt !== undefined && sale.salesEndAt !== null;
    if (deadlineSet || currency !== before.currency || (before.status === "published" && after.status !== "published")) {
      await deactivateRepricedPaymentLinks(id, "all");
    } else if (repriced || (before.base_price_active !== false && after.base_price_active === false)) {
      await deactivateRepricedPaymentLinks(id, null);
    }
    const json = rowToCamel(after);

    await recordAdminAction({
      req,
      action: "offer.update",
      entityType: "offer",
      entityId: id,
      before: rowToCamel(before),
      after: json,
    });

    res.json(json);
  }),
);

/* ------------------------------------------------ notifications & reminders */

/**
 * The offer's Notifications tab (migration 110): "Email me when someone buys
 * this offer", and its abandoned-checkout reminders. Kept off the main offer
 * payload on purpose — the tab saves on its own, like bumps and upsells, and
 * the GET hands back the site-wide defaults the tab shows as placeholders.
 */
type OfferNotificationsRow = {
  notify_owner_on_sale: boolean;
  notify_owner_recipients: string;
  recovery_enabled: boolean;
  recovery_mode: string;
  recovery_overrides: Record<string, unknown> | null;
};

const REMINDER_STEPS = [0, 1, 2, 3] as const;
const REMINDER_FIELD = /^(enabled|hours|subject|body)([0-3])$/;

const offerNotificationsSchema = z
  .object({
    notifyOwnerOnSale: z.boolean(),
    notifyOwnerRecipients: z.string().max(2000),
    recoveryEnabled: z.boolean(),
    recoveryMode: z.enum(["default", "custom"]),
    recoveryOverrides: z.record(z.string(), z.union([z.boolean(), z.number(), z.string(), z.null()])),
  })
  .partial();

const recipientTokens = (raw: string) => raw.split(/[,;\s]+/).map((part) => part.trim()).filter(Boolean);

/** Only the enabledN/hoursN/subjectN/bodyN keys, each checked for its own type and bounds. */
function cleanOverrides(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const match = REMINDER_FIELD.exec(key);
    if (!match || value === null || value === undefined) continue;
    const step = Number(match[2]) + 1;
    switch (match[1]) {
      case "enabled":
        if (typeof value !== "boolean") throw issueError({ field: key, message: `Reminder ${step}: choose on or off.` });
        out[key] = value;
        break;
      case "hours": {
        const hours = Number(value);
        if (!Number.isFinite(hours) || hours < 0.01 || hours > 720) {
          throw issueError({ field: key, message: `Reminder ${step}: the delay must be between 0.01 and 720 hours.` });
        }
        out[key] = hours;
        break;
      }
      default: {
        const text = String(value);
        if (text.length > (match[1] === "subject" ? 300 : 20000)) {
          throw issueError({ field: key, message: `Reminder ${step}: that ${match[1]} is too long.` });
        }
        // Blank means "use the site-wide wording", so it is simply not stored.
        if (text.trim()) out[key] = match[1] === "subject" ? text.trim() : text;
      }
    }
  }
  return out;
}

async function siteNotificationDefaults() {
  const [notifications, recovery] = await Promise.all([readSetting("notifications"), readSetting("cart_recovery")]);
  const saved = typeof notifications.notifyEmail === "string" ? notifications.notifyEmail.trim() : "";
  return {
    notifyEmail: saved || env.notifyEmail,
    saleEmailsOn: notifications.onSale !== false,
    recovery: Object.fromEntries(
      Object.entries(recovery).filter(([key]) => key === "enabled" || key === "recipients" || REMINDER_FIELD.test(key)),
    ),
  };
}

function notificationsJson(row: OfferNotificationsRow, defaults: Awaited<ReturnType<typeof siteNotificationDefaults>>) {
  return {
    notifyOwnerOnSale: row.notify_owner_on_sale,
    notifyOwnerRecipients: row.notify_owner_recipients,
    recoveryEnabled: row.recovery_enabled,
    recoveryMode: row.recovery_mode === "custom" ? "custom" : "default",
    recoveryOverrides: row.recovery_overrides ?? {},
    defaults,
  };
}

async function loadOfferNotifications(id: number): Promise<OfferNotificationsRow> {
  const result = await pool.query<OfferNotificationsRow>(
    `SELECT notify_owner_on_sale, notify_owner_recipients, recovery_enabled, recovery_mode, recovery_overrides
       FROM offers WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw notFound("Offer not found");
  return row;
}

adminOffersRouter.get(
  "/:id/notifications",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const row = await loadOfferNotifications(id);
    res.json(notificationsJson(row, await siteNotificationDefaults()));
  }),
);

adminOffersRouter.put(
  "/:id/notifications",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = offerNotificationsSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const patch = parsed.data;
    const before = await loadOfferNotifications(id);
    const defaults = await siteNotificationDefaults();

    const recipients = patched(patch.notifyOwnerRecipients, before.notify_owner_recipients).trim();
    const badAddress = recipientTokens(recipients).find((part) => !z.string().email().safeParse(part).success);
    if (badAddress) {
      throw issueError({
        field: "notifyOwnerRecipients",
        message: `"${badAddress}" is not an email address. Separate addresses with commas.`,
      });
    }

    const overrides = patch.recoveryOverrides !== undefined
      ? cleanOverrides(patch.recoveryOverrides)
      : (before.recovery_overrides ?? {});
    const mode = patched(patch.recoveryMode, before.recovery_mode === "custom" ? "custom" : "default");

    // The same rule the site-wide reminders follow: each reminder that is on
    // goes out later than the one before it.
    if (mode === "custom") {
      const merged: Record<string, unknown> = { ...defaults.recovery, ...overrides };
      let previous = 0;
      for (const step of REMINDER_STEPS) {
        if (merged[`enabled${step}`] !== true) continue;
        const hours = Number(merged[`hours${step}`]);
        if (!(hours > previous)) {
          throw issueError({
            field: `hours${step}`,
            message: `Reminder ${step + 1} has to go out later than the reminder before it.`,
          });
        }
        previous = hours;
      }
    }

    const result = await pool.query<OfferNotificationsRow>(
      `UPDATE offers
          SET notify_owner_on_sale = $2, notify_owner_recipients = $3, recovery_enabled = $4,
              recovery_mode = $5, recovery_overrides = $6::jsonb, updated_at = now()
        WHERE id = $1
        RETURNING notify_owner_on_sale, notify_owner_recipients, recovery_enabled, recovery_mode, recovery_overrides`,
      [
        id,
        patched(patch.notifyOwnerOnSale, before.notify_owner_on_sale),
        recipients,
        patched(patch.recoveryEnabled, before.recovery_enabled),
        mode,
        JSON.stringify(overrides),
      ],
    );
    const after = result.rows[0];
    if (!after) throw notFound("Offer not found");

    await recordAdminAction({
      req,
      action: "offer.notifications.update",
      entityType: "offer",
      entityId: id,
      before: rowToCamel(before),
      after: rowToCamel(after),
    });

    res.json(notificationsJson(after, defaults));
  }),
);

/** The first free `<slug>-copy`, `<slug>-copy-2`, … so duplicating twice works. */
async function nextCopySlug(client: PoolClient, slug: string): Promise<string> {
  const base = `${slug}-copy`.slice(0, 190);
  const taken = await client.query<{ slug: string }>(
    `SELECT slug FROM offers WHERE slug = $1 OR slug LIKE $2`,
    [base, `${likeLiteral(base)}-%`],
  );
  const used = new Set(taken.rows.map((row) => row.slug));
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
  throw badRequest("There are too many copies of this offer already. Rename some of them first.");
}

/**
 * POST /admin/offers/:id/duplicate — the fastest route to a 57-offer catalogue.
 *
 * The copy lands as a draft, and the Stripe ids are deliberately not carried
 * over. A `stripe_price_id` is the price *in Stripe*, so a copy that kept it
 * would charge the original's amount however the new one is edited afterwards.
 */
adminOffersRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);

    const client = await pool.connect();
    let created: OfferRow | undefined;
    try {
      await client.query("BEGIN");

      const source = await client.query<{ slug: string }>(`SELECT slug FROM offers WHERE id = $1`, [id]);
      const sourceSlug = source.rows[0]?.slug;
      if (!sourceSlug) throw notFound("Offer not found");

      const slug = await nextCopySlug(client, sourceSlug);

      const inserted = await client.query<OfferRow>(
        `INSERT INTO offers AS o
           (title, slug, status, description, checkout_headline, thumbnail_url, currency,
            pricing_type, amount_cents, min_amount_cents, interval, interval_count,
            installment_count, trial_days, collect_tax, collect_address, collect_phone,
            custom_fields, terms_url, require_terms, redirect_url, thank_you_page_id,
            access_expires_after_days, send_welcome_email, welcome_next_steps, allow_gifting,
            internal_title, notify_owner_on_sale, notify_owner_recipients, recovery_enabled,
            recovery_mode, recovery_overrides, deposit_cents, show_in_cart,
            receipt_refund_policy, plan_access_open_ended, base_price_active)
         SELECT left(s.title || ' (copy)', 300), $2, 'draft', s.description, s.checkout_headline,
                s.thumbnail_url, s.currency, s.pricing_type, s.amount_cents, s.min_amount_cents,
                s.interval, s.interval_count, s.installment_count, s.trial_days, s.collect_tax,
                s.collect_address, s.collect_phone, s.custom_fields, s.terms_url, s.require_terms,
                s.redirect_url, s.thank_you_page_id, s.access_expires_after_days,
                s.send_welcome_email, s.welcome_next_steps, s.allow_gifting,
                CASE WHEN s.internal_title = '' THEN ''
                     ELSE left(s.internal_title || ' (copy)', 150) END,
                s.notify_owner_on_sale, s.notify_owner_recipients, s.recovery_enabled,
                s.recovery_mode, s.recovery_overrides, s.deposit_cents, s.show_in_cart,
                s.receipt_refund_policy, s.plan_access_open_ended, s.base_price_active
           FROM offers s WHERE s.id = $1
         RETURNING ${OFFER_COLUMNS}`,
        [id, slug],
      );
      created = inserted.rows[0];
      if (!created) throw notFound("Offer not found");

      await client.query(
        `INSERT INTO offer_products (offer_id, product_id, sort)
         SELECT $2, product_id, sort FROM offer_products WHERE offer_id = $1`,
        [id, created.id],
      );
      await client.query(
        `INSERT INTO offer_bumps (offer_id, product_id, title, description, amount_cents, sort)
         SELECT $2, product_id, title, description, amount_cents, sort
           FROM offer_bumps WHERE offer_id = $1`,
        [id, created.id],
      );
      await client.query(
        `INSERT INTO offer_pricing_options
           (offer_id, label, pricing_type, amount_cents, min_amount_cents, currency,
            interval, interval_count, installment_count, minimum_months, trial_days, recommended, active, sort, deposit_cents, sales_start_at, sales_end_at, plan_total_cents, balance_due_by, price_phase)
         SELECT $2, label, pricing_type, amount_cents, min_amount_cents, currency,
                interval, interval_count, installment_count, minimum_months, trial_days, recommended, active, sort, deposit_cents, sales_start_at, sales_end_at, plan_total_cents, balance_due_by, price_phase
           FROM offer_pricing_options WHERE offer_id = $1`,
        [id, created.id],
      );
      await client.query(
        `INSERT INTO offer_upsells (offer_id, step, upsell_offer_id, downsell_offer_id, headline, body)
         SELECT $2, step, upsell_offer_id, downsell_offer_id, headline, body
           FROM offer_upsells WHERE offer_id = $1`,
        [id, created.id],
      );

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    if (!created) throw badRequest("The offer could not be duplicated");
    const json = rowToCamel(created);

    await recordAdminAction({
      req,
      action: "offer.duplicate",
      entityType: "offer",
      entityId: created.id,
      after: { ...json, duplicatedFromOfferId: id },
    });

    res.status(201).json(json);
  }),
);

adminOffersRouter.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const before = await loadOffer(id);

    await assertPublishable(id, before.title, pricingShapeOf(before), before.base_price_active);

    const result = await pool.query<OfferRow>(
      `UPDATE offers AS o SET status = 'published', updated_at = now()
        WHERE o.id = $1 RETURNING ${OFFER_COLUMNS}`,
      [id],
    );
    const after = result.rows[0];
    if (!after) throw notFound("Offer not found");

    await recordAdminAction({
      req,
      action: "offer.publish",
      entityType: "offer",
      entityId: id,
      before: { status: before.status },
      after: { status: after.status },
    });

    res.json(rowToCamel(after));
  }),
);

/**
 * Archiving stops the offer selling and leaves every order, grant and report
 * that points at it exactly where it is. It is what DELETE below tells an admin
 * to reach for instead.
 */
adminOffersRouter.post(
  "/:id/archive",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const before = await loadOffer(id);

    const result = await pool.query<OfferRow>(
      `UPDATE offers AS o SET status = 'archived', updated_at = now()
        WHERE o.id = $1 RETURNING ${OFFER_COLUMNS}`,
      [id],
    );
    const after = result.rows[0];
    if (!after) throw notFound("Offer not found");
    await deactivateRepricedPaymentLinks(id, "all");

    await recordAdminAction({
      req,
      action: "offer.archive",
      entityType: "offer",
      entityId: id,
      before: { status: before.status },
      after: { status: after.status },
    });

    res.json(rowToCamel(after));
  }),
);

/**
 * DELETE /admin/offers/:id
 *
 * Refuses once anything real points at the offer. `orders.offer_id` and
 * `access_grants.offer_id` are ON DELETE SET NULL, so deleting a sold offer
 * quietly detaches paid orders from the thing they paid for; `offer_upsells`
 * cascades, so it also removes an upsell step configured on some other offer.
 */
adminOffersRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const offer = await loadOffer(id);

    const usage = await pool.query<{ orders: number; grants: number; referenced_by: number }>(
      `SELECT (SELECT COUNT(*)::int FROM orders ord WHERE ord.offer_id = $1) AS orders,
              (SELECT COUNT(*)::int FROM access_grants g WHERE g.offer_id = $1) AS grants,
              (SELECT COUNT(*)::int FROM offer_upsells u
                WHERE (u.upsell_offer_id = $1 OR u.downsell_offer_id = $1)
                  AND u.offer_id <> $1) AS referenced_by`,
      [id],
    );
    const orders = usage.rows[0]?.orders ?? 0;
    const grants = usage.rows[0]?.grants ?? 0;
    const referencedBy = usage.rows[0]?.referenced_by ?? 0;

    if (orders > 0 || grants > 0) {
      throw badRequest(
        `"${offer.title}" has ${orders} ${orders === 1 ? "order" : "orders"} against it and cannot be ` +
          `deleted — the sales reports are built on that link. Archive it instead: it stops selling and ` +
          `the history stays.`,
      );
    }
    if (referencedBy > 0) {
      throw badRequest(
        `"${offer.title}" is used as an upsell on ${referencedBy} other ` +
          `${referencedBy === 1 ? "offer" : "offers"}. Remove it from those upsell steps first.`,
      );
    }

    // Before the rows go: a live link whose offer is gone would take money the
    // webhook can no longer match to anything.
    await deactivateRepricedPaymentLinks(id, "all");
    await pool.query(`DELETE FROM offers WHERE id = $1`, [id]);

    await recordAdminAction({
      req,
      action: "offer.delete",
      entityType: "offer",
      entityId: id,
      before: rowToCamel(offer),
    });

    res.status(204).end();
  }),
);

/* ------------------------------------------------------ stripe payment links */

/**
 * The offer's Stripe Payment Links (QA row 92), one entry per price on the
 * checkout: the offer's own (`pricingOptionId` null) and each extra option.
 * Each carries whether a link can be made for it and why not, the live link if
 * there is one, and whether that link's figure still matches the price.
 */
async function paymentLinksJson(
  offerId: number,
  offer: Pick<OfferRow, "pricing_type" | "amount_cents" | "currency" | "status" | "sales_end_at" | "base_price_active">,
  options: Pick<PricingOptionRow, "id" | "label" | "pricing_type" | "amount_cents" | "currency" | "active">[],
): Promise<{ paymentLinks: unknown[]; paymentLinkPrices: unknown[] }> {
  const links = await listOfferPaymentLinks(offerId);
  const prices: {
    pricingOptionId: number | null;
    label: string;
    pricing_type: string;
    amount_cents: number;
    currency: string;
    active: boolean;
  }[] = [
    {
      pricingOptionId: null,
      label: "",
      pricing_type: offer.pricing_type,
      amount_cents: offer.amount_cents,
      currency: offer.currency,
      active: offer.base_price_active !== false,
    },
    ...options.map((option) => ({
      pricingOptionId: option.id,
      label: option.label,
      pricing_type: option.pricing_type,
      amount_cents: option.amount_cents,
      currency: option.currency,
      active: option.active,
    })),
  ];
  return {
    paymentLinks: rowsToCamel(links),
    paymentLinkPrices: prices.map((price) => {
      const live = links.find(
        (link) => link.active && (link.pricing_option_id ?? null) === price.pricingOptionId,
      );
      const support = paymentLinkSupport(price);
      const blocked = !support.supported
        ? support.reason
        : // A Stripe link cannot close on a deadline (createOfferPaymentLink refuses too).
          instantOrNull(offer.sales_end_at) !== null
          ? SALE_DEADLINE_LINK_REASON
        : offer.status !== "published"
          ? "Publish this offer first."
          : !price.active
            ? "This price is switched off on the checkout."
            : null;
      return {
        pricingOptionId: price.pricingOptionId,
        label: price.label,
        supported: blocked === null,
        reason: blocked,
        link: live ? rowToCamel(live) : null,
        // A link that could not be switched off when the price changed, or
        // when the offer was given a sale deadline (it would outlive it).
        outOfDate: live
          ? !price.active || instantOrNull(offer.sales_end_at) !== null ||
            live.amount_cents !== price.amount_cents ||
            live.currency !== (price.currency || "usd") ||
            live.pricing_type !== price.pricing_type
          : false,
      };
    }),
  };
}

const paymentLinkCreateSchema = z.object({
  pricingOptionId: z.number().int().positive().nullable().default(null),
});

/**
 * POST /admin/offers/:id/payment-links  { pricingOptionId: number | null }
 *
 * Creates the Stripe Payment Link for one price. Only ever from this button:
 * nothing else in the app calls Stripe's Payment Links API.
 */
adminOffersRouter.post(
  "/:id/payment-links",
  asyncHandler(async (req, res) => {
    const offerId = parseId(req.params.id);
    const parsed = paymentLinkCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest("Invalid payment link request", parsed.error.flatten());
    const link = await createOfferPaymentLink({
      offerId,
      pricingOptionId: parsed.data.pricingOptionId,
      createdBy: req.user?.email ?? "",
    });
    await recordAdminAction({
      req,
      action: "offer.payment_link_create",
      entityType: "offer",
      entityId: offerId,
      after: rowToCamel(link),
    });
    res.status(201).json(rowToCamel(link));
  }),
);

/** POST /admin/offers/:id/payment-links/:linkId/deactivate */
adminOffersRouter.post(
  "/:id/payment-links/:linkId/deactivate",
  asyncHandler(async (req, res) => {
    const offerId = parseId(req.params.id);
    const linkId = parseId(req.params.linkId, "payment link");
    const link = await deactivateOfferPaymentLink(offerId, linkId);
    await recordAdminAction({
      req,
      action: "offer.payment_link_deactivate",
      entityType: "offer",
      entityId: offerId,
      after: rowToCamel(link),
    });
    res.json(rowToCamel(link));
  }),
);

/* ----------------------------------------------------------------- products */

adminOffersRouter.get(
  "/:id/products",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    await loadOffer(id);

    const result = await pool.query(
      `SELECT op.product_id, op.sort, p.slug, p.title, p.kind, p.status, p.thumbnail_url
         FROM offer_products op
         JOIN products p ON p.id = op.product_id
        WHERE op.offer_id = $1
        ORDER BY op.sort, p.title`,
      [id],
    );
    res.json(rowsToCamel(result.rows));
  }),
);

adminOffersRouter.post(
  "/:id/products",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = offerProductAttachSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const { productId, sort } = parsed.data;

    await loadOffer(id);
    await assertProductExists(productId);

    const clash = await bumpedProductTitle(id, productId);
    if (clash) throw badRequest(doubleChargeMessage(clash));

    // Re-attaching is a reorder rather than an error: the editor sends the whole
    // row when a product is dragged, and the primary key would reject it.
    const result = await pool.query(
      `INSERT INTO offer_products (offer_id, product_id, sort)
       VALUES ($1, $2, $3)
       ON CONFLICT (offer_id, product_id) DO UPDATE SET sort = EXCLUDED.sort
       RETURNING offer_id, product_id, sort`,
      [id, productId, sort],
    );

    await recordAdminAction({
      req,
      action: "offer.product_attach",
      entityType: "offer",
      entityId: id,
      after: { productId, sort },
    });

    res.status(201).json(rowToCamel(result.rows[0]));
  }),
);

adminOffersRouter.delete(
  "/:id/products/:productId",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const productId = parseId(req.params.productId, "product");
    const offer = await loadOffer(id);

    // Taking the last product off a live offer leaves the checkout open and
    // selling nothing, which is the same failure `publish` refuses to create.
    if (offer.status === "published" && (await attachedProductCount(id)) === 1) {
      throw badRequest(
        `"${offer.title}" is live, and this is the only product in it. Archive the offer first, or add ` +
          `its replacement before removing this one.`,
      );
    }

    const result = await pool.query(
      `DELETE FROM offer_products WHERE offer_id = $1 AND product_id = $2`,
      [id, productId],
    );
    if (result.rowCount === 0) throw notFound("That product is not part of this offer");

    await recordAdminAction({
      req,
      action: "offer.product_detach",
      entityType: "offer",
      entityId: id,
      before: { productId },
    });

    res.status(204).end();
  }),
);

/* -------------------------------------------------------------------- bumps */

const BUMP_COLUMNS = `b.id, b.offer_id, b.product_id, b.title, b.description, b.amount_cents,
       b.sort, b.created_at, b.updated_at`;

type BumpRow = {
  id: number;
  offer_id: number;
  product_id: number;
  title: string;
  description: string;
  amount_cents: number;
  sort: number;
  created_at: string;
  updated_at: string;
};

adminOffersRouter.get(
  "/:id/bumps",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    await loadOffer(id);

    const result = await pool.query(
      `SELECT ${BUMP_COLUMNS}, p.title AS product_title, p.kind AS product_kind
         FROM offer_bumps b
         JOIN products p ON p.id = b.product_id
        WHERE b.offer_id = $1
        ORDER BY b.sort, b.id`,
      [id],
    );
    res.json(rowsToCamel(result.rows));
  }),
);

adminOffersRouter.post(
  "/:id/bumps",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = bumpCreateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const data = parsed.data;

    await loadOffer(id);
    const product = await assertProductExists(data.productId);

    const clash = await grantedProductTitle(id, data.productId);
    if (clash) throw badRequest(doubleChargeMessage(clash));

    let created: BumpRow | undefined;
    try {
      const result = await pool.query<BumpRow>(
        `INSERT INTO offer_bumps AS b (offer_id, product_id, title, description, amount_cents, sort)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${BUMP_COLUMNS}`,
        [id, data.productId, data.title || product.title, data.description, data.amountCents, data.sort],
      );
      created = result.rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw badRequest(`This offer already has an order bump for "${product.title}".`);
      }
      throw err;
    }

    if (!created) throw badRequest("Order bump could not be saved");
    const json = rowToCamel(created);

    await recordAdminAction({
      req,
      action: "offer.bump_create",
      entityType: "offer",
      entityId: id,
      after: json,
    });

    res.status(201).json(json);
  }),
);

adminOffersRouter.put(
  "/:id/bumps/:bumpId",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const bumpId = parseId(req.params.bumpId, "order bump");
    const parsed = bumpUpdateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const patch = parsed.data;

    // Constrained by offer as well as bump id, so a bump belonging to another
    // offer cannot be edited through this offer's URL.
    const existing = await pool.query<BumpRow>(
      `SELECT ${BUMP_COLUMNS} FROM offer_bumps b WHERE b.id = $1 AND b.offer_id = $2`,
      [bumpId, id],
    );
    const before = existing.rows[0];
    if (!before) throw notFound("Order bump not found");

    const productId = patched(patch.productId, before.product_id);
    if (productId !== before.product_id) {
      await assertProductExists(productId);
      const clash = await grantedProductTitle(id, productId);
      if (clash) throw badRequest(doubleChargeMessage(clash));
    }

    let after: BumpRow | undefined;
    try {
      const result = await pool.query<BumpRow>(
        `UPDATE offer_bumps AS b
            SET product_id   = $1,
                title        = $2,
                description  = $3,
                amount_cents = $4,
                sort         = $5,
                updated_at   = now()
          WHERE b.id = $6 AND b.offer_id = $7
         RETURNING ${BUMP_COLUMNS}`,
        [
          productId,
          patched(patch.title, before.title),
          patched(patch.description, before.description),
          patched(patch.amountCents, before.amount_cents),
          patched(patch.sort, before.sort),
          bumpId,
          id,
        ],
      );
      after = result.rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw badRequest("This offer already has an order bump for that product.");
      }
      throw err;
    }

    if (!after) throw notFound("Order bump not found");
    const json = rowToCamel(after);

    await recordAdminAction({
      req,
      action: "offer.bump_update",
      entityType: "offer",
      entityId: id,
      before: rowToCamel(before),
      after: json,
    });

    res.json(json);
  }),
);

adminOffersRouter.delete(
  "/:id/bumps/:bumpId",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const bumpId = parseId(req.params.bumpId, "order bump");

    const result = await pool.query<BumpRow>(
      `DELETE FROM offer_bumps AS b WHERE b.id = $1 AND b.offer_id = $2 RETURNING ${BUMP_COLUMNS}`,
      [bumpId, id],
    );
    const removed = result.rows[0];
    if (!removed) throw notFound("Order bump not found");

    await recordAdminAction({
      req,
      action: "offer.bump_delete",
      entityType: "offer",
      entityId: id,
      before: rowToCamel(removed),
    });

    res.status(204).end();
  }),
);

/* ------------------------------------------------------------------ upsells */

const UPSELL_COLUMNS = `u.id, u.offer_id, u.step, u.upsell_offer_id, u.downsell_offer_id,
       u.headline, u.body, u.created_at, u.updated_at`;

type UpsellRow = {
  id: number;
  offer_id: number;
  step: number;
  upsell_offer_id: number;
  downsell_offer_id: number | null;
  headline: string;
  body: string;
  created_at: string;
  updated_at: string;
};

/**
 * A step that sells what the customer has just bought is not something the
 * database can catch on its own — `upsell_not_self` covers the upsell column and
 * nothing covers the downsell — and it charges twice for the same thing seconds
 * after checkout.
 */
async function assertUpsellTargets(
  offerId: number,
  upsellOfferId: number,
  downsellOfferId: number | null,
): Promise<void> {
  if (upsellOfferId === offerId) {
    throw issueError({
      field: "upsellOfferId",
      message: "An offer cannot be its own upsell — the customer has just bought it.",
    });
  }
  if (downsellOfferId !== null && downsellOfferId === offerId) {
    throw issueError({
      field: "downsellOfferId",
      message: "An offer cannot be its own downsell — the customer has just bought it.",
    });
  }
  if (downsellOfferId !== null && downsellOfferId === upsellOfferId) {
    throw issueError({
      field: "downsellOfferId",
      message: "The downsell is the same offer as the upsell, so declining would show the same price again.",
    });
  }

  const wanted = downsellOfferId === null ? [upsellOfferId] : [upsellOfferId, downsellOfferId];
  const found = await pool.query<{ id: number }>(`SELECT id FROM offers WHERE id = ANY($1::int[])`, [wanted]);
  const ids = new Set(found.rows.map((row) => row.id));
  if (!ids.has(upsellOfferId)) {
    throw issueError({ field: "upsellOfferId", message: "That upsell offer no longer exists." });
  }
  if (downsellOfferId !== null && !ids.has(downsellOfferId)) {
    throw issueError({ field: "downsellOfferId", message: "That downsell offer no longer exists." });
  }
}

adminOffersRouter.get(
  "/:id/upsells",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    await loadOffer(id);

    const result = await pool.query(
      `SELECT ${UPSELL_COLUMNS},
              up.title AS upsell_offer_title, up.amount_cents AS upsell_amount_cents,
              down.title AS downsell_offer_title, down.amount_cents AS downsell_amount_cents
         FROM offer_upsells u
         JOIN offers up        ON up.id = u.upsell_offer_id
         LEFT JOIN offers down ON down.id = u.downsell_offer_id
        WHERE u.offer_id = $1
        ORDER BY u.step`,
      [id],
    );
    res.json(rowsToCamel(result.rows));
  }),
);

adminOffersRouter.post(
  "/:id/upsells",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = upsellCreateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const data = parsed.data;

    await loadOffer(id);
    await assertUpsellTargets(id, data.upsellOfferId, data.downsellOfferId);

    let created: UpsellRow | undefined;
    try {
      const result = await pool.query<UpsellRow>(
        `INSERT INTO offer_upsells AS u
           (offer_id, step, upsell_offer_id, downsell_offer_id, headline, body)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${UPSELL_COLUMNS}`,
        [id, data.step, data.upsellOfferId, data.downsellOfferId, data.headline, data.body],
      );
      created = result.rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw issueError({
          field: "step",
          message: `This offer already has an upsell at step ${data.step}. Give this one a different step.`,
        });
      }
      throw err;
    }

    if (!created) throw badRequest("Upsell could not be saved");
    const json = rowToCamel(created);

    await recordAdminAction({
      req,
      action: "offer.upsell_create",
      entityType: "offer",
      entityId: id,
      after: json,
    });

    res.status(201).json(json);
  }),
);

adminOffersRouter.put(
  "/:id/upsells/:upsellId",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const upsellId = parseId(req.params.upsellId, "upsell");
    const parsed = upsellUpdateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const patch = parsed.data;

    const existing = await pool.query<UpsellRow>(
      `SELECT ${UPSELL_COLUMNS} FROM offer_upsells u WHERE u.id = $1 AND u.offer_id = $2`,
      [upsellId, id],
    );
    const before = existing.rows[0];
    if (!before) throw notFound("Upsell not found");

    const step = patched(patch.step, before.step);
    const upsellOfferId = patched(patch.upsellOfferId, before.upsell_offer_id);
    const downsellOfferId = patched(patch.downsellOfferId, before.downsell_offer_id);
    await assertUpsellTargets(id, upsellOfferId, downsellOfferId);

    let after: UpsellRow | undefined;
    try {
      const result = await pool.query<UpsellRow>(
        `UPDATE offer_upsells AS u
            SET step              = $1,
                upsell_offer_id   = $2,
                downsell_offer_id = $3,
                headline          = $4,
                body              = $5,
                updated_at        = now()
          WHERE u.id = $6 AND u.offer_id = $7
         RETURNING ${UPSELL_COLUMNS}`,
        [
          step,
          upsellOfferId,
          downsellOfferId,
          patched(patch.headline, before.headline),
          patched(patch.body, before.body),
          upsellId,
          id,
        ],
      );
      after = result.rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw issueError({
          field: "step",
          message: `This offer already has an upsell at step ${step}. Give this one a different step.`,
        });
      }
      throw err;
    }

    if (!after) throw notFound("Upsell not found");
    const json = rowToCamel(after);

    await recordAdminAction({
      req,
      action: "offer.upsell_update",
      entityType: "offer",
      entityId: id,
      before: rowToCamel(before),
      after: json,
    });

    res.json(json);
  }),
);

adminOffersRouter.delete(
  "/:id/upsells/:upsellId",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const upsellId = parseId(req.params.upsellId, "upsell");

    const result = await pool.query<UpsellRow>(
      `DELETE FROM offer_upsells AS u WHERE u.id = $1 AND u.offer_id = $2 RETURNING ${UPSELL_COLUMNS}`,
      [upsellId, id],
    );
    const removed = result.rows[0];
    if (!removed) throw notFound("Upsell not found");

    await recordAdminAction({
      req,
      action: "offer.upsell_delete",
      entityType: "offer",
      entityId: id,
      before: rowToCamel(removed),
    });

    res.status(204).end();
  }),
);

/* ----------------------------------------------------------- manual access */

interface ResolvedMember {
  id: number;
  email: string;
  created: boolean;
}

/**
 * Finds the member an action is addressed to.
 *
 * `createIfMissing` is set for a grant and not for a revoke. The person on the
 * other end of a manual grant usually bought somewhere else — at a conference,
 * over the phone, on the old Kajabi site — and has no account yet, so refusing
 * would mean leaving the screen to create one and coming back; the response says
 * plainly when a new account was made. A revoke has the opposite shape: an
 * address matching nobody means the admin mistyped it, and answering by creating
 * an empty account and taking nothing away from it would report success for work
 * that never happened.
 */
async function resolveMember(
  ref: { memberId?: number; email?: string },
  options: { createIfMissing: boolean },
): Promise<ResolvedMember> {
  if (ref.memberId !== undefined) {
    const found = await pool.query<{ id: number; email: string; status: string }>(
      `SELECT id, email, status FROM members WHERE id = $1`,
      [ref.memberId],
    );
    const row = found.rows[0];
    if (!row) throw notFound("Member not found");
    if (row.status === "deleted") throw badRequest("That account was deleted at the member's request.");
    return { id: row.id, email: row.email, created: false };
  }

  const email = ref.email;
  if (email === undefined) throw badRequest("Name the member by id or by email address.");

  // members.email is CITEXT, so this matches however the address was typed.
  const existing = await pool.query<{ id: number; email: string; status: string }>(
    `SELECT id, email, status FROM members WHERE email = $1`,
    [email],
  );
  const found = existing.rows[0];
  if (found) {
    if (found.status === "deleted") throw badRequest("That account was deleted at the member's request.");
    return { id: found.id, email: found.email, created: false };
  }

  if (!options.createIfMissing) throw notFound("Member not found");

  const created = await pool.query<{ id: number; email: string }>(
    `INSERT INTO members (email, status) VALUES ($1, 'active')
     ON CONFLICT (email) DO UPDATE SET updated_at = now()
     RETURNING id, email`,
    [email],
  );
  const row = created.rows[0];
  if (!row) throw badRequest("That member could not be created");
  return { id: row.id, email: row.email, created: true };
}

/**
 * POST /admin/offers/:id/grant — hand someone an offer without a payment.
 *
 * Goes through `grantOfferAccess` rather than writing `access_grants` directly,
 * so a manual grant expands bundles and honours the offer's expiry exactly as a
 * purchase does. `source: 'manual'` is what keeps it out of revenue downstream.
 */
adminOffersRouter.post(
  "/:id/grant",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = offerGrantSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());

    const offer = await loadOffer(id);

    const attached = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM offer_products WHERE offer_id = $1`,
      [id],
    );
    if ((attached.rows[0]?.count ?? 0) === 0) {
      throw badRequest(`"${offer.title}" does not include any products yet, so there is nothing to give.`);
    }

    const member = await resolveMember(parsed.data, { createIfMissing: true });
    const activatedProductIds: number[] = [];
    const productIds = await grantOfferAccess({
      memberId: member.id,
      offerId: id,
      source: "manual",
      activatedProductIds,
    });

    await recordAdminAction({
      req,
      action: "offer.grant",
      entityType: "offer",
      entityId: id,
      after: {
        memberId: member.id,
        email: member.email,
        memberCreated: member.created,
        productIds,
        source: "manual",
        sendCourseEmails: parsed.data.sendCourseEmails,
      },
    });

    // Telling them. A grant that lands in silence is a course nobody opens, and
    // a grant to a new address used to create an account with no password and no
    // link to claim it — so the most common manual grant produced a customer who
    // could not sign in and had not been told there was anything to sign in to.
    const delivered = await deliverManualGrant({
      memberId: member.id,
      offerId: id,
      createdMember: member.created,
      sendCourseEmails: parsed.data.sendCourseEmails,
      productIds,
      activatedProductIds,
    });

    res.status(201).json({
      memberId: member.id,
      email: member.email,
      memberCreated: member.created,
      productIds,
      productCount: productIds.length,
      welcomeSent: delivered.welcomeSent,
    });
  }),
);

/**
 * POST /admin/offers/:id/revoke
 *
 * Revokes the grants this offer created and nothing else. A product the member
 * also owns through a second offer keeps its own grant — that is what
 * `revokeOfferAccess` implements, and the reason this does not revoke by product.
 */
adminOffersRouter.post(
  "/:id/revoke",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = offerRevokeSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const { reason, ...ref } = parsed.data;

    await loadOffer(id);

    const member = await resolveMember(ref, { createIfMissing: false });
    const revokedCount = await revokeOfferAccess({
      memberId: member.id,
      offerId: id,
      reason: reason || "Revoked by an administrator",
    });

    await recordAdminAction({
      req,
      action: "offer.revoke",
      entityType: "offer",
      entityId: id,
      before: { memberId: member.id, email: member.email },
      after: { revokedCount, reason },
    });

    res.json({ memberId: member.id, email: member.email, revokedCount });
  }),
);
