import { createHash, randomBytes } from "crypto";
import { z } from "zod";
import { env } from "../config/env";
import { pool } from "../db/pool";
import { sendMail } from "../email/mailer";
import { marketingSettings } from "../email/provider";
import { escapeHtml } from "../email/templates";
import { brandEmailHtml } from "../email/brandShell";
import { nextSendAt } from "./sequences";

/**
 * The Practice Freedom Scorecard (v5, Yvette 15 Dec 2026): the server's half.
 * It replaces the Practice Freedom Audit at the same address,
 * /practice-freedom-audit.
 *
 * Two calls. `lead` takes the first name, email and the separate, unticked
 * marketing box BEFORE the questions (the v5 flow) and files a "started" row
 * under the `practice-freedom-scorecard` form. `complete` takes the stage, the
 * CEO priority (group stages only), the eight answers and the unscored
 * support choice, scores them again here (a client-sent score is never
 * trusted), derives the path and journey, stores everything on that same row,
 * and sends the requested results (PFS-00A / PFS-00B): transactional, sent
 * with or without marketing consent, never promotional.
 *
 * Promotional follow-up (Club bridge, Lounge, Boardroom) starts only with the
 * box ticked, only into a sequence whose status is 'active', and never over
 * another live run. Migration 290 creates those sequences as DRAFTS, so today
 * nothing enrolls. The Club bridge never hands off to the Practice Prep / Club
 * campaigns (497 / 508): that entry point is waiting on the client.
 *
 * The questions and copy are the same as frontend/src/content/practiceFreedomScorecard.ts;
 * practiceFreedomScorecard.test.ts fails if the two drift apart.
 */

const NL = String.fromCharCode(10);

export const SCORECARD_FORM_SLUG = "practice-freedom-scorecard";
export const SCORECARD_VERSION = "v5";
export const SCORECARD_EMAIL_TOPIC = "freedom_scorecard_result";
export const SCORECARD_RESULTS_PATH = "/practice-freedom-audit/results";
export const SCORECARD_CONSENT_TEXT =
  "Yes! I’d love personalized business strategies, resources and offers from Boss Clinician to help me build a practice that supports my life. (Optional. Unsubscribe anytime.)";
export const SCORECARD_CONSENT_VERSION = "pfs-v5-2026-12-15";

/** Draft sequences (migration 290), one per journey. Nothing enrolls until one is 'active'. */
export const SCORECARD_SEQUENCE_SLUGS = {
  practice_prep: "practice-freedom-scorecard-club-bridge",
  lounge: "practice-freedom-scorecard-lounge",
  boardroom_application: "practice-freedom-scorecard-boardroom",
} as const;
/** Also created by migration 290, held: nothing in code enrolls into it. */
export const SCORECARD_HELD_SEQUENCE_SLUGS = ["practice-freedom-scorecard-reminder"] as const;
/**
 * PFS-R01, the Day 11 paid-resource email (approved 2026-12-16). An extra track
 * beside the journey: enrolled only while the sequence is 'active', never by the
 * journey's one-run rules, and re-checked at send time (sequences.ts).
 */
export const SCORECARD_RESOURCE_SEQUENCE_SLUG = "practice-freedom-scorecard-resource";

/** Already registered / applied: results only. */
export const SCORECARD_STOP_FORM_SLUGS = ["boardroom-application"] as const;
/** An active grant to any of these: results only, no acquisition email. */
export const SCORECARD_STOP_OFFER_SLUGS = [
  "the-club",
  "the-lounge",
  "the-lounge-vip",
  "the-lounge-vip-free",
  "lounge-billing-preview",
  "the-boss-boardroom",
] as const;

export const LINKS = {
  workbook: "https://drive.google.com/file/d/1uDxDAeUsVj16F51Di6dd3hYV7GmLA7MZ/view?usp=sharing",
  club: "https://www.bossclinician.com/club",
  practicePrep: "https://www.bossclinician.com/practicepreptraining",
  lounge: "https://www.bossclinician.com/lounge",
  boardroom: "https://www.bossclinician.com/boardroom",
} as const;

const MAX_SENDS_PER_ADDRESS_PER_DAY = 3;
const MAX_SENDS_PER_DAY = 500;
const MAX_FIRST_NAME_CHARS = 40;

/* ------------------------------------------------------------------ content */

export type ScorecardStage = "launch" | "new" | "solo" | "hire" | "team";
export type CeoPriority = "revenue" | "operations" | "capacity" | "team" | "ceo";
export type AssessmentPath = "launch_readiness" | "practice_freedom";
export type Journey = "practice_prep" | "lounge" | "boardroom_application";

export const STAGES: readonly [ScorecardStage, string][] = [
  ["launch", "I’m preparing to launch my private practice"],
  ["new", "I’ve recently launched and am building my caseload"],
  ["solo", "I’m an established solo practice owner"],
  ["hire", "I’m growing or transitioning into a group practice"],
  ["team", "I own an established group practice"],
];

export const CEO_PRIORITIES: readonly [CeoPriority, string][] = [
  ["revenue", "Building consistent revenue before hiring"],
  ["operations", "Creating systems and improving practice operations"],
  ["capacity", "Reducing my clinical caseload without sacrificing profitability"],
  ["team", "Actively preparing for my first hire, or developing my team and scaling my group practice"],
  ["ceo", "Stepping fully into my CEO role and making higher-level strategic decisions"],
];

export interface ScorecardQuestion {
  domain: number;
  q: string;
  opts: readonly string[];
}

