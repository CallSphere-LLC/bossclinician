import { validateCollectedEmail } from "../../email/sesValidation";
import { cartItemsSchema, priceCart, type CartItem } from "../../services/cart";
import { followRecoveryLink } from "../../services/checkoutRecovery";
import crypto from "crypto";
import { Request, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type Stripe from "stripe";
import type { PoolClient } from "pg";
import { pool } from "../../db/pool";
import { assertOfferDeliverable } from "../../services/downloadReadiness";
import { assertOfferOpen, offerClosedHandler, offerDeadline } from "../../services/offerDeadline";
import {
  checkoutRequirementFields,
  enforceCheckoutRequirements,
  offerHasRequirements,
  recordAcceptedRequirements,
  refuseRequirementsInCart,
} from "../../services/checkoutRequirements";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, conflict, forbidden, notFound, serviceUnavailable } from "../../utils/httpError";
import { purchaseBlockFor } from "../../services/singlePurchase";
import { stripe } from "../../stripe/client";
import { env, stripeEnabled, stripeTestMode } from "../../config/env";
import { optionalMember } from "../../middleware/memberAuth";
import { safeEqual } from "../../auth/tokens";
import {
  claimRedemption,
  releaseRedemption,
  validateCoupon,
  type ValidatedCoupon,
} from "../../services/coupons";
import {
  applyBalanceCoupon,
  balanceDiscountCents,
  balanceDiscountJson,
  isDeadlineDepositOffer,
  type BalanceDiscount,
} from "../../services/balanceCoupon";
import { fulfillPayment } from "../../services/fulfillment";
import { deliverPurchase, notifyOwnerOfSale } from "../../services/purchaseDelivery";
import { resolveAttribution } from "../../services/affiliates";
import { VISITOR_COOKIE } from "./affiliateTracking";
import { addInterval, computeOrderTotal, type OrderTotal } from "../../services/pricing";
import { movedChargeAnchor } from "../../services/deadlinePlan";
import { readSetting } from "../../services/settings";
import { cleanStatementDescriptor } from "../../services/paymentRules";
import { applyDescriptorToPrice } from "../../stripe/descriptor";
import { paypalEnabled, paypalEnvironment, createPayPalOrder, createPayPalSubscription, getPayPalOrder, getPayPalSubscription } from "../../services/paypalClient";
import {
  PayPalPlanError,
  buildPayPalPlanSpec,
  ensurePayPalPlan,
  failPendingPayPalOrder,
  reconcilePayPalSubscription,
  settlePayPalOrder,
} from "../../services/paypalBilling";
import {
  MAX_PWYW_CENTS,
  addressSchema,
  billingToJson,
  isRecurring,
  loadOfferBumps,
  loadPublishedOffer,
  loadPublishedOfferById,
  parseCustomFields,
  resolveTaxRateBps,
  selectOfferPricing,
  selectBumps,
  withoutHeldBumps,
  submittedTaxAddress,
  toPricedOffer,
  totalToJson,
  type BillingAddress,
  type CustomFieldDef,
  type OfferRow,
} from "./offers";
import { reserveLoungeSeat } from "../../services/loungeSeats";
import { recordCheckoutStart, visitorKeyOf } from "../../services/traffic/tracking";

/**
 * Offer checkout — orders, PaymentIntents and the post-purchase upsell.
 *
 * The legacy `/checkout/session` path in checkout.ts still sells a single
 * course through Stripe's hosted page; this one drives the Payment Element, so
 * it returns a client secret and the browser never leaves the site. That is
 * what makes order bumps, custom fields and one-click upsells possible.
 *
 * The rule that governs every route here: the request chooses, the database
 * prices. A body may say which bumps were ticked, which code was typed and how
 * far above a pay-what-you-want floor to go; it may never say what any of that
 * costs. Every figure charged is recomputed from `offers`, `offer_bumps` and
 * `coupons` immediately before the charge, inside the transaction that writes
 * the order.
 */
export const checkoutOfferRouter = Router();

/* ------------------------------------------------------------- order tokens */

/**
 * Proof that the person asking about an order is the person who placed it.
 *
 * A guest checkout has no account to authenticate against, and the success page
 * still has to be able to read its own order back. An HMAC over the order id
 * gives that without a new column or a lookup table: the value is unguessable,
 * verifiable in constant time, and cannot be extended to a neighbouring order
 * id by incrementing anything.
 *
 * Domain-separated from the member session key so a receipt token can never be
 * presented as a session, or the reverse.
 */
const ORDER_TOKEN_INFO = "bossclinician/order-receipt-token/v1";
const ORDER_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

let orderTokenKey: Buffer | null = null;

function orderTokenSecret(): Buffer {
  if (orderTokenKey === null) {
    orderTokenKey = Buffer.from(
      crypto.hkdfSync(
        "sha256",
        Buffer.from(env.jwtSecret, "utf8"),
        Buffer.alloc(0),
        Buffer.from(ORDER_TOKEN_INFO, "utf8"),
        32
      )
    );
  }
  return orderTokenKey;
}

function signOrder(orderId: number, expiresAt: number): string {
  return crypto
    .createHmac("sha256", orderTokenSecret())
    .update(`${orderId}.${expiresAt}`)
    .digest("base64url");
}

function issueOrderToken(orderId: number): string {
  const expiresAt = Math.floor(Date.now() / 1000) + ORDER_TOKEN_TTL_SECONDS;
  return `${expiresAt}.${signOrder(orderId, expiresAt)}`;
}

function orderTokenValid(orderId: number, token: string): boolean {
  const [expiresPart, signature] = token.split(".");
  if (!expiresPart || !signature) return false;
  const expiresAt = Number(expiresPart);
  if (!Number.isInteger(expiresAt) || expiresAt * 1000 <= Date.now()) return false;
  return safeEqual(signature, signOrder(orderId, expiresAt));
}

/* ---------------------------------------------------------------- limiters */

const TOO_MANY = { error: "Too many requests. Please try again later." };

/** Every call reaches Stripe and can create a customer, so the ceiling is low. */
const offerCheckoutLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: TOO_MANY,
});

/**
 * Higher than checkout because the browser fires this from an onBlur handler
 * and a shopper who edits their address three times is not abusing anything.
 * Still capped: the endpoint writes a row keyed on an unverified email address.
 */
const abandonedLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: TOO_MANY,
});

/** One-click charges. A loop here spends a real customer's money. */
const upsellLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: TOO_MANY,
});

/** The success page polls this while it waits for the webhook to land. */
const orderReadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: TOO_MANY,
});

/* ----------------------------------------------------------------- helpers */

/**
 * "View as member" must not be able to spend the member's money. The middleware
 * version of this guard requires a signed-in member, which checkout does not,
 * so the same rule is applied by hand on the routes that move money.
 */
function refuseImpersonation(req: Request): void {
  if (req.member?.impersonatedBy !== undefined) {
    throw forbidden("Viewing as a member is read-only.");
  }
}

/**
 * The partner-attribution token this browser is carrying, if any.
 *
 * HttpOnly, so it can only be read here — see routes/public/affiliateTracking.ts
 * for why that matters.
 */
function visitorToken(req: Request): string {
  const raw = req.cookies?.[VISITOR_COOKIE];
  return typeof raw === "string" ? raw : "";
}

const submittedFieldSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));

/**
 * The answers to the offer's own order-form questions, and nothing else.
 *
 * Built by walking the configured fields rather than the submitted object, so
 * an extra key in the body is dropped instead of stored — `custom_field_data`
 * is rendered back into the admin and onto receipts, and it should only ever
 * contain what Yvette asked for.
 */
function collectCustomFields(
  defs: CustomFieldDef[],
  submitted: Record<string, string | number | boolean> | undefined
): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const def of defs) {
    const raw = submitted?.[def.key];
    const value = raw === undefined ? "" : String(raw).trim().slice(0, 2000);
    const label = def.label || def.key;
    if (def.required && value === "") throw badRequest(`${label} is required`);
    if (value !== "" && def.options.length > 0 && !def.options.includes(value)) {
      throw badRequest(`${label} is not one of the available options`);
    }
    if (value !== "") out[def.key] = value;
  }
  return out;
}

/**
 * The billing address as stored on an order.
 *
 * Read field by field rather than through `addressSchema`, which is strict
 * because it guards a request body. An order written by the admin with a
 * spelled-out country should still yield a usable state for the tax lookup
 * instead of collapsing the whole address on one unexpected value.
 */
function readAddress(raw: unknown): BillingAddress {
  if (typeof raw !== "object" || raw === null) return {};
  const source = raw as Record<string, unknown>;
  const pick = (key: string): string | undefined => {
    const value = source[key];
    return typeof value === "string" && value !== "" ? value.slice(0, 200) : undefined;
  };
  return {
    line1: pick("line1"),
    line2: pick("line2"),
    city: pick("city"),
    state: pick("state"),
    postalCode: pick("postalCode"),
    country: pick("country"),
  };
}

/**
 * An order's own figures, rebuilt from what was written when it was created.
 *
 * A retried upsell charge must be for the amount the order says, not for
 * whatever the offer costs now — otherwise a price change between the two
 * clicks bills one number and records another.
 */
