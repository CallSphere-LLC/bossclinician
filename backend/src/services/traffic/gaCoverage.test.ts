import { describe, expect, it } from "vitest";
import { gaCoverage } from "./gaCoverage";

const current = { startDate: "2026-11-05", endDate: "2026-12-02" }; // 28 days
const previous = { startDate: "2026-10-08", endDate: "2026-11-04" };

describe("gaCoverage", () => {
  it("is not comparable when data stops inside the current period", () => {
    const c = gaCoverage({ firstDate: "2026-08-01", lastDate: "2026-11-08", current, previous });
    expect(c.currentDays).toBe(4);
    expect(c.previousDays).toBe(28);
    expect(c.endsBeforeRange).toBe(true);
    expect(c.comparable).toBe(false);
  });

  it("is comparable when both periods are fully covered, allowing a day of import lag", () => {
    const today = gaCoverage({ firstDate: "2026-08-01", lastDate: "2026-12-02", current, previous });
    expect(today.comparable).toBe(true);
    expect(today.endsBeforeRange).toBe(false);
    const yesterday = gaCoverage({ firstDate: "2026-08-01", lastDate: "2026-12-01", current, previous });
    expect(yesterday.currentDays).toBe(28);
    expect(yesterday.comparable).toBe(true);
    expect(yesterday.endsBeforeRange).toBe(true);
  });

  it("is not comparable when history starts inside the previous period", () => {
    const c = gaCoverage({ firstDate: "2026-10-20", lastDate: "2026-12-02", current, previous });
    expect(c.previousDays).toBe(16);
    expect(c.comparable).toBe(false);
  });

  it("handles nothing synced", () => {
    expect(gaCoverage({ firstDate: null, lastDate: null, current, previous })).toMatchObject({ comparable: false, endsBeforeRange: false });
  });
});
