import { z } from "zod";
import { env } from "../config/env";
import { pool } from "../db/pool";
import { sendMail } from "../email/mailer";
import { marketingSettings } from "../email/provider";
import { escapeHtml } from "../email/templates";
import { brandEmailHtml } from "../email/brandShell";
import { nextSendAt } from "./sequences";

/**
 * /practice-freedom-audit, the server's half (sheet row 264, Yvette's
 * "Interactive Practice Freedom Audit" developer guide, 26-27 Nov 2026).
 *
 * The page scores the eight answers in the browser so nobody has to hand over
 * an address to see a result. "Email me a copy" is optional; when it is used,
 * this file scores the answers again (a client-sent score is never trusted),
 * sends Email 1 (the requested results, transactional, no promotion), and, only
 * with the separate unticked marketing box ticked, starts the two-email
 * follow-up (Day 2 and Day 4, 9 a.m. Pacific).
 *
 * The words are the same as frontend/src/content/practiceFreedomAudit.ts;
 * practiceFreedomAudit.test.ts fails if the two drift apart.
 */

const NL = String.fromCharCode(10);

/** The forms row the data script (data/264-freedom-audit.cjs) creates. Its `published` flag is Email 1's switch. */
export const FREEDOM_AUDIT_FORM_SLUG = "practice-freedom-audit";
/** The Day 2 / Day 4 follow-up. Created as a draft; nothing enrolls until its status is 'active'. */
export const FREEDOM_AUDIT_SEQUENCE_SLUG = "practice-freedom-audit-followup";
/** Stored with every reply, so a later change to the questions can be told apart. */
export const FREEDOM_AUDIT_QUESTION_VERSION = "v1-2026-11-26";
/** The delivery-log topic of Email 1, and what the send caps count. */
export const FREEDOM_AUDIT_EMAIL_TOPIC = "freedom_audit_result";

const MAX_SENDS_PER_ADDRESS_PER_DAY = 3;
const MAX_SENDS_PER_DAY = 500;
const MAX_FIRST_NAME_CHARS = 40;

/** Forms whose submission means "already registered / applied": masterclass (23), Boardroom application (22). */
export const FREEDOM_AUDIT_STOP_FORM_SLUGS = ["freedom-masterclass", "boardroom-application"] as const;
/** Offers whose active grant means Lounge member or Boardroom client: results only. */
export const FREEDOM_AUDIT_STOP_OFFER_SLUGS = [
  "the-lounge",
  "the-lounge-vip",
  "the-lounge-vip-free",
  "lounge-billing-preview",
  "the-boss-boardroom",
] as const;

export type FreedomCategoryKey = "capacity" | "income" | "dependence" | "future_fit";

export interface FreedomCategory {
  key: FreedomCategoryKey;
  title: string;
  /** Email 1's block for this area (also shown on the results page). */
  block: string;
}

export const FREEDOM_AUDIT_CATEGORIES: readonly FreedomCategory[] = [
  {
    key: "capacity",
    title: "Capacity",
    block:
      "Your workload may need a reset. If your evenings are spent finishing notes or recovering from the workday, compare your actual weekly sessions and workdays with the schedule you would prefer. Choose one adjustment to investigate.",
  },
  {
    key: "income",
    title: "Income",
    block:
      "Your income may depend heavily on clinical hours. If taking time off means worrying about the next deposit, review collected revenue, expenses, cancellations and time off before deciding to reduce sessions or change rates.",
  },
  {
    key: "dependence",
    title: "Dependence",
    block:
      "Your practice may rely heavily on you. If routine questions follow you into your time off, identify one responsibility that could benefit from a documented process or appropriate coverage. Maintain clinical and emergency responsibilities.",
  },
  {
    key: "future_fit",
    title: "Future Fit",
    block:
      "Your current model may not match your next season. Think about one change you want in the next three to five years and what the practice would need to support it.",
  },
];