/** Practice Freedom path. A fifth option, "I don’t know", scores 2 (Q3 and Q8). */
export const FREEDOM_QUESTIONS: readonly ScorecardQuestion[] = [
  { domain: 0, q: "How sustainable is your current workload?", opts: ["Cannot maintain much longer", "Frequently drained", "Manageable but would prefer adjustments", "Sustainable long term"] },
  { domain: 0, q: "How closely does your current workweek match your preferred schedule?", opts: ["Not at all", "Somewhat", "Mostly", "Very closely"] },
  { domain: 1, q: "If you reduced your weekly sessions, what would happen financially?", opts: ["Could not cover expenses", "Significant pressure", "Manageable adjustments", "Comfortable with a realistic plan", "I don’t know"] },
  { domain: 1, q: "How does taking a week off feel financially?", opts: ["Almost impossible", "Stressful", "Manageable", "Comfortable"] },
  { domain: 2, q: "If you stepped away for seven days, what happens to routine business operations?", opts: ["Mostly stop", "Several responsibilities pile up", "A few still require me", "Appropriate coverage is in place"] },
  { domain: 2, q: "How dependent is marketing and referral activity on your personal involvement?", opts: ["Almost entirely", "Mostly", "Somewhat", "Very little"] },
  { domain: 3, q: "How closely does your practice support your long-term lifestyle goals?", opts: ["Not at all", "Somewhat", "Mostly", "Very closely"] },
  { domain: 3, q: "Could your practice adapt if you wanted fewer clinical hours?", opts: ["Not with current model", "Major changes needed", "Some adjustments needed", "Realistic plan in place", "I don’t know"] },
];

export const LAUNCH_QUESTIONS: readonly ScorecardQuestion[] = [
  { domain: 0, q: "How clear are you on the type of practice you want to build?", opts: ["Still exploring", "I have a general idea", "I have a specific model in mind", "I have a written plan for my model"] },
  { domain: 0, q: "How far along are you in identifying the business and professional requirements for opening your practice?", opts: ["I haven’t researched them yet", "I’ve started researching", "I have a checklist and am working through it", "I have checked the requirements for my situation and have a plan"] },
  { domain: 1, q: "How clear is your plan for your startup expenses and ongoing operating costs?", opts: ["I haven’t estimated them", "I have a rough estimate", "I have a draft budget", "I have a budget and have reviewed it against my resources"] },
  { domain: 1, q: "How confident are you in your approach to setting fees and planning revenue?", opts: ["I don’t know where to begin", "I am researching fees", "I have drafted a fee and revenue plan", "I have reviewed my fee and revenue assumptions"] },
  { domain: 2, q: "How clearly can you describe the clients you want to serve?", opts: ["I want to serve everyone", "I have a broad population in mind", "I can describe my ideal clients", "I have a clear audience and messaging"] },
  { domain: 2, q: "What is your plan for attracting your first or next clients?", opts: ["I don’t have one yet", "I have a few ideas", "I have chosen specific referral channels", "I have a consistent outreach plan I can implement"] },
  { domain: 3, q: "How prepared are your business workflows for welcoming clients?", opts: ["I haven’t started", "I know some of what I need", "I’m setting up the workflows", "I have reviewed and tested my workflows"] },
  { domain: 3, q: "How clear is your plan for your transition into private practice?", opts: ["No timeline or milestones yet", "I have a rough timeline", "I have milestones and priorities", "I have a realistic plan with review dates"] },
];

export interface Focus {
  name: string;
  headline: string;
  body: string;
  actions: readonly string[];
}

export const FREEDOM_DOMAINS: readonly Focus[] = [
  { name: "Clinical capacity", headline: "Your calendar is carrying too much.", body: "Your answers suggest your current workload or schedule may not fit the way you want to work.", actions: ["Compare your actual weekly sessions and workdays with the schedule you would prefer.", "Identify one block of time you would like to protect.", "Consider what coverage and financial changes would make that realistic before adjusting appointments."] },
  { name: "Income stability", headline: "Your income may be too tied to your appointment book.", body: "Reducing sessions or taking a week off may feel financially difficult, or you may be unsure what would happen.", actions: ["Review what your practice actually collected and what it costs to operate.", "Examine cancellation patterns and the cost of time away.", "Compare owner pay and required income before deciding to change fees or clinical hours."] },
  { name: "Owner dependence", headline: "Too much may still be waiting on you.", body: "Routine operations or referrals may rely more on your personal availability than you want.", actions: ["Identify one recurring nonclinical responsibility that follows you into time off.", "Document how it should be handled and by whom.", "Review appropriate coverage, clinical responsibilities and confidentiality."] },
  { name: "Future fit", headline: "Your current practice may not fit your next chapter.", body: "Your model may not support the role, workweek or lifestyle you want over the next few years.", actions: ["Name one priority you want your practice to support in three to five years.", "Compare that goal with the practice model you have now.", "Choose one realistic business decision you can investigate before making a change."] },
];

export const FREEDOM_STRONG: Focus = {
  name: "Strong foundation",
  headline: "Protect the freedom you’re building.",
  body: "Your answers suggest several areas already fit your goals. Choose something to protect or refine as life changes.",
  actions: ["Identify one part of your practice you want to keep stable.", "Choose a small improvement worth exploring.", "Plan a time to review your progress as your goals change."],
};

export const FREEDOM_MULTIPLE: Focus = {
  name: "Multiple priorities",
  headline: "Your answers point to more than one area.",
  body: "The priorities may be related. Start with the one area that matters most to your everyday workweek.",
  actions: ["Review each of the tied categories.", "Choose the area where a change would make the biggest difference.", "Schedule time to investigate one practical next step."],
};

