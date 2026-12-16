/**
 * sequence-actions.ts — email sequences and offers, as approval-card actions.
 *
 * Every endpoint here exists in backend/src/routes/admin/sequences.ts and
 * offers.ts, and the server keeps its own guards (statusChangeRefusal, the
 * takeover dry run, offer publish checks). The checks repeated here only make
 * the card honest: the retired Club bonus reminders are refused before she is
 * even asked, because they must never be switched back on.
 *
 * Anything that sends email to real people (start, resume, make live, approve an
 * import that can then send) or to an address (a test) needs a tap on the card.
 */

import type { VoiceApiClient } from "../contract";
import type { AdminAction, AdminActionParams } from "./admin-actions";

/** Mirrors RETIRED_SLUGS_THAT_MUST_STAY_OFF in backend/src/services/sequenceTakeover.ts. */
export const RETIRED_SEQUENCE_SLUGS = ["club-bonus-reminders"];

type Sequence = { id: number; name: string; slug: string; status: string; importKey?: string | null; importApprovedAt?: string | null; activeCount?: number };
type Email = { id: number; position: number; subject: string; previewText?: string | null; bodyMd: string; enabled: boolean };
type Detail = Sequence & { emails: Email[] };

const str = (params: AdminActionParams, key: string): string => {
  const value = params[key];
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
};
const int = (params: AdminActionParams, key: string): number | null => {
  const raw = str(params, key);
  return /^[1-9][0-9]*$/.test(raw) ? Number(raw) : null;
};