async function loadOrderTotal(orderId: number): Promise<OrderTotal> {
  const orderRes = await pool.query<{
    currency: string;
    subtotal_cents: number;
    discount_cents: number;
    tax_cents: number;
    total_cents: number;
  }>(
    `SELECT currency, subtotal_cents, discount_cents, tax_cents, total_cents
       FROM orders WHERE id = $1`,
    [orderId]
  );
  const order = orderRes.rows[0];
  if (!order) throw notFound("Order not found");

  const itemsRes = await pool.query<{
    offer_id: number | null;
    product_id: number | null;
    title: string;
    kind: string;
    quantity: number;
    unit_cents: number;
    amount_cents: number;
  }>(
    `SELECT offer_id, product_id, title, kind, quantity, unit_cents, amount_cents
       FROM order_items WHERE order_id = $1 ORDER BY id`,
    [orderId]
  );

  return {
    lines: itemsRes.rows.map((i) => ({
      kind: i.kind === "bump" || i.kind === "upsell" ? i.kind : "offer",
      offerId: i.offer_id ?? undefined,
      productId: i.product_id ?? undefined,
      title: i.title,
      quantity: i.quantity,
      unitCents: i.unit_cents,
      amountCents: i.amount_cents,
    })),
    subtotalCents: order.subtotal_cents,
    discountCents: order.discount_cents,
    taxableCents: Math.max(0, order.subtotal_cents - order.discount_cents),
    taxCents: order.tax_cents,
    totalCents: order.total_cents,
    currency: order.currency,
  };
}

/**
 * The Stripe customer this buyer already has, or a new one.
 *
 * Reusing it keeps a returning customer's saved cards and receipts on one
 * record, which is also what lets an upsell charge a card entered months ago.
 *
 * That reuse is gated on an AUTHENTICATED member and nothing else. Matching on
 * a submitted email would let a signed-out stranger type a customer's address
 * and be handed that customer's Stripe id — and with it, their saved card. The
 * concrete attack: post a trial subscription offer with the victim's email,
 * abandon the tab, and Stripe bills the victim's default payment method when
 * the trial ends, on a subscription they never agreed to. The same handle also
 * makes the post-purchase upsell an off-session charge against their card.
 *
 * An unverified email address proves nothing, so it may not be used to reach an
 * existing payment relationship. A guest gets a fresh customer; the records are
 * merged later against the account they claim, where ownership is proven.
 */
async function resolveStripeCustomerId(input: {
  memberId: number | null;
  email: string;
  name: string;
}): Promise<string> {
  if (input.memberId !== null) {
    const existing = await pool.query<{ stripe_customer_id: string }>(
      `SELECT stripe_customer_id
         FROM orders
        WHERE stripe_customer_id IS NOT NULL
          AND member_id = $1
        ORDER BY created_at DESC
        LIMIT 1`,
      [input.memberId]
    );
    const found = existing.rows[0]?.stripe_customer_id;
    if (found) {
      try {
        const customer = await stripe().customers.retrieve(found);
        if (!customer.deleted) return found;
      } catch (error) {
        // Live customer IDs cannot be reused in a sandbox (or another account).
        if (!(error instanceof Error) || !("code" in error) || error.code !== "resource_missing") throw error;
      }
    }
  }

  const customer = await stripe().customers.create({
    email: input.email,
    ...(input.name ? { name: input.name } : {}),
    ...(input.memberId ? { metadata: { memberId: String(input.memberId) } } : {}),
  });
  return customer.id;
}

/**
 * The Stripe Price a recurring offer bills against.
 *
 * An offer configured in the Stripe dashboard names its own price and that one
 * wins. Otherwise one is minted from the offer's own figures and written back,
 * so the second sale of the same plan reuses it rather than filling the account
 * with a Price per checkout.
 *
 * Editing the amount, the currency or the billing shape releases the pinned id
 * (see PUT /admin/offers/:id), so the mint here is not a once-in-a-lifetime
 * event and the idempotency key has to distinguish one set of figures from the
 * next. Two shoppers arriving together on the first sale of a plan then share
 * one Price instead of creating two for the same $99/mo.
 *
 * The Product is reused when the offer already has one: it carries the name,
 * not the amount, so one entry per offer is right and one per repricing is not.
 */
async function ensureRecurringPrice(offer: OfferRow): Promise<string> {
  if (offer.stripe_price_id) return offer.stripe_price_id;
  if (!offer.interval) throw badRequest("This offer is not set up for recurring billing");

  const { params, idempotencyKey } = recurringPriceRequest(offer, await cardStatementDescriptor());
  const price = await stripe().prices.create(params, { idempotencyKey });

  const productId = typeof price.product === "string" ? price.product : price.product.id;
  // Deadline contracts vary by enrollment date. Never pin one shopper's amount
  // to the option for later shoppers; Stripe's request hash still deduplicates.
  if (offer.balance_due_by) return price.id;
  if (offer.pricing_option_id) {
    await pool.query(
      `UPDATE offer_pricing_options
          SET stripe_price_id = $2,
              stripe_product_id = COALESCE(stripe_product_id, $3),
              updated_at = now()
        WHERE id = $1 AND offer_id = $4 AND stripe_price_id IS NULL`,
      [offer.pricing_option_id, price.id, productId, offer.id],
    );
  } else {
    await pool.query(
      `UPDATE offers
          SET stripe_price_id = $2,
              stripe_product_id = COALESCE(stripe_product_id, $3),
              updated_at = now()
        WHERE id = $1 AND stripe_price_id IS NULL`,
      [offer.id, price.id, productId],
    );
  }

  return price.id;
}

/**
 * The Price create call for a recurring offer, and the idempotency key it goes
 * out under.
 *
 * Stripe refuses a key replayed within 24 hours with different parameters, and
 * the parameters move with more than the figures: the first mint sends
 * product_data, later ones name the Product it made, and a renamed title or a
 * new descriptor changes product_data too. Keying on the figures alone broke
 * $99 → $149 → $99 in one day. The key hashes the whole request, so an identical
 * request (two shoppers on the first sale) still shares one Price and any other
 * gets its own.
 */
export function recurringPriceRequest(
  offer: OfferRow,
  descriptor: string | undefined,
): { params: Stripe.PriceCreateParams; idempotencyKey: string } {
  const params: Stripe.PriceCreateParams = {
    currency: offer.currency || "usd",
    unit_amount: offer.amount_cents,
    recurring: { interval: offer.interval!, interval_count: offer.interval_count },
    ...(offer.stripe_product_id
      ? { product: offer.stripe_product_id }
      : {
          product_data: {
            name: offer.title,
            ...(descriptor ? { statement_descriptor: descriptor } : {}),
          },
        }),
    metadata: { offerId: String(offer.id), offerSlug: offer.slug },
  };
  const digest = crypto.createHash("sha256").update(JSON.stringify(params)).digest("hex");
  return { params, idempotencyKey: `offer-price-${offer.id}-${digest.slice(0, 32)}` };
}

/** Stripe accepts 5–22 Latin letters, digits and a small punctuation set. */
async function cardStatementDescriptor(): Promise<string | undefined> {
  const setting = await readSetting("customer_payments");
  // One cleaner for every place the setting reaches Stripe (services/paymentRules),
  // which also refuses a value with no letter in it — Stripe does.
  return cleanStatementDescriptor(setting.statementDescriptor);
}

/**
 * The Stripe coupon mirroring one of ours.
 *
 * Recurring charges are raised by Stripe from its own invoice, so a discount
 * that only exists in our database would apply to the first payment we compute
 * and silently vanish from every renewal. `duration` carries across: 'first'
 * becomes Stripe's 'once'.
 */
async function ensureStripeCoupon(coupon: ValidatedCoupon): Promise<string> {
  if (coupon.stripeCouponId) return coupon.stripeCouponId;

  const params: Stripe.CouponCreateParams = {
    name: coupon.code,
    duration: coupon.duration === "forever" ? "forever" : "once",
    metadata: { couponId: String(coupon.id), code: coupon.code },
  };
  if (coupon.percentOff !== null) {
    params.percent_off = coupon.percentOff;
  } else {
    params.amount_off = coupon.amountOffCents ?? 0;
    params.currency = coupon.currency;
  }

  // Keyed on our coupon id: if the write-back below is lost, the next checkout
  // to use the code gets the same Stripe coupon rather than a duplicate.
  const created = await stripe().coupons.create(params, {
    idempotencyKey: `offer-coupon-${coupon.id}`,
  });
  await pool.query(
    `UPDATE coupons SET stripe_coupon_id = $2 WHERE id = $1 AND stripe_coupon_id IS NULL`,
    [coupon.id, created.id]
  );
  return created.id;
}

/**
 * Removes pending invoice items whose subscription never came into being.
 *
 * A pending invoice item is attached to the CUSTOMER, not to an invoice and not
 * to an order, so one that outlives the checkout that created it is collected
 * on whatever that customer is billed for next: a $97 line on some other
 * subscription's renewal, with no order behind it, no `order_items` row and no
 * access granted. Nobody would ever find it from this end.
 *
 * Best effort by design. The order is already on its way to `failed` and the
 * caller has a real error to report; a sweep that threw would replace it with a
 * more confusing one, so a failure here is logged and the original stands.
 */
async function discardInvoiceItems(ids: string[]): Promise<void> {
  for (const id of ids) {
    await stripe()
      .invoiceItems.del(id)
      .catch((err: unknown) => {
        console.error(
          `[checkout] left a pending invoice item on a Stripe customer: ${id}`,
          (err as Error).message
        );
      });
  }
}