export const LAUNCH_DOMAINS: readonly Focus[] = [
  { name: "Practice foundation", headline: "Get clear on the practice you want to build.", body: "Your model and startup requirements deserve attention before you invest in the wrong tools.", actions: ["Write down your preferred practice model and services.", "Identify the applicable licensing, business and insurance requirements to verify with qualified sources.", "Create a short startup checklist with owners and dates."] },
  { name: "Financial preparation", headline: "Make a plan for the numbers before you launch.", body: "Start with a realistic budget and approach to fees rather than guessing what the business needs.", actions: ["List your estimated startup and recurring costs.", "Draft fee and revenue assumptions based on your intended model.", "Review the plan with appropriate business or financial support."] },
  { name: "Client attraction", headline: "Get specific about who you want to serve.", body: "A clearer audience and referral plan can help direct your early marketing effort.", actions: ["Describe the clients you are best positioned to serve.", "Draft a short message explaining how you support them.", "Identify three potential referral relationships to explore."] },
  { name: "Launch systems", headline: "Build workflows before your calendar fills.", body: "Clarify the steps from initial inquiry through service delivery and your launch milestones.", actions: ["Map the client inquiry and intake process.", "List the systems and resources you need to verify before opening.", "Assign dates and review progress against your launch plan."] },
];

export const LAUNCH_STRONG: Focus = {
  name: "Launch plan review",
  headline: "Review and refine your launch plan.",
  body: "Your answers suggest preparation across all four areas. Verify your assumptions rather than treating this score as permission to launch.",
  actions: ["Review your startup requirements and open questions.", "Test your business workflows and referral plan.", "Schedule a readiness review before your next milestone."],
};

export type SupportChoice = "starter" | "niche" | "rate" | "tracker" | "planner" | "bundle" | "flow" | "systems" | "none";

export const LAUNCH_SUPPORT: readonly [SupportChoice, string][] = [
  ["starter", "Knowing where to start and planning my first clients"],
  ["niche", "Clarifying my niche and messaging"],
  ["rate", "Setting my fees"],
  ["planner", "Organizing my launch priorities"],
  ["bundle", "Tracking my numbers and planning my business"],
  ["none", "I’m not sure / skip"],
];

export const FREEDOM_SUPPORT: readonly [SupportChoice, string][] = [
  ["niche", "Clearer niche or messaging"],
  ["rate", "Setting or reviewing private-pay rates"],
  ["tracker", "Understanding my practice numbers"],
  ["planner", "Organizing goals and business priorities"],
  ["bundle", "Both tracking and planning"],
  ["flow", "More consistent referrals / client flow"],
  ["systems", "Broader business strategy or systems"],
  ["none", "I’m not sure / skip"],
];

/** The paid-resource lookup (JSON product_lookup). flow / systems / none have no product. */
export const PRODUCT_LOOKUP: Record<string, { title: string; url: string; paragraph: string }> = {
  starter: {
    title: "Private Practice Starter Suite",
    url: "https://www.bossclinician.com/courses/private-practice-starter-suite",
    paragraph:
      "If you’ve saved a dozen articles about starting private practice but still don’t know which decisions to make first, the Starter Suite gives you a structured place to begin. Work through the business-owner mindset, your niche and business model, and your first-client strategy at your own pace.",
  },
  niche: {
    title: "Not Everyone’s Therapist",
    url: "https://www.bossclinician.com/not-everyones-therapist",
    paragraph:
      "If your directory profile sounds like every other therapist who lists anxiety, depression and trauma, the issue might not be your clinical experience. It might be how you're communicating who you can help. Not Everyone's Therapist helps you get clearer about your niche and how to describe your work.",
  },
  rate: {
    title: "The Ramp-Up Rate Formula",
    url: "https://www.bossclinician.com/courses/ramp-up-rate-formula",
    paragraph:
      "Before you copy the private-pay rate from another therapist's website, it's worth examining your own costs, workload and income needs. The Ramp-Up Rate Formula helps you explore pricing with your own numbers.",
  },
  tracker: {
    title: "Boss Clinician Business Tracker",
    url: "https://www.bossclinician.com/business-essentials",
    paragraph:
      "If you're checking your bank balance to figure out whether the practice had a good month, you may be missing the information that would help you make the next decision. The Business Tracker brings your practice numbers into one place.",
  },
  planner: {
    title: "Boss Clinician Business Planner",
    url: "https://www.bossclinician.com/business-essentials",
    paragraph:
      "Your list of business ideas deserves more than a page of notes that gets buried between client appointments. The Business Planner helps you turn priorities into weekly actions and regular reviews.",
  },
  bundle: {
    title: "CEO Business Bundle",
    url: "https://www.bossclinician.com/business-essentials",
    paragraph:
      "Your goals and numbers should tell the same story. The planner and tracker work together to help you organize business priorities and review how the practice is operating.",
  },
};

/* ------------------------------------------------------------------ scoring */

export function isLaunchStage(stage: ScorecardStage): boolean {
  return stage === "launch" || stage === "new";
}

export function isCeoStage(stage: ScorecardStage): boolean {
  return stage === "hire" || stage === "team";
}

/** Routing exactly as HTML v5 / md section 8. Never from the score. */
export function journeyFor(stage: ScorecardStage, ceoPriority: CeoPriority | null): Journey {
  if (isLaunchStage(stage)) return "practice_prep";
  if (isCeoStage(stage) && (ceoPriority === "team" || ceoPriority === "ceo")) return "boardroom_application";
  return "lounge";
}

/** Recommended programs, first = primary. Boardroom keeps the Lounge as the alternative. */
export function recommendedPrograms(journey: Journey): string[] {
  if (journey === "practice_prep") return ["club"];
  if (journey === "boardroom_application") return ["boardroom", "lounge"];
  return ["lounge"];
}

export interface ScorecardResult {
  path: AssessmentPath;
  scores: number[];
  total: number;
  /** All four areas 7 or 8. */
  strong: boolean;
  /** Indexes of the areas tied at the lowest score (empty on the freedom path when strong). */
  ties: number[];
  /** "I don’t know" on Q3 or Q8 (freedom path only). */
  uncertain: boolean;
}

