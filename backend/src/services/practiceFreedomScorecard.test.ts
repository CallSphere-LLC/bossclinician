import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import {
  FREEDOM_MULTIPLE,
  FREEDOM_STRONG,
  LAUNCH_DOMAINS,
  PRODUCT_LOOKUP,
  PRODUCT_OWNERSHIP_SLUGS,
  SCORECARD_HELD_SEQUENCE_SLUGS,
  completionData,
  focusFor,
  journeyFor,
  productFor,
  readScorecardCompletion,
  readScorecardLead,
  recommendedPrograms,
  scoreScorecard,
  scorecardMergeFields,
  scorecardResourceDecision,
  scorecardResultsEmail,
  type CeoPriority,
  type ScorecardStage,
} from "./practiceFreedomScorecard";

const SITE = "https://www.bossclinician.com";
const TOKEN = "abcdefghijklmnopqrstuvwxyz012345";

function complete(overrides: Record<string, unknown> = {}) {
  const c = readScorecardCompletion({ lead_token: TOKEN, stage: "solo", answers: [3, 3, 0, 0, 2, 2, 3, 3], support: "tracker", ...overrides });
  if ("problem" in c) throw new Error(c.problem);
  return c;
}

describe("routing (all 13 stage / CEO priority combinations, md section 8)", () => {
  const cases: [ScorecardStage, CeoPriority | null, string][] = [
    ["launch", null, "practice_prep"],
    ["new", null, "practice_prep"],
    ["solo", null, "lounge"],
  ];
  for (const stage of ["hire", "team"] as const) {
    for (const p of ["revenue", "operations", "capacity"] as const) cases.push([stage, p, "lounge"]);
    for (const p of ["team", "ceo"] as const) cases.push([stage, p, "boardroom_application"]);
  }
  it.each(cases)("%s / %s -> %s", (stage, priority, journey) => {
    expect(journeyFor(stage, priority)).toBe(journey);
  });
  it("Boardroom keeps the Lounge as the alternative; the Club is only for launch", () => {
    expect(recommendedPrograms("boardroom_application")).toEqual(["boardroom", "lounge"]);
    expect(recommendedPrograms("practice_prep")).toEqual(["club"]);
  });
  it("the score never changes the route", () => {
    const low = complete({ stage: "team", ceo_priority: "ceo", answers: [0, 0, 0, 0, 0, 0, 0, 0] });
    const high = complete({ stage: "team", ceo_priority: "ceo", answers: [3, 3, 3, 3, 3, 3, 3, 3] });
    expect(low.journey).toBe("boardroom_application");
    expect(high.journey).toBe("boardroom_application");
  });
});

describe("scoring", () => {
  it("freedom: index+1 per answer, I don't know scores 2 and flags uncertainty", () => {
    const r = scoreScorecard("practice_freedom", [0, 0, 4, 0, 0, 0, 0, 4])!;
    expect(r.scores).toEqual([2, 3, 2, 3]);
    expect(r.total).toBe(10);
    expect(r.uncertain).toBe(true);
    expect(r.ties).toEqual([0, 2]);
  });
  it("freedom strong: no ties, strong focus", () => {
    const r = scoreScorecard("practice_freedom", [3, 3, 3, 3, 3, 3, 3, 2])!;
    expect(r.strong).toBe(true);
    expect(r.ties).toEqual([]);
    expect(focusFor(r, null)).toBe(FREEDOM_STRONG);
  });
  it("freedom tie: multiple until a tied area is chosen", () => {
    const r = scoreScorecard("practice_freedom", [0, 0, 0, 0, 3, 3, 3, 3])!;
    expect(focusFor(r, null)).toBe(FREEDOM_MULTIPLE);
    expect(focusFor(r, 1).name).toBe("Income stability");
    expect(focusFor(r, 3)).toBe(FREEDOM_MULTIPLE);
  });
  it("launch: no fifth option; single lowest area wins", () => {
    expect(scoreScorecard("launch_readiness", [4, 0, 0, 0, 0, 0, 0, 0])).toBeNull();
    const r = scoreScorecard("launch_readiness", [0, 0, 3, 3, 3, 3, 3, 3])!;
    expect(r.total).toBe(26);
    expect(focusFor(r, null)).toBe(LAUNCH_DOMAINS[0]);
  });
  it("rejects missing or out-of-range answers", () => {
    expect(scoreScorecard("practice_freedom", [0, 0, 0])).toBeNull();
    expect(scoreScorecard("practice_freedom", [0, 4, 0, 0, 0, 0, 0, 0])).toBeNull();
  });
});

