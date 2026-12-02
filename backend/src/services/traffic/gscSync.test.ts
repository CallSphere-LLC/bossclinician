import { describe, expect, it, vi } from "vitest";

vi.mock("../../db/pool", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));

import {
  addDays,
  aggregateRows,
  collectPaginated,
  dateRange,
  expectedCtr,
  findOpportunities,
  incrementalWindow,
  nextBackfillChunk,
  todayIn,
} from "./gscSync";

describe("date helpers", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("lists an inclusive range and an empty one when reversed", () => {
    expect(dateRange("2026-01-30", "2026-02-02")).toEqual(["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-02"]);
    expect(dateRange("2026-02-02", "2026-01-30")).toEqual([]);
  });

  it("reads today's date in the given zone", () => {
    // 2026-12-02 06:00 UTC is still 1 December in Los Angeles.
    expect(todayIn("America/Los_Angeles", new Date("2026-12-02T06:00:00Z"))).toBe("2026-12-01");
  });

  it("ends the trailing window at the reporting lag", () => {
    expect(incrementalWindow("2026-12-10", 5, 2)).toEqual({ startDate: "2026-12-04", endDate: "2026-12-08" });
  });
});

describe("nextBackfillChunk", () => {
  it("walks backwards from the cursor in fixed chunks, clamped to the target", () => {
    expect(nextBackfillChunk("2026-12-01", "2025-01-01", 30)).toEqual({ startDate: "2026-11-01", endDate: "2026-11-30" });
    expect(nextBackfillChunk("2025-01-10", "2025-01-01", 30)).toEqual({ startDate: "2025-01-01", endDate: "2025-01-09" });
  });

  it("stops once the target is reached", () => {
    expect(nextBackfillChunk("2025-01-01", "2025-01-01", 30)).toBeNull();
  });
});

describe("aggregateRows", () => {
  it("sums clicks/impressions and weights position by impressions", () => {
    const out = aggregateRows([
      { key: "a", clicks: 1, impressions: 100, ctr: 0.01, position: 10 },
      { key: "b", clicks: 0, impressions: 0, ctr: 0, position: 3 },
      { key: "a", clicks: 3, impressions: 300, ctr: 0.01, position: 2 },
    ]);
    expect(out.map((r) => r.key)).toEqual(["a", "b"]);
    expect(out[0]).toMatchObject({ clicks: 4, impressions: 400, ctr: 0.01, position: 4 });
    expect(out[1]).toMatchObject({ clicks: 0, impressions: 0, ctr: 0, position: 3 });
  });
});

describe("collectPaginated", () => {
  it("keeps fetching full pages and stops at a short page or the page cap", async () => {
    const pages = [[1, 2], [3, 4], [5]];
    const fetchPage = vi.fn(async (start: number) => pages[start / 2] ?? []);
    expect(await collectPaginated(fetchPage, 2, 10)).toEqual([1, 2, 3, 4, 5]);
    expect(await collectPaginated(fetchPage, 2, 1)).toEqual([1, 2]);
  });
});

describe("findOpportunities", () => {
  const row = (key: string, impressions: number, clicks: number, position: number) => ({
    key,
    impressions,
    clicks,
    ctr: impressions ? clicks / impressions : 0,
    position,
  });

  it("keeps high-impression, low-CTR rows at positions 4-20, ranked by missed clicks", () => {
    const out = findOpportunities([
      row("top", 1000, 10, 2), // position too high
      row("deep", 1000, 0, 35), // position too low
      row("few", 10, 0, 6), // too few impressions
      row("healthy", 1000, 80, 5), // CTR at typical
      row("small", 200, 1, 6),
      row("big", 2000, 10, 8),
    ]);
    expect(out.map((o) => o.key)).toEqual(["big", "small"]);
    expect(out[0]!.missedClicks).toBe(Math.round(2000 * expectedCtr(8) - 10));
  });

  it("uses a falling CTR curve", () => {
    expect(expectedCtr(1)).toBeGreaterThan(expectedCtr(4));
    expect(expectedCtr(4)).toBeGreaterThan(expectedCtr(15));
  });
});
