/**
 * /practice-freedom-audit (sheet row 264): Yvette's "Interactive Practice
 * Freedom Audit" developer guide, 26-27 Nov 2026.
 *
 * Questions, scoring and result copy are hers, verbatim. The same words and the
 * same arithmetic live in backend/src/services/practiceFreedomAudit.ts, which
 * re-scores an emailed copy on the server; that file's test fails if the two
 * drift apart.
 *
 * FREEDOM_AUDIT_PUBLISHED keeps the page `noindex` until it is approved. The
 * page is reachable by URL for owner review but linked from nowhere. Linking it
 * from the Resource Hub is a separate switch (content/resourceHubRelease.ts).
 */

/** Flip to true once Yvette approves the page: drops `noindex`. */
export const FREEDOM_AUDIT_PUBLISHED = false;

/**
 * The Not Everyone's Therapist sales page (row 262) may still be behind a
 * preview. Until this is true the "clearer niche or messaging" support choice
 * routes to the free masterclass only.
 */
export const NET_OFFER_LINK_ENABLED = false;

export const FREEDOM_AUDIT_PATH = "/practice-freedom-audit";
export const FREEDOM_MASTERCLASS_PATH = "/freedom-masterclass";
/** Aspirants go to the free Club training (bossclinician.com/practicepreptraining). */
export const PRACTICE_PREP_PATH = "/practicepreptraining";

export type FreedomCategoryKey = "capacity" | "income" | "dependence" | "future_fit";