describe("submissions", () => {
  it("lead: first name and email required, consent false unless ticked", () => {
    expect("problem" in readScorecardLead({ event_id: "abcdefgh1", first_name: "", email: "a@b.co" })).toBe(true);
    expect("problem" in readScorecardLead({ event_id: "abcdefgh1", first_name: "Ann", email: "nope" })).toBe(true);
    const lead = readScorecardLead({ event_id: "abcdefgh1", first_name: " Ann ", email: "A@B.co" });
    expect(lead).toMatchObject({ firstName: "Ann", email: "a@b.co", marketingConsent: false });
  });
  it("group stages need a CEO priority; other stages drop it", () => {
    expect("problem" in readScorecardCompletion({ lead_token: TOKEN, stage: "hire", answers: [0, 0, 0, 0, 0, 0, 0, 0] })).toBe(true);
    expect(complete({ stage: "solo", ceo_priority: "ceo" }).ceoPriority).toBeNull();
  });
  it("support must belong to the path; products follow the JSON eligibility", () => {
    expect("problem" in readScorecardCompletion({ lead_token: TOKEN, stage: "solo", answers: [0, 0, 0, 0, 0, 0, 0, 0], support: "starter" })).toBe(true);
    expect("problem" in readScorecardCompletion({ lead_token: TOKEN, stage: "launch", answers: [0, 0, 0, 0, 0, 0, 0, 0], support: "tracker" })).toBe(true);
    expect(productFor({ support: "flow", path: "practice_freedom" })).toBeNull();
    expect(productFor({ support: "starter", path: "launch_readiness" })?.title).toBe("Private Practice Starter Suite");
  });
  it("stores scores, path, journey, programs and the product, built from the answers", () => {
    const data = completionData(complete({ stage: "team", ceo_priority: "team" }), new Date("2026-12-15T10:00:00Z"));
    expect(data).toMatchObject({
      status: "completed",
      assessment_path: "practice_freedom",
      suggested_journey: "boardroom_application",
      recommended_programs: "boardroom, lounge",
      total: 24,
      priority: "Income stability",
      product: "Boss Clinician Business Tracker",
      q1: 4,
    });
  });
  it("merge fields carry no placeholders when there is no product", () => {
    const m = scorecardMergeFields(complete({ support: "none" }));
    expect(m.scorecard_product_title).toBe("");
    expect(m.scorecard_priority_name).toBe("income stability");
  });
});

describe("results email (PFS-00A / PFS-00B)", () => {
  it("00B: score, four categories, workbook, results link, no promotion", () => {
    const c = complete();
    const email = scorecardResultsEmail({ firstName: "Ann", result: c.result, chosenPriority: null, resultsUrl: `${SITE}/practice-freedom-audit/results/${TOKEN}`, siteUrl: SITE })!;
    expect(email.templateId).toBe("PFS-00B");
    expect(email.subject).toBe("Ann, your Practice Freedom Score is 24/32");
    expect(email.text).toContain("Clinical capacity: 8/8");
    expect(email.text).toContain("Your priority: Your income may be too tied to your appointment book.");
    expect(email.text).toContain("You can print or save your plan as a PDF from your results page.");
    expect(email.html).toContain("1uDxDAeUsVj16F51Di6dd3hYV7GmLA7MZ");
    expect(email.html).toContain(`/practice-freedom-audit/results/${TOKEN}`);
    expect(email.text).not.toMatch(/\/lounge|\/boardroom|\/club|\{\{/);
  });
  it("00A: launch subject, no workbook, 'there' fallback", () => {
    const c = complete({ stage: "launch", support: "starter" });
    const email = scorecardResultsEmail({ firstName: "", result: c.result, chosenPriority: null, resultsUrl: `${SITE}/r`, siteUrl: SITE })!;
    expect(email.templateId).toBe("PFS-00A");
    expect(email.subject).toContain("there, your Practice Launch Readiness Score is");
    expect(email.html).not.toContain("1uDxDAeUsVj16F51Di6dd3hYV7GmLA7MZ");
  });
  it("is held for an incomplete result", () => {
    const bad = { path: "practice_freedom" as const, scores: [2, 2, 2, 9], total: 15, strong: false, ties: [0], uncertain: false };
    expect(scorecardResultsEmail({ firstName: "A", result: bad, chosenPriority: null, resultsUrl: "x", siteUrl: SITE })).toBeNull();
  });
});

describe("drift with the page", () => {
  const page = resolve(__dirname, "../../../frontend/src/content/practiceFreedomScorecard.ts");
  const self = resolve(__dirname, "practiceFreedomScorecard.ts");
  it.runIf(existsSync(page))("frontend/src/content/practiceFreedomScorecard.ts carries the same questions, copy and scoring", () => {
    const front = readFileSync(page, "utf8");
    const shared = front.slice(front.indexOf("// SHARED-START") + "// SHARED-START".length, front.indexOf("// SHARED-END")).trim();
    const back = readFileSync(self, "utf8");
    const backBlock = back.slice(back.indexOf("export type ScorecardStage"), back.indexOf("/* --------------------------------------------------------------- submission */")).trim();
    expect(shared.replace(/\r\n/g, "\n")).toBe(backBlock.replace(/\r\n/g, "\n"));
  });
});

describe("Day 11 resource email (PFS-R01) eligibility", () => {
  const ok = { hasProduct: true, consented: true, subscribed: true, sequenceActive: true, alreadyEnrolled: false, applied: false, ownsProduct: false };
  it("enrolls a consented, subscribed completer with a product while the sequence is active", () => {
    expect(scorecardResourceDecision(ok)).toBe("enrolled");
  });
  it("says why not, in order", () => {
    expect(scorecardResourceDecision({ ...ok, hasProduct: false, consented: false })).toBe("no_product");
    expect(scorecardResourceDecision({ ...ok, consented: false })).toBe("no_consent");
    expect(scorecardResourceDecision({ ...ok, subscribed: false })).toBe("no_consent");
    expect(scorecardResourceDecision({ ...ok, sequenceActive: false, applied: true })).toBe("sequence_off");
    expect(scorecardResourceDecision({ ...ok, alreadyEnrolled: true, ownsProduct: true })).toBe("already_enrolled");
    expect(scorecardResourceDecision({ ...ok, applied: true, ownsProduct: true })).toBe("applied");
    expect(scorecardResourceDecision({ ...ok, ownsProduct: true })).toBe("owns_product");
  });
  it("has ownership slugs for every product and keeps only the reminder held", () => {
    for (const key of Object.keys(PRODUCT_LOOKUP)) expect(PRODUCT_OWNERSHIP_SLUGS[key]?.length).toBeGreaterThan(0);
    expect(SCORECARD_HELD_SEQUENCE_SLUGS).toEqual(["practice-freedom-scorecard-reminder"]);
  });
});
