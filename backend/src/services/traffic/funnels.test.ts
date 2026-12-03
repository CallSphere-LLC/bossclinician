import { describe, expect, it } from "vitest";
import { NOT_TRACKED, type Touch } from "./attribution";
import {
  buildOfferRows,
  buildRegistrationRows,
  buildSourceRows,
  checkoutPathFor,
  deriveSalesPath,
  funnelRates,
  normalizeFunnelPath,
  orderLinesSql,
  parseFunnelModel,
  registrationsSql,
  sessionKeepSql,
  topBucket,
  touchFromJson,
  visitorCoverage,
  type BuildInput,
  type OfferInfo,
  type OrderLine,
  type RegistrationRow,
} from "./funnels";

const current = { start: new Date("2026-12-01T08:00:00Z"), end: new Date("2026-12-31T08:00:00Z") };
const previous = { start: new Date("2026-11-01T07:00:00Z"), end: current.start };
const inCur = new Date("2026-12-10T12:00:00Z");
const inPrev = new Date("2026-11-10T12:00:00Z");

function touch(over: Partial<Touch> = {}): Touch {
  return {
    sessionId: 1,
    visitorId: 0,
    at: new Date("2026-12-09T10:00:00Z"),
    channel: "paid_search",
    utmSource: "google",
    utmMedium: "cpc",
    utmCampaign: "winter",
    landingPath: "/courses/x",
    referrerHost: null,
    orgName: null,
    gclid: null,
    ...over,
  };
}

function line(over: Partial<OrderLine> = {}): OrderLine {
  return {
    orderId: 1,
    offerId: 10,
    occurredAt: inCur,
    netCents: 10_000,
    currency: "usd",
    tracked: false,
    firstTouch: null,
    lastTouch: null,
    ...over,
  };
}

const offer: OfferInfo = {
  id: 10,
  slug: "profit-course",
  title: "Profit Course",
  status: "published",
  currency: "usd",
  courseSlug: "profit",
  courseUrl: "#",
};

describe("paths", () => {
  it("normalizes like the tracker stores paths", () => {
    expect(normalizeFunnelPath("/courses/x/")).toBe("/courses/x");
    expect(normalizeFunnelPath("/courses/x?utm_source=a#top")).toBe("/courses/x");
    expect(normalizeFunnelPath("//evil.example/x")).toBeNull();
    expect(normalizeFunnelPath("#")).toBeNull();
    expect(normalizeFunnelPath("")).toBeNull();
    expect(normalizeFunnelPath("/")).toBeNull();
    expect(normalizeFunnelPath("https://example.com/x")).toBeNull();
    expect(normalizeFunnelPath(null)).toBeNull();
  });

  it("derives the sales page from the course, with an override winning", () => {
    expect(deriveSalesPath(offer)).toEqual({ path: "/courses/profit", source: "course_page" });
    expect(deriveSalesPath({ courseSlug: "profit", courseUrl: "/profit-page/" })).toEqual({ path: "/profit-page", source: "course_url" });
    expect(deriveSalesPath({ courseSlug: null, courseUrl: null })).toEqual({ path: null, source: "none" });
    expect(deriveSalesPath(offer, "/landing")).toEqual({ path: "/landing", source: "override" });
    expect(deriveSalesPath(offer, "not-a-path")).toEqual({ path: "/courses/profit", source: "course_page" });
  });

  it("builds the checkout path", () => {
    expect(checkoutPathFor("profit-course")).toBe("/checkout/profit-course");
  });
});

describe("touchFromJson", () => {
  it("reads the shape recordConversion stores", () => {
    const t = touchFromJson({
      sessionId: 7,
      at: "2026-12-09T10:00:00.000Z",
      channel: "social",
      source: "facebook",
      utmSource: "Facebook",
      utmMedium: "paid_social",
      utmCampaign: "launch",
      referrerHost: "m.facebook.com",
      landingPath: "/x",
      org: null,
    });
    expect(t).toMatchObject({ sessionId: 7, channel: "social", utmSource: "Facebook", utmCampaign: "launch", referrerHost: "m.facebook.com" });
  });

  it("treats SQL null, jsonb null and non-objects as untracked", () => {
    expect(touchFromJson(null)).toBeNull();
    expect(touchFromJson(undefined)).toBeNull();
    expect(touchFromJson("null")).toBeNull();
    expect(touchFromJson([])).toBeNull();
  });
});