/** Scores answers (0-based option indexes). Null when any answer is missing or out of range. */
export function scoreScorecard(path: AssessmentPath, answers: readonly unknown[]): ScorecardResult | null {
  const questions = path === "launch_readiness" ? LAUNCH_QUESTIONS : FREEDOM_QUESTIONS;
  if (!Array.isArray(answers) || answers.length !== 8) return null;
  if (answers.some((a, i) => typeof a !== "number" || !Number.isInteger(a) || a < 0 || a >= questions[i].opts.length)) return null;
  const nums = answers as number[];
  const scores = [0, 0, 0, 0];
  nums.forEach((a, i) => {
    // The fifth option ("I don’t know") scores 2: an information gap, not a deficit.
    scores[questions[i].domain] += a === 4 ? 2 : a + 1;
  });
  const total = scores.reduce((x, y) => x + y, 0);
  const strong = scores.every((s) => s >= 7);
  const min = Math.min(...scores);
  const lows = scores.flatMap((s, i) => (s === min ? [i] : []));
  return {
    path,
    scores,
    total,
    strong,
    ties: path === "practice_freedom" && strong ? [] : lows,
    uncertain: path === "practice_freedom" && (nums[2] === 4 || nums[7] === 4),
  };
}

/** The headline area. A chosen priority counts only when it is one of the tied areas. */
export function focusFor(result: ScorecardResult, chosen: number | null): Focus {
  if (result.path === "launch_readiness") {
    if (result.strong) return LAUNCH_STRONG;
    if (result.ties.length === 1) return LAUNCH_DOMAINS[result.ties[0]];
    if (chosen !== null && result.ties.includes(chosen)) return LAUNCH_DOMAINS[chosen];
    return {
      name: "Several areas",
      headline: "Several parts of your foundation need attention.",
      body: `Your lowest-scoring areas are ${result.ties.map((i) => LAUNCH_DOMAINS[i].name.toLowerCase()).join(", ")}. Choose one area to focus on first.`,
      actions: ["Review the areas that scored lowest.", "Choose a practical task in one area.", "Set a date to review your progress before taking the next step."],
    };
  }
  if (result.strong) return FREEDOM_STRONG;
  if (result.ties.length === 1) return FREEDOM_DOMAINS[result.ties[0]];
  if (chosen !== null && result.ties.includes(chosen)) return FREEDOM_DOMAINS[chosen];
  return FREEDOM_MULTIPLE;
}

export function domainsFor(path: AssessmentPath): readonly Focus[] {
  return path === "launch_readiness" ? LAUNCH_DOMAINS : FREEDOM_DOMAINS;
}

/** The priority explanation; a multi-way tie lists each tied area, as on the results screen. */
export function priorityExplanation(result: ScorecardResult, focus: Focus): string {
  if (result.path === "practice_freedom" && focus === FREEDOM_MULTIPLE) {
    return [focus.body, ...result.ties.map((i) => `${FREEDOM_DOMAINS[i].name}: ${FREEDOM_DOMAINS[i].body}`)].join(" ");
  }
  return focus.body;
}

/* --------------------------------------------------------------- submission */

const NAME_SHAPE = /^\p{L}[\p{L}\p{M}'’.\- ]*$/u;
const LINK_SHAPE = /\.\p{L}{2,}/u;
const SOURCE_VALUE = z
  .string()
  .max(100)
  .transform((v) => v.replace(/[^\w.\-+ ]/g, "").trim().slice(0, 100));

const leadSchema = z.object({
  event_id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  first_name: z.string().max(200),
  email: z.string().trim().email().max(254),
  marketing_consent: z.boolean().optional(),
  source: z
    .object({
      utm_source: SOURCE_VALUE.optional(),
      utm_medium: SOURCE_VALUE.optional(),
      utm_campaign: SOURCE_VALUE.optional(),
      utm_content: SOURCE_VALUE.optional(),
      utm_term: SOURCE_VALUE.optional(),
    })
    .optional(),
});

export interface ScorecardLead {
  eventId: string;
  firstName: string;
  email: string;
  marketingConsent: boolean;
  source: Record<string, string>;
}

export function readScorecardLead(raw: unknown): ScorecardLead | { problem: string } {
  const parsed = leadSchema.safeParse(raw);
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    if (fields.email) return { problem: "Please enter a valid email address." };
    if (fields.first_name) return { problem: "Please enter your first name." };
    return { problem: "Please enter your first name and a valid email address." };
  }
  const firstName = parsed.data.first_name.trim().replace(/\s+/g, " ");
  if (!firstName) return { problem: "Please enter your first name." };
  if (firstName.length > MAX_FIRST_NAME_CHARS || !NAME_SHAPE.test(firstName) || LINK_SHAPE.test(firstName)) {
    return { problem: "Please enter just your first name." };
  }
  const source = Object.fromEntries(Object.entries(parsed.data.source ?? {}).filter(([, v]) => typeof v === "string" && v !== "")) as Record<string, string>;
  return {
    eventId: parsed.data.event_id,
    firstName,
    email: parsed.data.email.toLowerCase(),
    marketingConsent: parsed.data.marketing_consent === true,
    source,
  };
}

const STAGE_KEYS = ["launch", "new", "solo", "hire", "team"] as const;
const CEO_KEYS = ["revenue", "operations", "capacity", "team", "ceo"] as const;
const SUPPORT_KEYS = ["starter", "niche", "rate", "tracker", "planner", "bundle", "flow", "systems", "none"] as const;