/** Eight questions, two per category in category order. Answers run least to most sustainable (1 to 4). */
export const FREEDOM_AUDIT_QUESTIONS: readonly { text: string; answers: readonly [string, string, string, string]; allowsUnknown: boolean }[] = [
  { text: "How sustainable is your current workload?", answers: ["Cannot maintain much longer", "Frequently drained", "Manageable but would prefer adjustments", "Sustainable long term"], allowsUnknown: false },
  { text: "How closely does your current workweek match your preferred schedule?", answers: ["Not at all", "Somewhat", "Mostly", "Very closely"], allowsUnknown: false },
  { text: "If you reduced your weekly sessions, what would happen financially?", answers: ["Could not cover expenses", "Significant pressure", "Manageable adjustments", "Comfortable with a realistic plan"], allowsUnknown: true },
  { text: "How does taking a week off feel financially?", answers: ["Almost impossible", "Stressful", "Manageable", "Comfortable"], allowsUnknown: false },
  { text: "If you stepped away for seven days, what happens to routine business operations?", answers: ["Mostly stop", "Several responsibilities pile up", "A few still require me", "Appropriate coverage is in place"], allowsUnknown: false },
  { text: "How dependent is marketing and referral activity on your personal involvement?", answers: ["Almost entirely", "Mostly", "Somewhat", "Very little"], allowsUnknown: false },
  { text: "How closely does your practice support your long-term lifestyle goals?", answers: ["Not at all", "Somewhat", "Mostly", "Very closely"], allowsUnknown: false },
  { text: "Could your practice adapt if you wanted fewer clinical hours?", answers: ["Not with current model", "Major changes needed", "Some adjustments needed", "Realistic plan in place"], allowsUnknown: true },
];

/** "I don't know" (Q3 and Q8 only) is scored as 2: uncertainty, not proof of a deficit. */
export const UNKNOWN_ANSWER = "unknown" as const;
export const UNKNOWN_SCORE = 2;
export type FreedomAnswer = 1 | 2 | 3 | 4 | typeof UNKNOWN_ANSWER;

/** All four categories at 7 or 8. */
export const ALIGNED_THRESHOLD = 7;

export const FREEDOM_AUDIT_COPY = {
  emailSubject: "Your Practice Freedom Audit results are in",
  emailPreview: "See where your practice may need your attention first.",
  opening:
    "You took the Practice Freedom Audit because you want a practice that supports your life, not one that requires you to keep sacrificing pieces of it.",
  snapshot: "Here’s your snapshot:",
  aligned:
    "Your practice appears aligned in several areas. Choose one area you want to protect or refine as your goals evolve.",
  introLead: "Your answers suggest that",
  introTail: "may deserve a closer look.",
  introTie: "If more than one area is listed, choose the one that feels most relevant right now.",
  uncertainty:
    "An “I don’t know” response was scored as 2 to flag an area for investigation, not to establish a business problem.",
  closing:
    "You don’t have to fix everything today. Choose one area to explore first and one realistic action you can take this week.",
  disclaimer: "These results reflect your answers, not a financial review or a validated business assessment.",
  signOff: ["To Your Success!", "Yvette Howard, LCSW", "Private Practice Strategist | Boss Clinician, LLC"],
} as const;

/** Email 2's conditional subject, opening and action, per sole/selected priority, plus the neutral variant. */
export const FREEDOM_DAY2_VARIANTS: Record<FreedomCategoryKey | "neutral", { subject: string; opening: string; action: string }> = {
  capacity: {
    subject: "Your maximum capacity shouldn’t be your business model.",
    opening:
      "You finish your last session, but there are still notes to complete. By the time you close your laptop, the evening you wanted for yourself is almost gone. Your audit suggests it may be worth looking at what your schedule is requiring of you.",
    action:
      "Compare the number of sessions you’re seeing with the number you would actually want to see. What would have to change to make that schedule realistic?",
  },
  income: {
    subject: "How much does taking a week off actually cost you?",
    opening:
      "You’re looking at vacation dates, but instead of getting excited, you’re calculating the sessions you’ll miss and wondering whether the bills will still be covered. Your audit suggests your income model may deserve closer attention.",
    action:
      "Before deciding to work less, look at the revenue you actually collect, expenses and the number of sessions you want to maintain. What information do you still need?",
  },
  dependence: {
    subject: "What happens when you stop answering your phone?",
    opening:
      "You planned to take the afternoon off, but you’re still checking messages about scheduling, billing or other routine decisions. Your audit suggests your business may need clearer processes or appropriate support.",
    action:
      "Write down one recurring responsibility that lands on you. What could help it be handled appropriately without your constant involvement?",
  },
  future_fit: {
    subject: "Will your practice still fit your life five years from now?",
    opening:
      "You may love being a therapist and still wonder whether you want to maintain this schedule for the next ten years. Your audit suggests it may be worth looking at the practice you’re building for your next chapter.",
    action:
      "Name one thing you want more room for in the future, then identify one business decision that could support it.",
  },
  neutral: {
    subject: "What would you like your practice to make room for?",
    opening:
      "Your audit gave you a chance to look at several parts of your practice. You don’t need to turn every observation into a new project. Choose the one change that would make an ordinary week feel more manageable.",
    action:
      "Revisit your results and choose one area to explore. If your scores are all high, focus on protecting what works rather than assuming something is wrong.",
  },
};

