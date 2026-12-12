import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PoolClient } from "pg";
import { pool } from "../../db/pool";
import { assertOfferDeliverable } from "../../services/downloadReadiness";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, notFound } from "../../utils/httpError";
import { optionalMember } from "../../middleware/memberAuth";
import { listMemberProducts, mayEnterCommunity } from "../../services/access";
import { validateCoupon, type ValidatedCoupon } from "../../services/coupons";
import { applyBalanceCoupon, balanceDiscountJson, isDeadlineDepositOffer, type BalanceDiscount } from "../../services/balanceCoupon";
import { formatAmount } from "../../utils/money";
import { deadlinePlan } from "../../services/deadlinePlan";
import { publicCheckoutRequirements } from "../../services/checkoutRequirements";
import { purchaseBlockFor } from "../../services/singlePurchase";
import {
  OfferClosedError,
  assertOfferOpen,
  offerClosedHandler,
  offerDeadline,
  publicDeadline,
  type OfferDeadline,
} from "../../services/offerDeadline";
import { siteTimeZone } from "../../services/siteTime";
import {
  filterPhasedOptions,
  loungePricingStatus,
  seatPricingFor,
  tierForSlug,
  TIER_RULES,
  type PricePhase,
  type SeatViewer,
} from "../../services/loungeSeats";
import {
  computeOrderTotal,
  paymentPlanTotalCents,
  type BillingInterval,
  type OrderTotal,
  type PricedBump,
  type PricedOffer,
  type PricingType,
} from "../../services/pricing";

/**
 * The public face of an offer: what it costs, what it includes, and what the
 * order form has to ask for.
 *
 * Only `published` offers are readable here. A draft offer is a price Yvette is
 * still thinking about and an archived one is a price that was withdrawn;
 * neither may be quoted, and neither may be bought, so both are 404 rather than
 * 403 — confirming that a slug exists is itself a leak of the launch calendar.
 */
export const offersRouter = Router();

type Queryable = Pick<PoolClient, "query"> | typeof pool;

/** Roughly $1M. Above this a pay-what-you-want figure is a typo or an attack. */
export const MAX_PWYW_CENTS = 99_999_999;

export interface OfferRow {
  id: number;
  title: string;
  slug: string;
  description: string;
  checkout_headline: string;
  thumbnail_url: string;
  currency: string;
  pricing_type: PricingType;
  amount_cents: number;
  base_price_active?: boolean;
  deposit_cents?: number;
  sales_start_at?: string | null;
  sales_end_at?: string | null;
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
  allow_gifting: boolean;
  redirect_url: string;
  thank_you_page_id: string | null;
  access_expires_after_days: number | null;
  stripe_price_id: string | null;
  stripe_product_id: string | null;
  /** Present when the price was overlaid from an additional checkout option. */
  pricing_option_id?: number | null;
  /** A membership's minimum term in months. Null or absent: none. */
  minimum_months?: number | null;
  /** Lounge founding/standard price (services/loungeSeats.ts). Null: not phased. */
  price_phase?: PricePhase | null;
  pricing_label?: string;
  plan_total_cents?: number | null;
  balance_due_by?: string | null;
  final_installment_cents?: number;
  payment_schedule?: {amountCents:number;dueAt:string}[];
}

const OFFER_COLUMNS = `id, title, slug, description, checkout_headline, thumbnail_url,
                       currency, pricing_type, amount_cents, base_price_active, deposit_cents, min_amount_cents, interval,
                       interval_count, installment_count, trial_days, collect_tax,
                       collect_address, collect_phone, custom_fields, terms_url,
                       require_terms, allow_gifting, redirect_url, thank_you_page_id,
                       access_expires_after_days, stripe_price_id, stripe_product_id`;

/** Loads an offer by slug, or null. Never returns a draft or archived row. */
export async function loadPublishedOffer(
  slug: string,
  db: Queryable = pool
): Promise<OfferRow | null> {
  const res = await db.query<OfferRow>(
    `SELECT ${OFFER_COLUMNS} FROM offers WHERE slug = $1 AND status = 'published'`,
    [slug]
  );
  return res.rows[0] ?? null;
}

/** The same lookup by id, for following an `offer_upsells` row to its target. */
export async function loadPublishedOfferById(
  id: number,
  db: Queryable = pool
): Promise<OfferRow | null> {
  const res = await db.query<OfferRow>(
    `SELECT ${OFFER_COLUMNS} FROM offers WHERE id = $1 AND status = 'published'`,
    [id]
  );
  return res.rows[0] ?? null;
}

/**
 * The same row whatever its status — for the admin's checkout preview only
 * (routes/admin/offerPreview.ts), which sits behind the admin session. Nothing
 * on the public router may call this: a draft is not for sale.
 */
export async function loadOfferByIdAnyStatus(
  id: number,
  db: Queryable = pool
): Promise<(OfferRow & { status: string }) | null> {
  const res = await db.query<OfferRow & { status: string }>(
    `SELECT ${OFFER_COLUMNS}, status FROM offers WHERE id = $1`,
    [id]
  );
  return res.rows[0] ?? null;
}