const completeSchema = z.object({
  lead_token: z.string().regex(/^[A-Za-z0-9_-]{20,80}$/),
  stage: z.enum(STAGE_KEYS),
  ceo_priority: z.enum(CEO_KEYS).nullable().optional(),
  answers: z.array(z.number().int().min(0).max(4)).length(8),
  support: z.enum(SUPPORT_KEYS).nullable().optional(),
  chosen_priority: z.number().int().min(0).max(3).nullable().optional(),
});

export interface ScorecardCompletion {
  leadToken: string;
  stage: ScorecardStage;
  ceoPriority: CeoPriority | null;
  path: AssessmentPath;
  journey: Journey;
  answers: number[];
  support: SupportChoice;
  chosenPriority: number | null;
  result: ScorecardResult;
}

/** Validates a completion and derives path, journey and scores from the answers alone. */
export function readScorecardCompletion(raw: unknown): ScorecardCompletion | { problem: string } {
  const parsed = completeSchema.safeParse(raw);
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    if (fields.lead_token) return { problem: "Please start the Scorecard again." };
    if (fields.stage) return { problem: "Please choose the stage that describes your practice." };
    return { problem: "Please answer all eight questions to see your results." };
  }
  const stage = parsed.data.stage;
  const ceoPriority = isCeoStage(stage) ? (parsed.data.ceo_priority ?? null) : null;
  if (isCeoStage(stage) && !ceoPriority) return { problem: "Please choose your biggest priority for this next season." };
  const path: AssessmentPath = isLaunchStage(stage) ? "launch_readiness" : "practice_freedom";
  const result = scoreScorecard(path, parsed.data.answers);
  if (!result) return { problem: "Please answer all eight questions to see your results." };
  const allowed = (path === "launch_readiness" ? LAUNCH_SUPPORT : FREEDOM_SUPPORT).map(([k]) => k);
  const support = (parsed.data.support ?? "none") as SupportChoice;
  if (!allowed.includes(support)) return { problem: "Please choose one of the listed support options." };
  const chosen = parsed.data.chosen_priority ?? null;
  return {
    leadToken: parsed.data.lead_token,
    stage,
    ceoPriority,
    path,
    journey: journeyFor(stage, ceoPriority),
    answers: parsed.data.answers,
    support,
    chosenPriority: chosen !== null && result.ties.length > 1 && result.ties.includes(chosen) ? chosen : null,
    result,
  };
}

export function newToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The stored completion fields (merged into the started row's data). No client score survives. */
export function completionData(c: ScorecardCompletion, now: Date): Record<string, unknown> {
  const domains = domainsFor(c.path);
  const focus = focusFor(c.result, c.chosenPriority);
  const product = productFor(c);
  const data: Record<string, unknown> = {
    status: "completed",
    completed_at: now.toISOString(),
    stage: c.stage,
    ceo_priority: c.ceoPriority ?? "",
    assessment_path: c.path,
    suggested_journey: c.journey,
    recommended_programs: recommendedPrograms(c.journey).join(", "),
    total: c.result.total,
    scores: domains.map((d, i) => `${d.name} ${c.result.scores[i]}/8`).join("; "),
    priority: focus.name,
    priority_areas: c.result.ties.map((i) => domains[i].name).join(", "),
    chosen_priority: c.chosenPriority === null ? "" : domains[c.chosenPriority].name,
    strong: c.result.strong,
    uncertain: c.result.uncertain,
    support: c.support,
    product: product?.title ?? "",
  };
  c.answers.forEach((a, i) => {
    data[`q${i + 1}`] = a + 1;
  });
  return data;
}

/**
 * Offer or product slugs that mean the visitor already owns the support choice's
 * resource (matched on the granted offer, or any product that offer delivers).
 */
export const PRODUCT_OWNERSHIP_SLUGS: Record<string, readonly string[]> = {
  starter: ["private-practice-starter-suite"],
  niche: ["not-everyones-therapist-review", "therapist-niche-clarity-accelerator"],
  rate: ["ramp-up-rate-formula"],
  tracker: ["business-tracker", "ceo-business-bundle-2027"],
  planner: ["business-planner-2027", "ceo-business-bundle-2027"],
  bundle: ["ceo-business-bundle-2027"],
};

/** The paid resource for the support choice, only on a path it is offered on. */
export function productFor(c: Pick<ScorecardCompletion, "support" | "path">): { title: string; url: string; paragraph: string } | null {
  if (c.support === "starter" && c.path !== "launch_readiness") return null;
  if (c.support === "tracker" && c.path !== "practice_freedom") return null;
  return PRODUCT_LOOKUP[c.support] ?? null;
}

/* ---------------------------------------------------------- results email */

function button(label: string, url: string, primary: boolean): string {
  const bg = primary ? "#0F1E3A" : "#5C457D";
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr>` +
    `<td style="border-radius:10px;background-color:${bg}">` +
    `<a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 24px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">${escapeHtml(label)}</a>` +
    `</td></tr></table>`
  );
}

export function greetingFirst(firstName: string): string {
  return firstName.trim() || "there";
}

