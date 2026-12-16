import { describe, expect, it, vi } from "vitest";

const connect = vi.fn();
vi.mock("../db/pool", () => ({ pool: { query: vi.fn(), connect: () => connect() } }));

import {
  ADOPTED_SETTINGS,
  applyTakeover,
  planTakeover,
  retiredSlugFor,
  skipRulesCovered,
  statusChangeRefusal,
  type TakeoverEmail,
  type TakeoverSnapshot,
} from "./sequenceTakeover";

/** Shaped like production on 15 Dec 2026: 497 live, 508 the approved import. */
function email(position: number, over: Partial<TakeoverEmail> = {}): TakeoverEmail {
  return {
    position, subject: `Subject ${position}`, preview_text: "", body_md: `Body ${position}`,
    delay_minutes: position === 1 ? 0 : 1440, enabled: true,
    skip_rules: position >= 15 ? { ownsOfferIds: [39, 20], ownsCourseIds: [5] } : { ownsOfferIds: [39] },
    from_name: "Yvette at Boss Clinician", from_email: null, topic: null, ...over,
  };
}

const liveSettings = Object.fromEntries(ADOPTED_SETTINGS.map((k) => [k, null])) as Record<string, unknown>;
Object.assign(liveSettings, { exit_on_purchase: false, sales_family: "club", sales_start_position: 0, use_contact_timezone: false });

function snapshot(over: Partial<TakeoverSnapshot> = {}): TakeoverSnapshot {
  const fromEmails = Array.from({ length: 17 }, (_, i) => email(i + 1));
  const toEmails = fromEmails.map((e) => ({
    ...e,
    from_name: e.position <= 5 ? "" : e.from_name,
    enabled: e.position < 15,
    skip_rules: e.position >= 15 ? { ownsOfferIds: [39, 20] } : e.skip_rules,
  }));
  return {
    from: { id: 497, name: "Practice Prep Training → The Club", slug: "practice-prep-to-the-club", status: "active",
      import_key: null, import_approved_at: null, replaced_sequence_id: null, settings: liveSettings },
    to: { id: 508, name: "Boss Clinician Club — Complete", slug: "import-abc", status: "draft",
      import_key: "ee95", import_approved_at: "2026-12-16T00:00:00Z", replaced_sequence_id: null,
      settings: { ...liveSettings, exit_on_purchase: true, sales_start_position: 1, use_contact_timezone: true } },
    fromEmails, toEmails,
    fromSubscriptions: [
      { id: 38, contact_id: 680, status: "active", position: 7, next_send_at: "2026-12-16T17:00:00Z" },
      { id: 33, contact_id: 623, status: "exited", position: 6, next_send_at: null },
      { id: 21, contact_id: 225, status: "exited", position: 2, next_send_at: null },
    ],
    toSubscriptionContactIds: [],
    entryPoints: { automationActionIds: [1449], formIds: [], funnelIds: [], quizStateCount: 0 },
    conditionReferences: [], activeRetired: [], slugTaken: false, otherReferences: {},
    ...over,
  };
}