/** The subset of an offer the arithmetic needs, and the only prices it may use. */
export function toPricedOffer(offer: OfferRow): PricedOffer {
  return {
    id: offer.id,
    title: offer.title,
    currency: offer.currency || "usd",
    pricingType: offer.pricing_type,
    amountCents: offer.amount_cents,
    depositCents: offer.deposit_cents ?? 0,
    finalInstallmentCents: offer.final_installment_cents,
    minAmountCents: offer.min_amount_cents,
    interval: offer.interval,
    intervalCount: offer.interval_count,
    installmentCount: offer.installment_count,
    trialDays: offer.trial_days,
  };
}

export interface OfferPricingOptionRow {
  id: number;
  offer_id: number;
  label: string;
  pricing_type: PricingType;
  amount_cents: number;
  deposit_cents?: number;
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
  stripe_price_id: string | null;
  stripe_product_id: string | null;
  sort: number;
  minimum_months?: number | null;
  price_phase?: PricePhase | null;
  plan_total_cents?: number | null;
  balance_due_by?: string | null;
  final_installment_cents?: number;
  payment_schedule?: {amountCents:number;dueAt:string}[];
}

const PRICING_OPTION_COLUMNS = `id, offer_id, label, pricing_type, amount_cents, deposit_cents, sales_start_at, sales_end_at,
  min_amount_cents, currency, interval, interval_count, installment_count, minimum_months,
  trial_days, recommended, active, stripe_price_id, stripe_product_id, sort, plan_total_cents, balance_due_by::text,
  price_phase`;

/**
 * The offer's active checkout options. A Lounge offer's options are tagged
 * founding or standard, and only the phase this viewer may buy is returned
 * (services/loungeSeats.ts); `viewer` is the signed-in member, if any.
 */
export async function loadOfferPricingOptions(
  offerId: number,
  db: Queryable = pool,
  viewer?: SeatViewer,
): Promise<OfferPricingOptionRow[]> {
  const result = await db.query<OfferPricingOptionRow & { offer_slug?: string }>(
    `SELECT ${PRICING_OPTION_COLUMNS}, (SELECT slug FROM offers WHERE id = $1) AS offer_slug
       FROM offer_pricing_options
      WHERE offer_id = $1 AND active = true
        AND (sales_start_at IS NULL OR sales_start_at <= now())
        AND (sales_end_at IS NULL OR sales_end_at > now())
      ORDER BY sort, id`,
    [offerId],
  );
  const rows = await filterPhasedOptions(
    result.rows.map(({ offer_slug: _slug, ...option }) => option),
    result.rows[0]?.offer_slug,
    viewer,
    db,
  );
  return rows.map(option => {
    if (!option.plan_total_cents || !option.balance_due_by) return option;
    const plan = deadlinePlan(option.plan_total_cents, option.deposit_cents ?? 0, option.balance_due_by, new Date());
    return {...option, amount_cents:plan.amountCents, installment_count:plan.installmentCount,
      final_installment_cents:plan.finalInstallmentCents, payment_schedule:plan.schedule,
      stripe_price_id:null, label:`$${((option.deposit_cents ?? 0)/100).toFixed(2)} deposit + monthly payments (paid by ${option.balance_due_by})`};
  });
}

function optionOverlay(offer: OfferRow, option: OfferPricingOptionRow): OfferRow {
  return {
    ...offer,
    pricing_type: option.pricing_type,
    amount_cents: option.amount_cents,
    deposit_cents: option.deposit_cents ?? 0,
    sales_start_at: option.sales_start_at,
    sales_end_at: option.sales_end_at,
    min_amount_cents: option.min_amount_cents,
    currency: option.currency,
    interval: option.interval,
    interval_count: option.interval_count,
    installment_count: option.installment_count,
    trial_days: option.trial_days,
    stripe_price_id: option.stripe_price_id,
    stripe_product_id: option.stripe_product_id,
    pricing_option_id: option.id,
    pricing_label: option.label,
    minimum_months: option.minimum_months ?? null,
    price_phase: option.price_phase ?? null,
    plan_total_cents: option.plan_total_cents,
    balance_due_by: option.balance_due_by,
    final_installment_cents: option.final_installment_cents,
    payment_schedule: option.payment_schedule,
  };
}

/**
 * Resolves a shopper's choice from rows owned by this offer. `undefined` means
 * use the recommended available price; `null` explicitly selects the original
 * price and fails if that price has been taken off checkout.
 */
export async function selectOfferPricing(
  offer: OfferRow,
  pricingOptionId: number | null | undefined,
  db: Queryable = pool,
  viewer?: SeatViewer,
): Promise<OfferRow> {
  // A Lounge offer is sold only through its phased options, and fails closed:
  // its own price is the founding annual price and must not stay buyable once
  // founding closes, nor become buyable if the owner switches the phase's
  // options off. Unphased rows on it are not sold either.
  const phased = tierForSlug(offer.slug) !== null;
  const baseAvailable = !phased && offer.base_price_active !== false;
  if (pricingOptionId === null && baseAvailable) return { ...offer, pricing_option_id: null };
  const options = await loadOfferPricingOptions(offer.id, db, viewer);
  const sellable = phased ? options.filter((entry) => entry.price_phase) : options;
  if (pricingOptionId === undefined) {
    const defaultOption = sellable.find((entry) => entry.recommended) ??
      (phased ? optionDuplicatingBasePrice(offer, sellable) : undefined) ??
      (baseAvailable ? undefined : sellable[0]);
    if (defaultOption) return optionOverlay(offer, defaultOption);
    if (baseAvailable) return { ...offer, pricing_option_id: null };
  } else {
    const chosen = sellable.find((entry) => entry.id === pricingOptionId);
    if (chosen) return optionOverlay(offer, chosen);
  }
  throw badRequest("That payment option is no longer available. Refresh the page to see the current price.");
}