export const FREEDOM_AUDIT_CATEGORIES: readonly { key: FreedomCategoryKey; title: string; block: string }[] = [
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

export const FREEDOM_AUDIT_QUESTIONS: readonly {
  text: string;
  answers: readonly [string, string, string, string];
  allowsUnknown: boolean;
}[] = [
  { text: "How sustainable is your current workload?", answers: ["Cannot maintain much longer", "Frequently drained", "Manageable but would prefer adjustments", "Sustainable long term"], allowsUnknown: false },
  { text: "How closely does your current workweek match your preferred schedule?", answers: ["Not at all", "Somewhat", "Mostly", "Very closely"], allowsUnknown: false },
  { text: "If you reduced your weekly sessions, what would happen financially?", answers: ["Could not cover expenses", "Significant pressure", "Manageable adjustments", "Comfortable with a realistic plan"], allowsUnknown: true },
  { text: "How does taking a week off feel financially?", answers: ["Almost impossible", "Stressful", "Manageable", "Comfortable"], allowsUnknown: false },
  { text: "If you stepped away for seven days, what happens to routine business operations?", answers: ["Mostly stop", "Several responsibilities pile up", "A few still require me", "Appropriate coverage is in place"], allowsUnknown: false },
  { text: "How dependent is marketing and referral activity on your personal involvement?", answers: ["Almost entirely", "Mostly", "Somewhat", "Very little"], allowsUnknown: false },
  { text: "How closely does your practice support your long-term lifestyle goals?", answers: ["Not at all", "Somewhat", "Mostly", "Very closely"], allowsUnknown: false },
  { text: "Could your practice adapt if you wanted fewer clinical hours?", answers: ["Not with current model", "Major changes needed", "Some adjustments needed", "Realistic plan in place"], allowsUnknown: true },
];

export const UNKNOWN_ANSWER = "unknown" as const;
export const UNKNOWN_LABEL = "I don’t know";
export type FreedomAnswer = 1 | 2 | 3 | 4 | typeof UNKNOWN_ANSWER;

export interface FreedomAuditResult {
  scores: number[];
  total: number;
  minima: number[];
  aligned: boolean;
  uncertain: boolean;
}

/** Same contract as the server: 1-4 each, "I don't know" (Q3/Q8 only) = 2, null if anything is missing. */
export function scoreFreedomAudit(answers: readonly (FreedomAnswer | null)[]): FreedomAuditResult | null {
  if (answers.length !== FREEDOM_AUDIT_QUESTIONS.length) return null;
  const values: number[] = [];
  for (let i = 0; i < answers.length; i++) {
    const a = answers[i];
    if (a === UNKNOWN_ANSWER) {
      if (!FREEDOM_AUDIT_QUESTIONS[i].allowsUnknown) return null;
      values.push(2);
    } else if (typeof a === "number" && a >= 1 && a <= 4) values.push(a);
    else return null;
  }
  const scores = FREEDOM_AUDIT_CATEGORIES.map((_, i) => values[2 * i] + values[2 * i + 1]);
  const total = scores.reduce((x, y) => x + y, 0);
  const min = Math.min(...scores);
  return {
    scores,
    total,
    minima: scores.flatMap((s, i) => (s === min ? [i] : [])),
    aligned: min >= 7,
    uncertain: answers[2] === UNKNOWN_ANSWER || answers[7] === UNKNOWN_ANSWER,
  };
}

export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export type FreedomStage = "launch" | "solo" | "first_hire" | "existing_team";
export type FreedomSupportChoice = "niche" | "profile" | "rates" | "referrals" | "systems" | "unsure";

export const FREEDOM_AUDIT = {
  seoTitle: "Practice Freedom Audit | Boss Clinician",
  seoDescription:
    "Eight questions on capacity, income, dependence and future fit. See where your private practice may need your attention first.",
  title: "Practice Freedom Audit",
  sub: "Eight questions about your capacity, income, dependence and future fit. Your results appear on this page right away. No email or purchase needed.",
  stage: {
    heading: "Which describes your practice right now?",
    options: [
      { value: "launch", label: "I’m preparing to launch my practice" },
      { value: "solo", label: "I’m a solo practice owner" },
      { value: "first_hire", label: "I’m planning my first hire" },
      { value: "existing_team", label: "I already have a team" },
    ] as { value: FreedomStage; label: string }[],
    launchNote: "The free Practice Prep Training is built for the stage you’re in. We’ll take you there next.",
    start: "Start the audit",
    launchCta: "Go to the free training",
  },
  quiz: {
    back: "Back",
    next: "Next",
    finish: "See my results",
    chooseFirst: "Please choose an answer to continue.",
    group: "Answers",
  },
  results: {
    heading: "Your Practice Freedom Audit results",
    totalLabel: "Total",
    aligned:
      "Your practice appears aligned in several areas. Choose one area you want to protect or refine as your goals evolve.",
    introLead: "Your answers suggest that",
    introTail: "may deserve a closer look.",
    introTie: "If more than one area is listed, choose the one that feels most relevant right now.",
    choosePriority: "Which area feels most relevant right now?",
    uncertainty:
      "An “I don’t know” response was scored as 2 to flag an area for investigation, not to establish a business problem.",
    closing:
      "You don’t have to fix everything today. Choose one area to explore first and one realistic action you can take this week.",
    disclaimer: "These results reflect your answers, not a financial review or a validated business assessment.",
    retake: "Start over",
  },
  masterclass: {
    heading: "Register for the Free Freedom Masterclass",
    body: "We’ll explore capacity, income, dependence and future fit, so you can begin identifying what needs to change in your practice instead of adding more to your plate.",
    cta: "Register for the Free Freedom Masterclass",
  },
  support: {
    heading: "Which support would help most?",
    sub: "Optional. Nothing to buy: your results are already yours.",
    options: [
      { value: "niche", label: "Clearer niche or messaging" },
      { value: "profile", label: "My directory profile" },
      { value: "rates", label: "Rate decisions" },
      { value: "referrals", label: "Referral relationships" },
      { value: "systems", label: "Systems or team" },
      { value: "unsure", label: "Not sure yet" },
    ] as { value: FreedomSupportChoice; label: string }[],
  },
  email: {
    heading: "Email me a copy",
    sub: "Optional. We’ll send these results to your inbox.",
    firstName: "First name (optional)",
    address: "Email",
    // The approved wording of the /boss-assessment opt-in, unticked by default.
    consent: "Yes, I’d also like Boss Clinician emails with practical business tips, program information, and resources. I understand I can unsubscribe.",
    submit: "Email my results",
    sending: "Sending…",
    sentTo: "Your results are on their way to",
    notSent: "We couldn’t send the email just now. Your results are still on this page.",
    unavailable: "Emailed copies aren’t available right now. Your results are still on this page.",
    privacyLead: "See our",
    privacy: "Privacy Policy",
  },
} as const;

/**
 * Optional offer routing. Links to existing product pages only; prices live on
 * those pages. Not Everyone's Therapist is behind NET_OFFER_LINK_ENABLED.
 * Systems or team goes to The Boardroom only for team stages.
 */
export function supportLink(choice: FreedomSupportChoice, stage: FreedomStage): { label: string; to: string } | null {
  switch (choice) {
    case "niche":
      return NET_OFFER_LINK_ENABLED ? { label: "See Not Everyone’s Therapist", to: "/not-everyones-therapist" } : null;
    case "profile":
      return { label: "See From Profile to Profit", to: "/courses/from-profile-to-profit" };
    case "rates":
      return { label: "See the Ramp-Up Rate Formula", to: "/courses/ramp-up-rate-formula" };
    case "referrals":
      return { label: "See the Provider Partnership Guide", to: "/courses/provider-partnership-guide" };
    case "systems":
      return stage === "first_hire" || stage === "existing_team" ? { label: "See The Boardroom", to: "/boardroom" } : null;
    default:
      return null;
  }
}