describe("planTakeover", () => {
  it("moves every subscriber at the same position and next send time, re-sending nothing", () => {
    const plan = planTakeover(snapshot());
    expect(plan.state).toBe("ready");
    if (plan.state !== "ready") return;
    expect(plan.subscriptions).toEqual([
      { id: 38, contactId: 680, status: "active", position: 7, nextSendAt: "2026-12-16T17:00:00.000Z", nextEmail: "Email 7: Subject 7" },
      { id: 33, contactId: 623, status: "exited", position: 6, nextSendAt: null, nextEmail: "finished or left" },
      { id: 21, contactId: 225, status: "exited", position: 2, nextSendAt: null, nextEmail: "finished or left" },
    ]);
    expect(plan.entryPoints.automationActionIds).toEqual([1449]);
    expect(plan.oldSlug).toBe("practice-prep-to-the-club");
    expect(plan.retiredSlug).toBe("practice-prep-to-the-club-replaced-497");
  });

  it("adopts the live sending setup, including the Starter Suite course exclusion on D1-D3", () => {
    const plan = planTakeover(snapshot());
    if (plan.state !== "ready") throw new Error(plan.state);
    expect(plan.settingChanges).toEqual([
      { setting: "use_contact_timezone", from: true, to: false },
      { setting: "exit_on_purchase", from: true, to: false },
      { setting: "sales_start_position", from: 1, to: 0 },
    ]);
    const d1 = plan.emailChanges.filter((c) => c.position === 15);
    expect(d1).toContainEqual({ position: 15, setting: "skip_rules", from: { ownsOfferIds: [39, 20] }, to: { ownsOfferIds: [39, 20], ownsCourseIds: [5] } });
    expect(d1).toContainEqual({ position: 15, setting: "enabled", from: false, to: true });
  });

  it("refuses when an email's content differs, since progress could not be matched", () => {
    const s = snapshot();
    s.toEmails[6] = { ...s.toEmails[6], body_md: "Revised" };
    const plan = planTakeover(s);
    expect(plan.state).toBe("refused");
    if (plan.state === "refused") expect(plan.reasons.join(" ")).toMatch(/Email 7 is different \(body\)/);
  });

  it("refuses when the email lists differ in length", () => {
    const s = snapshot();
    s.toEmails = s.toEmails.slice(0, 16);
    const plan = planTakeover(s);
    expect(plan.state === "refused" && plan.reasons.join(" ")).toMatch(/Email 17 is in only one/);
  });

  it("refuses to drop a skip rule the approved campaign asked for", () => {
    const s = snapshot();
    s.toEmails[2] = { ...s.toEmails[2], skip_rules: { ownsOfferIds: [39], hasTagIds: [9] } };
    expect(planTakeover(s).state).toBe("refused");
  });

  it("refuses an unapproved import, a target with people, a rule naming the old sequence, and live retired reminders", () => {
    const s = snapshot({
      toSubscriptionContactIds: [1],
      conditionReferences: [1444, -3],
      activeRetired: ["club-bonus-reminders"],
    });
    s.to = { ...s.to, import_approved_at: null };
    const plan = planTakeover(s);
    if (plan.state !== "refused") throw new Error(plan.state);
    expect(plan.reasons.join(" ")).toMatch(/Approve/);
    expect(plan.reasons.join(" ")).toMatch(/already has 1 people/);
    expect(plan.reasons.join(" ")).toMatch(/automation 1444, segment 3 use/);
    expect(plan.reasons.join(" ")).toMatch(/Retired reminders/);
  });

  it("refuses while retreat enrolments or assessment results still point at the old sequence", () => {
    const plan = planTakeover(snapshot({ otherReferences: { "retreat alumni enrolments": 2, "assessment results": 0 } }));
    expect(plan.state === "refused" && plan.reasons.join(" ")).toMatch(/2 retreat alumni enrolments still point/);
  });

  it("refuses replacing itself or a sequence that is not live", () => {
    const s = snapshot();
    s.from = { ...s.from, status: "archived" };
    expect(planTakeover(s).state).toBe("refused");
    const self = snapshot();
    self.to = { ...self.from };
    expect(planTakeover(self).state).toBe("refused");
  });

  it("is idempotent: a completed takeover reports done", () => {
    const s = snapshot({
      fromSubscriptions: [],
      entryPoints: { automationActionIds: [], formIds: [], funnelIds: [], quizStateCount: 0 },
    });
    s.from = { ...s.from, status: "paused", slug: retiredSlugFor(s.from) };
    s.to = { ...s.to, status: "active", replaced_sequence_id: 497 };
    expect(planTakeover(s).state).toBe("done");
  });

  it("refuses a half-undone takeover rather than guessing", () => {
    const s = snapshot({ entryPoints: { automationActionIds: [1449], formIds: [], funnelIds: [], quizStateCount: 0 }, fromSubscriptions: [] });
    s.from = { ...s.from, status: "paused" };
    s.to = { ...s.to, status: "active", replaced_sequence_id: 497 };
    const plan = planTakeover(s);
    expect(plan.state === "refused" && plan.reasons[0]).toMatch(/already ran/);
  });
});

describe("skipRulesCovered", () => {
  it("accepts a superset and rejects a missing rule", () => {
    expect(skipRulesCovered({ ownsOfferIds: [39, 20] }, { ownsOfferIds: [20, 39], ownsCourseIds: [5] })).toBe(true);
    expect(skipRulesCovered({ ownsCourseIds: [5] }, { ownsOfferIds: [39] })).toBe(false);
    expect(skipRulesCovered({ clubBonusReminderDay: true }, {})).toBe(false);
    expect(skipRulesCovered({}, { ownsOfferIds: [39] })).toBe(true);
  });
});

