import type { PoolClient } from "pg";
import { pool } from "../db/pool";
import { badRequest, conflict, notFound } from "../utils/httpError";

/**
 * "Make this the live campaign": an approved imported sequence takes over from
 * the sequence it replaces, in one transaction.
 *
 * - every entry point that adds people to the old sequence (automation
 *   "subscribe to sequence" actions, form and funnel hooks, quiz follow-up
 *   state) now adds them to the new one;
 * - every subscription row moves across with its id, position and next send
 *   time unchanged. The two sequences must carry the same emails at the same
 *   positions, so "the next unsent email" is the same position. Nobody is
 *   re-sent anything and nobody skips anything. Finished and exited rows move
 *   too, so a repeat registration cannot restart someone at email 1;
 * - the new sequence adopts the old one's verified sending setup (exit and
 *   skip rules, timing, sender, per-email on/off), so only the record changes;
 * - the old sequence is paused and gives up its slug, which code and earlier
 *   migrations use to find the live Club campaign.
 *
 * The planner is pure. Anything ambiguous refuses the whole takeover, and a
 * second run after a successful one reports "already done" and changes nothing.
 */

/* ------------------------------------------------------------------ types */

export interface TakeoverSequence {
  id: number;
  name: string;
  slug: string;
  status: string;
  import_key: string | null;
  import_approved_at: Date | string | null;
  replaced_sequence_id: number | null;
  settings: Record<string, unknown>;
}

export interface TakeoverEmail {
  position: number;
  subject: string;
  preview_text: string;
  body_md: string;
  delay_minutes: number;
  enabled: boolean;
  skip_rules: Record<string, unknown>;
  from_name: string | null;
  from_email: string | null;
  topic: string | null;
}

export interface TakeoverSubscription {
  id: number;
  contact_id: number;
  status: string;
  position: number;
  next_send_at: Date | string | null;
}

export interface TakeoverSnapshot {
  from: TakeoverSequence;
  to: TakeoverSequence;
  fromEmails: TakeoverEmail[];
  toEmails: TakeoverEmail[];
  fromSubscriptions: TakeoverSubscription[];
  toSubscriptionContactIds: number[];
  entryPoints: { automationActionIds: number[]; formIds: number[]; funnelIds: number[]; quizStateCount: number };
  /**
   * Triggers or rules that name the old sequence and cannot be rewritten
   * safely: automation ids are positive, segment ids are negative.
   */
  conditionReferences: number[];
  /** Sequences still active whose slug is listed in RETIRED_SLUGS_THAT_MUST_STAY_OFF. */
  activeRetired: string[];
  slugTaken: boolean;
  /**
   * Other rows tied to the old sequence by foreign key (retreat alumni
   * enrolments, assessment results). Their meaning on a new sequence is not
   * obvious, so any at all refuses. Label -> count.
   */
  otherReferences: Record<string, number>;
}

export type TakeoverPlan =
  | { state: "done"; summary: string }
  | { state: "refused"; reasons: string[] }
  | {
      state: "ready";
      settingChanges: Array<{ setting: string; from: unknown; to: unknown }>;
      emailChanges: Array<{ position: number; setting: string; from: unknown; to: unknown }>;
      subscriptions: Array<{ id: number; contactId: number; status: string; position: number; nextSendAt: string | null; nextEmail: string }>;
      entryPoints: TakeoverSnapshot["entryPoints"];
      oldSlug: string;
      retiredSlug: string;
      summary: string;
    };

/** Sequence-level sending settings the new sequence adopts from the old one. */
export const ADOPTED_SETTINGS = [
  "topic", "skip_weekends", "send_window_start_minute", "send_window_end_minute",
  "use_contact_timezone", "timezone", "exit_on_purchase", "exit_tag_id",
  "completion_tag_id", "allow_reentry", "send_at_minute", "anchor_kind",
  "completion_anchored", "sales_family", "sales_start_position",
] as const;

/** C1–C3 were retired (migration 264); a takeover must never run beside them. */
export const RETIRED_SLUGS_THAT_MUST_STAY_OFF = ["club-bonus-reminders"];

/* ---------------------------------------------------------------- helpers */

const iso = (value: Date | string | null): string | null =>
  value === null ? null : new Date(value).toISOString();

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * True when every rule in `inner` is also in `outer`: adopting `outer` can only
 * add exclusions, never drop one the approved draft asked for.
 */