/* ------------------------------------------------------------------ scoring */

export interface FreedomAuditResult {
  /** Category sums, 2 to 8, in FREEDOM_AUDIT_CATEGORIES order. */
  scores: number[];
  /** 8 to 32. */
  total: number;
  /** Indexes of every category tied at the lowest score. */
  minima: number[];
  /** Every category is 7 or 8: no gap is manufactured. */
  aligned: boolean;
  /** Q3 or Q8 was answered "I don't know". */
  uncertain: boolean;
}

function answerScore(answer: unknown, index: number): number | null {
  if (answer === UNKNOWN_ANSWER) return FREEDOM_AUDIT_QUESTIONS[index]?.allowsUnknown ? UNKNOWN_SCORE : null;
  return typeof answer === "number" && Number.isInteger(answer) && answer >= 1 && answer <= 4 ? answer : null;
}

/**
 * The scoring contract. Returns null when any answer is missing or invalid:
 * a missing answer is never silently given a score.
 */
export function scoreFreedomAudit(answers: readonly unknown[]): FreedomAuditResult | null {
  if (!Array.isArray(answers) || answers.length !== FREEDOM_AUDIT_QUESTIONS.length) return null;
  const values = answers.map((answer, i) => answerScore(answer, i));
  if (values.some((v) => v === null)) return null;
  const nums = values as number[];
  const scores = FREEDOM_AUDIT_CATEGORIES.map((_, i) => nums[2 * i] + nums[2 * i + 1]);
  const total = scores.reduce((a, b) => a + b, 0);
  const min = Math.min(...scores);
  const minima = scores.flatMap((s, i) => (s === min ? [i] : []));
  return {
    scores,
    total,
    minima,
    aligned: min >= ALIGNED_THRESHOLD,
    uncertain: answers[2] === UNKNOWN_ANSWER || answers[7] === UNKNOWN_ANSWER,
  };
}

/** A result that is whole: four sums of 2-8, a total that adds up, true minima. Anything else is held, never mailed. */
export function isCompleteFreedomAuditResult(result: FreedomAuditResult | null | undefined): result is FreedomAuditResult {
  if (!result || !Array.isArray(result.scores) || !Array.isArray(result.minima)) return false;
  if (result.scores.length !== FREEDOM_AUDIT_CATEGORIES.length) return false;
  if (!result.scores.every((s) => Number.isInteger(s) && s >= 2 && s <= 8)) return false;
  if (result.total !== result.scores.reduce((a, b) => a + b, 0)) return false;
  const min = Math.min(...result.scores);
  const expected = result.scores.flatMap((s, i) => (s === min ? [i] : []));
  if (result.aligned !== min >= ALIGNED_THRESHOLD) return false;
  return expected.length === result.minima.length && expected.every((i, n) => result.minima[n] === i);
}

