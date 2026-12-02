import { describe, expect, it } from "vitest";
import {
  aggregateImpressionShare,
  classifySearchTerm,
  conversionActionId,
  describeAdsError,
  formatConversionDateTime,
  maxDailyBudget,
  microsToCents,
  missingAdsEnv,
  readUploadResults,
  shiftDay,
  todayIn,
  toNum,
  unitsToMicros,
} from "./googleAds";

describe("money conversion", () => {
  it("turns micros into integer cents", () => {
    expect(microsToCents(1_000_000)).toBe(100);
    expect(microsToCents("12345678")).toBe(1235); // $12.345678 → 1235¢ (rounded)
    expect(microsToCents("0")).toBe(0);
    expect(microsToCents(undefined)).toBe(0);
    expect(microsToCents("not a number")).toBe(0);
    expect(microsToCents(4_999)).toBe(0);
    expect(microsToCents(5_000)).toBe(1);
  });

  it("turns whole units into micros for a budget", () => {
    expect(unitsToMicros(25)).toBe(25_000_000);
    expect(unitsToMicros(12.5)).toBe(12_500_000);
  });

  it("reads int64 strings", () => {
    expect(toNum("42")).toBe(42);
    expect(toNum(null)).toBe(0);
  });
});

describe("aggregateImpressionShare", () => {
  const row = (impressions: number, share: number | null, lostBudget = 0, lostRank = 0) => ({
    impressions,
    searchImpressionShare: share,
    searchBudgetLostIs: lostBudget,
    searchRankLostIs: lostRank,
    searchTopIs: 0.5,
    searchAbsTopIs: 0.2,
  });

  it("weights by eligible impressions, not by row", () => {
    // 100 imps at 50% (200 eligible) + 900 imps at 90% (1000 eligible) → 1000/1200
    const is = aggregateImpressionShare([row(100, 0.5), row(900, 0.9)])!;
    expect(is.search).toBeCloseTo(1000 / 1200, 6);
  });

  it("skips rows with no share and returns null with no data", () => {
    expect(aggregateImpressionShare([row(100, null), row(0, 0.5)])).toBeNull();
    const is = aggregateImpressionShare([row(100, null), row(100, 0.25, 0.5, 0.25)])!;
    expect(is.search).toBeCloseTo(0.25, 6);
    expect(is.lostBudget).toBeCloseTo(0.5, 6);
    expect(is.lostRank).toBeCloseTo(0.25, 6);
  });
});

describe("describeAdsError", () => {
  it("reads the streaming array shape and the nested failure", () => {
    const body = [
      {
        error: {
          message: "Request contains an invalid argument.",
          details: [{ errors: [{ message: "Version is deprecated.", errorCode: { requestError: "UNSUPPORTED_VERSION" } }] }],
        },
      },
    ];
    expect(describeAdsError(body, 400)).toBe("UNSUPPORTED_VERSION: Version is deprecated.");
  });

  it("falls back to the wrapper message, then the status", () => {
    expect(describeAdsError({ error: { message: "nope" } }, 403)).toBe("nope");
    expect(describeAdsError(null, 500)).toBe("Google Ads API 500");
  });
});

describe("readUploadResults", () => {
  it("counts an empty per-row object as a failure", () => {
    const r = readUploadResults(3, {
      results: [{ gclid: "a" }, {}, { gclid: "c" }],
      partialFailureError: { message: "row 1 rejected" },
    });
    expect(r.succeeded).toEqual([true, false, true]);
    expect(r.uploaded).toBe(2);
    expect(r.failed).toBe(1);
    expect(r.errors).toEqual(["row 1 rejected"]);
  });

  it("treats a missing results array as all failed", () => {
    expect(readUploadResults(2, {}).uploaded).toBe(0);
  });
});

describe("dates", () => {
  it("formats the conversion timestamp in UTC", () => {
    expect(formatConversionDateTime(new Date("2026-03-04T05:06:07Z"))).toBe("2026-03-04 05:06:07+00:00");
  });
  it("shifts calendar days across months", () => {
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("reads today in a zone", () => {
    expect(todayIn("America/Los_Angeles", new Date("2026-06-01T03:00:00Z"))).toBe("2026-05-31");
  });
});

describe("env helpers", () => {
  it("names the missing Ads env vars, never values", () => {
    expect(missingAdsEnv({ TRAFFIC_GOOGLE_ADS_CLIENT_ID: "x", TRAFFIC_GOOGLE_ADS_CUSTOMER_ID: " " } as NodeJS.ProcessEnv)).toEqual([
      "TRAFFIC_GOOGLE_ADS_CLIENT_SECRET",
      "TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN",
      "TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN",
      "TRAFFIC_GOOGLE_ADS_CUSTOMER_ID",
    ]);
  });
  it("reads the conversion action id from a bare id or a resource name", () => {
    expect(conversionActionId({} as NodeJS.ProcessEnv)).toBeNull();
    expect(conversionActionId({ TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID: "123" } as NodeJS.ProcessEnv)).toBe("123");
    expect(conversionActionId({ TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID: "customers/1/conversionActions/456" } as NodeJS.ProcessEnv)).toBe("456");
  });
  it("defaults the budget ceiling", () => {
    expect(maxDailyBudget({} as NodeJS.ProcessEnv)).toBe(500);
    expect(maxDailyBudget({ TRAFFIC_GOOGLE_ADS_MAX_DAILY_BUDGET: "80" } as NodeJS.ProcessEnv)).toBe(80);
  });
});

describe("junk search-term rules", () => {
  it.each([
    ["therapist jobs near me", "job_seeker"],
    ["how much does a therapist make", "job_seeker"],
    ["free private practice course pdf", "free_seeker"],
    ["therapist near me", "patient_seeking_care"],
    ["find a therapist for my son", "patient_seeking_care"],
    ["simplepractice login", "login_navigation"],
    ["ncmhce practice test", "education_exam"],
    ["private practice business plan template", "diy_template"],
    ["betterhelp therapist pay", "competitor_platform"],
  ])("flags %s", (term, reason) => {
    const v = classifySearchTerm(term);
    expect(v.junk).toBe(true);
    expect(v.reasons).toContain(reason);
  });

  it.each([
    "private practice coaching for therapists",
    "how to start a private practice",
    "insurance free practice",
    "how to get off insurance panels",
    "therapist business coach",
  ])("keeps %s", (term) => {
    expect(classifySearchTerm(term).junk).toBe(false);
  });

  it("still flags a freebie hunt that also mentions insurance-free", () => {
    expect(classifySearchTerm("insurance free practice free download").reasons).toContain("free_seeker");
  });

  it("handles empty input", () => {
    expect(classifySearchTerm("").junk).toBe(false);
  });
});