export function skipRulesCovered(inner: Record<string, unknown>, outer: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(inner ?? {})) {
    const other = (outer ?? {})[key];
    if (Array.isArray(value)) {
      if (!Array.isArray(other)) return value.length === 0;
      if (!value.every((item) => other.some((o) => same(o, item)))) return false;
    } else if (!same(value, other)) {
      return false;
    }
  }
  return true;
}

export function retiredSlugFor(from: { id: number; slug: string }): string {
  return `${from.slug}-replaced-${from.id}`.slice(0, 200);
}

/* ---------------------------------------------------------------- planner */

export function planTakeover(s: TakeoverSnapshot): TakeoverPlan {
  const { from, to } = s;

  if (to.replaced_sequence_id === from.id) {
    const leftovers: string[] = [];
    if (from.status === "active") leftovers.push(`"${from.name}" is sending again`);
    if (s.fromSubscriptions.some((sub) => sub.status === "active" || sub.status === "paused")) {
      leftovers.push(`people are on "${from.name}" again`);
    }
    const e = s.entryPoints;
    if (e.automationActionIds.length + e.formIds.length + e.funnelIds.length + e.quizStateCount > 0) {
      leftovers.push(`something adds people to "${from.name}" again`);
    }
    if (to.status !== "active") leftovers.push(`"${to.name}" is not sending`);
    if (leftovers.length === 0) {
      return { state: "done", summary: `"${to.name}" already replaced "${from.name}". Nothing to do.` };
    }
    return { state: "refused", reasons: [`This takeover already ran, but since then ${leftovers.join("; ")}. Please check these by hand.`] };
  }

  const reasons: string[] = [];
  if (from.id === to.id) reasons.push("A sequence cannot replace itself.");
  if (to.import_key && !to.import_approved_at) reasons.push(`Approve "${to.name}" first.`);
  if (to.replaced_sequence_id !== null) reasons.push(`"${to.name}" already replaced a different sequence.`);
  if (to.status === "active") reasons.push(`"${to.name}" is already sending on its own.`);
  if (from.status !== "active" && from.status !== "paused") {
    reasons.push(`"${from.name}" is ${from.status}, so there is nothing live to replace.`);
  }
  if (s.toSubscriptionContactIds.length > 0) {
    reasons.push(`"${to.name}" already has ${s.toSubscriptionContactIds.length} people on it.`);
  }
  if (s.conditionReferences.length > 0) {
    const names = s.conditionReferences.map((id) => (id > 0 ? `automation ${id}` : `segment ${-id}`));
    reasons.push(`${names.join(", ")} ${names.length > 1 ? "use" : "uses"} "${from.name}" in a trigger or rule. Change ${names.length > 1 ? "those" : "it"} by hand first.`);
  }
  if (s.activeRetired.length > 0) {
    reasons.push(`Retired reminders are switched on (${s.activeRetired.join(", ")}). Pause them first.`);
  }
  for (const [label, count] of Object.entries(s.otherReferences ?? {})) {
    if (count > 0) reasons.push(`${count} ${label} still point at "${from.name}". Move them by hand first.`);
  }
  if (s.slugTaken) reasons.push(`The name ${retiredSlugFor(from)} is already in use.`);

  const fromBy = new Map(s.fromEmails.map((e) => [e.position, e]));
  const toBy = new Map(s.toEmails.map((e) => [e.position, e]));
  const positions = [...new Set([...fromBy.keys(), ...toBy.keys()])].sort((a, b) => a - b);
  const emailChanges: Extract<TakeoverPlan, { state: "ready" }>["emailChanges"] = [];
  for (const position of positions) {
    const a = fromBy.get(position);
    const b = toBy.get(position);
    if (!a || !b) {
      reasons.push(`Email ${position} is in only one of the two sequences.`);
      continue;
    }
    const differs = (["subject", "preview_text", "body_md", "delay_minutes"] as const).filter((k) => !same(a[k], b[k]));
    if (differs.length) {
      reasons.push(`Email ${position} is different (${differs.join(", ").replace("body_md", "body").replace("_", " ")}), so people part-way through cannot be matched to it safely.`);
      continue;
    }
    if (!skipRulesCovered(b.skip_rules, a.skip_rules)) {
      reasons.push(`Email ${position}: the new campaign has a skip rule the live one lacks. Copy it to the live one or remove it first.`);
      continue;
    }
    for (const k of ["enabled", "skip_rules", "from_name", "from_email", "topic"] as const) {
      if (!same(a[k], b[k])) emailChanges.push({ position, setting: k, from: b[k], to: a[k] });
    }
  }

  const maxPosition = positions.length ? positions[positions.length - 1] : 0;
  const nextEmail = (position: number) => {
    const next = s.fromEmails.filter((e) => e.position >= position && e.enabled).sort((x, y) => x.position - y.position)[0];
    return next ? `Email ${next.position}: ${next.subject}` : "nothing left";
  };
  for (const sub of s.fromSubscriptions) {
    if ((sub.status === "active" || sub.status === "paused") && sub.position > maxPosition + 1) {
      reasons.push(`Subscription ${sub.id} is at email ${sub.position}, past the end of the campaign.`);
    }
  }
  const moving = new Set(s.fromSubscriptions.map((sub) => sub.contact_id));
  const collisions = s.toSubscriptionContactIds.filter((id) => moving.has(id));
  if (collisions.length) reasons.push(`Contacts ${collisions.join(", ")} are on both sequences.`);

  if (reasons.length) return { state: "refused", reasons };

  const settingChanges = ADOPTED_SETTINGS
    .filter((k) => !same(from.settings[k], to.settings[k]))
    .map((k) => ({ setting: k, from: to.settings[k] ?? null, to: from.settings[k] ?? null }));

  const live = s.fromSubscriptions.filter((sub) => sub.status === "active" || sub.status === "paused");
  const e = s.entryPoints;
  const entryCount = e.automationActionIds.length + e.formIds.length + e.funnelIds.length;
  return {
    state: "ready",
    settingChanges,
    emailChanges,
    subscriptions: s.fromSubscriptions.map((sub) => ({
      id: sub.id,
      contactId: sub.contact_id,
      status: sub.status,
      position: sub.position,
      nextSendAt: iso(sub.next_send_at),
      nextEmail: sub.status === "active" || sub.status === "paused" ? nextEmail(sub.position) : "finished or left",
    })),
    entryPoints: s.entryPoints,
    oldSlug: from.slug,
    retiredSlug: retiredSlugFor(from),
    summary:
      `"${to.name}" starts sending and "${from.name}" is paused. ` +
      `${entryCount} sign-up route${entryCount === 1 ? "" : "s"} will add people to the new campaign. ` +
      `${live.length} ${live.length === 1 ? "person" : "people"} part-way through carr${live.length === 1 ? "ies" : "y"} on at the same email, at the same time, ` +
      `with nothing re-sent. ${s.fromSubscriptions.length - live.length} past ${s.fromSubscriptions.length - live.length === 1 ? "record moves" : "records move"} too, so nobody restarts.`,
  };
}

