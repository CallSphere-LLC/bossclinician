import type { OfferRow } from "../routes/public/offers";
import type { ValidatedCoupon } from "./coupons";
import { deadlinePlan } from "./deadlinePlan";
import { formatAmount } from "../utils/money";

/**
 * Discount codes on a "deposit + monthly payments, paid by <date>" option
 * (offer_pricing_options with plan_total_cents + balance_due_by, e.g. the Bali
 * retreat rooms).
 *
 * On these options a code never touches the deposit. The deposit is charged in
 * full today; the code comes off the REMAINING BALANCE, and the monthly payments
 * are worked out again from the reduced balance so everything is still paid by
 * the option's final date:
 *
 *   $5,500 room, $500 deposit, $1,000 code  ->  $500 today, $4,000 remaining
 *
 * The figures are computed here, on the server, and the reduced plan is what the
 * Stripe subscription is created from. The Stripe coupon is never attached to
 * the subscription. A percentage code is a percentage of the remaining balance.
 */

export interface BalanceDiscount {
  couponId: number;
  code: string;
  /** What the code takes off the remaining balance. */
  discountCents: number;
  /** The room price before the code (deposit included). */
  planTotalBeforeCents: number;
  /** The room price after the code (deposit included). */
  planTotalAfterCents: number;
  depositCents: number;
  /** What is left to pay after the deposit, before and after the code. */
  balanceBeforeCents: number;
  balanceAfterCents: number;
}

type DeadlineOffer = Pick<OfferRow, "plan_total_cents" | "balance_due_by" | "deposit_cents" | "pricing_type">;

/** True for a deposit option whose payments are worked out to a final date. */
export function isDeadlineDepositOffer(offer: DeadlineOffer): boolean {
  return (
    offer.pricing_type === "payment_plan" &&
    Boolean(offer.plan_total_cents) &&
    Boolean(offer.balance_due_by) &&
    (offer.deposit_cents ?? 0) > 0
  );
}

const NOT_FOR_THIS_PLAN = "That discount code isn't valid for this offer.";

/** What a code is worth against a remaining balance, in cents. */
export function balanceDiscountCents(
  coupon: Pick<ValidatedCoupon, "percentOff" | "amountOffCents">,
  balanceCents: number,
): number {
  if (balanceCents <= 0) return 0;
  if (coupon.percentOff !== null && coupon.percentOff > 0) {
    return Math.round((balanceCents * Math.min(coupon.percentOff, 100)) / 100);
  }
  if (coupon.amountOffCents !== null && coupon.amountOffCents > 0) return coupon.amountOffCents;
  return 0;
}

export type BalanceCouponResult =
  | { ok: true; offer: OfferRow; discount: BalanceDiscount }
  | { ok: false; reason: string };

/**
 * The option with the code taken off its remaining balance and the monthly
 * payments recomputed to the same final date. `now` is the enrolment moment
 * (the same one the undiscounted plan is built from).
 *
 * Only a code the owner has limited to specific offers (Sales > Coupons,
 * "limited to") applies here: a site-wide code is refused, so a general promo
 * can never come off a retreat balance by accident.
 */
export function applyBalanceCoupon(offer: OfferRow, coupon: ValidatedCoupon, now: Date = new Date()): BalanceCouponResult {
  if (!isDeadlineDepositOffer(offer)) return { ok: false, reason: NOT_FOR_THIS_PLAN };
  if (coupon.scope !== "offers") return { ok: false, reason: NOT_FOR_THIS_PLAN };
  const planTotal = offer.plan_total_cents!;
  const deposit = offer.deposit_cents ?? 0;
  const balance = planTotal - deposit;
  const discount = balanceDiscountCents(coupon, balance);
  if (discount <= 0) return { ok: false, reason: NOT_FOR_THIS_PLAN };
  if (discount >= balance) {
    return {
      ok: false,
      reason: `That code is worth more than your remaining balance of ${formatAmount(balance, offer.currency || "usd")}. Please contact us to use it.`,
    };
  }
  const reducedTotal = planTotal - discount;
  const plan = deadlinePlan(reducedTotal, deposit, offer.balance_due_by!, now);
  return {
    ok: true,
    offer: {
      ...offer,
      plan_total_cents: reducedTotal,
      amount_cents: plan.amountCents,
      installment_count: plan.installmentCount,
      final_installment_cents: plan.finalInstallmentCents,
      payment_schedule: plan.schedule,
      stripe_price_id: null,
    },
    discount: {
      couponId: coupon.id,
      code: coupon.code,
      discountCents: discount,
      planTotalBeforeCents: planTotal,
      planTotalAfterCents: reducedTotal,
      depositCents: deposit,
      balanceBeforeCents: balance,
      balanceAfterCents: reducedTotal - deposit,
    },
  };
}

/** The shape kept on orders.billing_snapshot.balance_coupon and sent to the browser. */
export function balanceDiscountJson(discount: BalanceDiscount) {
  return {
    code: discount.code,
    discountCents: discount.discountCents,
    planTotalBeforeCents: discount.planTotalBeforeCents,
    planTotalAfterCents: discount.planTotalAfterCents,
    depositCents: discount.depositCents,
    balanceBeforeCents: discount.balanceBeforeCents,
    balanceAfterCents: discount.balanceAfterCents,
  };
}
export type BalanceDiscountJson = ReturnType<typeof balanceDiscountJson>;