async function findSequence(call: VoiceApiClient, params: AdminActionParams, key = "sequence", idKey = "sequenceId"): Promise<Detail> {
  let id = int(params, idKey);
  if (id === null) {
    const said = str(params, key).toLowerCase();
    if (!said) throw new Error("Which sequence? Ask her for its name.");
    const all = await call.get<Sequence[]>("/admin/sequences");
    const exact = all.filter((s) => s.name.toLowerCase() === said || s.slug === said);
    const loose = exact.length ? exact : all.filter((s) => s.name.toLowerCase().includes(said));
    if (loose.length > 1) throw new Error(`More than one sequence matches "${str(params, key)}": ${loose.slice(0, 6).map((s) => `"${s.name}" (#${s.id}, ${s.status})`).join(", ")}. Ask which.`);
    if (!loose[0]) throw new Error(`No sequence is called "${str(params, key)}".`);
    id = loose[0].id;
  }
  return call.get<Detail>(`/admin/sequences/${id}`);
}

function findEmail(seq: Detail, params: AdminActionParams): Email {
  const id = int(params, "emailId");
  const position = int(params, "position");
  const subject = str(params, "subject").toLowerCase();
  const hit = (id !== null && seq.emails.find((e) => e.id === id))
    || (position !== null && seq.emails.find((e) => e.position === position))
    || (subject && (() => {
      const m = seq.emails.filter((e) => e.subject.toLowerCase().includes(subject));
      if (m.length > 1) throw new Error(`More than one email in "${seq.name}" matches: ${m.map((e) => `#${e.position} "${e.subject}"`).join(", ")}.`);
      return m[0];
    })());
  if (!hit) throw new Error(`Which email in "${seq.name}"? It has: ${seq.emails.map((e) => `#${e.position} "${e.subject}"`).join(", ")}.`);
  return hit;
}

/** Why this sequence may not start sending, or null. Same rule as statusChangeRefusal. */
export function startRefusal(seq: Pick<Sequence, "slug" | "importKey" | "importApprovedAt">): string | null {
  if (RETIRED_SEQUENCE_SLUGS.includes(seq.slug)) return "These reminders were retired with the Club launch and cannot be switched back on.";
  if (seq.importKey && !seq.importApprovedAt) return "This imported campaign has not been approved yet. Approve it first (sequence.approve).";
  return null;
}

const seqFields = {
  sequence: { type: "string", description: "The sequence's name." },
  sequenceId: { type: "integer", description: "Its id, when known." },
};
const emailFields = {
  ...seqFields,
  emailId: { type: "integer", description: "The email's id, when known." },
  position: { type: "integer", description: "Its number in the sequence (1 = first)." },
  subject: { type: "string", description: "Part of its subject line, to find it." },
};

export const SEQUENCE_ACTIONS: readonly AdminAction[] = [
  {
    actionId: "sequence.start",
    title: "Start or resume an email sequence (it sends to real people)",
    risk: "destructive",
    properties: seqFields,
    prepare: async (params, call) => {
      const seq = await findSequence(call, params);
      const refusal = startRefusal(seq);
      if (refusal) throw new Error(refusal);
      if (seq.status === "active") throw new Error(`"${seq.name}" is already sending.`);
      return { sequenceId: seq.id, name: seq.name, from: seq.status };
    },
    describe: (p) => ({
      summary: `Switch "${str(p, "name")}" on. People in it start receiving its emails on schedule.`,
      details: [{ label: "Sequence", value: str(p, "name") }, { label: "Change", value: `${str(p, "from")} → active` }],
    }),
    run: async (p, call) => {
      const seq = await call.get<Detail>(`/admin/sequences/${int(p, "sequenceId")}`);
      const refusal = startRefusal(seq);
      if (refusal) throw new Error(refusal);
      await call.patch!(`/admin/sequences/${seq.id}`, { status: "active" });
      return `"${seq.name}" is sending now.`;
    },
  },
  {
    actionId: "sequence.pause",
    title: "Pause an email sequence",
    risk: "normal",
    properties: seqFields,
    prepare: async (params, call) => {
      const seq = await findSequence(call, params);
      if (seq.status !== "active") throw new Error(`"${seq.name}" is not sending (it is ${seq.status}).`);
      return { sequenceId: seq.id, name: seq.name };
    },
    describe: (p) => ({
      summary: `Pause "${str(p, "name")}". Nobody gets its next email until it is resumed.`,
      details: [{ label: "Sequence", value: str(p, "name") }, { label: "Change", value: "active → paused" }],
    }),
    run: async (p, call) => {
      await call.patch!(`/admin/sequences/${int(p, "sequenceId")}`, { status: "paused" });
      return `"${str(p, "name")}" is paused.`;
    },
  },
  {
    actionId: "sequence.approve",
    title: "Approve an imported email campaign so it may send",
    risk: "destructive",
    properties: seqFields,
    prepare: async (params, call) => {
      const seq = await findSequence(call, params);
      if (!seq.importKey) throw new Error(`"${seq.name}" was not imported, so it needs no approval.`);
      if (seq.importApprovedAt) throw new Error(`"${seq.name}" is already approved.`);
      return { sequenceId: seq.id, name: seq.name, emails: seq.emails.length };
    },
    describe: (p) => ({
      summary: `Approve the imported campaign "${str(p, "name")}" (${str(p, "emails")} emails). It still does not send until it is started or made live.`,
      details: [{ label: "Sequence", value: str(p, "name") }],
    }),
    run: async (p, call) => {
      await call.post(`/admin/sequences/${int(p, "sequenceId")}/approve-import`, {});
      return `"${str(p, "name")}" is approved.`;
    },
  },
  {
    actionId: "sequence.make_live",
    title: "Make a sequence the live campaign, taking over from the old one",
    risk: "destructive",
    properties: {
      ...seqFields,
      fromSequence: { type: "string", description: "Name of the sequence it replaces (optional when only one matches)." },
      fromSequenceId: { type: "integer", description: "Id of the sequence it replaces." },
    },
    prepare: async (params, call) => {
      const seq = await findSequence(call, params);
      if (RETIRED_SEQUENCE_SLUGS.includes(seq.slug)) throw new Error("The retired Club bonus reminders cannot be made live.");
      let fromId = int(params, "fromSequenceId");
      if (fromId === null) {
        const candidates = await call.get<{ id: number; name: string; status: string; active: number }[]>(`/admin/sequences/${seq.id}/takeover-candidates`);
        const said = str(params, "fromSequence").toLowerCase();
        const pick = said ? candidates.filter((c) => c.name.toLowerCase().includes(said)) : candidates;
        if (pick.length !== 1) throw new Error(pick.length ? `Which one does it replace? ${pick.map((c) => `"${c.name}" (#${c.id}, ${c.active} active)`).join(", ")}.` : "No running sequence with the same emails was found to take over from.");
        fromId = pick[0].id;
      }
      const plan = await call.get<{ state: string; summary?: string; reasons?: string[]; subscriptions?: unknown[] }>(`/admin/sequences/${seq.id}/takeover?from=${fromId}`);
      if (plan.state === "refused") throw new Error(`It can't be made live yet: ${(plan.reasons ?? []).join(" ")}`);
      if (plan.state === "done") throw new Error(plan.summary ?? "That takeover has already happened.");
      return { sequenceId: seq.id, name: seq.name, fromSequenceId: fromId, summary: (plan.summary ?? "").slice(0, 1500), people: (plan.subscriptions ?? []).length };
    },
    describe: (p) => ({
      summary: `Make "${str(p, "name")}" the live campaign. ${str(p, "summary")}`,
      details: [
        { label: "New live sequence", value: str(p, "name") },
        { label: "Replaces", value: `#${str(p, "fromSequenceId")}` },
        { label: "People moved across", value: str(p, "people") },
      ],
    }),
    run: async (p, call) => {
      const plan = await call.post<{ summary?: string }>(`/admin/sequences/${int(p, "sequenceId")}/takeover`, { fromSequenceId: int(p, "fromSequenceId"), confirm: true });
      return plan?.summary ?? `"${str(p, "name")}" is the live campaign now.`;
    },
  },
  {
    actionId: "sequence.email_edit",
    title: "Edit one email in a sequence (subject, preview line or words)",
    risk: "normal",
    properties: {
      ...emailFields,
      newSubject: { type: "string", description: "New subject line." },
      newPreviewText: { type: "string", description: "New preview line." },
      find: { type: "string", description: "Exact words in the email body to replace (must appear once)." },
      replace: { type: "string", description: "What `find` becomes." },
    },
    prepare: async (params, call) => {
      const seq = await findSequence(call, params);
      const email = findEmail(seq, params);
      const patch: Record<string, string> = {};
      const details: { label: string; value: string }[] = [];
      if (str(params, "newSubject")) { patch.subject = str(params, "newSubject"); details.push({ label: "Subject", value: `${email.subject} → ${patch.subject}` }); }
      if (typeof params.newPreviewText === "string") { patch.previewText = params.newPreviewText; details.push({ label: "Preview line", value: `${email.previewText ?? ""} → ${patch.previewText}` }); }
      const find = typeof params.find === "string" ? params.find : "";
      if (find) {
        const count = email.bodyMd.split(find).length - 1;
        if (count !== 1) throw new Error(count ? `Those words appear ${count} times in the email; quote a longer, unique passage.` : "Those words are not in that email. Read it first.");
        if (typeof params.replace !== "string") throw new Error("What should those words become?");
        patch.bodyMd = email.bodyMd.replace(find, params.replace);
        details.push({ label: "Words now", value: find }, { label: "Words after", value: params.replace });
      }
      if (details.some((d) => d.value.length > 1800)) throw new Error("That passage is too long to review on the approval card; quote a shorter part, or edit the email in its screen.");
      if (!Object.keys(patch).length) throw new Error("What should change? A new subject, preview line, or find + replace in the body.");
      return { sequenceId: seq.id, name: seq.name, emailId: email.id, email: `#${email.position} "${email.subject}"`, status: seq.status, patch, details };
    },
    describe: (p) => ({
      summary: `Edit email ${str(p, "email")} in "${str(p, "name")}".${str(p, "status") === "active" ? " This sequence is sending, so the next people to reach this email get the new version." : ""}`,
      details: [{ label: "Sequence", value: str(p, "name") }, { label: "Email", value: str(p, "email") }, ...((p.details as { label: string; value: string }[]) ?? [])],
    }),
    run: async (p, call) => {
      await call.patch!(`/admin/sequences/${int(p, "sequenceId")}/emails/${int(p, "emailId")}`, p.patch);
      return `Email ${str(p, "email")} is updated.`;
    },
  },
  {
    actionId: "sequence.test_email",
    title: "Send one sequence email as a test to an address",
    risk: "destructive",
    properties: { ...emailFields, to: { type: "string", description: "The address to send the test to." } },
    prepare: async (params, call) => {
      const to = str(params, "to");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error("Which email address should the test go to?");
      const seq = await findSequence(call, params);
      const email = findEmail(seq, params);
      return { sequenceId: seq.id, name: seq.name, emailId: email.id, email: `#${email.position} "${email.subject}"`, to };
    },
    describe: (p) => ({
      summary: `Send a test of ${str(p, "email")} from "${str(p, "name")}" to ${str(p, "to")}.`,
      details: [{ label: "Email", value: str(p, "email") }, { label: "Send to", value: str(p, "to") }],
    }),
    run: async (p, call) => {
      await call.post(`/admin/sequences/${int(p, "sequenceId")}/emails/${int(p, "emailId")}/test`, { email: str(p, "to") });
      return `The test is on its way to ${str(p, "to")}.`;
    },
  },
  ...(["publish", "archive"] as const).map((verb): AdminAction => ({
    actionId: `offer.${verb}`,
    title: verb === "publish" ? "Put an offer on sale" : "Stop selling an offer (archive it)",
    risk: "destructive",
    properties: { offer: { type: "string", description: "The offer's title." }, offerId: { type: "integer", description: "Its id, when known." } },
    prepare: async (params, call) => {
      let id = int(params, "offerId");
      let title = "";
      if (id === null) {
        const said = str(params, "offer").toLowerCase();
        if (!said) throw new Error("Which offer?");
        const raw = await call.get<{ id: number; title: string; status: string }[] | { items: { id: number; title: string; status: string }[] }>("/admin/offers");
        const all = Array.isArray(raw) ? raw : raw.items ?? [];
        const hits = all.filter((o) => o.title.toLowerCase() === said).length ? all.filter((o) => o.title.toLowerCase() === said) : all.filter((o) => o.title.toLowerCase().includes(said));
        if (hits.length !== 1) throw new Error(hits.length ? `Which one? ${hits.slice(0, 6).map((o) => `"${o.title}" (#${o.id}, ${o.status})`).join(", ")}` : `No offer is called "${str(params, "offer")}".`);
        id = hits[0].id; title = hits[0].title;
      }
      return { offerId: id, title: title || `offer #${id}` };
    },
    describe: (p) => ({
      summary: verb === "publish" ? `Put "${str(p, "title")}" on sale; its checkout page goes live.` : `Stop selling "${str(p, "title")}". Past orders and access are kept.`,
      details: [{ label: "Offer", value: str(p, "title") }],
    }),
    run: async (p, call) => {
      await call.post(`/admin/offers/${int(p, "offerId")}/${verb}`, {});
      return verb === "publish" ? `"${str(p, "title")}" is on sale.` : `"${str(p, "title")}" is archived.`;
    },
  })),
];
