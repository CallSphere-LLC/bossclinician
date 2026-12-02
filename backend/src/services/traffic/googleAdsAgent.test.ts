import { describe, expect, it } from "vitest";
import { normalizeAgentOutput, validateProposedAction } from "./googleAdsAgent";
import { buildDailySeries, clampDays, maskCustomerId, rollupCampaigns, trackingHealthFor, windowFor } from "./googleAdsOutcome";

// Synthetic campaigns only.
const CAMPAIGNS = new Map([["111", "Test Search"]]);

describe("validateProposedAction", () => {
  it("accepts a negative keyword on a known campaign and normalises it", () => {
    const v = validateProposedAction(
      { type: "add_negative_keyword", campaignId: "111", campaignName: "anything", params: { text: "  therapist   jobs ", matchType: "exact" }, risk: "low" },
      CAMPAIGNS,
      500,
    );
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.action.params).toEqual({ text: "therapist jobs", matchType: "EXACT" });
      expect(v.action.campaignName).toBe("Test Search"); // stored name, not the model's
    }
  });

  it("rejects unknown types, non-numeric or unknown campaigns", () => {
    expect(validateProposedAction({ type: "delete_account", campaignId: "111" }, CAMPAIGNS, 500).ok).toBe(false);
    expect(validateProposedAction({ type: "pause_campaign", campaignId: "111 OR 1=1" }, CAMPAIGNS, 500).ok).toBe(false);
    expect(validateProposedAction({ type: "pause_campaign", campaignId: "999" }, CAMPAIGNS, 500).ok).toBe(false);
  });

  it("enforces the budget ceiling and a positive amount", () => {
    expect(validateProposedAction({ type: "set_campaign_budget", campaignId: "111", params: { dailyBudget: 900 } }, CAMPAIGNS, 500).ok).toBe(false);
    expect(validateProposedAction({ type: "set_campaign_budget", campaignId: "111", params: { dailyBudget: 0 } }, CAMPAIGNS, 500).ok).toBe(false);
    const ok = validateProposedAction({ type: "set_campaign_budget", campaignId: "111", params: { dailyBudget: 40.5 } }, CAMPAIGNS, 500);
    expect(ok.ok && ok.action.params).toEqual({ dailyBudget: 40.5 });
  });

  it("drops params that do not belong to the action", () => {
    const v = validateProposedAction({ type: "pause_campaign", campaignId: "111", params: { dailyBudget: 5, text: "x" } }, CAMPAIGNS, 500);
    expect(v.ok && v.action.params).toEqual({});
  });

  it("rejects a negative keyword with no text or odd symbols", () => {
    expect(validateProposedAction({ type: "add_negative_keyword", campaignId: "111", params: { text: "" } }, CAMPAIGNS, 500).ok).toBe(false);
    expect(validateProposedAction({ type: "add_negative_keyword", campaignId: "111", params: { text: "a<b>" } }, CAMPAIGNS, 500).ok).toBe(false);
  });
});

describe("normalizeAgentOutput", () => {
  it("coerces an unknown verdict and clips arrays", () => {
    const out = normalizeAgentOutput({ verdict: "great", summary: "s", keyFindings: ["a", "", 3], recommendations: [{ title: "T", impact: "huge" }] });
    expect(out.verdict).toBe("insufficient_data");
    expect(out.keyFindings).toEqual(["a"]);
    expect(out.recommendations[0]).toMatchObject({ title: "T", impact: "medium", effort: "medium" });
    expect(out.proposedActions).toEqual([]);
  });
});

describe("outcome helpers", () => {
  it("clamps the day range", () => {
    expect(clampDays("abc")).toBe(30);
    expect(clampDays(2)).toBe(7);
    expect(clampDays(9999)).toBe(365);
  });

  it("builds an inclusive window and the prior period", () => {
    expect(windowFor(7, "2026-03-10")).toEqual({
      startDate: "2026-03-04",
      endDate: "2026-03-10",
      prevStart: "2026-02-25",
      prevEnd: "2026-03-03",
    });
  });

  it("masks the account id", () => {
    expect(maskCustomerId("1234567890")).toBe("•••7890");
    expect(maskCustomerId(null)).toBeNull();
  });

  it("fills every day and merges first-party rows", () => {
    const series = buildDailySeries(
      "2026-03-01",
      "2026-03-03",
      [
        { date: "2026-03-01", costMicros: 1_500_000, clicks: 2, impressions: 20, conversions: 0 },
        { date: "2026-03-01", costMicros: 1_000_000, clicks: 1, impressions: 10, conversions: 1 },
      ],
      [{ date: "2026-03-03", paidSessions: 4, leads: 1, revenueCents: 9_900 }],
    );
    expect(series.map((d) => d.date)).toEqual(["2026-03-01", "2026-03-02", "2026-03-03"]);
    expect(series[0]).toMatchObject({ costCents: 250, clicks: 3, impressions: 30, conversions: 1 });
    expect(series[2]).toMatchObject({ paidSessions: 4, leads: 1, revenueCents: 9_900, costCents: 0 });
  });

  it("rolls campaign days into one row per campaign", () => {
    const day = (date: string, costMicros: number, clicks: number, conversions: number) => ({
      date,
      campaignId: "111",
      campaignName: "Test Search",
      status: "ENABLED",
      channel: "SEARCH",
      impressions: clicks * 10,
      clicks,
      costMicros,
      conversions,
      conversionsValue: 0,
      allConversions: conversions,
      allConversionsValue: 0,
      searchImpressionShare: 0.5,
      searchBudgetLostIs: 0.1,
      searchRankLostIs: 0.4,
      searchTopIs: 0.3,
      searchAbsTopIs: 0.1,
    });
    const [c] = rollupCampaigns([day("2026-03-01", 2_000_000, 4, 1), day("2026-03-02", 2_000_000, 4, 1)]);
    expect(c).toMatchObject({ id: "111", costCents: 400, clicks: 8, avgCpcCents: 50, conversions: 2, cpaCents: 200 });
    expect(c.impressionShare).toBeCloseTo(0.5, 6);
  });

  it("names the tracking gap", () => {
    const base = { spendCents: 10_000, clicks: 100, adsConversions: 0, allConversions: 0, firstPartyAvailable: true, firstPartyLeads: 3, clickIds: 80 };
    expect(trackingHealthFor({ ...base, spendCents: 0 }).status).toBe("unknown");
    expect(trackingHealthFor(base).status).toBe("broken");
    expect(trackingHealthFor({ ...base, allConversions: 2 }).note).toMatch(/excluded/);
    expect(trackingHealthFor({ ...base, adsConversions: 3 }).status).toBe("ok");
    expect(trackingHealthFor(base).clickCaptureRate).toBeCloseTo(0.8, 6);
  });
});
