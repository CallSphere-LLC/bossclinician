import { describe, expect, it } from "vitest";
import {
  buildExclusionFilter,
  deltaOf,
  hintFor,
  isValidGaDate,
  isoDate,
  parseExclusions,
  rangesForDays,
  toNum,
} from "./ga4";
import { mergeByKey, mergeOverviewRows, REPORTS, type ColSpec } from "./ga4Sync";
import { normalizeInsights } from "./ga4Insights";
import { isSafePath, kpiDeltas, kpisFromReport, pageRowFrom, periodsFor } from "../../routes/admin/trafficAnalytics";

const row = (dims: string[], mets: (number | string)[]) => ({
  dimensionValues: dims.map((value) => ({ value })),
  metricValues: mets.map((m) => ({ value: String(m) })),
});

describe("ga4 pure helpers", () => {
  it("converts GA4 dates", () => {
    expect(isoDate("20261201")).toBe("2026-12-01");
    expect(isoDate("2026-12-01")).toBe("2026-12-01");
    expect(isoDate("")).toBe("");
  });

  it("parses numbers defensively", () => {
    expect(toNum("12.5")).toBe(12.5);
    expect(toNum("abc")).toBe(0);
    expect(toNum(null)).toBe(0);
  });

  it("validates GA date strings", () => {
    expect(isValidGaDate("2026-01-31")).toBe(true);
    expect(isValidGaDate("27daysAgo")).toBe(true);
    expect(isValidGaDate("today")).toBe(true);
    expect(isValidGaDate("1; drop")).toBe(false);
  });

  it("builds current and previous relative ranges", () => {
    expect(rangesForDays(28)).toEqual({
      current: { startDate: "27daysAgo", endDate: "today" },
      previous: { startDate: "55daysAgo", endDate: "28daysAgo" },
    });
    expect(rangesForDays(1).current.startDate).toBe("today");
  });

  it("returns null delta when the previous period is zero", () => {
    expect(deltaOf(10, 0)).toBeNull();
    expect(deltaOf(15, 10)).toBeCloseTo(0.5);
  });

  it("parses only allow-listed exclusion fields", () => {
    expect(parseExclusions("country=Exampleland;sessionSource=bot.example;pagePath=/x;bad")).toEqual([
      { fieldName: "country", value: "Exampleland" },
      { fieldName: "sessionSource", value: "bot.example" },
    ]);
    expect(parseExclusions(undefined)).toEqual([]);
  });

  it("builds NOT filters, single or and-grouped", () => {
    expect(buildExclusionFilter([])).toBeUndefined();
    const one = buildExclusionFilter([{ fieldName: "country", value: "X" }]);
    expect(one?.notExpression?.filter?.fieldName).toBe("country");
    const two = buildExclusionFilter([
      { fieldName: "country", value: "X" },
      { fieldName: "sessionSource", value: "y" },
    ]);
    expect(two?.andGroup?.expressions).toHaveLength(2);
  });

  it("maps setup failures to hints", () => {
    expect(hintFor("User does not have sufficient permissions", "PERMISSION_DENIED")).toMatch(/Viewer/);
    expect(hintFor("Google Analytics Data API has not been used in project")).toMatch(/Enable/);
    expect(hintFor("something else")).toBeUndefined();
  });
});