/**
 * The checkout option that charges exactly what the offer's own price charges,
 * or undefined.
 *
 * An offer sold "two ways" is often set up as its own price plus two options,
 * one of which repeats that price under a better name ("Training + CE Credit —
 * $77" beside the offer's own $77). Shown as it stands, the buyer is asked to
 * choose between "Pay in full — $77" and "Training + CE Credit — $77", which
 * reads as a mistake. When an option repeats the offer's price, that option
 * stands for it at checkout and the offer's own choice is left out.
 *
 * Same means every field the charge is built from: kind, amount, currency,
 * and for recurring prices the cadence, instalments and trial.
 */
export function optionDuplicatingBasePrice(
  offer: Pick<OfferRow, "pricing_type" | "amount_cents" | "deposit_cents" | "min_amount_cents" | "currency" | "interval" | "interval_count" | "installment_count" | "trial_days">,
  options: readonly OfferPricingOptionRow[],
): OfferPricingOptionRow | undefined {
  const currency = (value: string | null | undefined) => (value || "usd").toLowerCase();
  const recurring = offer.pricing_type === "subscription" || offer.pricing_type === "payment_plan";
  return options.find(
    (option) =>
      option.pricing_type === offer.pricing_type &&
      option.amount_cents === offer.amount_cents &&
      (option.deposit_cents ?? 0) === (offer.deposit_cents ?? 0) &&
      currency(option.currency) === currency(offer.currency) &&
      (offer.pricing_type !== "pwyw" || option.min_amount_cents === offer.min_amount_cents) &&
      (!recurring ||
        ((option.interval ?? null) === (offer.interval ?? null) &&
          (option.interval_count ?? 1) === (offer.interval_count ?? 1) &&
          (option.installment_count ?? null) === (offer.installment_count ?? null) &&
          (option.trial_days ?? 0) === (offer.trial_days ?? 0))),
  );
}

function pricingLabel(offer: OfferRow): string {
  if (offer.pricing_type === "payment_plan") return "Payment plan";
  if (offer.pricing_type === "subscription") return "Subscription";
  if (offer.pricing_type === "free") return "Free";
  if (offer.pricing_type === "pwyw") return "Choose your price";
  return "Pay in full";
}

function pricingOptionJson(offer: OfferRow, id: number | null, label: string, recommended: boolean) {
  const priced = toPricedOffer(offer);
  const billing = billingToJson(offer, priced);
  const quotedAmounts = [offer.amount_cents, offer.deposit_cents, billing.planTotalCents, billing.finalInstallmentCents];
  // Older labels sometimes contain prices, even though the authoritative
  // amounts are computed from the payment configuration.
  const labelAmounts = [...label.matchAll(/[$€£]\s*(\d[\d,]*(?:\.\d{1,2})?)/g)]
    .map(([, value]) => Math.round(Number(value.replace(/,/g, "")) * 100));
  const stalePlanLabel = offer.pricing_type === "payment_plan" &&
    labelAmounts.some((amount) => !quotedAmounts.includes(amount));
  return {
    id,
    label: !label || stalePlanLabel ? pricingLabel(offer) : label,
    recommended,
    currency: offer.currency || "usd",
    amountCents: offer.amount_cents,
    depositCents: offer.deposit_cents ?? 0,
    billing,
    quote: totalToJson(computeOrderTotal({ offer: priced })),
  };
}

export const isRecurring = (offer: OfferRow): boolean =>
  offer.pricing_type === "subscription" || offer.pricing_type === "payment_plan";

export interface BumpRow {
  id: number;
  product_id: number;
  title: string;
  description: string;
  amount_cents: number;
  product_slug: string;
  product_title: string;
  product_thumbnail_url: string;
  product_kind: string;
}

export async function loadOfferBumps(offerId: number, db: Queryable = pool): Promise<BumpRow[]> {
  const res = await db.query<BumpRow>(
    `SELECT b.id, b.product_id, b.title, b.description, b.amount_cents,
            p.slug AS product_slug, p.title AS product_title,
            p.thumbnail_url AS product_thumbnail_url, p.kind AS product_kind
       FROM offer_bumps b
       JOIN products p ON p.id = b.product_id
      WHERE b.offer_id = $1 AND p.status = 'published'
      ORDER BY b.sort, b.id`,
    [offerId]
  );
  return res.rows;
}

/**
 * The bumps the buyer actually ticked, priced from `offer_bumps`.
 *
 * The request contributes a set of product ids and nothing else. An id that is
 * not configured as a bump on this offer is dropped silently rather than
 * rejected: the only thing a client can do by sending one is fail to add it.
 */