describe("buildSourceRows", () => {
  it("adds up to the totals with an explicit not-tracked bucket last", () => {
    const lines = [
      line({ orderId: 1, netCents: 5_000, lastTouch: touch(), tracked: true }),
      line({ orderId: 2, netCents: 7_000, lastTouch: touch(), tracked: true }),
      line({ orderId: 3, netCents: 50_000 }),
      line({ orderId: 4, netCents: 1_000, lastTouch: touch({ channel: "email", utmSource: "newsletter", utmMedium: "email", utmCampaign: null }) }),
    ];
    const rows = buildSourceRows(lines, "last");
    expect(rows.reduce((s, r) => s + r.purchases, 0)).toBe(4);
    expect(rows.reduce((s, r) => s + r.revenueCents, 0)).toBe(63_000);
    expect(rows[rows.length - 1]).toMatchObject({ key: NOT_TRACKED, tracked: false, purchases: 1, revenueCents: 50_000 });
    expect(rows[0]).toMatchObject({ source: "google", medium: "cpc", campaign: "winter", purchases: 2, revenueCents: 12_000 });
    expect(rows[1]).toMatchObject({ source: "newsletter", campaign: "(not set)" });
  });

  it("uses first touch when asked, falling back from last to first", () => {
    const l = line({ firstTouch: touch({ utmSource: "bing" }), lastTouch: null });
    expect(buildSourceRows([l], "first")[0].source).toBe("bing");
    expect(buildSourceRows([l], "last")[0].source).toBe("bing");
    expect(buildSourceRows([line({ lastTouch: touch() })], "first")[0].key).toBe(NOT_TRACKED);
  });
});

describe("rates", () => {
  const base = {
    salesPageVisitors: 200,
    checkoutPageVisitors: 40,
    registrations: null,
    checkoutInitiations: 20,
    abandonedCheckouts: 12,
    recoveredCheckouts: 6,
    purchases: 8,
    purchasesTracked: 4,
    revenueCents: 80_000,
  };

  it("uses tracked purchases over visitors, and caps at 100%", () => {
    const r = funnelRates(base);
    expect(r.visitorToPurchase).toBeCloseTo(0.02);
    expect(r.initiationToPurchase).toBeCloseTo(0.4);
    expect(r.abandonRate).toBeCloseTo(0.6);
    expect(funnelRates({ ...base, purchases: 30 }).initiationToPurchase).toBe(1);
  });

  it("is null when the denominator is 0 or unknown", () => {
    const r = funnelRates({ ...base, salesPageVisitors: null, checkoutInitiations: 0 });
    expect(r.visitorToPurchase).toBeNull();
    expect(r.initiationToPurchase).toBeNull();
    expect(r.abandonRate).toBeNull();
    expect(funnelRates({ ...base, salesPageVisitors: 0 }).visitorToPurchase).toBeNull();
  });
});

describe("visitorCoverage", () => {
  it("is none before tracking, partial across its start, full after", () => {
    const since = new Date("2026-12-02T15:00:00Z");
    expect(visitorCoverage(false, since, current)).toBe("none");
    expect(visitorCoverage(true, null, current)).toBe("none");
    expect(visitorCoverage(true, since, previous)).toBe("none");
    expect(visitorCoverage(true, since, current)).toBe("partial");
    expect(visitorCoverage(true, new Date("2026-11-01T00:00:00Z"), current)).toBe("full");
  });
});

function reg(over: Partial<RegistrationRow> = {}): RegistrationRow {
  return {
    kind: "form",
    itemId: 5,
    title: "Free guide",
    slug: "free-guide",
    published: true,
    occurredAt: inCur,
    personKey: "c:1",
    tracked: false,
    firstTouch: null,
    lastTouch: null,
    ...over,
  };
}