describe("ga4 sync mappers", () => {
  const cols: ColSpec[] = [
    { name: "date", agg: "key" },
    { name: "page_path", agg: "key" },
    { name: "page_title", agg: "first" },
    { name: "sessions", agg: "sum" },
    { name: "bounce_rate", agg: "wavg", weight: "sessions" },
  ];

  it("merges rows that collide on the conflict key", () => {
    const merged = mergeByKey(
      [
        { date: "2026-12-01", page_path: "/a", page_title: "", sessions: 10, bounce_rate: 0.5 },
        { date: "2026-12-01", page_path: "/a", page_title: "A", sessions: 30, bounce_rate: 0.1 },
        { date: "2026-12-01", page_path: "/b", page_title: "B", sessions: 5, bounce_rate: 1 },
      ],
      cols,
    );
    expect(merged).toHaveLength(2);
    const a = merged.find((r) => r.page_path === "/a")!;
    expect(a.sessions).toBe(40);
    expect(a.page_title).toBe("A");
    expect(a.bounce_rate).toBeCloseTo(0.2);
  });

  it("falls back to a plain mean when weights are zero", () => {
    const merged = mergeByKey(
      [
        { date: "d", page_path: "/a", page_title: "", sessions: 0, bounce_rate: 0.2 },
        { date: "d", page_path: "/a", page_title: "", sessions: 0, bounce_rate: 0.4 },
      ],
      cols,
    );
    expect(merged[0].bounce_rate).toBeCloseTo(0.3);
  });

  it("merges the two overview reports by date", () => {
    const a = [row(["20261201"], [1, 2, 3, 4, 5, 6, 7, 8, 9, 0.25])];
    const b = [row(["20261201"], [0.6, 120, 300, 1.5, 1.1, 4])];
    const [r] = mergeOverviewRows(a, b);
    expect(r.date).toBe("2026-12-01");
    expect(r.active_users).toBe(1);
    expect(r.bounce_rate).toBe(0.25);
    expect(r.engagement_rate).toBe(0.6);
    expect(r.event_count_per_user).toBe(4);
  });

  it("folds blank sources into (direct)/(none)", () => {
    const spec = REPORTS.find((s) => s.name === "sources")!;
    const mapped = spec.map(row(["20261201", "", ""], [3, 2, 1, 1, 0.5, 0.5, 30, 0, 0]));
    expect(mapped).toMatchObject({ date: "2026-12-01", source: "(direct)", medium: "(none)", sessions: 3 });
  });

  it("skips page rows without a path", () => {
    const spec = REPORTS.find((s) => s.name === "pages")!;
    expect(spec.map(row(["20261201", "", "t"], [1, 1, 1, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it("every report spec has matching key columns and metric count", () => {
    for (const spec of REPORTS) {
      expect(spec.cols[0]).toEqual({ name: "date", agg: "key" });
      expect(spec.metrics.length).toBeLessThanOrEqual(10);
    }
  });
});

describe("ga4 insights normaliser", () => {
  it("rejects answers without a summary", () => {
    expect(normalizeInsights({})).toBeNull();
    expect(normalizeInsights(null)).toBeNull();
  });

  it("clamps enums and drops untitled items", () => {
    const out = normalizeInsights({
      summary: " Good month ",
      keyFindings: ["a", "", 3],
      recommendations: [
        { title: "Do X", category: "weird", impact: "huge", effort: "low", steps: ["s1"], metricsToWatch: [] },
        { title: "" },
      ],
      campaignIdeas: [{ title: "C", budget: "infinite" }],
      contentIdeas: [{ title: "Post" }],
    })!;
    expect(out.summary).toBe("Good month");
    expect(out.keyFindings).toEqual(["a"]);
    expect(out.recommendations).toHaveLength(1);
    expect(out.recommendations[0]).toMatchObject({ category: "cro", impact: "medium", effort: "low", id: "rec-1" });
    expect(out.campaignIdeas[0].budget).toBe("low");
    expect(out.contentIdeas[0].title).toBe("Post");
  });
});

describe("analytics route helpers", () => {
  it("computes equal-length current and previous periods", () => {
    expect(periodsFor("2026-12-02", 7)).toEqual({
      current: { startDate: "2026-11-26", endDate: "2026-12-02" },
      previous: { startDate: "2026-11-19", endDate: "2026-11-25" },
    });
  });

  it("reads KPIs in metric order and computes deltas", () => {
    const cur = kpisFromReport({ rows: [row([], [100, 40, 150, 400, 65, 0.4, 0.6, 900, 3, 120])] });
    expect(cur).toMatchObject({ activeUsers: 100, sessions: 150, pageViews: 400, revenue: 120 });
    const prev = kpisFromReport({ rows: [] });
    expect(prev.activeUsers).toBe(0);
    expect(kpiDeltas(cur, { ...cur, activeUsers: 50 }).activeUsers).toBeCloseTo(1);
    expect(kpiDeltas(cur, prev).sessions).toBeNull();
  });

  it("derives time on page from engagement seconds per user", () => {
    const p = pageRowFrom(row(["/a", "A"], [20, 10, 4, 12, 300, 0.5, 0.5, 2, 0, 5]));
    expect(p.avgEngagementSec).toBe(30);
    expect(p.scrollRate).toBe(0.5);
    expect(p.viewsPerUser).toBe(2);
  });

  it("accepts only plain site paths for trends", () => {
    expect(isSafePath("/blog/my-post")).toBe(true);
    expect(isSafePath("blog")).toBe(false);
    expect(isSafePath("/a,b")).toBe(false);
    expect(isSafePath("/a b")).toBe(false);
  });
});
