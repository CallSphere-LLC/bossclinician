import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import {
  FREEDOM_AUDIT_CATEGORIES,
  FREEDOM_AUDIT_COPY,
  FREEDOM_AUDIT_QUESTIONS,
  FREEDOM_DAY2_VARIANTS,
  day2VariantKey,
  freedomAuditEmail,
  freedomAuditMergeFields,
  freedomAuditResultText,
  freedomGreeting,
  isCompleteFreedomAuditResult,
  readFreedomAuditSubmission,
  scoreFreedomAudit,
  type FreedomAuditResult,
} from "./practiceFreedomAudit";

const SITE = "https://www.bossclinician.com";

function score(answers: unknown[]): FreedomAuditResult {
  const result = scoreFreedomAudit(answers);
  if (!result) throw new Error("expected a result");
  return result;
}

function submit(overrides: Record<string, unknown> = {}) {
  return readFreedomAuditSubmission({
    event_id: "4f1c2b9e-1111-4a2b-9c3d-123456789abc",
    first_name: "Yvette",
    email: "Reader@Example.com",
    stage: "solo",
    answers: [4, 4, 1, 1, 3, 3, 4, 4],
    ...overrides,
  });
}

describe("scoreFreedomAudit (acceptance tests from the guide)", () => {
  it("all 1s: each 2/8, total 8/32, four-way tie", () => {
    const r = score([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(r.scores).toEqual([2, 2, 2, 2]);
    expect(r.total).toBe(8);
    expect(r.minima).toEqual([0, 1, 2, 3]);
    expect(r.aligned).toBe(false);
  });

  it("all 4s: each 8/8, total 32/32, aligned message and no minimum blocks", () => {
    const r = score([4, 4, 4, 4, 4, 4, 4, 4]);
    expect(r.scores).toEqual([8, 8, 8, 8]);
    expect(r.total).toBe(32);
    expect(r.aligned).toBe(true);
    const text = freedomAuditResultText(r);
    expect(text.intro).toBe(FREEDOM_AUDIT_COPY.aligned);
    expect(text.blocks).toEqual([]);
  });

  it("[4,4,1,1,3,3,4,4]: Income 2/8 is the sole minimum", () => {
    const r = score([4, 4, 1, 1, 3, 3, 4, 4]);
    expect(r.scores).toEqual([8, 2, 6, 8]);
    expect(r.total).toBe(24);
    expect(r.minima).toEqual([1]);
    const text = freedomAuditResultText(r);
    expect(text.intro).toBe("Your answers suggest that Income may deserve a closer look.");
    expect(text.blocks.map((b) => b.title)).toEqual(["Income"]);
  });

  it("two-way tie: both minima shown, with the choose-one line", () => {
    const r = score([1, 2, 4, 4, 2, 1, 4, 3]);
    expect(r.scores).toEqual([3, 8, 3, 7]);
    expect(r.minima).toEqual([0, 2]);
    const text = freedomAuditResultText(r);
    expect(text.intro).toBe(
      "Your answers suggest that Capacity and Dependence may deserve a closer look. If more than one area is listed, choose the one that feels most relevant right now.",
    );
    expect(text.blocks.map((b) => b.title)).toEqual(["Capacity", "Dependence"]);
  });

  it("a missing or invalid answer prevents scoring (never silently scored)", () => {
    expect(scoreFreedomAudit([1, 1, 1, 1, 1, 1, 1])).toBeNull();
    expect(scoreFreedomAudit([1, 1, null, 1, 1, 1, 1, 1])).toBeNull();
    expect(scoreFreedomAudit([1, 1, 1, 1, 1, 1, 1, 5])).toBeNull();
    expect(scoreFreedomAudit([1, 1, 1, 1, 0, 1, 1, 1])).toBeNull();
  });

  it("I don't know on Q3/Q8 scores 2 and adds the uncertainty note; elsewhere it is refused", () => {
    const r = score([3, 3, "unknown", 3, 3, 3, 3, "unknown"]);
    expect(r.scores).toEqual([6, 5, 6, 5]);
    expect(r.uncertain).toBe(true);
    expect(freedomAuditResultText(r).uncertainty).toBe(FREEDOM_AUDIT_COPY.uncertainty);
    expect(freedomAuditResultText(score([3, 3, 3, 3, 3, 3, 3, 3])).uncertainty).toBe("");
    expect(scoreFreedomAudit(["unknown", 3, 3, 3, 3, 3, 3, 3])).toBeNull();
  });

  it("all 7 or 8 counts as aligned even with a lower category among them", () => {
    const r = score([4, 3, 4, 4, 4, 4, 3, 4]);
    expect(r.scores).toEqual([7, 8, 8, 7]);
    expect(r.aligned).toBe(true);
    expect(day2VariantKey(r, "capacity")).toBe("neutral");
  });
});

describe("Email 2 variant", () => {
  it("uses the sole minimum", () => {
    expect(day2VariantKey(score([4, 4, 1, 1, 3, 3, 4, 4]), null)).toBe("income");
  });
  it("uses the chosen priority only if it is a tied minimum, otherwise neutral", () => {
    const r = score([1, 2, 4, 4, 2, 1, 4, 3]);
    expect(day2VariantKey(r, "dependence")).toBe("dependence");
    expect(day2VariantKey(r, "income")).toBe("neutral");
    expect(day2VariantKey(r, null)).toBe("neutral");
  });
  it("greets by name or with Hey!", () => {
    expect(freedomGreeting("Jane")).toBe("Hey Jane,");
    expect(freedomGreeting("  ")).toBe("Hey!");
    const fields = freedomAuditMergeFields({ firstName: "", result: score([4, 4, 1, 1, 3, 3, 4, 4]), chosenPriority: null });
    expect(fields.freedom_audit_greeting).toBe("Hey!");
    expect(fields.freedom_audit_day2_subject).toBe(FREEDOM_DAY2_VARIANTS.income.subject);
  });
});

describe("readFreedomAuditSubmission", () => {
  it("rebuilds the reply from the answers and ignores client scores", () => {
    const read = submit({ total: 99, capacity: 1 });
    if ("problem" in read) throw new Error(read.problem);
    expect(read.email).toBe("reader@example.com");
    expect(read.data.total).toBe(24);
    expect(read.data.income).toBe(2);
    expect(read.data.tied_priorities).toBe("Income");
    expect(read.marketingConsent).toBe(false);
    expect(read.data.consent_at).toBe("");
  });
  it("first name is optional, but must look like a name", () => {
    expect("problem" in submit({ first_name: "" })).toBe(false);
    expect("problem" in submit({ first_name: "evil.com" })).toBe(true);
  });
  it("refuses a missing answer, the launch stage, and a bad event id", () => {
    expect("problem" in submit({ answers: [4, 4, 1, 1, 3, 3, 4] })).toBe(true);
    expect("problem" in submit({ stage: "launch" })).toBe(true);
    expect("problem" in submit({ event_id: "x" })).toBe(true);
  });
  it("stamps consent time only with the box ticked", () => {
    const read = submit({ marketing_consent: true });
    if ("problem" in read) throw new Error(read.problem);
    expect(read.data.consent_at).not.toBe("");
  });
});

describe("Email 1", () => {
  it("renders every score, the blocks and no field names or buttons", () => {
    const email = freedomAuditEmail({ firstName: "", result: score([1, 1, 1, 1, 1, 1, 1, "unknown"]), siteUrl: SITE });
    expect(email).not.toBeNull();
    const text = email!.text;
    expect(text.startsWith("Hey!")).toBe(true);
    for (const c of FREEDOM_AUDIT_CATEGORIES.slice(0, 3)) expect(text).toContain(`${c.title}: 2/8`);
    expect(text).toContain("Future Fit: 3/8");
    expect(text).toContain("Total: 9/32");
    expect(text).toContain("Your answers suggest that Capacity, Income and Dependence may deserve a closer look.");
    expect(text).toContain(FREEDOM_AUDIT_COPY.uncertainty);
    expect(text).not.toMatch(/\{\{|\}\}|_score|priority_names/);
    expect(email!.html).not.toMatch(/freedom-masterclass|"button"/);
    expect(email!.subject).toBe("Your Practice Freedom Audit results are in");
  });
  it("is held for an incomplete result", () => {
    expect(isCompleteFreedomAuditResult({ scores: [2, 2, 2], total: 6, minima: [0], aligned: false, uncertain: false })).toBe(false);
    expect(freedomAuditEmail({ firstName: "A", result: { scores: [2, 2, 2, 9], total: 15, minima: [0], aligned: false, uncertain: false }, siteUrl: SITE })).toBeNull();
  });
});

describe("drift with the page", () => {
  const page = resolve(__dirname, "../../../frontend/src/content/practiceFreedomAudit.ts");
  it.runIf(existsSync(page))("uses the same questions and result words as frontend/src/content/practiceFreedomAudit.ts", () => {
    const source = readFileSync(page, "utf8");
    for (const q of FREEDOM_AUDIT_QUESTIONS) {
      expect(source).toContain(q.text);
      for (const a of q.answers) expect(source).toContain(`"${a}"`);
    }
    for (const c of FREEDOM_AUDIT_CATEGORIES) expect(source).toContain(c.block);
    for (const line of [FREEDOM_AUDIT_COPY.aligned, FREEDOM_AUDIT_COPY.uncertainty, FREEDOM_AUDIT_COPY.closing, FREEDOM_AUDIT_COPY.disclaimer, FREEDOM_AUDIT_COPY.introTie]) {
      expect(source).toContain(line);
    }
  });
});