interface PendingOrderInput {
  cartItems?: CartItem[];
  acceptedTerms?: boolean;
  giftRecipientEmail?: string;
  giftMessage?: string;
  offer: OfferRow;
  memberId: number | null;
  email: string;
  billingName: string;
  billingPhone: string;
  billingAddress: BillingAddress;
  customFieldData: Record<string, string>;
  couponCode?: string;
  bumpProductIds: number[];
  pwywAmountCents?: number;
  taxRateBps: number;
  parentOrderId?: number | null;
  source: string;
  /** Lines that would be 'offer' become this — an upsell order is one purchase, not two. */
  primaryLineKind?: "offer" | "upsell";
  /** The first-party affiliate cookie, so this order can be credited to a partner. */
  visitorToken: string;
  /**
   * Set when a code was taken off the remaining balance of a "deposit + monthly
   * payments by <date>" option (services/balanceCoupon.ts). `offer` is then the
   * already-reduced plan; the deposit charged today is not discounted.
   */
  balanceDiscount?: BalanceDiscount | null;
}

interface PendingOrder {
  orderId: number;
  total: OrderTotal;
  coupon: ValidatedCoupon | null;
}

/**
 * Writes the order and its lines, at prices resolved inside the transaction.
 *
 * The coupon is revalidated here with a row lock rather than trusted from the
 * quote the page last showed. A code with one redemption left can be taken
 * between the two, and two shoppers reaching the last one together would
 * otherwise both read `redeemed` below the cap and both be let through.
 */