/** "Capacity", "Capacity and Income", "Capacity, Income and Dependence". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The result intro and the blocks to show: the aligned message alone, or every tied minimum's block. */
export function freedomAuditResultText(result: FreedomAuditResult): { intro: string; blocks: { title: string; text: string }[]; uncertainty: string } {
  const uncertainty = result.uncertain ? FREEDOM_AUDIT_COPY.uncertainty : "";
  if (result.aligned) return { intro: FREEDOM_AUDIT_COPY.aligned, blocks: [], uncertainty };
  const areas = result.minima.map((i) => FREEDOM_AUDIT_CATEGORIES[i]);
  const names = joinNames(areas.map((a) => a.title));
  const intro = [
    `${FREEDOM_AUDIT_COPY.introLead} ${names} ${FREEDOM_AUDIT_COPY.introTail}`,
    areas.length > 1 ? FREEDOM_AUDIT_COPY.introTie : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { intro, blocks: areas.map((a) => ({ title: a.title, text: a.block })), uncertainty };
}

/**
 * Email 2's variant: the sole minimum; the visitor's chosen priority only when
 * it is one of the tied minima; otherwise (and for all-high results) neutral.
 */
export function day2VariantKey(result: FreedomAuditResult, chosen: FreedomCategoryKey | null | undefined): FreedomCategoryKey | "neutral" {
  if (result.aligned) return "neutral";
  if (result.minima.length === 1) return FREEDOM_AUDIT_CATEGORIES[result.minima[0]].key;
  const chosenIndex = FREEDOM_AUDIT_CATEGORIES.findIndex((c) => c.key === chosen);
  return chosenIndex >= 0 && result.minima.includes(chosenIndex) ? FREEDOM_AUDIT_CATEGORIES[chosenIndex].key : "neutral";
}

/** "Hey Jane," or, with no usable first name, "Hey!". */
export function freedomGreeting(firstName: string): string {
  const first = firstName.trim();
  return first ? `Hey ${first},` : "Hey!";
}

/* --------------------------------------------------------------- submission */

const CATEGORY_KEYS = ["capacity", "income", "dependence", "future_fit"] as const;
export const FREEDOM_SUPPORT_CHOICES = ["niche", "profile", "rates", "referrals", "systems", "unsure"] as const;
export type FreedomSupportChoice = (typeof FREEDOM_SUPPORT_CHOICES)[number];
/** Launch-stage visitors are sent to the Club training and never submit a scored audit. */
export const FREEDOM_SCORED_STAGES = ["solo", "first_hire", "existing_team"] as const;

const SOURCE_VALUE = z
  .string()
  .max(100)
  .transform((v) => v.replace(/[^\w.\-+ ]/g, "").trim().slice(0, 100));

const submissionSchema = z.object({
  event_id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  first_name: z.string().max(200).optional(),
  email: z.string().trim().email().max(254),
  stage: z.enum(FREEDOM_SCORED_STAGES),
  answers: z.array(z.union([z.number().int().min(1).max(4), z.literal(UNKNOWN_ANSWER)])).length(FREEDOM_AUDIT_QUESTIONS.length),
  chosen_priority: z.enum(CATEGORY_KEYS).nullable().optional(),
  support: z.enum(FREEDOM_SUPPORT_CHOICES).nullable().optional(),
  marketing_consent: z.boolean().optional(),
  source: z
    .object({
      utm_source: SOURCE_VALUE.optional(),
      utm_medium: SOURCE_VALUE.optional(),
      utm_campaign: SOURCE_VALUE.optional(),
      utm_content: SOURCE_VALUE.optional(),
      utm_term: SOURCE_VALUE.optional(),
      entry: SOURCE_VALUE.optional(),
    })
    .optional(),
});

const NAME_SHAPE = /^\p{L}[\p{L}\p{M}'’.\- ]*$/u;
const LINK_SHAPE = /\.\p{L}{2,}/u;

export interface FreedomAuditSubmission {
  eventId: string;
  email: string;
  /** '' when none was given (the email then opens "Hey!"). */
  firstName: string;
  marketingConsent: boolean;
  stage: (typeof FREEDOM_SCORED_STAGES)[number];
  chosenPriority: FreedomCategoryKey | null;
  support: FreedomSupportChoice | null;
  result: FreedomAuditResult;
  /** The reply as stored: built here, so no client-sent score survives. No free text. */
  data: Record<string, unknown>;
}

/** Validates a reply and rebuilds it from its answers. Pure, so the rules are pinned by tests. */
export function readFreedomAuditSubmission(raw: unknown, now: Date = new Date()): FreedomAuditSubmission | { problem: string } {
  const parsed = submissionSchema.safeParse(raw);
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    if (fields.email) return { problem: "Please enter a valid email address." };
    if (fields.first_name) return { problem: "Please enter just your first name." };
    if (fields.stage) return { problem: "Please choose the stage that describes your practice." };
    return { problem: "Please answer all eight questions before sending your results." };
  }
  const result = scoreFreedomAudit(parsed.data.answers);
  if (!result) return { problem: "Please answer all eight questions before sending your results." };

  const firstName = (parsed.data.first_name ?? "").trim().replace(/\s+/g, " ");
  if (firstName && (firstName.length > MAX_FIRST_NAME_CHARS || !NAME_SHAPE.test(firstName) || LINK_SHAPE.test(firstName))) {
    return { problem: "Please enter just your first name." };
  }

  const email = parsed.data.email.toLowerCase();
  const marketingConsent = parsed.data.marketing_consent === true;
  const chosenPriority = parsed.data.chosen_priority ?? null;
  const support = parsed.data.support ?? null;
  const source = Object.fromEntries(Object.entries(parsed.data.source ?? {}).filter(([, v]) => typeof v === "string" && v !== ""));

  const data: Record<string, unknown> = {
    event_id: parsed.data.event_id,
    question_version: FREEDOM_AUDIT_QUESTION_VERSION,
    first_name: firstName,
    email,
    stage: parsed.data.stage,
    total: result.total,
    tied_priorities: result.aligned ? "" : result.minima.map((i) => FREEDOM_AUDIT_CATEGORIES[i].title).join(", "),
    aligned: result.aligned,
    chosen_priority: chosenPriority ?? "",
    support: support ?? "",
    day2_variant: day2VariantKey(result, chosenPriority),
    marketing_consent: marketingConsent,
    consent_at: marketingConsent ? now.toISOString() : "",
    uncertain: result.uncertain,
    source: JSON.stringify(source),
  };
  FREEDOM_AUDIT_CATEGORIES.forEach((c, i) => {
    data[c.key] = result.scores[i];
  });
  parsed.data.answers.forEach((answer, i) => {
    data[`q${i + 1}`] = answer;
  });

  return {
    eventId: parsed.data.event_id,
    email,
    firstName,
    marketingConsent,
    stage: parsed.data.stage,
    chosenPriority,
    support,
    result,
    data,
  };
}

/* ------------------------------------------------------------------ Email 1 */

/**
 * Email 1, the requested results. Built from the computed result and the
 * checked first name only. Returns null for an incomplete result (held, never
 * sent). No paid offer, no marketing button, no field names.
 */
export function freedomAuditEmail(input: {
  firstName: string;
  result: FreedomAuditResult;
  siteUrl: string;
}): { subject: string; preheader: string; text: string; html: string } | null {
  const { result } = input;
  if (!isCompleteFreedomAuditResult(result)) return null;
  const C = FREEDOM_AUDIT_COPY;
  const greeting = freedomGreeting(input.firstName);
  const { intro, blocks, uncertainty } = freedomAuditResultText(result);
  const rows = FREEDOM_AUDIT_CATEGORIES.map((c, i) => ({ label: c.title, value: `${result.scores[i]}/8` }));
  rows.push({ label: "Total", value: `${result.total}/32` });

  const text = [
    greeting,
    ``,
    C.opening,
    ``,
    C.snapshot,
    ...rows.map((r) => `${r.label}: ${r.value}`),
    ``,
    intro,
    ``,
    ...blocks.flatMap((b) => [`${b.title}: ${b.text}`, ``]),
    ...(uncertainty ? [uncertainty, ``] : []),
    C.closing,
    ``,
    C.disclaimer,
    ``,
    ...C.signOff,
  ].join(NL);

  const scoreRows = rows
    .map(
      (r, i) =>
        `<tr><th scope="row" style="padding:12px 16px;text-align:left;font-weight:${i === rows.length - 1 ? 700 : 400};border-bottom:1px solid #e9e2d8">${escapeHtml(r.label)}</th>` +
        `<td style="padding:12px 16px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;border-bottom:1px solid #e9e2d8">${escapeHtml(r.value)}</td></tr>`,
    )
    .join("");

  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(C.opening)}</p>`,
    `<p>${escapeHtml(C.snapshot)}</p>`,
    `<table aria-label="Practice Freedom Audit scores" width="100%" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 24px;border-collapse:collapse;background-color:#f6f2ec;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1e1828">${scoreRows}</table>`,
    `<p>${escapeHtml(intro)}</p>`,
    ...blocks.map((b) => `<p><strong>${escapeHtml(b.title)}:</strong> ${escapeHtml(b.text)}</p>`),
    ...(uncertainty ? [`<p>${escapeHtml(uncertainty)}</p>`] : []),
    `<p>${escapeHtml(C.closing)}</p>`,
    `<p style="font-size:13px;color:#5b5368">${escapeHtml(C.disclaimer)}</p>`,
    `<p>${C.signOff.map(escapeHtml).join("<br>")}</p>`,
  ].join(NL);

  return {
    subject: C.emailSubject,
    preheader: C.emailPreview,
    text,
    html: brandEmailHtml({
      html,
      text,
      subject: C.emailSubject,
      preheader: C.emailPreview,
      siteUrl: input.siteUrl,
      tableIsContent: true,
      receiptReason: "You requested your Practice Freedom Audit results from",
    }),
  };
}

