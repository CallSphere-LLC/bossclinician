import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const connect = vi.fn();
vi.mock("../../db/pool", () => ({ pool: { query: (...args: unknown[]) => query(...args), connect: () => connect() } }));
vi.mock("../../services/adminAudit", () => ({ recordAdminAction: vi.fn() }));
vi.mock("../../services/purchaseDelivery", () => ({ deliverManualGrant: vi.fn() }));
vi.mock("../../services/access", () => ({ grantOfferAccess: vi.fn(), revokeOfferAccess: vi.fn() }));
// Stripe Payment Links have their own tests (services/paymentLinks.test.ts);
// here only whether the offer routes ask for a link to be retired.
const deactivateRepricedPaymentLinks = vi.fn(async () => 0);
vi.mock("../../services/paymentLinks", () => ({
  createOfferPaymentLink: vi.fn(),
  deactivateOfferPaymentLink: vi.fn(),
  deactivateRepricedPaymentLinks: (...args: unknown[]) => deactivateRepricedPaymentLinks(...(args as [])),
  listOfferPaymentLinks: vi.fn(async () => []),
  paymentLinkSupport: vi.fn(() => ({ supported: true })),
  SALE_DEADLINE_LINK_REASON: "This offer has a sale deadline.",
  SALE_ENDED_LINK_REASON: "This offer's sale has ended.",
}));
vi.mock("../../services/siteTime", () => ({ siteTimeZone: vi.fn(async () => "America/Los_Angeles") }));
vi.mock("../../services/settings", () => ({
  readSetting: vi.fn(async (key: string) =>
    key === "notifications"
      ? { notifyEmail: "owner@example.test", onSale: true }
      : { enabled: true, recipients: "", enabled0: true, hours0: 1, enabled1: true, hours1: 6, enabled2: false, enabled3: false },
  ),
}));

import { adminOffersRouter } from "./offers";

/** Runs the PUT /:id handler the way Express would, and reports what it did. */
async function put(id: string, body: unknown) {
  return write("put", "/:id", { id }, body);
}

async function write(method: "put" | "delete" | "post", path: string, params: Record<string, string>, body?: unknown) {
  const layer = (adminOffersRouter.stack as any[]).find(
    (l) => l.route?.path === path && l.route.methods[method],
  );
  const handler = layer.route.stack[0].handle;
  return new Promise<{ status?: number; body?: unknown; error?: any }>((resolve) => {
    const res: any = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: unknown) {
        resolve({ status: this.statusCode, body: payload });
        return this;
      },
      end() { resolve({ status: this.statusCode }); },
    };
    handler({ params, body } as any, res, (error: unknown) => resolve({ error }));
  });
}