async function createPendingOrder(input: PendingOrderInput): Promise<PendingOrder> {
  // Sale deadline (migration 231): the last check before a NEW order is
  // written, for the checkout and the one-click upsell alike. An order that
  // already exists never comes through here, so it can still finish paying.
  await assertOfferOpen(input.offer.id);
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN");
    const now = Date.now();
    if ((input.offer.sales_start_at && new Date(input.offer.sales_start_at).getTime() > now) ||
        (input.offer.sales_end_at && new Date(input.offer.sales_end_at).getTime() <= now)) {
      throw badRequest("That payment option is no longer available. Refresh checkout to see the current choices.");
    }
    await assertOfferDeliverable(input.offer.id, input.bumpProductIds, client);

    const cart = input.cartItems ? await priceCart({items:input.cartItems,couponCode:input.couponCode,email:input.email,address:input.billingAddress,lock:true,checkout:{phone:input.billingPhone,acceptedTerms:input.acceptedTerms,customFields:input.customFieldData,giftRecipientEmail:input.giftRecipientEmail}},client) : null;
    let coupon: ValidatedCoupon | null = cart?.coupon ?? null;
    const balanceDiscount = input.balanceDiscount ?? null;
    if (input.couponCode && !cart && balanceDiscount) {
      // Revalidated under the row lock: the code may have been used up, ended or
      // changed since the page quoted it. The plan the buyer saw must be the plan
      // the code still gives, or nothing is written.
      const check = await validateCoupon(input.couponCode, input.offer.id, input.email, { client, lock: true });
      if (!check.ok) throw badRequest(check.reason);
      if (
        check.coupon.id !== balanceDiscount.couponId ||
        check.coupon.scope !== "offers" ||
        balanceDiscountCents(check.coupon, balanceDiscount.balanceBeforeCents) !== balanceDiscount.discountCents
      ) {
        throw badRequest("That discount code has just changed. Refresh this page to see your updated payments.");
      }
      coupon = check.coupon;
    } else if (input.couponCode && !cart) {
      if ((input.offer.deposit_cents ?? 0) > 0) throw badRequest("Coupon codes cannot be combined with a deposit payment plan.");
      const check = await validateCoupon(input.couponCode, input.offer.id, input.email, {
        client,
        lock: true,
      });
      if (!check.ok) throw badRequest(check.reason);
      coupon = check.coupon;
    }

    // Row 262: never charge a signed-in buyer for a bump they already have. The
    // same identity the checkout page and the quote filtered on, so the total
    // charged is the total shown (a guest's typed address is not used).
    const bumpRows = await withoutHeldBumps(
      await loadOfferBumps(input.offer.id, client),
      { memberId: input.memberId },
      client,
    );
    const total = cart?.total ?? computeOrderTotal({
      offer: toPricedOffer(input.offer),
      bumps: selectBumps(bumpRows, input.bumpProductIds),
      // A balance code is already in the plan; today's deposit is charged in full.
      coupon: balanceDiscount ? null : coupon,
      taxRateBps: input.taxRateBps,
      pwywAmountCents: input.pwywAmountCents,
    });

    // Attribution is resolved HERE and written onto the order, once. Every
    // figure downstream — the commission, the partner's statement, the payout —
    // reads the frozen `affiliate_id` rather than the cookie. Resolving it again
    // when the commission accrues weeks later would let whichever partner's link
    // the buyer happened to click since then take a sale somebody else made.
    const attributed = await resolveAttribution(input.visitorToken, input.offer.id, client);

    const storedCustomFields = cart ? Object.fromEntries(cart.groups.flatMap(group => parseCustomFields(group.offer.custom_fields).map(field => {
      const key = `${group.offer.id}:${field.key}`;
      return [key, String(input.customFieldData[key] ?? "").trim().slice(0,2000)];
    }))) : input.customFieldData;

    const orderRes = await client.query<{ id: number }>(
      `INSERT INTO orders
         (offer_id, pricing_option_id, member_id, email, amount_cents, currency, status,
          subtotal_cents, discount_cents, tax_cents, total_cents,
          coupon_id, coupon_code, billing_name, billing_phone, billing_address,
          custom_field_data, parent_order_id, source, affiliate_id, affiliate_click_id)
       VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       RETURNING id`,
      [
        input.offer.id,
        input.offer.pricing_option_id ?? null,
        input.memberId,
        input.email,
        total.totalCents,
        total.currency,
        total.subtotalCents,
        total.discountCents,
        total.taxCents,
        total.totalCents,
        coupon?.id ?? null,
        coupon?.code ?? "",
        input.billingName,
        input.billingPhone,
        JSON.stringify(input.billingAddress),
        JSON.stringify(storedCustomFields),
        input.parentOrderId ?? null,
        input.source,
        attributed?.affiliateId ?? null,
        attributed?.clickId ?? null,
      ]
    );
    const orderId = orderRes.rows[0].id;
    if (isRecurring(input.offer)) {
      const o = input.offer;
      await client.query("UPDATE orders SET billing_snapshot = $2::jsonb WHERE id = $1", [orderId, JSON.stringify({ pricing_type: o.pricing_type, amount_cents: o.amount_cents, deposit_cents: o.deposit_cents ?? 0, currency: o.currency, interval: o.interval, interval_count: o.interval_count, installment_count: o.installment_count, trial_days: o.trial_days, final_installment_cents:o.final_installment_cents, balance_due_by:o.balance_due_by, payment_schedule:o.payment_schedule, ...(balanceDiscount ? { plan_total_cents: o.plan_total_cents, balance_coupon: balanceDiscountJson(balanceDiscount) } : {}) })]);
    }
    if (cart) {
      await client.query(`UPDATE orders SET is_cart=true WHERE id=$1`,[orderId]);
      for (const group of cart.groups) {
        await client.query(`INSERT INTO order_offer_totals(order_id,offer_id,subtotal_cents,discount_cents,tax_cents,total_cents) VALUES($1,$2,$3,$4,$5,$6)`,[orderId,group.offer.id,group.total.subtotalCents,group.total.discountCents,group.total.taxCents,group.total.totalCents]);
        if(group.taxRateBps>0) await client.query(`INSERT INTO tax_records(order_id,country,state,postal_code,rate_bps,taxable_cents,tax_cents,currency,provider) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'internal')`,[orderId,input.billingAddress.country??"",input.billingAddress.state??"",input.billingAddress.postalCode??"",group.taxRateBps,group.total.taxableCents,group.total.taxCents,group.total.currency]);
      }
    }

    if (input.giftRecipientEmail) {
      await client.query(`UPDATE orders SET gift_recipient_email = $2, gift_message = $3 WHERE id = $1`,
        [orderId, input.giftRecipientEmail.toLowerCase(), input.giftMessage ?? ""]);
    } else if (input.parentOrderId) {
      await client.query(`UPDATE orders child SET gift_recipient_email = parent.gift_recipient_email,
        gift_message = parent.gift_message FROM orders parent WHERE child.id = $1 AND parent.id = $2`, [orderId, input.parentOrderId]);
    }

    for (const line of total.lines) {
      const kind = line.kind === "offer" ? (input.primaryLineKind ?? "offer") : line.kind;
      await client.query(
        `INSERT INTO order_items
           (order_id, offer_id, product_id, title, kind, quantity, unit_cents, amount_cents)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          orderId,
          line.offerId ?? input.offer.id,
          line.productId ?? null,
          line.title,
          kind,
          line.quantity,
          line.unitCents,
          line.amountCents,
        ]
      );
    }

    // Written in the same transaction as the order it belongs to, because a
    // tax figure that can exist without its order — or an order whose tax
    // cannot be explained — is not an audit trail. `rate_bps` is the rate that
    // was actually applied; the address beside it is the one recorded on the
    // order, which is what a tax authority asks to see.
    if (!cart && (input.taxRateBps > 0 || total.taxCents > 0)) {
      await client.query(
        `INSERT INTO tax_records
           (order_id, country, state, postal_code, rate_bps,
            taxable_cents, tax_cents, currency, provider)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'internal')`,
        [
          orderId,
          input.billingAddress.country ?? "",
          input.billingAddress.state ?? "",
          input.billingAddress.postalCode ?? "",
          input.taxRateBps,
          total.taxableCents,
          total.taxCents,
          total.currency,
        ]
      );
    }

    // Inside the same transaction, while the coupon row is still locked. The
    // check above only read a count; this is what makes the cap binding, and
    // without it two shoppers reaching the last of a limited code both pass.
    if (coupon) {
      await claimRedemption(client, {
        couponId: coupon.id,
        orderId,
        memberId: input.memberId,
        email: input.email,
        amountCents: balanceDiscount ? balanceDiscount.discountCents : total.discountCents,
      });
    }

    await client.query("COMMIT");
    return { orderId, total, coupon };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * An order that never reached Stripe is dead, not waiting.
 *
 * Its coupon redemption goes back on the shelf: a customer who closed the tab
 * must not permanently consume one of fifty launch codes.
 */
async function markOrderFailed(orderId: number): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE orders SET status = 'failed', updated_at = now() WHERE id = $1 AND status = 'pending'`,
      [orderId]
    );
    await releaseRedemption(client, orderId);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/* ---------------------------------------------------------------- checkout */

const checkoutOfferSchema = z.object({
  cartItems: cartItemsSchema.optional(),
  pricingOptionId: z.number().int().positive().nullable().optional(),
  email: z.string().trim().email().max(320),
  name: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  address: addressSchema.optional(),
  customFields: submittedFieldSchema.optional(),
  couponCode: z.string().trim().max(64).optional(),
  bumpProductIds: z.array(z.number().int().positive()).max(20).optional(),
  pwywAmountCents: z.number().int().min(0).max(MAX_PWYW_CENTS).optional(),
  acceptedTerms: z.boolean().optional(),
  giftRecipientEmail: z.string().trim().email().max(320).optional(),
  giftMessage: z.string().trim().max(2000).optional(),
  paymentProvider: z.enum(["stripe", "paypal"]).optional(),
  ...checkoutRequirementFields,
});

/**
 * POST /api/checkout/offer/:slug
 *
 * Creates the order and whatever Stripe object collects the money: a
 * PaymentIntent for a one-time or pay-what-you-want offer, a Subscription for a
 * plan or a membership. Either way the answer is a client secret, because the
 * Payment Element renders card, Apple Pay, Google Pay and the 3DS challenge in
 * place from that one value.
 *
 * The order is written as `pending` and stays that way until the webhook says
 * otherwise. A browser reaching this endpoint has paid nothing yet.
 */
checkoutOfferRouter.post(
  "/checkout/offer/:slug",
  offerCheckoutLimiter,
  optionalMember,
  asyncHandler(async (req, res) => {
    refuseImpersonation(req);

    const parsed = checkoutOfferSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid checkout payload", parsed.error.flatten());
    const body = parsed.data;

    const baseOffer = await loadPublishedOffer(req.params.slug);
    if (!baseOffer) throw notFound("Offer not found");
    // Sale deadline: refused before anything is validated, recorded or charged.
    // 410 { error: "This offer has ended.", code: "offer_closed", redirectTo }.
    await assertOfferOpen(baseOffer.id);
    // Lounge: the founding or standard price is picked here from the seat count
    // (services/loungeSeats.ts); a price of the other phase is refused.
    let offer = await selectOfferPricing(baseOffer, body.pricingOptionId, undefined, { memberId: req.member?.id ?? null });
    // A code on a "deposit + monthly payments by <date>" option comes off the
    // remaining balance (services/balanceCoupon.ts). Worked out before the terms
    // are built, so the agreement records the reduced payments; revalidated
    // under lock when the order is written.
    let balanceDiscount: BalanceDiscount | null = null;
    if (body.couponCode && !body.cartItems && isDeadlineDepositOffer(offer)) {
      if (body.paymentProvider === "paypal") {
        throw badRequest("Discount codes on this payment plan can be used when paying by card. Please choose card to continue.");
      }
      const check = await validateCoupon(body.couponCode, offer.id, (req.member?.email ?? body.email).trim().toLowerCase());
      if (!check.ok) throw badRequest(check.reason);
      const applied = applyBalanceCoupon(offer, check.coupon);
      if (!applied.ok) throw badRequest(applied.reason);
      offer = applied.offer;
      balanceDiscount = applied.discount;
    }
    if (body.paymentProvider === "paypal") {
      if (!paypalEnabled()) throw serviceUnavailable("PayPal checkout is not available right now. Please pay by card.");
      if ((offer.currency || "usd").toLowerCase() !== "usd") throw badRequest("PayPal checkout supports US dollar offers only. Please pay by card.");
      if (offer.minimum_months) throw badRequest("This membership is paid by card. Please choose card to continue.");
      if (isRecurring(offer) && body.cartItems) throw badRequest("Subscriptions and payment plans are bought from their own checkout page.");
    }
    if (body.cartItems && (body.cartItems[0].slug !== offer.slug || (body.cartItems[0].pricingOptionId ?? null) !== (offer.pricing_option_id ?? null))) throw badRequest("The cart changed. Refresh it before paying.");

    // A percent-off code on a subscription with no end would discount it forever.
    if (offer.minimum_months && body.couponCode) throw badRequest("Discount codes are not available for this membership option.");
    if (body.giftRecipientEmail && (!offer.allow_gifting || isRecurring(offer))) {
      throw badRequest("This offer cannot be sent as a gift. Choose a one-time purchase.");
    }
    if (offer.require_terms && body.acceptedTerms !== true) {
      throw badRequest("Please accept the terms to continue");
    }
    if (offer.collect_phone && !body.phone) {
      throw badRequest("A phone number is required");
    }
    if (offer.collect_address && (!body.address?.line1 || !body.address.country)) {
      throw badRequest("A billing address is required");
    }
    const customFieldData = body.cartItems ? Object.fromEntries(Object.entries(body.customFields??{}).map(([key,value])=>[key,String(value)])) : collectCustomFields(
      parseCustomFields(offer.custom_fields),
      body.customFields
    );

    // A signed-in buyer's own email wins over whatever the form posted, so a
    // purchase can never be attached to somebody else's account.
    const memberId = req.member?.id ?? null;
    const email = (req.member?.email ?? body.email).trim().toLowerCase();
    if (!req.member) {
      const validation = await validateCollectedEmail(email);
      if (!validation.accepted) throw badRequest(validation.reason || "Please check your email address.");
    }
    if (body.giftRecipientEmail) {
      const giftValidation = await validateCollectedEmail(body.giftRecipientEmail);
      if (!giftValidation.accepted) throw badRequest(giftValidation.reason || "Please check the gift recipient email address.");
    }
    // Row 266: an offer that is held once is not sold twice. Asked of whoever
    // would receive the access (the gift's recipient, else the buyer), before
    // anything is recorded or charged. No query for any other offer.
    const purchaseBlock = await purchaseBlockFor(
      baseOffer,
      body.giftRecipientEmail ? { email: body.giftRecipientEmail } : { memberId, email },
    );
    if (purchaseBlock) {
      throw conflict(
        body.giftRecipientEmail
          ? `The person you are buying this for already has access to ${baseOffer.title}.`
          : req.member
            ? purchaseBlock.message
            : `${purchaseBlock.message} Sign in to open it from your library.`,
        { code: "already_has_access", href: purchaseBlock.href, linkLabel: purchaseBlock.linkLabel },
      );
    }
    // QA rows 202-203: boxes, agreements and invitations the owner switched on.
    // Checked before any order or charge exists; null when none are on.
    if (body.cartItems) await refuseRequirementsInCart(body.cartItems.map((item) => item.slug));
    const acceptedRequirements = body.cartItems
      ? null
      : await enforceCheckoutRequirements({
          offer,
          email,
          memberId,
          giftRecipientEmail: body.giftRecipientEmail,
          acceptedTerms: body.acceptedTerms,
          acknowledgments: body.checkoutAcknowledgments,
          signatures: body.agreementSignatures,
          invitationToken: body.invitationToken,
          buyerTimeZone: body.buyerTimeZone,
          ip: req.ip,
          userAgent: req.get("user-agent"),
        });
    const billingName = body.name ?? "";
    const billingAddress = body.address ?? {};

    const taxRateBps = await resolveTaxRateBps(offer, submittedTaxAddress(offer, billingAddress));

    const { orderId, total, coupon } = await createPendingOrder({
      cartItems: body.cartItems,
      acceptedTerms: body.acceptedTerms,
      offer,
      memberId,
      email,
      billingName,
      giftRecipientEmail: body.giftRecipientEmail,
      giftMessage: body.giftMessage,
      billingPhone: body.phone ?? "",
      billingAddress,
      customFieldData,
      couponCode: body.couponCode,
      bumpProductIds: body.bumpProductIds ?? [],
      pwywAmountCents: body.pwywAmountCents,
      taxRateBps,
      source: "checkout",
      visitorToken: visitorToken(req),
      balanceDiscount,
    });
    void recordCheckoutStart(visitorKeyOf(req), orderId, `/checkout/${offer.slug}`);

    if (acceptedRequirements) {
      try {
        await recordAcceptedRequirements({ orderId, accepted: acceptedRequirements, total, couponCode: coupon?.code });
      } catch (err) {
        await markOrderFailed(orderId);
        throw err;
      }
    }

    // Lounge founding places and VIP seats: reserved before any charge exists,
    // or a 409 (price just changed / VIP waitlist). A no-op for other offers.
    try {
      await reserveLoungeSeat({ orderId, offerSlug: offer.slug, pricePhase: offer.price_phase, email, signedIn: Boolean(req.member), pricingType: offer.pricing_type });
    } catch (err) {
      await markOrderFailed(orderId);
      throw err;
    }

    const receipt = {
      orderId,
      orderToken: issueOrderToken(orderId),
      offerSlug: offer.slug,
      billing: billingToJson(offer, toPricedOffer(offer)),
      selectedPricingOptionId: offer.pricing_option_id ?? null,
      redirectUrl: offer.redirect_url || null,
      thankYouPageSlug: offer.thank_you_page_id,
      ...totalToJson(total),
    };

    // A genuinely free enrolment has nothing to charge and so no webhook to
    // wait for. It still runs through the same fulfilment service a paid order
    // does, which is what keeps access, member creation and cart recovery
    // identical either way — and through the same delivery service, which is
    // what keeps the receipt, the welcome and the set-password link identical
    // too.
    //
    // "Free" here is overwhelmingly a 100%-off coupon on a paid offer rather
    // than an offer priced at nothing, so the buyer expects exactly what a
    // paying buyer gets. Skipping the emails on this branch meant a coupon that
    // covered the whole price bought silence: access granted, nothing said, and
    // a guest account with no password and no link to claim it.
    if (total.totalCents === 0 && !isRecurring(offer)) {
      const result = await fulfillPayment({
        orderId,
        amountCents: 0,
        currency: total.currency,
        email,
      });

      if (result.fulfilled) {
        await deliverPurchase({
          orderId,
          memberId: result.memberId,
          createdMember: result.createdMember,
        });
        notifyOwnerOfSale({ orderId });
      }
      res.status(201).json({
        ...receipt,
        status: "paid",
        requiresPayment: false,
        clientSecret: null,
        clientSecretType: null,
        memberCreated: result.createdMember,
      });
      return;
    }

    if (body.paymentProvider === "paypal") {
      // PayPal sends the buyer back here; the receipt token stays in the
      // browser (sessionStorage) and never travels through PayPal's redirect.
      const returnBase = `${env.publicSiteUrl}/checkout/paypal/return?orderId=${orderId}`;
      try {
        if (total.currency.toLowerCase() !== "usd") throw badRequest("PayPal checkout supports US dollar offers only. Please pay by card.");
        await pool.query(`UPDATE orders SET payment_provider = 'paypal', updated_at = now() WHERE id = $1`, [orderId]);

        if (isRecurring(offer)) {
          // PayPal plans bill on deposit-day anniversaries only; a plan moved to
          // the payoff day is card-only.
          if (offer.balance_due_by && movedChargeAnchor(offer.payment_schedule)) throw badRequest("This payment plan is paid by card. Please choose card payment.");
          // The plan is priced from the order the database just wrote, never
          // from the request: list price, coupon share, bumps as a one-off.
          let spec: ReturnType<typeof buildPayPalPlanSpec>;
          try {
            spec = buildPayPalPlanSpec({
              offerId: offer.id,
              pricingOptionId: offer.pricing_option_id ?? null,
              title: offer.title,
              currency: offer.currency,
              pricingType: offer.pricing_type,
              interval: offer.interval,
              intervalCount: offer.interval_count,
              installmentCount: offer.installment_count,
              trialDays: offer.trial_days,
              depositCents: offer.deposit_cents ?? 0,
              recurringAmountCents: offer.amount_cents,
              finalInstallmentCents:offer.final_installment_cents,
              lines: total.lines,
              subtotalCents: total.subtotalCents,
              discountCents: total.discountCents,
              couponDuration: coupon ? coupon.duration : null,
            });
          } catch (error) {
            if (error instanceof PayPalPlanError) throw badRequest(error.message);
            throw error;
          }
          const planId = await ensurePayPalPlan(spec, { offerId: offer.id, pricingOptionId: offer.pricing_option_id ?? null, title: offer.title });
          const approval = await createPayPalSubscription({
            orderId,
            planId,
            email,
            name: billingName,
            returnUrl: `${returnBase}&kind=subscription`,
            cancelUrl: `${returnBase}&kind=subscription&cancelled=1`,
          });
          await pool.query(`UPDATE orders SET paypal_subscription_id = $2, updated_at = now() WHERE id = $1`, [orderId, approval.id]);
          res.status(201).json({ ...receipt, status: "pending", requiresPayment: true,
            clientSecret: null, clientSecretType: null, paypalApproveUrl: approval.approveUrl, paypalKind: "subscription" });
          return;
        }

        const approval = await createPayPalOrder({
          orderId, amountCents: total.totalCents, title: offer.title,
          returnUrl: returnBase,
          cancelUrl: `${returnBase}&cancelled=1`,
        });
        await pool.query("UPDATE orders SET paypal_order_id=$2, updated_at=now() WHERE id=$1", [orderId, approval.id]);
        res.status(201).json({ ...receipt, status: "pending", requiresPayment: true,
          clientSecret: null, clientSecretType: null, paypalApproveUrl: approval.approveUrl, paypalKind: "order" });
      } catch (error) { await markOrderFailed(orderId); throw error; }
      return;
    }

    if (!stripeEnabled()) {
      await markOrderFailed(orderId);
      throw serviceUnavailable("Payments are not configured");
    }

    try {
      const customerId = await resolveStripeCustomerId({ memberId, email, name: billingName });
      const metadata: Stripe.MetadataParam = {
        orderId: String(orderId),
        offerId: String(offer.id),
        offerSlug: offer.slug,
        pricingType: offer.pricing_type,
        pricingOptionId: String(offer.pricing_option_id ?? ""),
      };

      if (isRecurring(offer)) {
        // Everything that can fail is resolved before the first invoice item
        // exists. Minting the Price, mirroring the coupon and working out where
        // a payment plan stops are all calls that can throw — a coupon whose
        // currency differs from the offer's is the everyday example — and each
        // one used to throw with a $97 bump already sitting on the customer.
        const priceId = await ensureRecurringPrice(offer);

        // Renewals take the statement descriptor from the Product behind the
        // price, so a Product minted before the setting — or in the Stripe
        // dashboard — is brought in line here. Never worth failing a sale over.
        try {
          await applyDescriptorToPrice(priceId, await cardStatementDescriptor());
        } catch (err) {
          console.warn(
            `[checkout] could not set the statement descriptor on ${priceId}:`,
            err instanceof Error ? err.message : err
          );
        }

        const params: Stripe.SubscriptionCreateParams = {
          customer: customerId,
          items: [{ price: priceId }],
          payment_behavior: "default_incomplete",
          payment_settings: { save_default_payment_method: "on_subscription" },
          expand: ["latest_invoice.confirmation_secret", "pending_setup_intent"],
          metadata: {
            ...metadata,
            installmentCount: String(offer.installment_count ?? ""),
            installmentCents: String(offer.amount_cents),
            ...(offer.minimum_months ? { minimumMonths: String(offer.minimum_months) } : {}),
          },
        };
        // Adjust only the opening invoice. The subscription Price remains the
        // regular installment amount, so no later invoice repeats the deposit.
        // Inline invoice items are created atomically with this subscription.
        if ((offer.deposit_cents ?? 0) > 0) {
          const recurringPrice = await stripe().prices.retrieve(priceId);
          const product = typeof recurringPrice.product === "string" ? recurringPrice.product : recurringPrice.product.id;
          params.add_invoice_items = [{ price_data: { currency: total.currency, product, unit_amount: offer.deposit_cents! - offer.amount_cents }, quantity: 1 }];
        }
        if (offer.trial_days > 0) params.trial_period_days = offer.trial_days;
        // A balance code is already in the reduced Price and schedule; the Stripe
        // coupon is never attached to the subscription.
        if (coupon && !balanceDiscount) params.discounts = [{ coupon: await ensureStripeCoupon(coupon) }];

        // A payment plan ends; a membership does not. Stopping the
        // subscription after the final installment is what makes "3 x $1,250"
        // three charges rather than a monthly bill nobody agreed to.
        if (offer.pricing_type === "payment_plan" && offer.installment_count && offer.interval) {
          const lastCharge = addInterval(
            new Date(),
            offer.interval,
            offer.interval_count * offer.installment_count
          );
          params.cancel_at = Math.floor(lastCharge.getTime() / 1000);
        }

        const bumpLines = total.lines.filter((line) => line.kind === "bump");
        const invoiceItemIds: string[] = [];

        let subscription: Stripe.Subscription;
        try {
          // Bumps are one-off purchases riding along with a recurring one. A
          // pending invoice item lands on the subscription's first invoice, so
          // the buyer is charged once for it rather than every renewal — which
          // means it has to exist before `subscriptions.create` raises that
          // invoice. The window cannot be closed, only made as narrow as one
          // call and swept if that call fails.
          for (const [index, line] of bumpLines.entries()) {
            const item = await stripe().invoiceItems.create(
              {
                customer: customerId,
                amount: line.amountCents,
                currency: total.currency,
                description: line.title,
                metadata: { orderId: String(orderId), productId: String(line.productId ?? "") },
              },
              // Keyed on the order and the line, so a checkout retried after a
              // network timeout charges for the bump once rather than twice.
              { idempotencyKey: `offer-order-${orderId}-bump-${index}` }
            );
            invoiceItemIds.push(item.id);
          }

          subscription = await stripe().subscriptions.create(params, {
            idempotencyKey: `offer-order-${orderId}`,
          });
        } catch (err) {
          await discardInvoiceItems(invoiceItemIds);
          throw err;
        }

        const invoice =
          typeof subscription.latest_invoice === "string" ? null : subscription.latest_invoice;
        const setupIntent =
          typeof subscription.pending_setup_intent === "string"
            ? null
            : subscription.pending_setup_intent;

        // With a trial there is no first payment to confirm, only a card to
        // collect — Stripe hands back a SetupIntent instead, and the Payment
        // Element takes either.
        const paymentSecret = invoice?.confirmation_secret?.client_secret ?? null;
        const setupSecret = setupIntent?.client_secret ?? null;

        await pool.query(
          `UPDATE orders SET stripe_customer_id = $2, updated_at = now() WHERE id = $1`,
          [orderId, customerId]
        );

        res.status(201).json({
          ...receipt,
          status: "pending",
          requiresPayment: true,
          clientSecret: paymentSecret ?? setupSecret,
          clientSecretType: paymentSecret ? "payment_intent" : setupSecret ? "setup_intent" : null,
          subscriptionId: subscription.id,
        });
        return;
      }

      const descriptor = await cardStatementDescriptor();
      const intent = await stripe().paymentIntents.create(
        {
          amount: total.totalCents,
          currency: total.currency,
          customer: customerId,
          // Apple Pay, Google Pay, cards and the 3DS challenge all come from
          // this one flag plus the Payment Element on the page.
          automatic_payment_methods: { enabled: true },
          // Keeping the method on file is what makes the post-purchase upsell a
          // single click instead of a second card entry. Scoped to card and Link
          // rather than set for the whole intent: buy-now-pay-later methods
          // (Klarna, Afterpay/Clearpay, Affirm) cannot be saved, and a
          // top-level setup_future_usage hides them from the Payment Element.
          // Checkout.tsx sends the same per-method options; the two must match.
          payment_method_options: {
            card: { setup_future_usage: "off_session" },
            link: { setup_future_usage: "off_session" },
          },
          receipt_email: email,
          description: offer.title,
          ...(descriptor ? { statement_descriptor_suffix: descriptor } : {}),
          metadata,
        },
        { idempotencyKey: `offer-order-${orderId}` }
      );

      await pool.query(
        `UPDATE orders
            SET stripe_payment_intent_id = $2, stripe_customer_id = $3, updated_at = now()
          WHERE id = $1`,
        [orderId, intent.id, customerId]
      );

      res.status(201).json({
        ...receipt,
        status: "pending",
        requiresPayment: true,
        clientSecret: intent.client_secret,
        clientSecretType: "payment_intent",
      });
    } catch (err) {
      await markOrderFailed(orderId);
      throw err;
    }
  })
);

/**
 * GET /api/checkout/paypal/config — whether to show the PayPal button. Never
 * reveals anything about the credentials; the environment only decides
 * whether the button carries a "sandbox" note.
 */
checkoutOfferRouter.get("/checkout/paypal/config", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const enabled = paypalEnabled();
  res.json({ enabled, environment: enabled ? paypalEnvironment() : null });
});

