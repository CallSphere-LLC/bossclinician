import { describe, expect, it } from "vitest";
import {
  NOT_TRACKED,
  OFFLINE,
  bucketFor,
  buildBreakdown,
  buildDailySeries,
  buildFunnel,
  buildLeadQuality,
  buildTimeToConvert,
  dayKey,
  distribution,
  ledgerSql,
  mapLedgerRow,
  median,
  mergeLandingPages,
  normalizeLandingPath,
  parseDays,
  parseDimension,
  parseKind,
  parseModel,
  personKey,
  scoreLead,
  touchDimensionValue,
  type LedgerRow,
  type Touch,
} from "./attribution";

const start = new Date("2026-11-01T07:00:00Z");
const end = new Date("2026-12-01T08:00:00Z");

function touch(over: Partial<Touch> = {}): Touch {
  return {
    sessionId: 1,
    visitorId: 1,
    at: new Date("2026-11-02T10:00:00Z"),
    channel: "organic_search",
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    landingPath: "/blog/post?x=1",
    referrerHost: "www.google.com",
    orgName: null,
    gclid: null,
    ...over,
  };
}

function row(over: Partial<LedgerRow> = {}): LedgerRow {
  return {
    kind: "lead",
    sourceTable: "leads",
    sourceId: "1",
    occurredAt: new Date("2026-11-03T10:00:00Z"),
    valueCents: 0,
    currency: "usd",
    detail: "contact",
    offline: false,
    contactId: 1,
    contactName: "Test Person",
    email: "person@example.com",
    conversionVisitorId: null,
    conversionGclid: null,
    adsUploadStatus: null,
    adsUploadedAt: null,
    firstTouch: null,
    lastTouch: null,
    ...over,
  };
}

describe("param parsing", () => {
  it("clamps and defaults", () => {
    expect(parseDays("90")).toBe(90);
    expect(parseDays("0")).toBe(28);
    expect(parseDays("abc")).toBe(28);
    expect(parseDays("99999")).toBe(730);
    expect(parseModel("last")).toBe("last");
    expect(parseModel("x; drop")).toBe("first");
    expect(parseDimension("campaign")).toBe("campaign");
    expect(parseDimension("s.id; --")).toBe("channel");
    expect(parseKind("booking")).toBe("booking");
    expect(parseKind("nope")).toBeNull();
  });
});

describe("dimension values", () => {
  it("normalises landing paths like the SQL twin", () => {
    expect(normalizeLandingPath("/offer/a?utm_source=x#top")).toBe("/offer/a");
    expect(normalizeLandingPath("")).toBe("/");
    expect(normalizeLandingPath(null)).toBe("/");
  });

  it("falls back source → referrer → direct and medium → referral/none", () => {
    expect(touchDimensionValue(touch({ utmSource: "Newsletter" }), "source")).toBe("newsletter");
    expect(touchDimensionValue(touch(), "source")).toBe("www.google.com");
    expect(touchDimensionValue(touch({ referrerHost: null }), "source")).toBe("(direct)");
    expect(touchDimensionValue(touch(), "medium")).toBe("referral");
    expect(touchDimensionValue(touch({ referrerHost: "" }), "medium")).toBe("(none)");
    expect(touchDimensionValue(touch(), "campaign")).toBe("(not set)");
    expect(touchDimensionValue(touch({ orgName: "Example Clinic" }), "company")).toBe("Example Clinic");
  });

  it("buckets untracked and offline rows explicitly", () => {
    expect(bucketFor(row(), "first", "channel")).toBe(NOT_TRACKED);
    expect(bucketFor(row({ kind: "purchase", offline: true }), "first", "channel")).toBe(OFFLINE);
    const r = row({ firstTouch: touch(), lastTouch: touch({ channel: "email" }) });
    expect(bucketFor(r, "first", "channel")).toBe("organic_search");
    expect(bucketFor(r, "last", "channel")).toBe("email");
    // Last touch falls back to first touch when it is missing.
    expect(bucketFor(row({ firstTouch: touch() }), "last", "channel")).toBe("organic_search");
  });
});

describe("person key", () => {
  it("prefers contact, then email, then the source row", () => {
    expect(personKey(row())).toBe("c:1");
    expect(personKey(row({ contactId: null, email: "A@Example.com" }))).toBe("e:a@example.com");
    expect(personKey(row({ contactId: null, email: null }))).toBe("r:leads:1");
  });
});