/** PFS-00A (launch readiness) or PFS-00B (practice freedom). Null when the result is not whole (held). */
export function scorecardResultsEmail(input: {
  firstName: string;
  result: ScorecardResult;
  chosenPriority: number | null;
  resultsUrl: string;
  siteUrl: string;
}): { templateId: "PFS-00A" | "PFS-00B"; subject: string; preheader: string; text: string; html: string } | null {
  const { result } = input;
  if (result.scores.length !== 4 || result.total !== result.scores.reduce((a, b) => a + b, 0)) return null;
  if (!result.scores.every((s) => Number.isInteger(s) && s >= 2 && s <= 8)) return null;
  const launch = result.path === "launch_readiness";
  const first = greetingFirst(input.firstName);
  const domains = domainsFor(result.path);
  const focus = focusFor(result, input.chosenPriority);
  const explanation = priorityExplanation(result, focus);
  const pdfFallback = "You can print or save your plan as a PDF from your results page.";

  const subject = launch
    ? `${first}, your Practice Launch Readiness Score is ${result.total}/32`
    : `${first}, your Practice Freedom Score is ${result.total}/32`;
  const preheader = launch
    ? "Here's what to work on before your practice's next milestone."
    : "Your four scores and the part of your practice that deserves your attention first.";
  const scoreLine = launch
    ? `Your Practice Launch Readiness Score is ${result.total} out of 32.`
    : `Your Practice Freedom Score is ${result.total} out of 32.`;
  const breakdownLead = launch ? "Here's how your answers break down:" : "Here's how your practice looks based on the answers you shared:";
  const stepsLead = launch ? "Here are your three next steps:" : "Start with these three decisions:";
  const closing = launch
    ? "You don't have to have every answer before you start planning. What matters is knowing what needs your attention first."
    : "You built a practice. Now you get to decide whether the way it's operating still supports the life you want.";
  const resultsLabel = launch ? "View My Launch Results" : "View My Scorecard Results";
  const disclaimer = launch
    ? "Your results reflect your answers today. They're a planning tool, not a determination that you are legally, financially or professionally ready to open."
    : "Your score is a reflection of your answers, not a grade, diagnosis, or financial review.";
  const rows = domains.map((d, i) => `${d.name}: ${result.scores[i]}/8`);
  const signOff = ["To Your Success,", "Yvette Howard, LCSW", "Founder, Boss Clinician"];
  const uncertainty = result.uncertain
    ? "An “I don’t know” answer was scored as 2 to flag an information gap, not to establish a business problem."
    : "";

  const text = [
    `Hey ${first},`,
    "",
    scoreLine,
    "",
    breakdownLead,
    ...rows.map((r) => `- ${r}`),
    "",
    `Your priority: ${focus.headline}`,
    "",
    explanation,
    ...(uncertainty ? ["", uncertainty] : []),
    "",
    stepsLead,
    ...focus.actions.map((a, i) => `${i + 1}. ${a}`),
    "",
    closing,
    "",
    `${resultsLabel}: ${input.resultsUrl}`,
    pdfFallback,
    ...(launch ? [] : ["", `Get My Free Practice Freedom Workbook: ${LINKS.workbook}`, "Open the workbook and download a copy for your own use."]),
    "",
    disclaimer,
    "",
    ...signOff,
  ].join(NL);

  const html = [
    `<p>Hey ${escapeHtml(first)},</p>`,
    `<p>Your ${launch ? "Practice Launch Readiness" : "Practice Freedom"} Score is <strong>${result.total} out of 32</strong>.</p>`,
    `<p>${escapeHtml(breakdownLead)}</p>`,
    `<ul>${rows.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`,
    `<p><strong>Your priority: ${escapeHtml(focus.headline)}</strong></p>`,
    `<p>${escapeHtml(explanation)}</p>`,
    ...(uncertainty ? [`<p>${escapeHtml(uncertainty)}</p>`] : []),
    `<p>${escapeHtml(stepsLead)}</p>`,
    `<ol>${focus.actions.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ol>`,
    `<p>${escapeHtml(closing)}</p>`,
    button(resultsLabel, input.resultsUrl, true),
    `<p style="font-size:14px">${escapeHtml(pdfFallback)}</p>`,
    ...(launch
      ? []
      : [button("Get My Free Practice Freedom Workbook", LINKS.workbook, false), `<p>Open the workbook and download a copy for your own use.</p>`]),
    `<p style="font-size:13px;color:#5C457D">${escapeHtml(disclaimer)}</p>`,
    `<p>${signOff.map(escapeHtml).join("<br>")}</p>`,
  ].join(NL);

  return {
    templateId: launch ? "PFS-00A" : "PFS-00B",
    subject,
    preheader,
    text,
    html: brandEmailHtml({
      html,
      text,
      subject,
      preheader,
      siteUrl: input.siteUrl,
      receiptReason: "You requested your Practice Freedom Scorecard results from",
    }),
  };
}

export function resultsUrlFor(token: string, siteUrl: string = env.publicSiteUrl): string {
  return `${siteUrl.replace(/\/+$/, "")}${SCORECARD_RESULTS_PATH}/${token}`;
}

/** Sends the requested results and says truthfully whether they went. Not marketing: no consent needed. */
export async function sendScorecardResults(input: {
  email: string;
  firstName: string;
  result: ScorecardResult;
  chosenPriority: number | null;
  resultsToken: string;
  submissionId: number;
  contactId: number | null;
}): Promise<boolean> {
  const suppressed = await pool.query(`SELECT 1 FROM email_suppressions WHERE email = $1`, [input.email]);
  if (suppressed.rows[0]) return false;
  const sends = await pool.query<{ to_address: string; total: string }>(
    `SELECT count(*) FILTER (WHERE to_email = $1)::text AS to_address, count(*)::text AS total
       FROM email_messages WHERE topic = $2 AND created_at > now() - interval '24 hours'`,
    [input.email, SCORECARD_EMAIL_TOPIC],
  );
  if (Number(sends.rows[0]?.to_address ?? 0) >= MAX_SENDS_PER_ADDRESS_PER_DAY) return false;
  if (Number(sends.rows[0]?.total ?? 0) >= MAX_SENDS_PER_DAY) {
    // eslint-disable-next-line no-console
    console.error(`[freedom-scorecard] the daily ceiling of ${MAX_SENDS_PER_DAY} result emails was reached`);
    return false;
  }
  const email = scorecardResultsEmail({
    firstName: input.firstName,
    result: input.result,
    chosenPriority: input.chosenPriority,
    resultsUrl: resultsUrlFor(input.resultsToken),
    siteUrl: env.publicSiteUrl,
  });
  if (!email) {
    // eslint-disable-next-line no-console
    console.error(`[freedom-scorecard] result email held for submission ${input.submissionId}: incomplete result`);
    return false;
  }
  const { templateId: _templateId, ...message } = email;
  const outcome = await sendMail({
    to: input.email,
    ...message,
    replyTo: (await marketingSettings()).replyTo || undefined,
    topic: SCORECARD_EMAIL_TOPIC,
    sourceId: input.submissionId,
    contactId: input.contactId,
  });
  return outcome.sent;
}