describe("buildOfferRows", () => {
  const input = (over: Partial<BuildInput> = {}): BuildInput => ({
    offers: [offer, { ...offer, id: 11, slug: "quiet", title: "Quiet offer", courseSlug: null, courseUrl: null }],
    lines: [
      line({ orderId: 1, tracked: true }),
      line({ orderId: 2, netCents: 4_000 }),
      line({ orderId: 3, occurredAt: inPrev, netCents: 9_000 }),
      line({ orderId: 4, offerId: 99 }),
    ],
    carts: [
      { offerId: 10, createdAt: inCur, recovered: true, abandoned: false },
      { offerId: 10, createdAt: inCur, recovered: false, abandoned: true },
      { offerId: 10, createdAt: inCur, recovered: false, abandoned: false },
      { offerId: 10, createdAt: inPrev, recovered: false, abandoned: true },
    ],
    registrations: [reg(), reg({ personKey: "c:1" }), reg({ personKey: "e:a@b.c" }), reg({ occurredAt: inPrev, personKey: "c:9" })],
    formLinks: new Map([[10, [5]]]),
    visitors: {
      current: new Map([
        ["/courses/profit", 50],
        ["/checkout/profit-course", 10],
      ]),
      previous: null,
    },
    current,
    previous,
    ...over,
  });

  it("splits current and previous periods per offer", () => {
    const [row, quiet] = buildOfferRows(input());
    expect(row.offerId).toBe(10);
    expect(row.salesPath).toBe("/courses/profit");
    expect(row.current).toMatchObject({
      salesPageVisitors: 50,
      checkoutPageVisitors: 10,
      registrations: 2,
      checkoutInitiations: 3,
      abandonedCheckouts: 1,
      recoveredCheckouts: 1,
      purchases: 2,
      purchasesTracked: 1,
      revenueCents: 14_000,
    });
    expect(row.current.rates.visitorToPurchase).toBeCloseTo(1 / 50);
    expect(row.previous).toMatchObject({ salesPageVisitors: null, checkoutPageVisitors: null, purchases: 1, revenueCents: 9_000, registrations: 1 });
    expect(row.previous.rates.visitorToPurchase).toBeNull();
    expect(row.hasActivity).toBe(true);

    expect(quiet.salesPath).toBeNull();
    expect(quiet.current.salesPageVisitors).toBeNull();
    expect(quiet.current.checkoutPageVisitors).toBe(0);
    expect(quiet.current.registrations).toBeNull();
    expect(quiet.hasActivity).toBe(false);
  });

  it("shows unknown visitors as null, not 0, when tracking cannot answer", () => {
    const [row] = buildOfferRows(input({ visitors: { current: null, previous: null } }));
    expect(row.current.salesPageVisitors).toBeNull();
    expect(row.current.checkoutPageVisitors).toBeNull();
    expect(row.current.rates.visitorToPurchase).toBeNull();
  });
});

describe("buildRegistrationRows", () => {
  it("counts submissions, unique people and the top tracked source", () => {
    const rows = buildRegistrationRows(
      [
        reg({ tracked: true, lastTouch: touch() }),
        reg({ personKey: "c:2", tracked: true, lastTouch: touch() }),
        reg({ personKey: "c:2", tracked: true, lastTouch: touch({ utmSource: "bing", utmCampaign: null }) }),
        reg({ personKey: "c:3" }),
        reg({ kind: "event", itemId: 5, title: "Masterclass", personKey: "c:4" }),
        reg({ occurredAt: inPrev, personKey: "c:8" }),
      ],
      current,
      "last",
      new Map([[10, [5]]]),
    );
    const form = rows.find((r) => r.kind === "form");
    const event = rows.find((r) => r.kind === "event");
    expect(form).toMatchObject({ submissions: 4, people: 3, tracked: 3, topSource: { value: "google", count: 2 }, topCampaign: { value: "winter", count: 2 }, linkedOfferIds: [10] });
    expect(event).toMatchObject({ submissions: 1, people: 1, topSource: null, linkedOfferIds: [] });
  });

  it("topBucket ignores untracked touches and unset campaigns", () => {
    expect(topBucket([null, null], "source")).toBeNull();
    expect(topBucket([touch({ utmCampaign: null })], "campaign")).toBeNull();
  });
});

describe("SQL builders", () => {
  it("excludes test orders and team contacts, and splits carts", () => {
    const sql = orderLinesSql(true);
    expect(sql).toContain("NOT COALESCE(o.excluded_from_reports, false)");
    expect(sql).toContain("is_internal");
    expect(sql).toContain("order_offer_totals");
    expect(sql).toContain("tc.source_id = o.id::text");
    expect(orderLinesSql(false)).not.toContain("traffic_conversions");
  });

  it("leaves Kajabi imports out of registrations and skips traffic joins when not ready", () => {
    expect(registrationsSql(true)).toContain("kajabi_id IS NULL");
    expect(registrationsSql(false)).not.toContain("traffic_conversions");
  });

  it("session filter follows the switches", () => {
    expect(sessionKeepSql({ botFiltering: false, excludeInternalContacts: false })).toBe("true");
    expect(sessionKeepSql({ botFiltering: true, excludeInternalContacts: false })).toBe("s.is_bot = false");
    expect(sessionKeepSql({ botFiltering: true, excludeInternalContacts: true })).toContain("is_internal");
  });

  it("defaults the touch model to last", () => {
    expect(parseFunnelModel(undefined)).toBe("last");
    expect(parseFunnelModel("first")).toBe("first");
    expect(parseFunnelModel("bogus")).toBe("last");
  });
});