/** A live payment plan saved before plans were refused a free trial. */
const legacyPlan = {
  id: 7,
  title: "Full Practice Reset — 3 payments",
  internal_title: "",
  slug: "reset-plan",
  status: "published",
  description: "",
  checkout_headline: "",
  thumbnail_url: "",
  currency: "usd",
  pricing_type: "payment_plan",
  amount_cents: 125000,
  min_amount_cents: 0,
  interval: "month",
  interval_count: 1,
  installment_count: 3,
  trial_days: 14,
  collect_tax: false,
  collect_address: false,
  collect_phone: false,
  custom_fields: [],
  terms_url: "",
  require_terms: false,
  redirect_url: "",
  thank_you_page_id: null,
  access_expires_after_days: null,
  send_welcome_email: true,
  allow_gifting: true,
  welcome_next_steps: "",
  stripe_price_id: "price_123",
  stripe_product_id: "prod_123",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("PUT /admin/offers/:id", () => {
  beforeEach(() => {
    query.mockReset();
    connect.mockReset();
    deactivateRepricedPaymentLinks.mockClear();
  });

  it("lets a live offer that predates a pricing rule go back to a draft", async () => {
    query.mockResolvedValueOnce({ rows: [legacyPlan] });
    query.mockResolvedValueOnce({ rows: [{ ...legacyPlan, status: "draft" }] });
    const { error, body } = await put("7", { status: "draft" });
    expect(error).toBeUndefined();
    expect((body as { status: string }).status).toBe("draft");
    // Off sale on the checkout means off sale on Stripe's payment links too.
    expect(deactivateRepricedPaymentLinks).toHaveBeenCalledWith(7, "all");
  });

  it("retires the payment link for the offer's own price when that price changes", async () => {
    const oneTime = { ...legacyPlan, pricing_type: "one_time", interval: null, installment_count: null, trial_days: 0, amount_cents: 350000 };
    query.mockResolvedValueOnce({ rows: [oneTime] });
    query.mockResolvedValueOnce({ rows: [{ ...oneTime, amount_cents: 375000 }] });
    const { error } = await put("7", { amountCents: 375000 });
    expect(error).toBeUndefined();
    expect(deactivateRepricedPaymentLinks).toHaveBeenCalledWith(7, null);
  });

  it("keeps the original amount for history when retiring its checkout price", async () => {
    query.mockResolvedValueOnce({ rows: [legacyPlan] });
    const retired = { ...legacyPlan, base_price_active: false };
    const transaction = vi.fn().mockResolvedValue({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [] }); // BEGIN
    transaction.mockResolvedValueOnce({ rows: [legacyPlan] });
    transaction.mockResolvedValueOnce({ rows: [{ id: 101 }] });
    transaction.mockResolvedValueOnce({ rows: [retired] });
    const release = vi.fn();
    connect.mockResolvedValueOnce({ query: transaction, release });

    expect(await put("7", { basePriceActive: false })).toMatchObject({
      status: 200, body: { amountCents: 125000, basePriceActive: false },
    });
    expect(transaction).toHaveBeenNthCalledWith(2, expect.stringContaining("FOR UPDATE"), [7]);
    expect(transaction).toHaveBeenNthCalledWith(3, expect.stringContaining("sales_end_at > now()"), [7, null, null]);
    expect(transaction.mock.calls[3][1][36]).toBe(false);
    expect(transaction).toHaveBeenLastCalledWith("COMMIT");
    expect(deactivateRepricedPaymentLinks).toHaveBeenCalledWith(7, null);
    expect(release).toHaveBeenCalled();
  });

  it("refuses to retire the main price when no active alternative exists", async () => {
    query.mockResolvedValueOnce({ rows: [legacyPlan] });
    const transaction = vi.fn().mockResolvedValue({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [legacyPlan] });
    connect.mockResolvedValueOnce({ query: transaction, release: vi.fn() });

    const { error } = await put("7", { basePriceActive: false });
    expect(error?.status).toBe(400);
    expect(error?.message).toMatch(/Keep one payment option/);
    expect(transaction).toHaveBeenLastCalledWith("ROLLBACK");
    expect(deactivateRepricedPaymentLinks).not.toHaveBeenCalled();
  });

  it("leaves payment links alone when nothing about the price changed", async () => {
    query.mockResolvedValueOnce({ rows: [legacyPlan] });
    query.mockResolvedValueOnce({ rows: [{ ...legacyPlan, internal_title: "x" }] });
    const { error } = await put("7", { internalTitle: "x" });
    expect(error).toBeUndefined();
    expect(deactivateRepricedPaymentLinks).not.toHaveBeenCalled();
  });

  it("still refuses an edit to the price that breaks the rule", async () => {
    query.mockResolvedValueOnce({ rows: [legacyPlan] });
    const { error } = await put("7", { trialDays: 7 });
    expect(error?.status).toBe(400);
    expect(error?.message).toMatch(/cannot have a free trial/);
  });

  it("saves the internal title without touching the checkout title", async () => {
    query.mockResolvedValueOnce({ rows: [legacyPlan] });
    query.mockResolvedValueOnce({ rows: [{ ...legacyPlan, internal_title: "Reset — 3-pay (2026)" }] });
    const { error, body } = await put("7", { internalTitle: "  Reset — 3-pay (2026)  " });
    expect(error).toBeUndefined();
    const [sql, params] = query.mock.calls[1] as [string, unknown[]];
    expect(sql).toMatch(/internal_title\s+= \$30/);
    expect(params[29]).toBe("Reset — 3-pay (2026)");
    expect(params[0]).toBe(legacyPlan.title);
    expect((body as { internalTitle: string }).internalTitle).toBe("Reset — 3-pay (2026)");
  });

  it("refuses an internal title longer than Kajabi's 150 characters", async () => {
    const { error } = await put("7", { internalTitle: "x".repeat(151) });
    expect(error?.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("owner payment options", () => {
  beforeEach(() => {
    connect.mockReset();
    deactivateRepricedPaymentLinks.mockClear();
  });

  it("retires the option without deleting the record referenced by old orders", async () => {
    const old = { id: 8, active: true, recommended: true };
    const transaction = vi.fn().mockResolvedValue({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [legacyPlan] });
    transaction.mockResolvedValueOnce({ rows: [old] });
    transaction.mockResolvedValueOnce({ rows: [{ ...old, active: false, recommended: false }] });
    connect.mockResolvedValueOnce({ query: transaction, release: vi.fn() });

    const result = await write("delete", "/:id/pricing-options/:optionId", { id: "7", optionId: "8" });
    expect(result.status).toBe(204);
    expect(transaction).toHaveBeenNthCalledWith(4, expect.stringContaining("SET active = false, recommended = false"), [8, 7]);
    expect(transaction).toHaveBeenLastCalledWith("COMMIT");
    expect(deactivateRepricedPaymentLinks).toHaveBeenCalledWith(7, 8);
  });

  it("retains the last live price in a Lounge phase even when the base price is configured", async () => {
    const old = { id: 8, active: true, recommended: true, price_phase: "founding" };
    const transaction = vi.fn().mockResolvedValue({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [{ ...legacyPlan, slug: "the-lounge" }] });
    transaction.mockResolvedValueOnce({ rows: [old] });
    connect.mockResolvedValueOnce({ query: transaction, release: vi.fn() });

    const result = await write("delete", "/:id/pricing-options/:optionId", { id: "7", optionId: "8" });
    expect(result.error?.message).toMatch(/last one for that phase/);
    expect(transaction).toHaveBeenNthCalledWith(4, expect.stringContaining("price_phase = $3"), [7, 8, "founding"]);
    expect(transaction).toHaveBeenLastCalledWith("ROLLBACK");
  });

  it("creates a Lounge monthly option with the selected phase and existing minimum term", async () => {
    const transaction = vi.fn().mockResolvedValue({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [] });
    transaction.mockResolvedValueOnce({ rows: [{ ...legacyPlan, slug: "the-lounge" }] });
    transaction.mockResolvedValueOnce({ rows: [{ id: 8, price_phase: "standard", minimum_months: 6 }] });
    connect.mockResolvedValueOnce({ query: transaction, release: vi.fn() });

    const result = await write("post", "/:id/pricing-options", { id: "7" }, {
      label: "Monthly", pricingType: "subscription", amountCents: 24700, interval: "month", pricePhase: "standard",
    });
    expect(result).toMatchObject({ status: 201, body: { pricePhase: "standard", minimumMonths: 6 } });
    expect(transaction.mock.calls[2][1].slice(-2)).toEqual(["standard", 6]);
    expect(transaction).toHaveBeenLastCalledWith("COMMIT");
  });
});

/** Runs the GET / handler the way Express would. */
async function list(queryString: Record<string, string> = {}) {
  const layer = (adminOffersRouter.stack as any[]).find(
    (l) => l.route?.path === "/" && l.route.methods.get,
  );
  const handler = layer.route.stack[0].handle;
  return new Promise<{ body?: unknown; error?: any }>((resolve) => {
    const res: any = {
      status() {
        return this;
      },
      json(payload: unknown) {
        resolve({ body: payload });
        return this;
      },
    };
    handler({ query: queryString } as any, res, (error: unknown) => resolve({ error }));
  });
}

describe("GET /admin/offers", () => {
  beforeEach(() => query.mockReset());

  it("counts sales imported from Kajabi alongside paid orders", async () => {
    query.mockResolvedValueOnce({ rows: [{ ...legacyPlan, purchase_count: 21, products: [] }] });
    const { error, body } = await list();
    expect(error).toBeUndefined();
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toMatch(/FROM orders ord\s+WHERE ord\.offer_id = o\.id AND ord\.status = 'paid'/);
    expect(sql).toMatch(/COUNT\(DISTINCT pur\.contact_id\)::int FROM purchases pur\s+WHERE pur\.offer_id = o\.id AND pur\.source = 'kajabi'/);
    expect((body as Array<{ purchaseCount: number }>)[0].purchaseCount).toBe(21);
  });

  it("searches the internal title as well as the checkout title", async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const { error } = await list({ q: "3-pay" });
    expect(error).toBeUndefined();
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toMatch(/o\.title ILIKE \$1 OR o\.internal_title ILIKE \$1 OR o\.slug ILIKE \$1/);
    expect(sql).toMatch(/o\.internal_title,/);
  });
});

describe("PUT /admin/offers/:id/notifications", () => {
  beforeEach(() => query.mockReset());

  async function putNotifications(body: unknown) {
    const layer = (adminOffersRouter.stack as any[]).find(
      (l) => l.route?.path === "/:id/notifications" && l.route.methods.put,
    );
    const handler = layer.route.stack[0].handle;
    return new Promise<{ body?: any; error?: any }>((resolve) => {
      const res: any = { status() { return this; }, json(payload: unknown) { resolve({ body: payload }); return this; } };
      handler({ params: { id: "7" }, body } as any, res, (error: unknown) => resolve({ error }));
    });
  }
  const stored = {
    notify_owner_on_sale: true,
    notify_owner_recipients: "",
    recovery_enabled: true,
    recovery_mode: "default",
    recovery_overrides: {},
  };

  it("refuses a recipient that is not an email address", async () => {
    query.mockResolvedValueOnce({ rows: [stored] });
    const { error } = await putNotifications({ notifyOwnerRecipients: "va@example.test, nope" });
    expect(error?.details?.fieldErrors?.notifyOwnerRecipients?.[0]).toContain("nope");
  });

  it("refuses custom reminders that go out before the one before them", async () => {
    query.mockResolvedValueOnce({ rows: [stored] });
    const { error } = await putNotifications({ recoveryMode: "custom", recoveryOverrides: { hours0: 8 } });
    expect(error?.details?.fieldErrors?.hours1).toBeTruthy();
  });

  it("saves custom copy, dropping blank fields and unknown keys", async () => {
    query.mockResolvedValueOnce({ rows: [stored] });
    query.mockImplementationOnce(async (_sql: string, params: unknown[]) => ({
      rows: [{ ...stored, recovery_mode: params[4], recovery_overrides: JSON.parse(String(params[5])) }],
    }));
    const { body, error } = await putNotifications({
      recoveryMode: "custom",
      recoveryOverrides: { hours0: 0.5, subject0: "  ZZ Come back  ", body0: "  ", hacked: "x" },
    });
    expect(error).toBeUndefined();
    expect(body.recoveryMode).toBe("custom");
    expect(body.recoveryOverrides).toEqual({ hours0: 0.5, subject0: "ZZ Come back" });
    expect(body.defaults.notifyEmail).toBe("owner@example.test");
  });
});

/** Sale deadline and countdown (migration 231, QA row 250). */
describe("PUT /admin/offers/:id sale deadline", () => {
  const oneTime = {
    ...legacyPlan,
    pricing_type: "one_time",
    interval: null,
    installment_count: null,
    trial_days: 0,
    sales_end_at: null,
    after_close_offer_id: null,
    after_close_path: "",
    show_countdown: true,
  };
  const END = "2026-12-05T07:59:00.000Z";

  beforeEach(() => {
    query.mockReset();
    deactivateRepricedPaymentLinks.mockClear();
  });

  it("saves the deadline, the fallback page and the countdown switch, and retires Stripe payment links", async () => {
    query.mockResolvedValueOnce({ rows: [oneTime] });
    query.mockResolvedValueOnce({ rows: [{ ...oneTime, sales_end_at: END, after_close_path: "/store", show_countdown: false }] });
    const { error, body } = await put("7", { salesEndAt: "2026-12-04T23:59:00-08:00", afterClosePath: " /store ", showCountdown: false });
    expect(error).toBeUndefined();
    const [sql, params] = query.mock.calls[1] as [string, unknown[]];
    expect(sql).toMatch(/sales_end_at\s+= \$33/);
    expect(sql).toMatch(/show_countdown\s+= \$36/);
    expect(params.slice(32, 36)).toEqual([END, null, "/store", false]);
    expect(body).toMatchObject({ salesEndAt: END, afterClosePath: "/store", showCountdown: false, afterCloseOfferId: null });
    // A Stripe-hosted link would keep selling after the deadline.
    expect(deactivateRepricedPaymentLinks).toHaveBeenCalledWith(7, "all");
  });

  it("leaves the deadline alone when the edit does not mention it", async () => {
    const withDeadline = { ...oneTime, sales_end_at: END, after_close_offer_id: 9, after_close_path: "/store", show_countdown: false };
    query.mockResolvedValueOnce({ rows: [withDeadline] });
    query.mockResolvedValueOnce({ rows: [{ ...withDeadline, internal_title: "x" }] });
    const { error } = await put("7", { internalTitle: "x" });
    expect(error).toBeUndefined();
    expect(query).toHaveBeenCalledTimes(2);
    expect((query.mock.calls[1] as [string, unknown[]])[1].slice(32, 36)).toEqual([END, 9, "/store", false]);
    expect(deactivateRepricedPaymentLinks).not.toHaveBeenCalled();
  });

  it("clears the deadline with null", async () => {
    query.mockResolvedValueOnce({ rows: [{ ...oneTime, sales_end_at: END }] });
    query.mockResolvedValueOnce({ rows: [oneTime] });
    const { error } = await put("7", { salesEndAt: null });
    expect(error).toBeUndefined();
    expect((query.mock.calls[1] as [string, unknown[]])[1][32]).toBeNull();
    expect(deactivateRepricedPaymentLinks).not.toHaveBeenCalled();
  });

  it("refuses a date with no time zone on it", async () => {
    const { error } = await put("7", { salesEndAt: "2026-12-04T23:59" });
    expect(error?.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("refuses a destination on another website", async () => {
    for (const afterClosePath of ["https://evil.example/x", "//evil.example", "/\\evil.example", "store"]) {
      query.mockReset();
      query.mockResolvedValueOnce({ rows: [oneTime] });
      const { error } = await put("7", { afterClosePath });
      expect(error?.status).toBe(400);
      expect(error?.details?.fieldErrors?.afterClosePath?.[0]).toMatch(/page on this site/);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("refuses the offer's own checkout as the destination", async () => {
    query.mockResolvedValueOnce({ rows: [oneTime] });
    const { error } = await put("7", { afterClosePath: "/checkout/reset-plan" });
    expect(error?.details?.fieldErrors?.afterClosePath?.[0]).toMatch(/own checkout/);
  });

  it("refuses the offer itself as the fallback offer", async () => {
    query.mockResolvedValueOnce({ rows: [oneTime] });
    const { error } = await put("7", { afterCloseOfferId: 7 });
    expect(error?.status).toBe(400);
    expect(error?.details?.fieldErrors?.afterCloseOfferId?.[0]).toMatch(/itself/);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("refuses a fallback offer that does not exist", async () => {
    query.mockResolvedValueOnce({ rows: [oneTime] });
    query.mockResolvedValueOnce({ rows: [] });
    const { error } = await put("7", { afterCloseOfferId: 99 });
    expect(error?.details?.fieldErrors?.afterCloseOfferId?.[0]).toMatch(/no longer exists/);
  });

  it("saves a fallback offer that exists", async () => {
    query.mockResolvedValueOnce({ rows: [oneTime] });
    query.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    query.mockResolvedValueOnce({ rows: [{ ...oneTime, after_close_offer_id: 9 }] });
    const { error, body } = await put("7", { afterCloseOfferId: 9 });
    expect(error).toBeUndefined();
    expect((query.mock.calls[2] as [string, unknown[]])[1][33]).toBe(9);
    expect((body as { afterCloseOfferId: number }).afterCloseOfferId).toBe(9);
  });
});

describe("GET /admin/offers sale deadline", () => {
  beforeEach(() => {
    query.mockReset();
  });

  it("lists each offer's deadline with the label a customer is shown", async () => {
    query.mockResolvedValueOnce({
      rows: [
        { ...legacyPlan, id: 8, sales_end_at: new Date("2026-12-05T07:59:00.000Z"), after_close_offer_id: 7, after_close_path: "", show_countdown: true, purchase_count: 0, products: [] },
        { ...legacyPlan, sales_end_at: null, after_close_offer_id: null, after_close_path: "", show_countdown: true, purchase_count: 0, products: [] },
      ],
    });
    const { error, body } = await list({ status: "published" });
    expect(error).toBeUndefined();
    expect(String(query.mock.calls[0][0])).toMatch(/o\.sales_end_at, o\.after_close_offer_id, o\.after_close_path, o\.show_countdown/);
    const rows = body as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({ id: 8, slug: "reset-plan", salesEndLabel: "Friday, December 4 at 11:59 PM PST", afterCloseOfferId: 7, showCountdown: true });
    expect(rows[1]).toMatchObject({ salesEndAt: null, salesEndLabel: "", saleClosed: false });
  });
});