export function selectBumps(bumps: BumpRow[], requestedProductIds: number[]): PricedBump[] {
  if (requestedProductIds.length === 0) return [];
  const wanted = new Set(requestedProductIds);
  return bumps
    .filter((b) => wanted.has(b.product_id))
    .map((b) => ({
      id: b.id,
      productId: b.product_id,
      title: b.title || b.product_title,
      amountCents: b.amount_cents,
    }));
}

/**
 * Add-ons the Lounge already includes, by product slug (sheet row 262, 28 Nov
 * 2026: "Already a Lounge member? From Profile to Profit is included; you do
 * not need to buy it again."). The Lounge delivers it as a resource rather
 * than a grant, so owning it cannot be read from access_grants alone.
 */
export const LOUNGE_INCLUDED_BUMP_SLUGS: ReadonlySet<string> = new Set(["from-profile-to-profit"]);

/**
 * The bumps this buyer does not already have (sheet row 262: "suppress
 * duplicate purchases").
 *
 * A bump is left out when the buyer holds an active grant on its product, or
 * when it is one the Lounge includes and the buyer may enter the Lounge's
 * community (mayEnterCommunity: a grant, or a manual/automation/plan
 * membership, the same rule as the member area). The buyer is the signed-in
 * member, found by id or by their own address; callers pass only a signed-in
 * identity so the checkout, the quote and the charge always agree. An unknown
 * buyer sees every bump. Costs no query when there are no bumps or no buyer.
 */
export async function withoutHeldBumps(
  bumps: BumpRow[],
  buyer: { memberId?: number | null; email?: string | null },
  db: Queryable = pool,
): Promise<BumpRow[]> {
  if (bumps.length === 0) return bumps;
  const email = (buyer.email ?? "").trim();
  let memberId = buyer.memberId ?? null;
  if (memberId === null) {
    if (email === "") return bumps;
    const found = await db.query<{ id: number }>(
      `SELECT id FROM members WHERE lower(email::text) = lower($1::text) LIMIT 1`,
      [email],
    );
    memberId = found.rows[0]?.id ?? null;
    if (memberId === null) return bumps;
  }
  const buyerId: number = memberId;
  const grants = await db.query<{ product_id: number }>(
    `SELECT product_id FROM access_grants
      WHERE member_id = $1 AND status = 'active' AND (expires_at IS NULL OR expires_at > now())`,
    [buyerId],
  );
  const held = new Set(grants.rows.map((row) => row.product_id));
  let lounge = false;
  if (bumps.some((b) => LOUNGE_INCLUDED_BUMP_SLUGS.has(b.product_slug))) {
    // The Lounge's room: the community its tier offers sell access to.
    const loungeOfferSlugs = [...TIER_RULES.general.offerSlugs, ...TIER_RULES.vip.offerSlugs];
    const rooms = await db.query<{ community_id: number }>(
      `SELECT DISTINCT p.community_id FROM offers o
         JOIN offer_products op ON op.offer_id = o.id
         JOIN products p ON p.id = op.product_id
        WHERE o.slug = ANY($1::text[]) AND p.community_id IS NOT NULL`,
      [loungeOfferSlugs],
    );
    for (const room of rooms.rows) {
      if (await mayEnterCommunity(buyerId, room.community_id)) {
        lounge = true;
        break;
      }
    }
  }
  return bumps.filter(
    (b) => !held.has(b.product_id) && !(lounge && LOUNGE_INCLUDED_BUMP_SLUGS.has(b.product_slug)),
  );
}

export interface BillingAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export const addressSchema = z.object({
  line1: z.string().trim().max(200).optional(),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().max(120).optional(),
  state: z.string().trim().max(120).optional(),
  postalCode: z.string().trim().max(32).optional(),
  country: z.string().trim().length(2).optional(),
});

const taxSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  defaultRateBps: z.number().int().min(0).max(10_000).default(0),
  rates: z
    .array(
      z.object({
        country: z.string().default(""),
        state: z.string().default(""),
        rateBps: z.number().int().min(0).max(10_000),
      })
    )
    .default([]),
});

/**
 * The address a request body is allowed to price with.
 *
 * `address` is optional on the checkout and quote bodies unless the offer asks
 * for one, and it is the last field a buyer can post that still moves the
 * total: naming a country with no rule configured drops the order to the
 * default rate, which on a site that taxes one region and not the rest is a
 * discount anybody can take. Where the offer does not collect an address there
 * is nothing to key a rate on, so the configured default stands and the body is
 * ignored. Where it does, the address is required, stored on the order and
 * written to `tax_records`, so the figure charged can be answered for later.
 *
 * An address the server already holds — the parent order's, on an upsell — is
 * not a submitted address and does not come through here.
 */
export function submittedTaxAddress(
  offer: OfferRow,
  submitted?: BillingAddress | null
): BillingAddress | null {
  return offer.collect_address ? (submitted ?? null) : null;
}

