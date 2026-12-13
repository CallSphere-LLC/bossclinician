import { describe, expect, it } from "vitest";
import type { OfferRow } from "../routes/public/offers";
import type { ValidatedCoupon } from "./coupons";
import { applyBalanceCoupon, balanceDiscountCents, isDeadlineDepositOffer } from "./balanceCoupon";
import { purchaseReceipt } from "../email/commerceTemplates";

// The Bali private room option: $5,500, $500 deposit, paid by June 8, 2027.
const suite = {
  id: 108,
  title: "Bali Private Room",
  slug: "bali-private-room",
  currency: "usd",
  pricing_type: "payment_plan",
  amount_cents: 100000,
  deposit_cents: 50000,
  plan_total_cents: 550000,
  balance_due_by: "2027-06-08",
  interval: "month",
  interval_count: 1,
  installment_count: 6,
  trial_days: 0,
  stripe_price_id: null,
} as unknown as OfferRow;

const friend: ValidatedCoupon = {
  id: 24,
  code: "FRIEND",
  percentOff: null,
  amountOffCents: 100000,
  duration: "first",
  currency: "usd",
  scope: "offers",
  stripeCouponId: null,
};

const enrolled = new Date("2026-12-12T18:00:00Z");

describe("balance codes on a deposit plan", () => {
  it("recognises only deposit options paid to a final date", () => {
    expect(isDeadlineDepositOffer(suite)).toBe(true);
    expect(isDeadlineDepositOffer({ ...suite, deposit_cents: 0 })).toBe(false);
    expect(isDeadlineDepositOffer({ ...suite, balance_due_by: null })).toBe(false);
    expect(isDeadlineDepositOffer({ ...suite, pricing_type: "one_time" } as OfferRow)).toBe(false);
  });

  it("takes $1,000 off the balance, keeps the deposit and finishes by June 8, 2027", () => {
    const result = applyBalanceCoupon(suite, friend, enrolled);
    if (!result.ok) throw new Error(result.reason);
    expect(result.discount).toMatchObject({
      code: "FRIEND",
      discountCents: 100000,
      depositCents: 50000,
      balanceBeforeCents: 500000,
      balanceAfterCents: 400000,
      planTotalAfterCents: 450000,
    });
    const schedule = result.offer.payment_schedule!;
    expect(schedule[0].amountCents).toBe(50000);
    const monthly = schedule.slice(1);
    expect(monthly.reduce((sum, p) => sum + p.amountCents, 0)).toBe(400000);
    expect(monthly.every((p) => p.dueAt.slice(0, 10) <= "2027-06-08")).toBe(true);
    expect(monthly).toHaveLength(6);
    expect(monthly.map((p) => p.amountCents)).toEqual([66666, 66666, 66666, 66666, 66666, 66670]);
    expect(monthly.map((p) => p.dueAt.slice(0, 10))).toEqual(["2027-01-08", "2027-02-08", "2027-03-08", "2027-04-08", "2027-05-08", "2027-06-08"]);
    expect(result.offer.amount_cents).toBe(66666);
    expect(result.offer.installment_count).toBe(7);
    expect(result.offer.deposit_cents).toBe(50000);
    expect(result.offer.stripe_price_id).toBeNull();
  });

  it("puts any odd cents on the final payment only", () => {
    const result = applyBalanceCoupon(suite, { ...friend, amountOffCents: 100001 }, enrolled);
    if (!result.ok) throw new Error(result.reason);
    const monthly = result.offer.payment_schedule!.slice(1).map((p) => p.amountCents);
    expect(monthly.reduce((a, b) => a + b, 0)).toBe(399999);
    expect(new Set(monthly.slice(0, -1)).size).toBe(1);
  });

  it("works a percentage out on the remaining balance", () => {
    expect(balanceDiscountCents({ percentOff: 10, amountOffCents: null }, 500000)).toBe(50000);
  });

  it("refuses a site-wide code and a code worth the whole balance", () => {
    const global = applyBalanceCoupon(suite, { ...friend, scope: "global" }, enrolled);
    expect(global.ok).toBe(false);
    const huge = applyBalanceCoupon(suite, { ...friend, amountOffCents: 500000 }, enrolled);
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.reason).toMatch(/more than your remaining balance/);
  });

  it("puts the code and the remaining payments on the receipt", () => {
    const result = applyBalanceCoupon(suite, friend, enrolled);
    if (!result.ok) throw new Error(result.reason);
    const mail = purchaseReceipt({
      buyerName: "Ada Guest",
      orderId: 7,
      lines: [{ title: "Bali Private Room", quantity: 1, amountCents: 50000 }],
      subtotalCents: 50000,
      discountCents: 0,
      couponCode: "FRIEND",
      taxCents: 0,
      totalCents: 50000,
      currency: "usd",
      balancePlan: {
        code: "FRIEND",
        discountCents: 100000,
        planTotalBeforeCents: 550000,
        balanceBeforeCents: 500000,
        balanceAfterCents: 400000,
        payments: result.offer.payment_schedule!.slice(1),
        balanceDueBy: "2027-06-08",
      },
    });
    expect(mail.text).toContain("Your code FRIEND took $1,000.00 off your remaining balance");
    expect(mail.text).toContain("$4,000.00");
    expect(mail.text).toContain("finished by June 8, 2027");
    expect(mail.text).toContain("January 8, 2027 — $666.66");
    expect(mail.html).toContain("Remaining balance after today");
    expect(mail.subject).toContain("$500.00");
  });
});