const paypalCaptureSchema = z.object({
  orderToken: z.string().min(20).max(200),
  paypalOrderId: z.string().regex(/^[A-Z0-9-]{5,64}$/),
});

/**
 * POST /api/checkout/paypal/:orderId/capture — the buyer is back from
 * approving a one-time PayPal payment. Captures it and fulfils the order; the
 * CHECKOUT.ORDER.APPROVED webhook does the same if the browser never returns.
 */
checkoutOfferRouter.post("/checkout/paypal/:orderId/capture", offerCheckoutLimiter, optionalMember, asyncHandler(async (req, res) => {
  refuseImpersonation(req);
  const orderId = Number(req.params.orderId);
  const parsed = paypalCaptureSchema.safeParse(req.body);
  if (!Number.isSafeInteger(orderId) || orderId <= 0 || !parsed.success || !orderTokenValid(orderId, parsed.data.orderToken)) throw forbidden("Invalid checkout confirmation");
  if (!paypalEnabled()) throw serviceUnavailable("PayPal checkout is not available right now");
  const found = await pool.query<{ status: string; paypal_order_id: string | null }>(
    "SELECT status,paypal_order_id FROM orders WHERE id=$1", [orderId]);
  const order = found.rows[0];
  if (!order || order.paypal_order_id !== parsed.data.paypalOrderId) throw notFound("Checkout not found");
  if (order.status === "paid") { res.json({ orderId, status: "paid" }); return; }
  if (order.status !== "pending") throw badRequest("This checkout can no longer be completed. Please start again.");
  const outcome = await settlePayPalOrder(orderId);
  if (outcome === "not_approved") throw badRequest("Approve the payment in PayPal first");
  res.json({ orderId, status: outcome });
}));