/**
 * The tax rate for an order, in basis points.
 *
 * Read from the `tax` settings row and keyed by where the buyer says they are.
 * The buyer supplies the place; the server decides what that place costs, so a
 * forged rate is not something the request can express.
 *
 * Recurring offers always come back 0: Stripe raises those invoices and any
 * figure computed here would be a number we showed but never charged.
 */
export async function resolveTaxRateBps(
  offer: OfferRow,
  address?: BillingAddress | null
): Promise<number> {
  if (!offer.collect_tax || isRecurring(offer)) return 0;

  const res = await pool.query<{ value: unknown }>(
    `SELECT value FROM settings WHERE key = 'tax'`
  );
  const parsed = taxSettingsSchema.safeParse(res.rows[0]?.value);
  if (!parsed.success || !parsed.data.enabled) return 0;

  const country = (address?.country ?? "").trim().toUpperCase();
  const state = (address?.state ?? "").trim().toUpperCase();
  if (country === "") return parsed.data.defaultRateBps;

  const inCountry = parsed.data.rates.filter((r) => r.country.trim().toUpperCase() === country);

  // A state rule beats a country-wide one, which is why the specific match is
  // looked for first rather than taking whichever row happens to be listed.
  const exact =
    state === "" ? undefined : inCountry.find((r) => r.state.trim().toUpperCase() === state);
  if (exact) return exact.rateBps;

  const countryWide = inCountry.find((r) => r.state.trim() === "");
  return countryWide ? countryWide.rateBps : parsed.data.defaultRateBps;
}

export interface CustomFieldDef {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
}

const customFieldDefSchema = z.object({
  key: z.string().min(1).max(80),
  label: z.string().max(200).default(""),
  type: z.string().max(40).default("text"),
  required: z.boolean().default(false),
  options: z.array(z.string().max(200)).default([]),
});

/** Order-form questions as configured, ignoring anything malformed in the JSONB. */
export function parseCustomFields(raw: unknown): CustomFieldDef[] {
  const parsed = z.array(customFieldDefSchema).safeParse(raw);
  return parsed.success ? parsed.data : [];
}

interface OfferProductRow {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  thumbnail_url: string;
  kind: string;
}

async function loadOfferProducts(offerId: number): Promise<OfferProductRow[]> {
  const res = await pool.query<OfferProductRow>(
    `SELECT p.id, p.slug, p.title, p.subtitle, p.description, p.thumbnail_url, p.kind
       FROM offer_products op
       JOIN products p ON p.id = op.product_id
      WHERE op.offer_id = $1 AND p.status <> 'archived'
      ORDER BY op.sort, p.id`,
    [offerId]
  );
  return res.rows;
}

/**
 * Every product this offer delivers, bundles expanded one level.
 *
 * Mirrors what `grantOfferAccess` will hand out, so "you already own this"
 * answers the same question the purchase would.
 */
async function offerProductIds(offerId: number): Promise<number[]> {
  const res = await pool.query<{ product_id: number }>(
    `SELECT DISTINCT op.product_id
       FROM offer_products op
      WHERE op.offer_id = $1
      UNION
     SELECT DISTINCT bi.product_id
       FROM offer_products op
       JOIN product_bundle_items bi ON bi.bundle_product_id = op.product_id
      WHERE op.offer_id = $1`,
    [offerId]
  );
  return res.rows.map((r) => r.product_id);
}

interface UpsellRow {
  step: number;
  headline: string;
  body: string;
  offer_slug: string;
  offer_title: string;
  offer_description: string;
  offer_thumbnail_url: string;
  offer_currency: string;
  offer_pricing_type: PricingType;
  offer_amount_cents: number;
  downsell_slug: string | null;
  downsell_title: string | null;
  downsell_amount_cents: number | null;
}

async function loadUpsells(offerId: number): Promise<UpsellRow[]> {
  const res = await pool.query<UpsellRow>(
    `SELECT u.step, u.headline, u.body,
            o.slug AS offer_slug, o.title AS offer_title, o.description AS offer_description,
            o.thumbnail_url AS offer_thumbnail_url, o.currency AS offer_currency,
            o.pricing_type AS offer_pricing_type, o.amount_cents AS offer_amount_cents,
            d.slug AS downsell_slug, d.title AS downsell_title,
            d.amount_cents AS downsell_amount_cents
       FROM offer_upsells u
       JOIN offers o ON o.id = u.upsell_offer_id AND o.status = 'published' AND o.base_price_active
       LEFT JOIN offers d ON d.id = u.downsell_offer_id AND d.status = 'published' AND d.base_price_active
      WHERE u.offer_id = $1
      ORDER BY u.step`,
    [offerId]
  );
  return res.rows;
}

/** The money half of any quote, shaped for JSON and pre-formatted for display. */
export function totalToJson(total: OrderTotal): Record<string, unknown> {
  return {
    lines: total.lines.map((l) => ({
      kind: l.kind,
      offerId: l.offerId ?? null,
      productId: l.productId ?? null,
      title: l.title,
      quantity: l.quantity,
      unitCents: l.unitCents,
      amountCents: l.amountCents,
    })),
    subtotalCents: total.subtotalCents,
    discountCents: total.discountCents,
    taxableCents: total.taxableCents,
    taxCents: total.taxCents,
    totalCents: total.totalCents,
    currency: total.currency,
    formatted: {
      subtotal: formatAmount(total.subtotalCents, total.currency),
      discount: formatAmount(total.discountCents, total.currency),
      tax: formatAmount(total.taxCents, total.currency),
      total: formatAmount(total.totalCents, total.currency),
    },
  };
}