/* ------------------------------------------------- promotional enrollment */

/** Contact custom fields the draft sequences read as `{{custom.scorecard_*}}`. */
export function scorecardMergeFields(c: ScorecardCompletion): Record<string, string> {
  const focus = focusFor(c.result, c.chosenPriority);
  const product = productFor(c);
  const supportLabel = [...LAUNCH_SUPPORT, ...FREEDOM_SUPPORT].find(([k]) => k === c.support)?.[1] ?? "";
  return {
    scorecard_priority_name: focus === FREEDOM_MULTIPLE || focus.name === "Several areas" ? "your selected focus area" : focus.name.toLowerCase(),
    scorecard_journey: c.journey,
    scorecard_stage: c.stage,
    scorecard_support: c.support,
    scorecard_support_readable: product ? supportLabel.toLowerCase() : "",
    scorecard_product_title: product?.title ?? "",
    scorecard_product_url: product?.url ?? "",
    scorecard_product_paragraph: product?.paragraph ?? "",
  };
}

export type ScorecardResourceOutcome = "enrolled" | "no_product" | "no_consent" | "sequence_off" | "already_enrolled" | "applied" | "owns_product";

/** Pure: whether the Day 11 resource email may start, in check order. */
export function scorecardResourceDecision(f: {
  hasProduct: boolean;
  consented: boolean;
  subscribed: boolean;
  sequenceActive: boolean;
  alreadyEnrolled: boolean;
  applied: boolean;
  ownsProduct: boolean;
}): ScorecardResourceOutcome {
  if (!f.hasProduct) return "no_product";
  if (!f.consented || !f.subscribed) return "no_consent";
  if (!f.sequenceActive) return "sequence_off";
  if (f.alreadyEnrolled) return "already_enrolled";
  if (f.applied) return "applied";
  if (f.ownsProduct) return "owns_product";
  return "enrolled";
}

type Queryable = { query: typeof pool.query };

/**
 * Why the resource email must not go to this contact, or null. Shared by
 * enrollment and the send-time re-check: the Boardroom application, or an
 * active grant to the matched resource (support read from the merge field).
 */
export async function scorecardResourceExclusion(
  db: Queryable,
  contactId: number,
  email: string,
  support: string,
): Promise<"applied" | "owns_product" | null> {
  const applied = await db.query(
    `SELECT 1 FROM form_submissions s JOIN forms f ON f.id = s.form_id
      WHERE f.slug = ANY($1::text[]) AND (s.contact_id = $2 OR lower(s.email) = lower($3)) LIMIT 1`,
    [SCORECARD_STOP_FORM_SLUGS, contactId, email],
  );
  if (applied.rows[0]) return "applied";
  const slugs = PRODUCT_OWNERSHIP_SLUGS[support] ?? [];
  if (slugs.length === 0) return null;
  const owned = await db.query(
    `SELECT 1 FROM access_grants g JOIN members m ON m.id = g.member_id JOIN offers o ON o.id = g.offer_id
      WHERE g.status = 'active' AND (g.expires_at IS NULL OR g.expires_at > now())
        AND (m.contact_id = $2 OR lower(m.email::text) = lower($3))
        AND (o.slug = ANY($1::text[]) OR EXISTS (SELECT 1 FROM offer_products op JOIN products p ON p.id = op.product_id
                                                  WHERE op.offer_id = o.id AND p.slug = ANY($1::text[])))
      LIMIT 1`,
    [slugs, contactId, email],
  );
  return owned.rows[0] ? "owns_product" : null;
}

/**
 * PFS-R01: once per contact ever, timed from completion (email delay 11 days).
 * Independent of the journey: no competing/one-journey check, and the journey's
 * checks ignore this track. Run after enrollScorecardFollowup.
 */