/**
 * Sends Email 1 and says truthfully whether it went. Refuses a suppressed
 * address and stops at the per-address and daily caps (counted from the
 * delivery log, so they hold across replicas). Sent without marketing consent:
 * it is the result the visitor asked for.
 */
export async function sendFreedomAuditResults(input: {
  email: string;
  firstName: string;
  result: FreedomAuditResult;
  submissionId: number;
  contactId: number | null;
}): Promise<boolean> {
  const suppressed = await pool.query(`SELECT 1 FROM email_suppressions WHERE email = $1`, [input.email]);
  if (suppressed.rows[0]) return false;

  const sends = await pool.query<{ to_address: string; total: string }>(
    `SELECT count(*) FILTER (WHERE to_email = $1)::text AS to_address, count(*)::text AS total
       FROM email_messages
      WHERE topic = $2 AND created_at > now() - interval '24 hours'`,
    [input.email, FREEDOM_AUDIT_EMAIL_TOPIC],
  );
  const counts = sends.rows[0];
  if (Number(counts?.to_address ?? 0) >= MAX_SENDS_PER_ADDRESS_PER_DAY) return false;
  if (Number(counts?.total ?? 0) >= MAX_SENDS_PER_DAY) {
    // eslint-disable-next-line no-console
    console.error(`[freedom-audit] the daily ceiling of ${MAX_SENDS_PER_DAY} result emails was reached`);
    return false;
  }

  const email = freedomAuditEmail({ firstName: input.firstName, result: input.result, siteUrl: env.publicSiteUrl });
  if (!email) {
    // eslint-disable-next-line no-console
    console.error(`[freedom-audit] result email held for submission ${input.submissionId}: incomplete result data`);
    return false;
  }

  const outcome = await sendMail({
    to: input.email,
    ...email,
    replyTo: (await marketingSettings()).replyTo || undefined,
    topic: FREEDOM_AUDIT_EMAIL_TOPIC,
    sourceId: input.submissionId,
    contactId: input.contactId,
  });
  return outcome.sent;
}