const paypalSubscriptionSchema = z.object({
  orderToken: z.string().min(20).max(200),
  paypalSubscriptionId: z.string().regex(/^I-[A-Z0-9]{5,60}$/),
});

/**
 * POST /api/checkout/paypal/:orderId/subscription — the buyer is back from
 * approving a PayPal subscription or payment plan. Reads PayPal's state and
 * fulfils once the first payment has completed (or straight away for a free
 * trial). "pending" means PayPal has not finished the first payment yet; the
 * page asks again, and the webhook finishes the job either way.
 */
checkoutOfferRouter.post("/checkout/paypal/:orderId/subscription", orderReadLimiter, optionalMember, asyncHandler(async (req, res) => {
  refuseImpersonation(req);
  const orderId = Number(req.params.orderId);
  const parsed = paypalSubscriptionSchema.safeParse(req.body);
  if (!Number.isSafeInteger(orderId) || orderId <= 0 || !parsed.success || !orderTokenValid(orderId, parsed.data.orderToken)) throw forbidden("Invalid checkout confirmation");
  if (!paypalEnabled()) throw serviceUnavailable("PayPal checkout is not available right now");
  const found = await pool.query<{ status: string; paypal_subscription_id: string | null }>(
    "SELECT status,paypal_subscription_id FROM orders WHERE id=$1", [orderId]);
  const order = found.rows[0];
  if (!order || order.paypal_subscription_id !== parsed.data.paypalSubscriptionId) throw notFound("Checkout not found");
  if (order.status === "paid") { res.json({ orderId, status: "paid" }); return; }
  if (order.status !== "pending") throw badRequest("This checkout can no longer be completed. Please start again.");
  const result = await reconcilePayPalSubscription(parsed.data.paypalSubscriptionId);
  res.json({ orderId, status: result.status === "paid" ? "paid" : result.status === "cancelled" ? "cancelled" : "pending" });
}));

/**
 * POST /api/checkout/paypal/:orderId/cancel — the buyer pressed cancel on
 * PayPal. Closes the order and hands its coupon back, unless PayPal says the
 * payment may still go through.
 */
checkoutOfferRouter.post("/checkout/paypal/:orderId/cancel", offerCheckoutLimiter, asyncHandler(async (req, res) => {
  const orderId = Number(req.params.orderId);
  const token = typeof req.body?.orderToken === "string" ? req.body.orderToken : "";
  if (!Number.isSafeInteger(orderId) || orderId <= 0 || !orderTokenValid(orderId, token)) throw forbidden("Invalid checkout cancellation");
  const found = await pool.query<{ status: string; paypal_order_id: string | null; paypal_subscription_id: string | null }>(
    "SELECT status,paypal_order_id,paypal_subscription_id FROM orders WHERE id=$1", [orderId]);
  const order = found.rows[0];
  if (!order || (!order.paypal_order_id && !order.paypal_subscription_id)) throw notFound("Checkout not found");
  if (order.status === "paid") throw badRequest("This payment has already completed");
  if (order.status === "pending") {
    if (order.paypal_subscription_id) {
      const sub = await getPayPalSubscription(order.paypal_subscription_id);
      if (sub.status !== "APPROVAL_PENDING" && sub.status !== "CANCELLED" && sub.status !== "EXPIRED") {
        throw badRequest("This payment may still complete; return to checkout confirmation");
      }
    } else if (order.paypal_order_id) {
      const paypal = await getPayPalOrder(order.paypal_order_id);
      if (paypal.status === "COMPLETED" || paypal.status === "APPROVED") throw badRequest("This payment may still complete; return to checkout confirmation");
    }
    await failPendingPayPalOrder(orderId);
  }
  res.json({ status: "cancelled" });
}));

checkoutOfferRouter.get("/checkout/recover/:token", abandonedLimiter, asyncHandler(async (req, res) => {
  const slug = await followRecoveryLink(String(req.params.token));
  if (!slug) throw notFound("This reminder link is no longer available");
  res.setHeader("Cache-Control", "no-store");
  // A reminder sent before the sale ended must not walk somebody back into a
  // closed checkout: they go where the owner sends everyone else. With no
  // destination set, the checkout page itself says the offer has ended.
  const deadline = await offerDeadline(slug);
  if (deadline?.closed && deadline.afterCloseUrl) {
    res.redirect(303, deadline.afterCloseUrl);
    return;
  }
  res.redirect(303, `/checkout/${encodeURIComponent(slug)}`);
}));

/* ------------------------------------------------------- abandoned capture */

const abandonedSchema = z.object({
  offerSlug: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320),
  firstName: z.string().trim().max(120).optional(),
});

/**
 * POST /api/checkout/abandoned
 *
 * Fired the moment the email field loses focus, long before anyone has decided
 * to buy. Nothing it can say is worth interrupting a checkout for, so every
 * outcome — bad payload, unknown offer, already recovered — is a 204 and the
 * page carries on.
 */