describe("funnel and breakdown", () => {
  const rows: LedgerRow[] = [
    // Person 1: form + lead (one lead), then buys twice — paid search first touch.
    row({ kind: "form", sourceTable: "form_submissions", firstTouch: touch({ channel: "paid_search" }) }),
    row({ sourceId: "2", occurredAt: new Date("2026-11-03T10:01:00Z"), firstTouch: touch({ channel: "paid_search" }) }),
    row({ kind: "purchase", sourceTable: "orders", sourceId: "10", valueCents: 50_000, occurredAt: new Date("2026-11-05T10:00:00Z"), firstTouch: touch({ channel: "paid_search" }) }),
    row({ kind: "purchase", sourceTable: "orders", sourceId: "11", valueCents: 20_000, occurredAt: new Date("2026-11-20T10:00:00Z"), firstTouch: touch({ channel: "paid_search" }), lastTouch: touch({ channel: "email" }) }),
    // Person 2: untracked lead, no purchase.
    row({ contactId: 2, sourceId: "3", email: "two@example.com" }),
    // Person 3: offline purchase, no lead.
    row({ contactId: 3, kind: "purchase", sourceTable: "orders", sourceId: "12", valueCents: 10_000, offline: true }),
    // Outside the window: ignored.
    row({ contactId: 4, sourceId: "4", occurredAt: new Date("2026-10-01T10:00:00Z") }),
  ];

  it("counts people, not rows, and reconciles revenue", () => {
    const f = buildFunnel(rows, start, end, { visitors: 100, sessions: 150, engagedSessions: 60 });
    expect(f.leads).toBe(2);
    expect(f.customers).toBe(2);
    expect(f.orders).toBe(3);
    expect(f.revenueCents).toBe(80_000);
    expect(f.offlineRevenueCents).toBe(10_000);
    // Tracked leads only (1 of the 2) over tracked visitors.
    expect(f.rates.visitorToLead).toBeCloseTo(0.01);
    expect(f.rates.leadToCustomer).toBe(1);
    expect(f.tracking.leadsTracked).toBe(1);
    expect(f.tracking.revenueTrackedCents).toBe(70_000);
  });

  it("never reports a rate above 100%, and none without tracked visitors", () => {
    const few = buildFunnel(rows, start, end, { visitors: 0, sessions: 0, engagedSessions: 0 });
    expect(few.rates.visitorToLead).toBeNull();
    // Untracked leads can outnumber visitors; the rate still uses tracked ones and is capped.
    const many = Array.from({ length: 14 }, (_, i) =>
      row({ contactId: 100 + i, sourceId: String(100 + i), firstTouch: i < 3 ? touch() : null }),
    );
    const f = buildFunnel(many, start, end, { visitors: 2, sessions: 2, engagedSessions: 2 });
    expect(f.leads).toBe(14);
    expect(f.rates.visitorToLead).toBe(1);
  });

  it("first-touch breakdown sums back to the funnel", () => {
    const b = buildBreakdown(rows, start, end, "first", "channel", [
      { key: "paid_search", sessions: 10, visitors: 8, engagedSessions: 5 },
      { key: "direct", sessions: 5, visitors: 5, engagedSessions: 1 },
    ]);
    const sum = (k: "leads" | "customers" | "revenueCents") => b.reduce((s, r) => s + r[k], 0);
    expect(sum("leads")).toBe(2);
    expect(sum("customers")).toBe(2);
    expect(sum("revenueCents")).toBe(80_000);
    const paid = b.find((r) => r.key === "paid_search")!;
    expect(paid.revenueCents).toBe(70_000);
    expect(paid.conversionRate).toBeCloseTo(1 / 8);
    expect(b.find((r) => r.key === OFFLINE)!.revenueCents).toBe(10_000);
    expect(b.find((r) => r.key === "direct")!.leads).toBe(0);
  });

  it("last-touch credits each purchase to its own last touch", () => {
    const b = buildBreakdown(rows, start, end, "last", "channel", []);
    expect(b.find((r) => r.key === "email")!.revenueCents).toBe(20_000);
    expect(b.find((r) => r.key === "paid_search")!.revenueCents).toBe(50_000);
  });

  it("lead quality is a cohort of leads and what they bought after", () => {
    const q = buildLeadQuality(rows, start, end, "first", "channel");
    const paid = q.find((r) => r.key === "paid_search")!;
    expect(paid.leads).toBe(1);
    expect(paid.customers).toBe(1);
    expect(paid.revenueCents).toBe(70_000);
    expect(paid.leadToCustomer).toBe(1);
    expect(paid.medianDaysToPurchase).toBeCloseTo(2, 1);
    const untracked = q.find((r) => r.key === NOT_TRACKED)!;
    expect(untracked.customers).toBe(0);
    expect(untracked.leadToCustomer).toBe(0);
  });
});