/* --------------------------------------------------- Emails 2-3 enrollment */

/** The contact custom fields Emails 2 and 3 read as `{{custom.freedom_audit_*}}`. */
export function freedomAuditMergeFields(submission: Pick<FreedomAuditSubmission, "firstName" | "result" | "chosenPriority">): Record<string, string> {
  const variant = FREEDOM_DAY2_VARIANTS[day2VariantKey(submission.result, submission.chosenPriority)];
  return {
    freedom_audit_greeting: freedomGreeting(submission.firstName),
    freedom_audit_day2_subject: variant.subject,
    freedom_audit_day2_opening: variant.opening,
    freedom_audit_day2_action: variant.action,
  };
}

export type FreedomFollowupOutcome =
  | "enrolled"
  | "no_consent"
  | "sequence_off"
  | "already_enrolled"
  | "registered"
  | "member"
  | "competing"
  | "no_contact";

/**
 * Starts Emails 2-3 for one completed audit, or says why not. Unlike
 * `enrollContact` / `routeQuizFollowup`, it never exits anybody's other run:
 * an existing masterclass, Club, hiring or assessment pathway always wins and
 * the visitor gets their requested results only.
 *
 * Held under the same advisory lock (236, contact) the quiz routing and the
 * sales-family send path take, so two submissions cannot both enroll.
 */