/** The recurring shape of an offer, so the page can write "3 payments of $1,250". */
export function billingToJson(offer: OfferRow, priced: PricedOffer): Record<string, unknown> {
  return {
    pricingType: offer.pricing_type,
    interval: offer.interval,
    intervalCount: offer.interval_count,
    installmentCount: offer.installment_count,
    depositCents: offer.deposit_cents ?? 0,
    trialDays: offer.trial_days,
    installmentCents: offer.pricing_type === "payment_plan" ? offer.amount_cents : null,
    planTotalCents: offer.pricing_type === "payment_plan" ? paymentPlanTotalCents(priced) : null,
    minAmountCents: offer.pricing_type === "pwyw" ? offer.min_amount_cents : null,
    finalInstallmentCents: offer.final_installment_cents,
    balanceDueBy: offer.balance_due_by,
    paymentSchedule: offer.payment_schedule,
    minimumMonths: offer.minimum_months ?? null,
  };
}

/**
 * GET /api/offers/:slug
 *
 * `optionalMember` rather than `requireMember`: this is a sales page, and the
 * only thing being signed in changes is that we can say "you already own this"
 * instead of selling it to somebody twice.
 */
offersRouter.get(
  "/offers/:slug",
  optionalMember,
  asyncHandler(async (req, res) => {
    const offer = await loadPublishedOffer(req.params.slug);
    if (!offer) throw notFound("Offer not found");
    // Sale deadline (migration 231): a closed offer answers 410 with where to
    // send the visitor; an open one carries the timer the page counts down to.
    const deadline = await offerDeadline(offer.id);
    if (deadline?.closed) throw new OfferClosedError(deadline.afterCloseUrl);
    await assertOfferDeliverable(offer.id);
    const view = await buildOfferView(offer, req.member?.id ?? null, requestedPricingOption(req.query.option), {
      deadline,
      timeZone: await siteTimeZone(),
    });
    // The answer changes the moment the deadline passes, so it is never held.
    if (view.deadline) res.set("Cache-Control", "no-store");
    res.json(view);
  })
);

/**
 * GET /api/lounge/pricing: which phase each Lounge tier is in, founding places
 * and VIP seats left, and whether VIP is on its waitlist. The same for every
 * visitor; /lounge renders from it.
 */
offersRouter.get(
  "/lounge/pricing",
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await loungePricingStatus());
  })
);

/**
 * The checkout page's whole view of one offer, shared by the public GET above
 * and the admin's checkout preview, so the preview cannot drift from what a
 * buyer is shown. The caller decides which offers may be viewed at all.
 */
/**
 * `?option=<id>` on a shared checkout link: which way to pay starts selected
 * (the admin's per-price "Copy checkout link", QA row 92). `0` is the offer's
 * own price. Anything else unreadable is ignored, and so is an option that has
 * since been removed — the link still opens the checkout, on its default.
 */
export function requestedPricingOption(raw: unknown): number | null | undefined {
  if (typeof raw !== "string" || !/^\d{1,9}$/.test(raw)) return undefined;
  const id = Number(raw);
  return id === 0 ? null : id;
}