describe("time to convert", () => {
  it("buckets durations and takes a median", () => {
    const d = distribution([10 * 60_000, 2 * 3_600_000, 3 * 86_400_000, -5]);
    expect(d.count).toBe(3);
    expect(d.buckets.find((b) => b.key === "same_visit")!.count).toBe(1);
    expect(d.buckets.find((b) => b.key === "under_1d")!.count).toBe(1);
    expect(d.buckets.find((b) => b.key === "1_7d")!.count).toBe(1);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
  });

  it("uses leads from before the window for lead → purchase", () => {
    const rows = [
      row({ occurredAt: new Date("2026-10-20T10:00:00Z") }),
      row({ kind: "purchase", sourceTable: "orders", sourceId: "9", valueCents: 100, occurredAt: new Date("2026-11-03T10:00:00Z"), firstTouch: touch({ at: new Date("2026-10-19T10:00:00Z") }) }),
    ];
    const t = buildTimeToConvert(rows, start, end);
    expect(t.firstLeadToPurchase.count).toBe(1);
    expect(t.firstLeadToPurchase.medianDays).toBeCloseTo(14, 0);
    expect(t.firstVisitToPurchase.buckets.find((b) => b.key === "8_30d")!.count).toBe(1);
    expect(t.firstVisitToLead.count).toBe(0);
  });
});

describe("daily series", () => {
  it("keys days in the site zone", () => {
    expect(dayKey(new Date("2026-11-03T06:00:00Z"), "America/Los_Angeles")).toBe("2026-11-02");
    const series = buildDailySeries(
      [row({ occurredAt: new Date("2026-11-03T06:00:00Z") })],
      { start, end: new Date("2026-11-04T08:00:00Z"), timeZone: "America/Los_Angeles" },
      new Map([["2026-11-02", 7]]),
    );
    const day = series.find((p) => p.date === "2026-11-02")!;
    expect(day.sessions).toBe(7);
    expect(day.leads).toBe(1);
    expect(series[0].date).toBe("2026-11-01");
  });
});

describe("landing pages", () => {
  it("merges session stats with first-touch conversions", () => {
    const rows = [row({ firstTouch: touch({ landingPath: "/quiz?utm_source=x" }) })];
    const out = mergeLandingPages(
      [{ path: "/quiz", sessions: 10, visitors: 9, engaged: 6, bounces: 4, converting: 2 }],
      rows,
      start,
      end,
      "first",
    );
    expect(out[0].path).toBe("/quiz");
    expect(out[0].conversionRate).toBeCloseTo(0.2);
    expect(out[0].bounceRate).toBeCloseTo(0.4);
    expect(out[0].leads).toBe(1);
  });
});

describe("lead score", () => {
  it("scores intent, engagement and recency, capped at 100", () => {
    expect(scoreLead({ sessions: 0, pageviews: 0, kinds: [], startedCheckout: false, daysSinceLastSeen: null, purchased: false })).toEqual({ score: 0, tier: "cold" });
    const hot = scoreLead({ sessions: 4, pageviews: 20, kinds: ["booking", "quiz"], startedCheckout: true, daysSinceLastSeen: 1, purchased: false });
    expect(hot.score).toBe(100);
    expect(hot.tier).toBe("hot");
    const warm = scoreLead({ sessions: 1, pageviews: 3, kinds: ["form"], startedCheckout: false, daysSinceLastSeen: 2, purchased: false });
    expect(warm).toEqual({ score: 39, tier: "cold" });
    expect(scoreLead({ sessions: 0, pageviews: 0, kinds: [], startedCheckout: false, daysSinceLastSeen: null, purchased: true }).tier).toBe("customer");
  });
});

describe("ledger SQL", () => {
  it("only touches traffic tables when they exist", () => {
    expect(ledgerSql(false)).not.toMatch(/traffic_/);
    expect(ledgerSql(true)).toMatch(/traffic_conversions/);
    expect(ledgerSql(true)).toMatch(/LIMIT 1\s*\) ft ON true/);
  });

  it("maps a database row, string bigints included", () => {
    const r = mapLedgerRow({
      kind: "purchase",
      source_table: "orders",
      source_id: "5",
      occurred_at: new Date("2026-11-03T10:00:00Z"),
      value_cents: "12345",
      currency: "usd",
      detail: "Offer",
      offline: false,
      cid: 7,
      contact_name: "N",
      contact_email: "n@example.com",
      email: "n@example.com",
      tc_visitor_id: "42",
      ft_session_id: "9",
      ft_visitor_id: "42",
      ft_at: new Date("2026-11-01T10:00:00Z"),
      ft_channel: "social",
      lt_session_id: null,
    });
    expect(r.valueCents).toBe(12345);
    expect(r.conversionVisitorId).toBe(42);
    expect(r.firstTouch?.channel).toBe("social");
    expect(r.lastTouch).toBeNull();
  });
});
