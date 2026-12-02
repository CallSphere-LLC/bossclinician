import { describe, expect, it } from "vitest";
import { plural } from "@/pages/admin/traffic/shared";
import { niceTicks } from "@/pages/admin/ui/Charts";

describe("plural", () => {
  it("uses the singular only for exactly one", () => {
    expect(plural(1, "tracked conversion")).toBe("1 tracked conversion");
    expect(plural(0, "tracked conversion")).toBe("0 tracked conversions");
    expect(plural(1200, "visit")).toBe("1,200 visits");
    expect(plural(2, "person", "people")).toBe("2 people");
  });
});

describe("niceTicks", () => {
  it("gives evenly spaced whole-number ticks", () => {
    expect(niceTicks(5)).toEqual([0, 2, 4, 6]);
    expect(niceTicks(0)).toEqual([0, 1, 2, 3, 4]);
    expect(niceTicks(100)).toEqual([0, 50, 100]);
    const t = niceTicks(37);
    const steps = new Set(t.slice(1).map((v, i) => v - t[i]));
    expect(steps.size).toBe(1);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(37);
  });

  it("lands money ticks on whole dollars", () => {
    expect(niceTicks(0, { unit: 100 })).toEqual([0, 100, 200, 300, 400]);
    expect(niceTicks(112_900, { unit: 100 }).every((v) => v % 100 === 0)).toBe(true);
  });
});