export async function buildOfferView(
  offer: OfferRow,
  memberId: number | null,
  requestedOptionId?: number | null,
  /**
   * The offer's sale deadline, loaded by the caller (the public GET). Left out,
   * the view carries `deadline: null`; nothing is looked up here.
   */
  sale?: { deadline: OfferDeadline | null; timeZone: string },
): Promise<Record<string, unknown>> {
  const viewer: SeatViewer = { memberId };
  const seatTier = tierForSlug(offer.slug);
  const [products, bumps, upsells, productIds, additionalPricing, seatPricing] = await Promise.all([
    loadOfferProducts(offer.id),
    // Row 262: a bump the signed-in buyer already has is not offered again.
    loadOfferBumps(offer.id).then((rows) => withoutHeldBumps(rows, { memberId })),
    loadUpsells(offer.id),
    offerProductIds(offer.id),
    loadOfferPricingOptions(offer.id, pool, viewer),
    seatTier ? seatPricingFor(seatTier, viewer) : Promise.resolve(null),
  ]);
  // The Lounge sells only its phased options (see selectOfferPricing).
  const phasedOffer = seatTier !== null;
  const baseAvailable = !phasedOffer && offer.base_price_active !== false;
  const offeredPricing = phasedOffer ? additionalPricing.filter((option) => option.price_phase) : additionalPricing;
  // A matching option replaces the duplicate base choice. When the base is
  // retired or the offer is phased, a sellable option also supplies the default.
  const baseStandIn = !baseAvailable && !phasedOffer
    ? offeredPricing[0]
    : optionDuplicatingBasePrice(offer, offeredPricing) ?? (phasedOffer ? offeredPricing[0] : undefined);
  let selectedOffer =
    requestedOptionId === undefined
      ? await selectOfferPricing(offer, undefined, pool, viewer)
      : await selectOfferPricing(offer, requestedOptionId, pool, viewer).catch(() => selectOfferPricing(offer, undefined, pool, viewer));
  if (baseStandIn && (selectedOffer.pricing_option_id ?? null) === null) {
    selectedOffer = await selectOfferPricing(offer, baseStandIn.id, pool, viewer);
  }
  const priced = toPricedOffer(selectedOffer);
  const additionalRecommended = offeredPricing.some((option) => option.recommended);
  // QA rows 202-203: null unless the owner has switched something on for this offer.
  const checkoutRequirements = await publicCheckoutRequirements(offer.id, [
    ...(baseAvailable ? [{ ...offer, pricing_option_id: null }] : []),
    ...offeredPricing.map((option) => optionOverlay(offer, option)),
  ]);

  let alreadyOwned = false;
  if (memberId !== null && productIds.length > 0) {
    const owned = new Set((await listMemberProducts(memberId)).map((p) => p.productId));
    alreadyOwned = productIds.every((id) => owned.has(id));
  }
  // Row 266: an offer that is held once (services/singlePurchase.ts). Signed-in
  // only, so the page never says what an address somebody typed already owns.
  const purchaseBlock = memberId !== null ? await purchaseBlockFor(offer, { memberId }) : null;

  return {
    id: offer.id,
    slug: offer.slug,
    title: offer.title,
    description: offer.description,
    checkoutHeadline: offer.checkout_headline,
    thumbnailUrl: offer.thumbnail_url,
    currency: selectedOffer.currency || "usd",
    amountCents: selectedOffer.amount_cents,
    billing: billingToJson(selectedOffer, priced),
    selectedPricingOptionId: selectedOffer.pricing_option_id ?? null,
    pricingOptions: [
      ...(!baseAvailable || baseStandIn ? [] : [pricingOptionJson(offer, null, pricingLabel(offer), !additionalRecommended)]),
      ...offeredPricing.map((option) => {
        const overlaid = optionOverlay(offer, option);
        const recommended = option.recommended || (!additionalRecommended && option.id === baseStandIn?.id);
        return pricingOptionJson(overlaid, option.id, option.label, recommended);
      }),
    ],
    orderForm: {
      collectTax: offer.collect_tax,
      collectAddress: offer.collect_address,
      collectPhone: offer.collect_phone,
      requireTerms: offer.require_terms,
      allowGifting: offer.allow_gifting,
      termsUrl: offer.terms_url,
      customFields: parseCustomFields(offer.custom_fields),
    },
    redirectUrl: offer.redirect_url,
    thankYouPageSlug: offer.thank_you_page_id,
    accessExpiresAfterDays: offer.access_expires_after_days,
    products: products.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle,
      description: p.description,
      thumbnailUrl: p.thumbnail_url,
      kind: p.kind,
    })),
    bumps: bumps.map((b) => ({
      id: b.id,
      productId: b.product_id,
      title: b.title || b.product_title,
      description: b.description,
      amountCents: b.amount_cents,
      formattedAmount: formatAmount(b.amount_cents, selectedOffer.currency),
      product: {
        slug: b.product_slug,
        title: b.product_title,
        thumbnailUrl: b.product_thumbnail_url,
        kind: b.product_kind,
      },
    })),
    upsells: upsells.map((u) => ({
      step: u.step,
      headline: u.headline,
      body: u.body,
      offer: {
        slug: u.offer_slug,
        title: u.offer_title,
        description: u.offer_description,
        thumbnailUrl: u.offer_thumbnail_url,
        currency: u.offer_currency,
        pricingType: u.offer_pricing_type,
        amountCents: u.offer_amount_cents,
      },
      downsell: u.downsell_slug
        ? {
            slug: u.downsell_slug,
            title: u.downsell_title,
            amountCents: u.downsell_amount_cents,
          }
        : null,
    })),
    quote: totalToJson(computeOrderTotal({ offer: priced })),
    alreadyOwned,
    /** `{ reason, message, href, linkLabel }` when this member cannot buy it again; null otherwise. */
    purchaseBlock,
    checkoutRequirements,
    /** Lounge founding/standard phase, seats and waitlist for this viewer; null elsewhere. */
    seatPricing,
    /**
     * `{ endsAt, endsLabel, serverNow, showCountdown }` or null: the offer's
     * own sale deadline. The selected price's closing time never moves it, so
     * the timer is the same whichever way to pay is chosen.
     */
    deadline: sale ? publicDeadline(sale.deadline, selectedOffer.sales_end_at, sale.timeZone) : null,
  };
}

/**
 * Looser than the checkout limiter because it protects far less: a quote reads
 * three tables and touches no external service. It still has a ceiling, since
 * an uncapped coupon field is a code-guessing oracle with a progress bar.
 */
const quoteLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});

export const quoteSchema = z.object({
  pricingOptionId: z.number().int().positive().nullable().optional(),
  couponCode: z.string().trim().max(64).optional(),
  bumpProductIds: z.array(z.number().int().positive()).max(20).optional(),
  pwywAmountCents: z.number().int().min(0).max(MAX_PWYW_CENTS).optional(),
  address: addressSchema.optional(),
});

