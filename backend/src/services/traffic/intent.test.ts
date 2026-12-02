import { describe, expect, it } from "vitest";
import { bandFor, scoreIntent } from "./intent";
import type { IntentInput } from "./visitorTypes";

const base: IntentInput = {
  paths: ["/"],
  pageViews: 1,
  activeDays: 1,
  sessions: 1,
  daysSinceLastSeen: 0,
  daysSinceFirstSeen: 0,
  engagedSeconds: 5,
  maxScrollPct: 10,
  articlesCompleted: 0,
  ctaClicks: 0,
  checkoutStarts: 0,
  channel: "direct",
  paidClick: false,
  orgType: null,
  isKnownPerson: false,
  isBot: false,
};

const sum = (signals: { points: number }[]): number => signals.reduce((s, x) => s + x.points, 0);

describe("scoreIntent", () => {
  it("keeps a single bounced pageview cold", () => {
    const r = scoreIntent({ ...base, paths: ["/checkout/offer"] });
    expect(r.score).toBeLessThanOrEqual(12);
    expect(r.band).toBe("cold");
  });
  it("scores a returning visitor on money pages as hot, and the signals sum to the score", () => {
    const r = scoreIntent({
      ...base,
      paths: ["/checkout/offer", "/book-a-call", "/club", "/retreats/spring"],
      pageViews: 14,
      activeDays: 4,
      sessions: 5,
      engagedSeconds: 900,
      maxScrollPct: 90,
      ctaClicks: 2,
      checkoutStarts: 1,
      daysSinceFirstSeen: 10,
    });
    expect(r.band).toBe("hot");
    expect(sum(r.signals)).toBe(r.score);
  });
  it("discounts datacenter traffic and bots", () => {
    const engaged = { ...base, paths: ["/book-a-call", "/apply"], pageViews: 8, sessions: 3, activeDays: 3, engagedSeconds: 600 };
    const human = scoreIntent(engaged).score;
    expect(scoreIntent({ ...engaged, orgType: "hosting" }).score).toBeLessThan(human);
    expect(scoreIntent({ ...engaged, isBot: true }).score).toBeLessThan(5);
  });
  it("does not score identity", () => {
    const a = scoreIntent({ ...base, pageViews: 5, sessions: 2, engagedSeconds: 200 });
    const b = scoreIntent({ ...base, pageViews: 5, sessions: 2, engagedSeconds: 200, isKnownPerson: true });
    expect(b.score).toBe(a.score);
  });
  it("survives junk input", () => {
    const r = scoreIntent({ ...base, paths: null as unknown as string[], pageViews: Number.NaN });
    expect(r.score).toBeGreaterThanOrEqual(0);
  });
});

describe("bandFor", () => {
  it("uses the documented thresholds", () => {
    expect(bandFor(70)).toBe("hot");
    expect(bandFor(45)).toBe("warm");
    expect(bandFor(20)).toBe("cool");
    expect(bandFor(19)).toBe("cold");
  });
});
