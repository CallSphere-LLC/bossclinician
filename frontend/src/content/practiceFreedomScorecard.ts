/**
 * The Practice Freedom Scorecard (v5, Yvette 15 Dec 2026), which replaced the
 * Practice Freedom Audit on /practice-freedom-audit (same address, same SEO
 * canonical). Questions, scoring, routing and result copy are hers, from
 * Practice_Freedom_Scorecard_v5.html.
 *
 * The block between the SHARED markers is a copy of
 * backend/src/services/practiceFreedomScorecard.ts, which scores again on the
 * server; backend practiceFreedomScorecard.test.ts fails if the two drift.
 * This file has no imports so that test can load it.
 */

export const SCORECARD_PATH = "/practice-freedom-audit";
/** Nicer name, kept only as an alias that redirects to SCORECARD_PATH. */
export const SCORECARD_ALIAS_PATH = "/practice-freedom-scorecard";
export const SCORECARD_RESULTS_PATH = "/practice-freedom-audit/results";
export const RESOURCE_HUB_SUPPORT_HREF = "/resource-hub#practice-support";
export const SCORECARD_CONSENT_TEXT =
  "Yes! I’d love personalized business strategies, resources and offers from Boss Clinician to help me build a practice that supports my life. (Optional. Unsubscribe anytime.)";

export const LINKS = {
  workbook: "https://drive.google.com/file/d/1uDxDAeUsVj16F51Di6dd3hYV7GmLA7MZ/view?usp=sharing",
  club: "/club",
  practicePrep: "/practicepreptraining",
  lounge: "/lounge",
  boardroom: "/boardroom",
  privacy: "/privacy-policy",
} as const;

// SHARED-START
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
// SHARED-END

/** Card copy for the paid resources (v5 PRODUCTS). Published prices as reviewed 15 Dec 2026. */
export const PRODUCT_CARDS: Record<string, { description: string; benefits: string[]; price: string; image: string; alt: string }> = {
  starter: { description: "Turn the research you’ve been doing into your first concrete decisions about launching your practice and attracting clients.", benefits: ["From Employee to Business Owner", "Choosing Your Niche & Business Model", "First 3 Clients Blueprint and implementation worksheets"], price: "$27", image: "/images/scorecard/starter.webp", alt: "Official Starter Suite product artwork showing the course, three lessons and implementation worksheets" },
  niche: { description: "Stop blending in with every directory profile that lists anxiety, depression and trauma. Clarify your niche and communicate the work you want to be known for.", benefits: ["Self-paced niche and positioning training", "ALIGN Workbook", "Ideal Client Identifier"], price: "$67", image: "/images/scorecard/niche.webp", alt: "Not Everyone’s Therapist course, Ideal Client Identifier and ALIGN Workbook mockup" },
  rate: { description: "Use your own numbers — not someone else’s rate — to explore private-pay pricing that fits your practice and availability.", benefits: ["Rate-setting blueprint", "Rate and comparison calculators", "Ramp-Up Revenue Workbook"], price: "$97", image: "/images/scorecard/rate.webp", alt: "Ramp-Up Rate Formula pricing course, calculator and workbook mockup" },
  tracker: { description: "Get your business numbers in one organized place so you can stop guessing what the practice collected, spent and kept.", benefits: ["Editable Google Sheets tracker", "Quick-Start Guide", "Business performance and deadline tracking"], price: "$97", image: "/images/scorecard/tracker.webp", alt: "Illustrative Business Tracker dashboard device mockup with actual Quick-Start Guide artwork" },
  planner: { description: "Translate your business priorities into practical goals, weekly actions and monthly reviews.", benefits: ["2027 Business Planner", "Goal and priority planning", "Monthly reflection tools"], price: "$37", image: "/images/scorecard/planner.webp", alt: "2027 Business Planner mockup using the original planner cover" },
  bundle: { description: "Put your business priorities and numbers side by side to see where your energy and money are going.", benefits: ["2027 Business Planner", "Editable Business Tracker", "Quick-Start Guide"], price: "$117", image: "/images/scorecard/bundle.webp", alt: "CEO Business Bundle mockup with original Business Planner cover and illustrative tracker dashboard" },
};

export const PRODUCT_NOTE = "One-time purchase. Confirm current pricing on the product page.";

/** The paid resource for a support choice on a path, or null (flow / systems / none, or off-path). */
export function productFor(support: SupportChoice, path: AssessmentPath): { title: string; url: string; paragraph: string } | null {
  if (support === "starter" && path !== "launch_readiness") return null;
  if (support === "tracker" && path !== "practice_freedom") return null;
  return PRODUCT_LOOKUP[support] ?? null;
}

/** Site-relative product links (the lookup holds the absolute www URLs the emails use). */
export function siteHref(url: string): string {
  return url.replace(/^https:\/\/www\.bossclinician\.com/, "");
}
