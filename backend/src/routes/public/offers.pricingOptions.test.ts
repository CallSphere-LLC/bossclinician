import { beforeEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("../../db/pool", () => ({ pool: { query, connect: vi.fn() } }));
vi.mock("../../stripe/client", () => ({ stripe: vi.fn() }));

import { buildOfferQuote, buildOfferView, optionDuplicatingBasePrice, selectOfferPricing, type OfferPricingOptionRow, type OfferRow } from "./offers";

/** Offer 121's shape: its own price is $77, and two options sit beside it. */
function offer(overrides: Partial<OfferRow> = {}): OfferRow {
  return {
    id: 121,
    title: "Audit-Proof Your Practice",
    slug: "audit-proof-your-practice-on-demand-free",
    description: "",
    checkout_headline: "",
    thumbnail_url: "",
    currency: "usd",
    pricing_type: "one_time",
    amount_cents: 7700,
    min_amount_cents: 0,
    interval: null,
    interval_count: 1,
    installment_count: null,
    trial_days: 0,
    collect_tax: false,
    collect_address: false,
    collect_phone: false,
    custom_fields: [],
    terms_url: "",
    require_terms: false,
    allow_gifting: true,
    redirect_url: "",
    thank_you_page_id: null,
    access_expires_after_days: null,
    stripe_price_id: null,
    stripe_product_id: null,
    ...overrides,
  };
}

function option(overrides: Partial<OfferPricingOptionRow>): OfferPricingOptionRow {
  return {
    id: 1,
    offer_id: 121,
    label: "",
    pricing_type: "one_time",
    amount_cents: 7700,
    min_amount_cents: 0,
    currency: "usd",
    interval: null,
    interval_count: 1,
    installment_count: null,
    trial_days: 0,
    recommended: false,
    active: true,
    stripe_price_id: null,
    stripe_product_id: null,
    sort: 0,
    ...overrides,
  };
}

const CE = option({ id: 501, label: "Training + CE Credit", amount_cents: 7700, recommended: true, sort: 0 });
const EDU = option({ id: 502, label: "Educational Access | No CE Credit", amount_cents: 5700, sort: 1 });

/** Every query answers empty except the pricing options. */
function withOptions(options: OfferPricingOptionRow[]) {
  query.mockImplementation(async (sql: string) =>
    /FROM offer_pricing_options/.test(sql) ? { rows: options } : { rows: [] },
  );
}

beforeEach(() => query.mockReset());

describe("optionDuplicatingBasePrice", () => {
  it("finds the option that charges exactly the offer's own price", () => {
    expect(optionDuplicatingBasePrice(offer(), [EDU, CE])?.id).toBe(501);
  });

  it("ignores options that differ in amount, kind, currency or cadence", () => {
    expect(optionDuplicatingBasePrice(offer(), [EDU])).toBeUndefined();
    expect(optionDuplicatingBasePrice(offer(), [option({ currency: "cad" })])).toBeUndefined();
    expect(
      optionDuplicatingBasePrice(offer(), [option({ pricing_type: "payment_plan", interval: "month", installment_count: 3 })]),
    ).toBeUndefined();
    const plan = offer({ pricing_type: "payment_plan", interval: "month", installment_count: 3, amount_cents: 2600 });
    expect(
      optionDuplicatingBasePrice(plan, [option({ pricing_type: "payment_plan", interval: "month", installment_count: 4, amount_cents: 2600 })]),
    ).toBeUndefined();
    expect(
      optionDuplicatingBasePrice(plan, [option({ id: 9, pricing_type: "payment_plan", interval: "month", installment_count: 3, amount_cents: 2600 })])?.id,
    ).toBe(9);
  });

  it("matches currency case-insensitively", () => {
    expect(optionDuplicatingBasePrice(offer({ currency: "USD" }), [CE])?.id).toBe(501);
  });
});

describe("buildOfferView pricing choices", () => {
  it("omits a retired base price and makes its eligible replacement the default", async () => {
    const retired = offer({ base_price_active: false });
    withOptions([EDU]);
    const view = await buildOfferView(retired, null, null);
    expect(view.amountCents).toBe(5700);
    expect(view.selectedPricingOptionId).toBe(502);
    expect(view.pricingOptions).toMatchObject([{ id: 502, amountCents: 5700, recommended: true }]);
    await expect(selectOfferPricing(retired, null)).rejects.toThrow(/no longer available/);
    await expect(buildOfferQuote(retired, { pricingOptionId: null }, null, { skipDeliverability: true }))
      .rejects.toThrow(/no longer available/);
  });

  it("selects the recommended active option before other alternatives", async () => {
    withOptions([EDU, { ...CE, amount_cents: 99700 }]);
    const view = await buildOfferView(offer({ base_price_active: false }), null);
    expect(view.selectedPricingOptionId).toBe(501);
    expect(view.amountCents).toBe(99700);
  });

  it("keeps checkout unavailable when the retired base has no alternative", async () => {
    withOptions([]);
    await expect(buildOfferView(offer({ base_price_active: false }), null)).rejects.toThrow(/no longer available/);
  });

  it("leaves out the offer's own price when an option repeats it", async () => {
    withOptions([CE, EDU]);
    const view = await buildOfferView(offer(), null);
    const choices = view.pricingOptions as { id: number | null; label: string; recommended: boolean; amountCents: number }[];
    expect(choices.map((c) => [c.id, c.label, c.amountCents, c.recommended])).toEqual([
      [501, "Training + CE Credit", 7700, true],
      [502, "Educational Access | No CE Credit", 5700, false],
    ]);
    expect(view.selectedPricingOptionId).toBe(501);
  });

  it("selects the stand-in when nothing is recommended or ?option=0 is asked for", async () => {
    const plainCe = { ...CE, recommended: false };
    withOptions([plainCe, EDU]);
    const view = await buildOfferView(offer(), null);
    expect(view.selectedPricingOptionId).toBe(501);
    expect(view.pricingOptions).toMatchObject([{ id: 501, recommended: true }, { id: 502, recommended: false }]);
    expect((await buildOfferView(offer(), null, null)).selectedPricingOptionId).toBe(501);
    expect((await buildOfferView(offer(), null, 502)).selectedPricingOptionId).toBe(502);
  });

  it("shows the calculated billing terms instead of an old amount typed into a plan label", async () => {
    withOptions([option({
      id: 503, label: "$398 every month ($1,098 total)", pricing_type: "payment_plan",
      amount_cents: 36600, interval: "month", installment_count: 3,
    })]);
    const view = await buildOfferView(offer(), null);
    expect(view.pricingOptions).toMatchObject([
      { id: null, recommended: true },
      { id: 503, label: "Payment plan", amountCents: 36600, billing: { installmentCount: 3, planTotalCents: 109800 } },
    ]);
  });

  it("keeps the offer's own price as a choice when no option repeats it", async () => {
    withOptions([EDU]);
    const view = await buildOfferView(offer(), null);
    const choices = view.pricingOptions as { id: number | null; label: string; recommended: boolean }[];
    expect(choices.map((c) => [c.id, c.label, c.recommended])).toEqual([
      [null, "Pay in full", true],
      [502, "Educational Access | No CE Credit", false],
    ]);
    expect(view.selectedPricingOptionId).toBeNull();
  });
});