describe("statusChangeRefusal", () => {
  const plain = { import_key: null, import_approved_at: null, slug: "x" };
  it("lets an ordinary sequence start, pause and resume", () => {
    expect(statusChangeRefusal(plain, "active")).toBeNull();
    expect(statusChangeRefusal(plain, "paused")).toBeNull();
  });
  it("holds an unapproved import, and frees it once approved", () => {
    expect(statusChangeRefusal({ ...plain, import_key: "k" }, "active")).toMatch(/not been approved/);
    expect(statusChangeRefusal({ ...plain, import_key: "k", import_approved_at: new Date() }, "active")).toBeNull();
  });
  it("never switches the retired C1-C3 reminders back on, but allows keeping them paused", () => {
    expect(statusChangeRefusal({ ...plain, slug: "club-bonus-reminders" }, "active")).toMatch(/retired/);
    expect(statusChangeRefusal({ ...plain, slug: "club-bonus-reminders" }, "paused")).toBeNull();
  });
});

/* ---------------------------------------------- applyTakeover, mocked db */

function fakeDb(opts: { approved: boolean; done?: boolean }) {
  const s = snapshot();
  const seqRow = (seq: typeof s.from) => ({ ...seq.settings, id: seq.id, name: seq.name, slug: seq.slug, status: seq.status,
    import_key: seq.import_key, import_approved_at: seq.import_approved_at, replaced_sequence_id: seq.replaced_sequence_id });
  const to = { ...s.to, import_approved_at: opts.approved ? s.to.import_approved_at : null };
  const from = { ...s.from };
  if (opts.done) {
    Object.assign(to, { status: "active", replaced_sequence_id: 497 });
    Object.assign(from, { status: "paused" });
  }
  const statements: string[] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    statements.push(sql.trim().split(/\s+/).slice(0, 3).join(" "));
    const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length });
    if (/FROM email_sequences WHERE id = \$1/.test(sql)) return rows([seqRow(params[0] === 497 ? from : to)]);
    if (/FROM sequence_subscriptions WHERE sequence_id = \$1 ORDER BY id/.test(sql)) return rows(opts.done ? [] : s.fromSubscriptions);
    if (/FROM sequence_emails WHERE sequence_id = \$1 ORDER BY position/.test(sql)) return rows(params[0] === 497 ? s.fromEmails : s.toEmails);
    if (/FROM automation_actions WHERE config/.test(sql)) return rows(opts.done ? [] : [{ id: 1449 }]);
    if (/count\(\*\)/.test(sql)) return rows([{ n: "0" }]);
    return rows([]);
  });
  connect.mockResolvedValue({ query, release: vi.fn() });
  return statements;
}

describe("applyTakeover", () => {
  it("does everything in one transaction, in order, then commits", async () => {
    const statements = fakeDb({ approved: true });
    const plan = await applyTakeover(497, 508);
    expect(plan.state).toBe("ready");
    const writes = statements.filter((x) => /^(UPDATE|INSERT|COMMIT|ROLLBACK)/.test(x));
    expect(statements[0]).toBe("BEGIN");
    expect(writes).toEqual([
      "UPDATE email_sequences SET", "UPDATE email_sequences SET", "UPDATE sequence_emails t",
      "INSERT INTO sequence_exclude_offers", "INSERT INTO sequence_exclude_forms",
      "UPDATE sequence_subscriptions SET", "UPDATE automation_actions SET", "UPDATE forms SET",
      "UPDATE funnels SET", "UPDATE quiz_followup_state SET", "COMMIT",
    ]);
  });

  it("refuses an unapproved campaign and writes nothing", async () => {
    const statements = fakeDb({ approved: false });
    await expect(applyTakeover(497, 508)).rejects.toMatchObject({ status: 409 });
    expect(statements.filter((x) => /^(UPDATE|INSERT|COMMIT)/.test(x))).toEqual([]);
    expect(statements.at(-1)).toBe("ROLLBACK");
  });

  it("a second run changes nothing", async () => {
    const statements = fakeDb({ approved: true, done: true });
    expect((await applyTakeover(497, 508)).state).toBe("done");
    expect(statements.filter((x) => /^(UPDATE|INSERT|COMMIT)/.test(x))).toEqual([]);
  });
});
