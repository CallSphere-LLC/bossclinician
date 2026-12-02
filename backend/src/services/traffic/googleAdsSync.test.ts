import { describe, expect, it } from "vitest";
import { foldSearchTermRows, mapCampaignRow, mapKeywordRow, resolveSyncRange, valuesPlaceholders } from "./googleAdsSync";

// Synthetic GAQL rows only — ids and names are made up.

describe("mapCampaignRow", () => {
  it("maps a GAQL campaign row, keeping int64 strings exact as numbers", () => {
    const row = mapCampaignRow({
      campaign: { id: "111", name: "Test Search", status: "ENABLED", advertisingChannelType: "SEARCH" },
      segments: { date: "2026-01-02" },
      metrics: {
        impressions: "1000",
        clicks: "40",
        interactions: "41",
        costMicros: "25500000",
        conversions: 2.5,
        conversionsValue: 300,
        allConversions: 3,
        allConversionsValue: 350,
        searchImpressionShare: 0.42,
        searchBudgetLostImpressionShare: 0.1,
      },
    });
    expect(row).toMatchObject({
      date: "2026-01-02",
      campaignId: "111",
      campaignName: "Test Search",
      campaignStatus: "ENABLED",
      channelType: "SEARCH",
      impressions: 1000,
      clicks: 40,
      costMicros: 25_500_000,
      conversions: 2.5,
      allConversions: 3,
      searchImpressionShare: 0.42,
      searchBudgetLostIs: 0.1,
      searchRankLostIs: null,
    });
  });

  it("drops rows with no id or date", () => {
    expect(mapCampaignRow({ segments: { date: "2026-01-02" } })).toBeNull();
    expect(mapCampaignRow({ campaign: { id: "1" } })).toBeNull();
  });
});

describe("mapKeywordRow", () => {
  it("maps a keyword_view row", () => {
    const row = mapKeywordRow({
      campaign: { id: "111", name: "Test Search" },
      adGroup: { id: "222", name: "Group A" },
      adGroupCriterion: { criterionId: "333", keyword: { text: "practice coach", matchType: "PHRASE" }, qualityInfo: { qualityScore: 7 } },
      segments: { date: "2026-01-02" },
      metrics: { impressions: "50", clicks: "5", costMicros: "4000000" },
    });
    expect(row).toMatchObject({
      adGroupId: "222",
      criterionId: "333",
      keywordText: "practice coach",
      matchType: "PHRASE",
      qualityScore: 7,
      clicks: 5,
      costMicros: 4_000_000,
      conversions: 0,
    });
  });

  it("requires the ad group and criterion", () => {
    expect(mapKeywordRow({ segments: { date: "2026-01-02" }, adGroup: { id: "1" } })).toBeNull();
  });
});

describe("foldSearchTermRows", () => {
  const base = {
    campaign: { id: "111", name: "Test Search" },
    adGroup: { id: "222", name: "Group A" },
    segments: { date: "2026-01-02" },
  };

  it("sums duplicate (campaign, ad group, day, term) rows", () => {
    const rows = foldSearchTermRows([
      { ...base, searchTermView: { searchTerm: "group practice coach", status: "NONE" }, metrics: { clicks: "2", costMicros: "1000000", impressions: "10" } },
      { ...base, searchTermView: { searchTerm: "group practice coach", status: "NONE" }, metrics: { clicks: "3", costMicros: "2000000", impressions: "5", conversions: 1 } },
      { ...base, searchTermView: { searchTerm: "other term" }, metrics: { clicks: "1" } },
    ]);
    expect(rows).toHaveLength(2);
    const folded = rows.find((r) => r.searchTerm === "group practice coach")!;
    expect(folded.clicks).toBe(5);
    expect(folded.costMicros).toBe(3_000_000);
    expect(folded.impressions).toBe(15);
    expect(folded.conversions).toBe(1);
  });

  it("truncates very long terms and drops blank ones", () => {
    const rows = foldSearchTermRows([
      { ...base, searchTermView: { searchTerm: "x".repeat(800) }, metrics: {} },
      { ...base, searchTermView: { searchTerm: "" }, metrics: {} },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].searchTerm).toHaveLength(500);
  });
});

describe("resolveSyncRange", () => {
  it("defaults to a 30-day rolling window ending on the account's today", () => {
    expect(resolveSyncRange({}, "2026-02-10")).toEqual({ startDate: "2026-01-11", endDate: "2026-02-10" });
  });
  it("honours explicit dates and rejects an inverted range", () => {
    expect(resolveSyncRange({ startDate: "2026-01-01", endDate: "2026-01-31" }, "2026-02-10")).toEqual({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    });
    expect(() => resolveSyncRange({ startDate: "2026-02-01", endDate: "2026-01-01" }, "2026-02-10")).toThrow();
  });
  it("clamps the lookback", () => {
    expect(resolveSyncRange({ lookbackDays: 10_000 }, "2026-02-10").startDate).toBe("2025-01-06");
  });
});

describe("valuesPlaceholders", () => {
  it("numbers parameters row-major", () => {
    expect(valuesPlaceholders(2, 3)).toBe("($1,$2,$3),($4,$5,$6)");
  });
});
