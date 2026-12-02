import { describe, expect, it } from "vitest";
import {
  buildClickConversion,
  isAccountLevelRejection,
  isPlausibleClickId,
  orderIdFor,
  retryDue,
  type ConversionCandidate,
} from "./googleAdsConversions";

// Synthetic click ids — not real Google tokens.
const GCLID = "TeSt_gclid-0123456789abcdef";
const ACTION = "customers/1000000001/conversionActions/2000000002";
const NOW = new Date("2026-05-10T12:00:00Z");

const candidate = (over: Partial<ConversionCandidate> = {}): ConversionCandidate => ({
  id: 1,
  kind: "purchase",
  sourceTable: "orders",
  sourceId: "42",
  valueCents: 49_700,
  currency: "usd",
  occurredAt: new Date("2026-05-09T18:30:00Z"),
  gclid: GCLID,
  gbraid: null,
  wbraid: null,
  ...over,
});

describe("isPlausibleClickId", () => {
  it("accepts URL-safe tokens and rejects junk", () => {
    expect(isPlausibleClickId(GCLID)).toBe(true);
    expect(isPlausibleClickId("short")).toBe(false);
    expect(isPlausibleClickId("has spaces in it ok")).toBe(false);
    expect(isPlausibleClickId(null)).toBe(false);
  });
});

describe("buildClickConversion", () => {
  it("maps cents to whole units, upper-cases currency, uses a stable order id", () => {
    const plan = buildClickConversion(candidate(), ACTION, NOW);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.match).toBe("gclid");
    expect(plan.orderId).toBe("purchase:orders:42");
    expect(plan.conversion).toEqual({
      gclid: GCLID,
      conversionAction: ACTION,
      conversionDateTime: "2026-05-09 18:30:00+00:00",
      conversionValue: 497,
      currencyCode: "USD",
      orderId: "purchase:orders:42",
    });
  });

  it("sends exactly one click id, preferring gclid > gbraid > wbraid", () => {
    const p1 = buildClickConversion(candidate({ gclid: null, gbraid: "GbRaId_0123456789", wbraid: "WbRaId_0123456789" }), ACTION, NOW);
    expect(p1.ok && p1.match).toBe("gbraid");
    if (p1.ok) {
      expect(p1.conversion.gbraid).toBe("GbRaId_0123456789");
      expect(p1.conversion.wbraid).toBeUndefined();
      expect(p1.conversion.gclid).toBeUndefined();
    }
  });

  it("omits value for a lead with no value", () => {
    const plan = buildClickConversion(candidate({ kind: "lead", sourceTable: "leads", valueCents: null }), ACTION, NOW);
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.conversion.conversionValue).toBeUndefined();
      expect(plan.conversion.currencyCode).toBeUndefined();
    }
  });

  it("refuses rows with no plausible click id or older than 90 days", () => {
    expect(buildClickConversion(candidate({ gclid: "bad id" }), ACTION, NOW)).toMatchObject({ ok: false });
    expect(buildClickConversion(candidate({ occurredAt: new Date("2026-01-01T00:00:00Z") }), ACTION, NOW)).toMatchObject({
      ok: false,
      reason: "older than the 90-day click window",
    });
  });
});

describe("orderIdFor", () => {
  it("is capped at 64 chars", () => {
    expect(orderIdFor({ kind: "form", sourceTable: "form_submissions", sourceId: "9".repeat(100) }).length).toBe(64);
  });
});

describe("retryDue", () => {
  it("is due immediately for a first try and backs off after failures", () => {
    expect(retryDue(0, null, NOW)).toBe(true);
    expect(retryDue(1, new Date(NOW.getTime() - 5 * 60_000), NOW)).toBe(false);
    expect(retryDue(1, new Date(NOW.getTime() - 16 * 60_000), NOW)).toBe(true);
    expect(retryDue(6, null, NOW)).toBe(false);
  });
});

describe("isAccountLevelRejection", () => {
  it("recognises an allowlist / action-level refusal even for one row", () => {
    expect(isAccountLevelRejection({ uploaded: 0, errors: ["CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE"] }, 1)).toBe(true);
    expect(isAccountLevelRejection({ uploaded: 0, errors: ["INVALID_CONVERSION_ACTION"] }, 1)).toBe(true);
  });
  it("treats a whole multi-row batch rejected as one shared cause", () => {
    expect(isAccountLevelRejection({ uploaded: 0, errors: ["something odd"] }, 5)).toBe(true);
  });
  it("is a row-level failure when some rows landed or a single row failed for a row reason", () => {
    expect(isAccountLevelRejection({ uploaded: 2, errors: ["TOO_RECENT_CONVERSION_ACTION"] }, 5)).toBe(false);
    expect(isAccountLevelRejection({ uploaded: 0, errors: ["UNPARSEABLE_GCLID"] }, 1)).toBe(false);
  });
});