/* ------------------------------------------------------------- database */

type Db = Pick<PoolClient, "query">;

async function loadSequence(db: Db, id: number, lock: boolean): Promise<TakeoverSequence> {
  const row = (await db.query(
    `SELECT * FROM email_sequences WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`,
    [id],
  )).rows[0];
  if (!row) throw notFound(`Sequence ${id} not found`);
  const settings: Record<string, unknown> = {};
  for (const k of ADOPTED_SETTINGS) settings[k] = row[k] ?? null;
  return {
    id: row.id, name: row.name, slug: row.slug, status: row.status,
    import_key: row.import_key ?? null, import_approved_at: row.import_approved_at ?? null,
    replaced_sequence_id: row.replaced_sequence_id ?? null, settings,
  };
}

async function loadEmails(db: Db, sequenceId: number): Promise<TakeoverEmail[]> {
  return (await db.query<TakeoverEmail>(
    `SELECT position, subject, COALESCE(preview_text, '') AS preview_text, body_md, delay_minutes, enabled,
            COALESCE(skip_rules, '{}'::jsonb) AS skip_rules, from_name, from_email, topic
       FROM sequence_emails WHERE sequence_id = $1 ORDER BY position`,
    [sequenceId],
  )).rows;
}

export async function loadTakeoverSnapshot(db: Db, fromId: number, toId: number, lock = false): Promise<TakeoverSnapshot> {
  // Lock in id order so two concurrent takeovers cannot deadlock.
  const [first, second] = fromId < toId ? [fromId, toId] : [toId, fromId];
  const a = await loadSequence(db, first, lock);
  const b = await loadSequence(db, second, lock);
  const from = a.id === fromId ? a : b;
  const to = a.id === toId ? a : b;

  const fromSubscriptions = (await db.query<TakeoverSubscription>(
    `SELECT id::int AS id, contact_id, status, position, next_send_at
       FROM sequence_subscriptions WHERE sequence_id = $1 ORDER BY id ${lock ? "FOR UPDATE" : ""}`,
    [fromId],
  )).rows;
  const toSubscriptionContactIds = (await db.query<{ contact_id: number }>(
    "SELECT contact_id FROM sequence_subscriptions WHERE sequence_id = $1", [toId],
  )).rows.map((r) => r.contact_id);

  const ids = async (sql: string) => (await db.query<{ id: number }>(sql, [fromId])).rows.map((r) => r.id);
  const automationActionIds = await ids(
    `SELECT id FROM automation_actions WHERE config ? 'sequenceId' AND config->>'sequenceId' = $1::text ORDER BY id`,
  );
  const formIds = await ids("SELECT id FROM forms WHERE subscribe_sequence_id = $1 ORDER BY id");
  const funnelIds = await ids("SELECT id FROM funnels WHERE sequence_id = $1 ORDER BY id");
  const quizStateCount = Number((await db.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM quiz_followup_state WHERE active_sequence_id = $1", [fromId],
  )).rows[0]?.n ?? 0);
  // A rule such as "is in sequence 497" lives in a trigger or condition, not an
  // action. Rewriting it could change who an automation fires for, so refuse.
  // Triggers ("when someone joins / finishes sequence N") and "in_sequence"
  // rules on automations, their actions and saved segments.
  const ruleNames = `jsonb_path_exists(doc, 'lax $.** ? (@.field == "in_sequence" && (@.value == $id || @.value == $ids))',
                       jsonb_build_object('id', $1::int, 'ids', $1::text))`;
  const conditionReferences = await ids(
    `SELECT DISTINCT a.id FROM automations a
       LEFT JOIN automation_actions x ON x.automation_id = a.id,
       LATERAL (SELECT jsonb_build_array(a.conditions, COALESCE(x.conditions, '{}'::jsonb)) AS doc) d
      WHERE (a.trigger_type LIKE 'sequence%' AND a.trigger_config->>'sequenceId' = $1::text) OR ${ruleNames}
      ORDER BY a.id`,
  );
  const segmentReferences = await ids(
    `SELECT s.id FROM segments s, LATERAL (SELECT s.definition AS doc) d WHERE ${ruleNames} ORDER BY s.id`,
  );
  conditionReferences.push(...segmentReferences.map((id) => -id));
  const activeRetired = (await db.query<{ slug: string }>(
    "SELECT slug FROM email_sequences WHERE slug = ANY($1::text[]) AND status = 'active'",
    [RETIRED_SLUGS_THAT_MUST_STAY_OFF],
  )).rows.map((r) => r.slug);
  const slugTaken = Boolean((await db.query(
    "SELECT 1 FROM email_sequences WHERE slug = $1 AND id <> $2", [retiredSlugFor(from), fromId],
  )).rowCount);

  const count = async (sql: string) => Number((await db.query<{ n: string }>(sql, [fromId])).rows[0]?.n ?? 0);
  const otherReferences = {
    "retreat alumni enrolments": await count("SELECT count(*)::text AS n FROM retreat_alumni_enrolments WHERE sequence_id = $1"),
    "assessment results": await count("SELECT count(*)::text AS n FROM assessment_results WHERE subscribe_sequence_id = $1"),
  };

  return {
    from, to, otherReferences,
    fromEmails: await loadEmails(db, fromId),
    toEmails: await loadEmails(db, toId),
    fromSubscriptions, toSubscriptionContactIds,
    entryPoints: { automationActionIds, formIds, funnelIds, quizStateCount },
    conditionReferences, activeRetired, slugTaken,
  };
}