checkoutOfferRouter.post(
  "/checkout/abandoned",
  abandonedLimiter,
  optionalMember,
  asyncHandler(async (req, res) => {
    const parsed = abandonedSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(204).end();
      return;
    }
    const { offerSlug, firstName } = parsed.data;

    // The same rule the charge follows: a signed-in buyer's own address wins
    // over whatever the form posted. It is also what stops a member typing a
    // stranger's address and having their own member_id written onto that
    // person's recovery row — a row keyed on an address, joined to an account
    // that never asked for it. An impersonated session claims nothing, because
    // "view as member" is read-only everywhere else on this router too.
    // ...and it writes no row at all: the address it posts is the
    // impersonated member's own, and the owner looking through their eyes is
    // not that member starting a checkout to be reminded about.
    if (req.member?.impersonatedBy !== undefined) {
      res.status(204).end();
      return;
    }
    const member = req.member;
    const email = (member?.email ?? parsed.data.email).trim().toLowerCase();

    const offer = await loadPublishedOffer(offerSlug);
    if (offer) {
      // The guard on the conflict path keeps a cart that already converted from
      // being reopened by a stray keystroke on a back-button visit.
      await pool.query(
        `INSERT INTO abandoned_checkouts
           (offer_id, email, first_name, member_id, amount_cents, currency)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (offer_id, email) DO UPDATE SET
           first_name = CASE WHEN EXCLUDED.first_name <> ''
                             THEN EXCLUDED.first_name
                             ELSE abandoned_checkouts.first_name END,
           member_id    = COALESCE(EXCLUDED.member_id, abandoned_checkouts.member_id),
           amount_cents = EXCLUDED.amount_cents,
           updated_at   = now()
         WHERE abandoned_checkouts.recovered_at IS NULL`,
        [offer.id, email, firstName ?? "", member?.id ?? null, offer.amount_cents, offer.currency || "usd"]
      );
    }

    res.status(204).end();
  })
);

/* ------------------------------------------------------------------ upsell */

const upsellParamsSchema = z.object({
  slug: z.string().min(1).max(200),
  step: z.string().regex(/^\d{1,6}$/),
});

/** Capped at int4: an id Postgres cannot hold is a 404, not a failed query. */
const MAX_ORDER_ID = 2_147_483_647;

const upsellBodySchema = z.object({
  parentOrderId: z.number().int().positive().max(MAX_ORDER_ID),
  orderToken: z.string().max(400).optional(),
});

interface ParentOrderRow {
  id: number;
  member_id: number | null;
  email: string;
  status: string;
  currency: string;
  billing_name: string;
  billing_phone: string;
  billing_address: unknown;
  stripe_customer_id: string | null;
  stripe_payment_intent_id: string | null;
}

/**
 * The card the parent order was actually paid with, so the upsell needs no
 * re-entry.
 *
 * Strictly the payment method on the parent's own PaymentIntent. Falling back
 * to "any card on that Stripe customer" looks equivalent and is not: an order
 * can reach `paid` without a payment ever being made — a $0 trial invoice does
 * exactly that — leaving a valid receipt token for an order whose customer
 * record was never charged. Listing the customer's cards from there turns the
 * upsell into an off-session charge against a card the buyer never presented
 * for this purchase.
 *
 * If this order did not move money, there is no card it earned the right to
 * charge, and the customer is asked for one.
 */
async function savedPaymentMethodId(parent: ParentOrderRow): Promise<string | null> {
  if (!parent.stripe_payment_intent_id) return null;

  const intent = await stripe().paymentIntents.retrieve(parent.stripe_payment_intent_id, {
    expand: ["payment_method"],
  });
  if (intent.status !== "succeeded") return null;

  // Only a method saved for off-session use can be charged here: older
  // intents saved whatever was used (top-level setup_future_usage), newer ones
  // save card and Link only, so a Klarna or Afterpay purchase has nothing on
  // file and the customer is asked for a card instead.
  const method = intent.payment_method;
  if (method === null) return null;
  if (typeof method === "string") return intent.setup_future_usage === "off_session" ? method : null;
  const perMethod = (intent.payment_method_options as Record<string, { setup_future_usage?: string } | undefined> | null)?.[method.type];
  const saved = intent.setup_future_usage === "off_session" || perMethod?.setup_future_usage === "off_session";
  return saved ? method.id : null;
}

/**
 * POST /api/checkout/offer/:slug/upsell/:step
 *
 * The one-click charge behind a post-purchase upsell: `:slug` is the offer the
 * customer just bought, `:step` the offer_upsells row being accepted.
 *
 * Authentication is the parent order plus a proof of owning it — the receipt
 * token issued at checkout, or being signed in as the member the order belongs
 * to. Somebody else's order id is a 404 rather than a 403, because a 403 would
 * confirm that the id exists and tell an attacker how many orders have been
 * placed.
 */
checkoutOfferRouter.post(
  "/checkout/offer/:slug/upsell/:step",
  upsellLimiter,
  optionalMember,
  asyncHandler(async (req, res) => {
    refuseImpersonation(req);

    const params = upsellParamsSchema.safeParse(req.params);
    if (!params.success) throw notFound("Upsell not found");
    const parsedBody = upsellBodySchema.safeParse(req.body);
    if (!parsedBody.success) throw badRequest("Invalid upsell request", parsedBody.error.flatten());
    const body = parsedBody.data;

    const parentOffer = await loadPublishedOffer(params.data.slug);
    if (!parentOffer) throw notFound("Offer not found");

    const stepRes = await pool.query<{ upsell_offer_id: number }>(
      `SELECT u.upsell_offer_id
         FROM offer_upsells u
         JOIN offers o ON o.id = u.upsell_offer_id AND o.status = 'published'
        WHERE u.offer_id = $1 AND u.step = $2`,
      [parentOffer.id, Number(params.data.step)]
    );
    const upsellOfferId = stepRes.rows[0]?.upsell_offer_id;
    if (!upsellOfferId) throw notFound("Upsell not found");

    const upsellOffer = await loadPublishedOfferById(upsellOfferId);
    if (!upsellOffer) throw notFound("Upsell not found");
    await assertOfferDeliverable(upsellOffer.id);
    if (upsellOffer.base_price_active === false || isRecurring(upsellOffer) || (await offerHasRequirements(upsellOffer.id))) {
      throw badRequest("This offer has to be bought from its own checkout page");
    }

    const parentRes = await pool.query<ParentOrderRow>(
      `SELECT id, member_id, email, status, currency, billing_name, billing_phone,
              billing_address, stripe_customer_id, stripe_payment_intent_id
         FROM orders
        WHERE id = $1 AND offer_id = $2`,
      [body.parentOrderId, parentOffer.id]
    );
    const parent = parentRes.rows[0];
    if (!parent) throw notFound("Order not found");

    const ownsByToken = body.orderToken ? orderTokenValid(parent.id, body.orderToken) : false;
    const ownsByMember = req.member !== undefined && parent.member_id === req.member.id;
    if (!ownsByToken && !ownsByMember) throw notFound("Order not found");

    // Charging off-session against a card that has not actually cleared yet
    // would be selling on credit we do not extend.
    if (parent.status !== "paid") {
      throw badRequest("The original order hasn't finished processing yet");
    }

    // A declined attempt is deliberately not reused: it leaves a 'failed' order
    // behind, and the customer trying a different card deserves a fresh charge
    // rather than Stripe replaying the original decline from its idempotency
    // cache.
    const existing = await pool.query<{ id: number; status: string }>(
      `SELECT id, status FROM orders
        WHERE parent_order_id = $1 AND offer_id = $2 AND status IN ('paid', 'pending')
        ORDER BY id DESC LIMIT 1`,
      [parent.id, upsellOffer.id]
    );
    const reusable = existing.rows[0];
    if (reusable?.status === "paid") {
      res.json({
        status: "paid",
        orderId: reusable.id,
        orderToken: issueOrderToken(reusable.id),
        clientSecret: null,
        clientSecretType: null,
      });
      return;
    }

    let orderId: number;
    let total: OrderTotal;
    if (reusable) {
      // A second click while the first charge is still settling must not open a
      // second order, and must charge what the first one recorded.
      orderId = reusable.id;
      total = await loadOrderTotal(reusable.id);
    } else {
      const billingAddress = readAddress(parent.billing_address);
      const created = await createPendingOrder({
        offer: upsellOffer,
        memberId: parent.member_id,
        email: parent.email,
        billingName: parent.billing_name,
        billingPhone: parent.billing_phone,
        billingAddress,
        customFieldData: {},
        bumpProductIds: [],
        taxRateBps: await resolveTaxRateBps(upsellOffer, billingAddress),
        parentOrderId: parent.id,
        source: "upsell",
        primaryLineKind: "upsell",
        // An upsell is its own order, so its attribution is resolved at its own
        // creation from the cookie the same browser is still carrying. The
        // parent's credit is not copied across: if the window has since closed,
        // the partner did not refer this purchase.
        visitorToken: visitorToken(req),
      });
      orderId = created.orderId;

      total = created.total;
    }

    // A free bonus still belongs to this order (and its gift recipient), but
    // has no card charge to authorize. Use the regular fulfillment path so
    // grants, delivery and repeat-click protection stay consistent.
    if (total.totalCents === 0) {
      const result = await fulfillPayment({ orderId, amountCents: 0, currency: total.currency, email: parent.email });
      if (result.fulfilled) {
        await deliverPurchase({ orderId, memberId: result.memberId, createdMember: result.createdMember });
        notifyOwnerOfSale({ orderId });
      }
      res.json({ status: "paid", orderId, orderToken: issueOrderToken(orderId), clientSecret: null, clientSecretType: null });
      return;
    }
    if (!stripeEnabled()) {
      await markOrderFailed(orderId);
      throw serviceUnavailable("Payments are not configured");
    }
    const paymentMethodId = await savedPaymentMethodId(parent);
    if (!paymentMethodId) {
      await markOrderFailed(orderId);
      throw badRequest("We couldn't find a saved card for that order");
    }

    const metadata: Stripe.MetadataParam = {
      orderId: String(orderId),
      offerId: String(upsellOffer.id),
      offerSlug: upsellOffer.slug,
      parentOrderId: String(parent.id),
      pricingType: upsellOffer.pricing_type,
    };

    // The one-click upsell is a card charge like the checkout's, and carried no
    // descriptor at all — so it showed on statements under a different name.
    const upsellDescriptor = await cardStatementDescriptor();

    try {
      const intent = await stripe().paymentIntents.create(
        {
          amount: total.totalCents,
          currency: total.currency,
          ...(parent.stripe_customer_id ? { customer: parent.stripe_customer_id } : {}),
          payment_method: paymentMethodId,
          off_session: true,
          confirm: true,
          ...(parent.email ? { receipt_email: parent.email } : {}),
          description: upsellOffer.title,
          ...(upsellDescriptor ? { statement_descriptor_suffix: upsellDescriptor } : {}),
          metadata,
        },
        // Keyed on the order rather than the step, so a double click replays one
        // charge while a genuine retry after a decline gets a real second try.
        { idempotencyKey: `upsell-order-${orderId}` }
      );

      await pool.query(
        `UPDATE orders
            SET stripe_payment_intent_id = $2,
                stripe_customer_id = COALESCE(stripe_customer_id, $3),
                updated_at = now()
          WHERE id = $1`,
        [orderId, intent.id, parent.stripe_customer_id]
      );

      // 'processing', not 'paid': Stripe accepting the charge is not the same
      // event as the webhook that grants access, and only one of them is
      // allowed to say an order is paid.
      res.status(201).json({
        status: "processing",
        orderId,
        orderToken: issueOrderToken(orderId),
        clientSecret: null,
        clientSecretType: null,
        ...totalToJson(total),
      });
    } catch (err) {
      const stripeError = err as Stripe.errors.StripeError;
      const pendingIntent = stripeError.payment_intent;

      // The bank wants the customer present. Handing the client secret back
      // lets the page raise the 3DS sheet instead of reporting a decline the
      // buyer could have cleared with a thumbprint.
      if (stripeError.code === "authentication_required" && pendingIntent?.client_secret) {
        await pool.query(
          `UPDATE orders SET stripe_payment_intent_id = $2, updated_at = now() WHERE id = $1`,
          [orderId, pendingIntent.id]
        );
        res.json({
          status: "requires_action",
          orderId,
          orderToken: issueOrderToken(orderId),
          clientSecret: pendingIntent.client_secret,
          clientSecretType: "payment_intent",
          ...totalToJson(total),
        });
        return;
      }

      await markOrderFailed(orderId);
      // A decline is the customer's news to hear; anything else is ours, and
      // goes to the error handler as a 500 with the detail kept in the log.
      if (stripeError.type === "StripeCardError") {
        throw badRequest(stripeError.message || "That card was declined");
      }
      throw err;
    }
  })
);