export async function enrollScorecardResource(input: {
  contactId: number;
  completion: ScorecardCompletion;
  consented: boolean;
  completedAt: Date;
  mergeFields: Record<string, string>;
}): Promise<ScorecardResourceOutcome> {
  const hasProduct = productFor(input.completion) !== null;
  if (!hasProduct || !input.consented) {
    return scorecardResourceDecision({ hasProduct, consented: input.consented, subscribed: true, sequenceActive: true, alreadyEnrolled: false, applied: false, ownsProduct: false });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(236, $1)", [input.contactId]);
    const contact = (
      await client.query<{ email_marketing_status: string; email: string }>(`SELECT email_marketing_status, email FROM contacts WHERE id = $1`, [
        input.contactId,
      ])
    ).rows[0];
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
        [SCORECARD_RESOURCE_SEQUENCE_SLUG],
      )
    ).rows[0];
    const first = sequence
      ? (
          await client.query<{ position: number; delay_minutes: number }>(
            `SELECT position, delay_minutes FROM sequence_emails WHERE sequence_id = $1 AND enabled ORDER BY position LIMIT 1`,
            [sequence.id],
          )
        ).rows[0]
      : undefined;
    const alreadyEnrolled =
      !!sequence &&
      !!(await client.query(`SELECT 1 FROM sequence_subscriptions WHERE sequence_id = $1 AND contact_id = $2`, [sequence.id, input.contactId])).rows[0];
    const exclusion =
      contact && sequence && first && !alreadyEnrolled
        ? await scorecardResourceExclusion(client, input.contactId, contact.email, input.completion.support)
        : null;
    const outcome = scorecardResourceDecision({
      hasProduct,
      consented: input.consented,
      subscribed: contact?.email_marketing_status === "subscribed",
      sequenceActive: !!sequence && !!first,
      alreadyEnrolled,
      applied: exclusion === "applied",
      ownsProduct: exclusion === "owns_product",
    });
    if (outcome !== "enrolled" || !sequence || !first) {
      await client.query("COMMIT");
      return outcome;
    }
    await client.query(`UPDATE contacts SET custom_fields = custom_fields || $2::jsonb, updated_at = now() WHERE id = $1`, [
      input.contactId,
      JSON.stringify(input.mergeFields),
    ]);
    const dueAt = nextSendAt(input.completedAt, first.delay_minutes, {
      skipWeekends: sequence.skip_weekends,
      windowStartMinute: sequence.send_window_start_minute,
      windowEndMinute: sequence.send_window_end_minute,
      timezone: sequence.timezone || "America/Los_Angeles",
      sendAtMinute: sequence.send_at_minute,
    });
    await client.query(
      `INSERT INTO sequence_subscriptions (sequence_id, contact_id, status, position, next_send_at, entered_at)
       VALUES ($1, $2, 'active', $3, $4, $5) ON CONFLICT (sequence_id, contact_id) DO NOTHING`,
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

export type ScorecardFollowupOutcome =
  | "enrolled"
  | "no_consent"
  | "sequence_off"
  | "already_enrolled"
  | "applied"
  | "member"
  | "competing"
  | "no_contact";

/**
 * Starts the journey's promotional sequence for one completion, or says why
 * not. Never exits anybody's other run: any live run (Practice Prep, Club,
 * masterclass, quiz follow-ups, onboarding) wins, and the visitor gets the
 * requested results only. Same advisory lock (236, contact) as the other
 * acquisition paths, so two completions cannot both enroll.
 */
export async function enrollScorecardFollowup(input: {
  contactId: number;
  journey: Journey;
  consented: boolean;
  completedAt: Date;
  mergeFields: Record<string, string>;
}): Promise<ScorecardFollowupOutcome> {
  if (!input.consented) return "no_consent";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(236, $1)", [input.contactId]);
    const contact = (
      await client.query<{ email_marketing_status: string; email: string }>(`SELECT email_marketing_status, email FROM contacts WHERE id = $1`, [
        input.contactId,
      ])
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
        [SCORECARD_SEQUENCE_SLUGS[input.journey]],
      )
    ).rows[0];
    if (!sequence) {
      await client.query("COMMIT");
      return "sequence_off";
    }
    // One scorecard journey per person, ever: a repeat never restarts or adds a track.
    const existing = await client.query(
      `SELECT 1 FROM sequence_subscriptions s JOIN email_sequences q ON q.id = s.sequence_id
        WHERE s.contact_id = $1 AND q.slug = ANY($2::text[]) LIMIT 1`,
      [input.contactId, Object.values(SCORECARD_SEQUENCE_SLUGS)],
    );
    if (existing.rows[0]) {
      await client.query("COMMIT");
      return "already_enrolled";
    }
    const applied = await client.query(
      `SELECT 1 FROM form_submissions s JOIN forms f ON f.id = s.form_id
        WHERE f.slug = ANY($1::text[]) AND (s.contact_id = $2 OR lower(s.email) = lower($3)) LIMIT 1`,
      [SCORECARD_STOP_FORM_SLUGS, input.contactId, contact.email],
    );
    if (applied.rows[0]) {
      await client.query("COMMIT");
      return "applied";
    }
    const member = await client.query(
      `SELECT 1 FROM access_grants g JOIN members m ON m.id = g.member_id JOIN offers o ON o.id = g.offer_id
        WHERE o.slug = ANY($1::text[]) AND g.status = 'active' AND (g.expires_at IS NULL OR g.expires_at > now())
          AND (m.contact_id = $2 OR lower(m.email::text) = lower($3)) LIMIT 1`,
      [SCORECARD_STOP_OFFER_SLUGS, input.contactId, contact.email],
    );
    if (member.rows[0]) {
      await client.query("COMMIT");
      return "member";
    }
    const competing = await client.query(
      `SELECT 1 FROM sequence_subscriptions s JOIN email_sequences q ON q.id = s.sequence_id
        WHERE s.contact_id = $1 AND s.sequence_id <> $2 AND s.status IN ('active', 'paused') AND q.status = 'active' AND q.slug <> $3 LIMIT 1`,
      [input.contactId, sequence.id, SCORECARD_RESOURCE_SEQUENCE_SLUG],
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
    await client.query(`UPDATE contacts SET custom_fields = custom_fields || $2::jsonb, updated_at = now() WHERE id = $1`, [
      input.contactId,
      JSON.stringify(input.mergeFields),
    ]);
    const dueAt = nextSendAt(input.completedAt, first.delay_minutes, {
      skipWeekends: sequence.skip_weekends,
      windowStartMinute: sequence.send_window_start_minute,
      windowEndMinute: sequence.send_window_end_minute,
      timezone: sequence.timezone || "America/Los_Angeles",
      sendAtMinute: sequence.send_at_minute,
    });
    await client.query(
      `INSERT INTO sequence_subscriptions (sequence_id, contact_id, status, position, next_send_at, entered_at)
       VALUES ($1, $2, 'active', $3, $4, $5) ON CONFLICT (sequence_id, contact_id) DO NOTHING`,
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