export async function enrollFreedomAuditFollowup(input: {
  contactId: number;
  email: string;
  consented: boolean;
  completedAt: Date;
  mergeFields: Record<string, string>;
}): Promise<FreedomFollowupOutcome> {
  if (!input.consented) return "no_consent";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(236, $1)", [input.contactId]);
    const contact = (
      await client.query<{ email_marketing_status: string; email: string }>(
        `SELECT email_marketing_status, email FROM contacts WHERE id = $1`,
        [input.contactId],
      )
    ).rows[0];
    if (!contact) {
      await client.query("COMMIT");
      return "no_contact";
    }
    if (contact.email_marketing_status !== "subscribed") {
      await client.query("COMMIT");
      return "no_consent";
    }
    const sequence = (
      await client.query<{
        id: number;
        skip_weekends: boolean;
        send_window_start_minute: number | null;
        send_window_end_minute: number | null;
        timezone: string;
        send_at_minute: number | null;
      }>(
        `SELECT id, skip_weekends, send_window_start_minute, send_window_end_minute, timezone, send_at_minute
           FROM email_sequences WHERE slug = $1 AND status = 'active'`,
        [FREEDOM_AUDIT_SEQUENCE_SLUG],
      )
    ).rows[0];
    if (!sequence) {
      await client.query("COMMIT");
      return "sequence_off";
    }
    // A repeat audit never restarts the nurture, whatever state the first run is in.
    const existing = await client.query(`SELECT 1 FROM sequence_subscriptions WHERE sequence_id = $1 AND contact_id = $2`, [
      sequence.id,
      input.contactId,
    ]);
    if (existing.rows[0]) {
      await client.query("COMMIT");
      return "already_enrolled";
    }
    const registered = await client.query(
      `SELECT 1 FROM form_submissions s JOIN forms f ON f.id = s.form_id
        WHERE f.slug = ANY($1::text[]) AND (s.contact_id = $2 OR lower(s.email) = lower($3)) LIMIT 1`,
      [FREEDOM_AUDIT_STOP_FORM_SLUGS, input.contactId, contact.email],
    );
    if (registered.rows[0]) {
      await client.query("COMMIT");
      return "registered";
    }
    const member = await client.query(
      `SELECT 1 FROM access_grants g JOIN members m ON m.id = g.member_id JOIN offers o ON o.id = g.offer_id
        WHERE o.slug = ANY($1::text[]) AND g.status = 'active' AND (g.expires_at IS NULL OR g.expires_at > now())
          AND (m.contact_id = $2 OR lower(m.email::text) = lower($3)) LIMIT 1`,
      [FREEDOM_AUDIT_STOP_OFFER_SLUGS, input.contactId, contact.email],
    );
    if (member.rows[0]) {
      await client.query("COMMIT");
      return "member";
    }
    // Any other live run (masterclass, Club, quiz follow-ups, onboarding,
    // purchase delivery): no competing acquisition sequence.
    const competing = await client.query(
      `SELECT 1 FROM sequence_subscriptions s JOIN email_sequences q ON q.id = s.sequence_id
        WHERE s.contact_id = $1 AND s.sequence_id <> $2 AND s.status IN ('active', 'paused') AND q.status = 'active' LIMIT 1`,
      [input.contactId, sequence.id],
    );
    if (competing.rows[0]) {
      await client.query("COMMIT");
      return "competing";
    }
    const first = (
      await client.query<{ position: number; delay_minutes: number }>(
        `SELECT position, delay_minutes FROM sequence_emails WHERE sequence_id = $1 AND enabled ORDER BY position LIMIT 1`,
        [sequence.id],
      )
    ).rows[0];
    if (!first) {
      await client.query("COMMIT");
      return "sequence_off";
    }
    await client.query(
      `UPDATE contacts SET custom_fields = custom_fields || $2::jsonb, updated_at = now() WHERE id = $1`,
      [input.contactId, JSON.stringify(input.mergeFields)],
    );
    const dueAt = nextSendAt(input.completedAt, first.delay_minutes, {
      skipWeekends: sequence.skip_weekends,
      windowStartMinute: sequence.send_window_start_minute,
      windowEndMinute: sequence.send_window_end_minute,
      timezone: sequence.timezone || "America/Los_Angeles",
      sendAtMinute: sequence.send_at_minute,
    });
    await client.query(
      `INSERT INTO sequence_subscriptions (sequence_id, contact_id, status, position, next_send_at, entered_at)
       VALUES ($1, $2, 'active', $3, $4, $5)
       ON CONFLICT (sequence_id, contact_id) DO NOTHING`,
      [sequence.id, input.contactId, first.position, dueAt, input.completedAt],
    );
    await client.query("COMMIT");
    return "enrolled";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