/* -------------------------------------------------------------- read-back */

const orderReadParamsSchema = z.object({
  id: z
    .string()
    .regex(/^\d{1,10}$/)
    .refine((v) => Number(v) > 0 && Number(v) <= MAX_ORDER_ID),
});

/**
 * Where one of an order's two emails has got to, as the success page may say it.
 *
 *  - `sent`    — the transport accepted it.
 *  - `pending` — expected, but not written down as sent yet. Delivery runs in the
 *                webhook just after the order turns 'paid', so a page polling for
 *                'paid' can arrive a moment before the email does.
 *  - `failed`  — it was tried and did not go.
 *  - `off`     — deliberately not sent: receipts are switched off (or this was a
 *                free order under the "only when money changed hands" rule), the
 *                offer sends no welcome, or the purchase was a gift.
 */
type OrderEmailState = "sent" | "pending" | "failed" | "off";

const EMAIL_WENT: ReadonlySet<string> = new Set(["sent", "delivered"]);
const EMAIL_NOT_YET: ReadonlySet<string> = new Set(["queued"]);

function orderEmailState(expected: boolean, logged: string | undefined): OrderEmailState {
  if (!expected) return "off";
  if (logged === undefined || EMAIL_NOT_YET.has(logged)) return "pending";
  return EMAIL_WENT.has(logged) ? "sent" : "failed";
}

/**
 * GET /api/checkout/order/:id
 *
 * The success page's view of its own order. `status` is whatever the database
 * holds, and the database only ever reaches 'paid' through the webhook — a
 * browser landing here, however it got the id, cannot make an order look paid.
 *
 * The same goes for the emails: `receiptEmail` and `accessEmail` are read from
 * the delivery log, so the page can only say "we sent your receipt" when the
 * log says so too.
 */
checkoutOfferRouter.get(
  "/checkout/order/:id",
  orderReadLimiter,
  optionalMember,
  asyncHandler(async (req, res) => {
    const params = orderReadParamsSchema.safeParse(req.params);
    if (!params.success) throw notFound("Order not found");
    const orderId = Number(params.data.id);

    const result = await pool.query<{
      id: number;
      member_id: number | null;
      status: string;
      email: string;
      currency: string;
      subtotal_cents: number;
      discount_cents: number;
      tax_cents: number;
      total_cents: number;
      coupon_code: string;
      created_at: Date;
      offer_slug: string | null;
      offer_title: string | null;
      redirect_url: string | null;
      thank_you_page_id: string | null;
      send_welcome_email: boolean | null;
      gift_recipient_email: string | null;
    }>(
      `SELECT o.id, o.member_id, o.status, o.email, o.currency, o.subtotal_cents,
              o.discount_cents, o.tax_cents, o.total_cents, o.coupon_code, o.created_at,
              o.gift_recipient_email,
              f.slug AS offer_slug, f.title AS offer_title,
              f.redirect_url, f.thank_you_page_id, f.send_welcome_email
         FROM orders o
         LEFT JOIN offers f ON f.id = o.offer_id
        WHERE o.id = $1`,
      [orderId]
    );
    const order = result.rows[0];
    if (!order) throw notFound("Order not found");

    const token = typeof req.query.token === "string" ? req.query.token : "";
    const ownsByToken = token ? orderTokenValid(order.id, token) : false;
    const ownsByMember = req.member !== undefined && order.member_id === req.member.id;
    if (!ownsByToken && !ownsByMember) throw notFound("Order not found");

    const items = await pool.query<{
      title: string;
      kind: string;
      quantity: number;
      unit_cents: number;
      amount_cents: number;
    }>(
      `SELECT title, kind, quantity, unit_cents, amount_cents
         FROM order_items WHERE order_id = $1 ORDER BY id`,
      [orderId]
    );

    // The latest attempt per topic: a replayed webhook can write a second row,
    // and the newest one is what actually happened last.
    const mail = await pool.query<{ topic: string; status: string }>(
      `SELECT DISTINCT ON (topic) topic, status
         FROM email_messages
        WHERE source_type = 'transactional'
          AND source_id = $1
          AND topic IN ('purchase_receipt', 'purchase_access')
        ORDER BY topic, id DESC`,
      [orderId]
    );
    const logged = new Map(mail.rows.map((row) => [row.topic, row.status]));

    // The same two decisions `deliverPurchase` makes, so "off" here means the
    // email was never going to be sent rather than that it has gone missing.
    const paymentSettings = await readSetting("customer_payments");
    const receiptExpected =
      !stripeTestMode() && Boolean(order.email) &&
      paymentSettings.sendReceipts !== false &&
      (String(paymentSettings.receiptRule ?? "every") !== "nonzero" || order.total_cents > 0);
    const accessExpected =
      !stripeTestMode() && Boolean(order.email) && !order.gift_recipient_email && order.send_welcome_email !== false;

    const receiptEmail = orderEmailState(receiptExpected, logged.get("purchase_receipt"));
    const accessEmail = orderEmailState(accessExpected, logged.get("purchase_access"));

    res.json({
      orderId: order.id,
      status: order.status,
      receiptEmail,
      accessEmail,
      receiptSent: receiptEmail === "sent",
      receiptSuppressed: receiptEmail === "off",
      accessEmailSent: accessEmail === "sent",
      accessEmailSuppressed: accessEmail === "off",
      email: order.email,
      currency: order.currency,
      subtotalCents: order.subtotal_cents,
      discountCents: order.discount_cents,
      taxCents: order.tax_cents,
      totalCents: order.total_cents,
      couponCode: order.coupon_code,
      createdAt: order.created_at,
      offerSlug: order.offer_slug,
      offerTitle: order.offer_title,
      redirectUrl: order.redirect_url || null,
      thankYouPageSlug: order.thank_you_page_id,
      items: items.rows.map((i) => ({
        title: i.title,
        kind: i.kind,
        quantity: i.quantity,
        unitCents: i.unit_cents,
        amountCents: i.amount_cents,
      })),
    });
  })
);

/** A closed offer answers `{ error, code: "offer_closed", redirectTo }` (services/offerDeadline.ts). */
checkoutOfferRouter.use(offerClosedHandler);