export async function previewTakeover(fromId: number, toId: number): Promise<TakeoverPlan> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    return planTakeover(await loadTakeoverSnapshot(client, fromId, toId));
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
  }
}

/** Runs the takeover. Refuses (409) unless the plan, re-made under lock, is ready or already done. */
export async function applyTakeover(fromId: number, toId: number): Promise<TakeoverPlan> {
  if (!Number.isInteger(fromId) || !Number.isInteger(toId) || fromId <= 0 || toId <= 0) {
    throw badRequest("Choose the sequence this campaign replaces.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(288, $1)", [toId]);
    const snapshot = await loadTakeoverSnapshot(client, fromId, toId, true);
    const plan = planTakeover(snapshot);
    if (plan.state === "refused") throw conflict(plan.reasons.join(" "), { reasons: plan.reasons });
    if (plan.state === "done") {
      await client.query("ROLLBACK");
      return plan;
    }
    const { from } = snapshot;

    // 1. The old sequence steps aside: paused, and its slug freed.
    await client.query(
      `UPDATE email_sequences SET slug = $2, status = CASE WHEN status = 'active' THEN 'paused' ELSE status END,
              updated_at = now() WHERE id = $1`,
      [fromId, plan.retiredSlug],
    );
    // 2. The new one adopts the live sending setup and slug, and starts.
    const sets = ADOPTED_SETTINGS.map((k, i) => `${k} = $${i + 4}`).join(", ");
    await client.query(
      `UPDATE email_sequences SET slug = $2, replaced_sequence_id = $3, ${sets}, status = 'active', updated_at = now()
        WHERE id = $1`,
      [toId, plan.oldSlug, fromId, ...ADOPTED_SETTINGS.map((k) => from.settings[k] ?? null)],
    );
    await client.query(
      `UPDATE sequence_emails t SET enabled = f.enabled, skip_rules = f.skip_rules, from_name = f.from_name,
              from_email = f.from_email, topic = f.topic, updated_at = now()
         FROM sequence_emails f
        WHERE f.sequence_id = $1 AND t.sequence_id = $2 AND t.position = f.position`,
      [fromId, toId],
    );
    for (const table of ["sequence_exclude_offers", "sequence_exclude_forms"]) {
      const column = table === "sequence_exclude_offers" ? "offer_id" : "form_id";
      await client.query(
        `INSERT INTO ${table} (sequence_id, ${column}) SELECT $2, ${column} FROM ${table} WHERE sequence_id = $1
         ON CONFLICT DO NOTHING`,
        [fromId, toId],
      );
    }
    // 3. Everyone moves across with id, position and next send time intact.
    await client.query(
      "UPDATE sequence_subscriptions SET sequence_id = $2, updated_at = now() WHERE sequence_id = $1",
      [fromId, toId],
    );
    // 4. Sign-up routes point at the new campaign.
    await client.query(
      `UPDATE automation_actions SET config = jsonb_set(config, '{sequenceId}', to_jsonb($2::int)), updated_at = now()
        WHERE id = ANY($1::int[])`,
      [snapshot.entryPoints.automationActionIds, toId],
    );
    await client.query("UPDATE forms SET subscribe_sequence_id = $2 WHERE subscribe_sequence_id = $1", [fromId, toId]);
    await client.query("UPDATE funnels SET sequence_id = $2 WHERE sequence_id = $1", [fromId, toId]);
    await client.query("UPDATE quiz_followup_state SET active_sequence_id = $2 WHERE active_sequence_id = $1", [fromId, toId]);

    await client.query("COMMIT");
    return plan;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Live sequences this one could replace: same number of emails, same subjects
 * in the same order. Shown first in the picker; the planner still decides.
 */
export async function takeoverCandidates(toId: number) {
  return (await pool.query<{ id: number; name: string; status: string; active: number }>(
    `SELECT q.id, q.name, q.status,
            (SELECT count(*)::int FROM sequence_subscriptions s WHERE s.sequence_id = q.id AND s.status = 'active') AS active
       FROM email_sequences q
      WHERE q.id <> $1 AND q.status IN ('active', 'paused')
        AND (SELECT array_agg(subject ORDER BY position) FROM sequence_emails WHERE sequence_id = q.id)
          = (SELECT array_agg(subject ORDER BY position) FROM sequence_emails WHERE sequence_id = $1)
      ORDER BY q.status = 'active' DESC, q.id`,
    [toId],
  )).rows;
}

/**
 * Why a sequence may not move to `status`, or null when it may. Shared by the
 * Start / Pause / Resume control and the API behind it.
 */
export function statusChangeRefusal(
  sequence: { import_key: string | null; import_approved_at: Date | string | null; slug: string },
  status: string,
): string | null {
  if (status === "draft") return null;
  if (sequence.import_key && !sequence.import_approved_at) {
    return "This imported campaign has not been approved yet. Press \"Approve campaign\" first.";
  }
  if (status === "active" && RETIRED_SLUGS_THAT_MUST_STAY_OFF.includes(sequence.slug)) {
    return "These reminders were retired with the Club launch and cannot be switched back on here.";
  }
  return null;
}