/**
 * POST /api/offers/:slug/quote
 *
 * Called on every coupon keystroke and bump toggle, so it is advisory by
 * design: a coupon that fails here comes back as `couponError` with a 200 and
 * the untouched total, rather than an error the form has to recover from.
 *
 * Nothing in the body sets a price. The request chooses among options the offer
 * already defines — which bumps, which code, how much above the pay-what-you-want
 * floor — and every figure is then read from `offers`, `offer_bumps` and
 * `coupons`. The quote is not remembered either: the charge recomputes it from
 * the same tables, so a stale or edited quote buys nothing.
 */
offersRouter.post(
  "/offers/:slug/quote",
  quoteLimiter,
  optionalMember,
  asyncHandler(async (req, res) => {
    const parsed = quoteSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest("Invalid quote request", parsed.error.flatten());
    const body = parsed.data;

    const baseOffer = await loadPublishedOffer(req.params.slug);
    if (!baseOffer) throw notFound("Offer not found");
    // A closed sale is not quoted: 410 { error, code: "offer_closed", redirectTo }.
    await assertOfferOpen(baseOffer.id);
    res.json(await buildOfferQuote(baseOffer, body, req.member?.email ?? null));
  })
);

/**
 * The quote arithmetic behind `/offers/:slug/quote`, shared with the admin's
 * checkout preview. Read-only: the coupon check is an unlocked snapshot and
 * nothing is written.
 */
export async function buildOfferQuote(
  baseOffer: OfferRow,
  body: z.infer<typeof quoteSchema>,
  memberEmail: string | null,
  /** The preview reports an undeliverable offer in its banner instead of failing the quote. */
  options: { skipDeliverability?: boolean } = {}
): Promise<Record<string, unknown>> {
  let offer = await selectOfferPricing(baseOffer, body.pricingOptionId, pool, { email: memberEmail });

  // A code on a "deposit + monthly payments by <date>" option comes off the
  // remaining balance, never the deposit (services/balanceCoupon.ts). It is
  // checked here and the reduced plan quoted; today's total stays the deposit.
  let balanceDiscount: BalanceDiscount | null = null;
  let balanceCoupon: ValidatedCoupon | null = null;
  let balanceCouponError: string | null = null;
  const balancePlan = isDeadlineDepositOffer(offer);
  if (body.couponCode && balancePlan) {
    const check = await validateCoupon(body.couponCode, offer.id, memberEmail);
    if (!check.ok) balanceCouponError = check.reason;
    else {
      const applied = applyBalanceCoupon(offer, check.coupon);
      if (applied.ok) {
        offer = applied.offer;
        balanceDiscount = applied.discount;
        balanceCoupon = check.coupon;
      } else balanceCouponError = applied.reason;
    }
  }

  const priced = toPricedOffer(offer);
  const bumpRows = await withoutHeldBumps(await loadOfferBumps(offer.id), { email: memberEmail });
  const bumps = selectBumps(bumpRows, body.bumpProductIds ?? []);
  if (!options.skipDeliverability) await assertOfferDeliverable(offer.id, body.bumpProductIds ?? []);

  let coupon: ValidatedCoupon | null = null;
  let couponError: string | null = null;
  if (body.couponCode && !balancePlan) {
    // Only a signed-in member's own address is used for the once-per-customer
    // check. Honouring one from the body would turn this endpoint into a way
    // to ask whether a given stranger has redeemed a given code.
    if ((offer.deposit_cents ?? 0) > 0) throw badRequest("Coupon codes cannot be combined with a deposit payment plan.");
    const check = await validateCoupon(body.couponCode, offer.id, memberEmail);
    if (check.ok) coupon = check.coupon;
    else couponError = check.reason;
  }

  const taxRateBps = await resolveTaxRateBps(offer, submittedTaxAddress(offer, body.address));
  const total = computeOrderTotal({
    offer: priced,
    bumps,
    coupon,
    taxRateBps,
    pwywAmountCents: body.pwywAmountCents,
  });

  return {
    offerSlug: offer.slug,
    selectedPricingOptionId: offer.pricing_option_id ?? null,
    billing: billingToJson(offer, priced),
    taxRateBps,
    appliedBumpProductIds: bumps.map((b) => b.productId),
    coupon: coupon
      ? {
          code: coupon.code,
          percentOff: coupon.percentOff,
          amountOffCents: coupon.amountOffCents,
          duration: coupon.duration,
        }
      : null,
    couponError,
    ...totalToJson(total),
    ...(balancePlan
      ? {
          coupon: balanceCoupon
            ? {
                code: balanceCoupon.code,
                percentOff: balanceCoupon.percentOff,
                amountOffCents: balanceCoupon.amountOffCents,
                duration: balanceCoupon.duration,
              }
            : null,
          couponError: balanceCouponError,
          balanceDiscount: balanceDiscount ? balanceDiscountJson(balanceDiscount) : null,
        }
      : {}),
  };
}

/** A closed offer answers `{ error, code: "offer_closed", redirectTo }` (services/offerDeadline.ts). */
offersRouter.use(offerClosedHandler);
