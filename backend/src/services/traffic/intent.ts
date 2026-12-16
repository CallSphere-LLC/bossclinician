/**
 * Visitor Intelligence — explainable intent scoring.
 *
 * A pure function: one visitor's behaviour in → a 0-100 score, a band, and the
 * list of signals that produced it. The signals SUM EXACTLY to the score (caps
 * and multipliers are reported as their own point delta), so the console can
 * show the arithmetic line by line and the owner can see why somebody is "hot".
 *
 * Model (in order):
 *   1. Additive base — path rules (each fires once, capped), numeric tiers,
 *      flags.
 *   2. Base capped at 100 before multipliers, the trim shown as a signal.
 *   3. Multipliers — recency decay, internal surfaces, network penalty
 *      (hosting / VPN), bot.
 *   4. Thin-visit ceiling — a single bounced pageview is cold by construction.
 *
 * Known identity is deliberately NOT scored: it is shown on its own axis, so an
 * existing customer cannot drown out the anonymous stranger reading the pricing
 * page three days running.
 *
 * Totality: never throws, for any input. Every field is coerced in sanitise().
 *
 * Paths are this site's own public routes (frontend/src/App.tsx and the route
 * tables it spreads), weighted by how close each page sits to a purchase.
 */

import type { IntentBand, IntentInput, IntentScore, IntentSignal, OrgType } from "./visitorTypes";

function escapeRoute(route: string): string {
  return route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function exact(route: string): RegExp {
  return new RegExp(`^${escapeRoute(route)}$`, "i");
}
function family(route: string): RegExp {
  return new RegExp(`^${escapeRoute(route)}(?:/.*)?$`, "i");
}

/** Buying-intent surfaces. Each rule fires at most once per visitor. */
export const HIGH_INTENT_PATHS: readonly { re: RegExp; label: string; points: number }[] = [
  // Transacting.
  { re: family("/checkout"), label: "Reached checkout", points: 30 },
  { re: family("/club/checkout"), label: "Opened the Club checkout", points: 30 },
  { re: exact("/cart"), label: "Opened the cart", points: 24 },
  // Asking for a human.
  { re: family("/book-a-call"), label: "Opened book-a-call", points: 26 },
  { re: exact("/apply"), label: "Opened the application", points: 24 },
  { re: exact("/contact"), label: "Opened contact", points: 20 },
  // Offers and programmes.
  { re: family("/services"), label: "Read a service page", points: 18 },
  { re: exact("/club"), label: "Read the Club page", points: 18 },
  { re: exact("/lounge"), label: "Read the Lounge page", points: 18 },
  { re: exact("/boardroom"), label: "Read the Boardroom page", points: 18 },
  { re: family("/retreats"), label: "Read a retreat page", points: 18 },
  { re: exact("/upcoming-retreats"), label: "Browsed upcoming retreats", points: 14 },
  { re: exact("/retreat-interest"), label: "Opened retreat interest", points: 18 },
  { re: family("/courses"), label: "Read a course page", points: 14 },
  { re: exact("/store"), label: "Browsed the store", points: 14 },
  { re: family("/profile-to-profit-group-practice-edition"), label: "Read a programme page", points: 14 },
  { re: exact("/documentationondemand"), label: "Read Documentation on Demand", points: 14 },
  { re: family("/offers"), label: "Read an offer page", points: 16 },
  // Self-qualification.
  { re: family("/practice-quiz"), label: "Took the practice quiz", points: 15 },
  { re: family("/quiz"), label: "Took a quiz", points: 15 },
  { re: exact("/practice-freedom-audit"), label: "Ran the Practice Freedom Scorecard", points: 15 },
  { re: exact("/practice-reset-planner"), label: "Used the reset planner", points: 12 },
  { re: family("/funnel"), label: "Entered a funnel", points: 12 },
  { re: family("/f"), label: "Opened a form", points: 12 },
  // Webinars and events.
  { re: exact("/freedom-masterclass"), label: "Freedom masterclass page", points: 12 },
  { re: exact("/watch-now"), label: "Watched the masterclass", points: 12 },
  { re: family("/events"), label: "Read an event page", points: 10 },
  // Trust and understanding.
  { re: exact("/about"), label: "Read about Yvette", points: 6 },
  { re: exact("/not-everyones-therapist"), label: "Read the manifesto page", points: 6 },
  { re: exact("/terms"), label: "Read the terms", points: 4 },
  // Education — real interest, small commercial weight.
  { re: family("/resources"), label: "Read resources", points: 4 },
  { re: exact("/resource-hub"), label: "Browsed the resource hub", points: 4 },
  { re: exact("/business-essentials"), label: "Read the Business Essentials page", points: 12 },
  { re: family("/downloads"), label: "Opened a download page", points: 6 },
  { re: family("/podcasts"), label: "Listened to the podcast", points: 3 },
  { re: family("/blog"), label: "Read the blog", points: 2 },
  // Partner-shaped, not buyer-shaped.
  { re: exact("/partners"), label: "Partner programme", points: 3 },
];

const PATH_POINT_CAP = 42;

/** Surfaces that mean the visitor is staff — multiplied, not subtracted. */
const INTERNAL_PATHS: readonly { re: RegExp; label: string; factor: number }[] = [
  { re: family("/admin"), label: "Internal admin surface", factor: 0.08 },
];

const MAX_SCORED_PATHS = 250;
const MAX_PATH_CHARS = 512;

function normalisePath(raw: string): string {
  const withoutOrigin = raw.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "");
  const cut = withoutOrigin.split("#")[0]?.split("?")[0] ?? "";
  const collapsed = cut.replace(/\/{2,}/g, "/");
  const trimmed = collapsed.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed.toLowerCase();
}

type Tier = { at: number; points: number };
type NumericRule = {
  key: string;
  label: string;
  value: (i: IntentInput) => number;
  tiers: readonly Tier[];
  detail: (v: number) => string;
};

const NUMERIC_RULES: readonly NumericRule[] = [
  {
    // Coming back on a different day is the strongest organic signal there is.
    key: "active_days",
    label: "Returned across multiple days",
    value: (i) => i.activeDays,
    tiers: [
      { at: 2, points: 10 },
      { at: 3, points: 18 },
      { at: 5, points: 24 },
      { at: 8, points: 28 },
    ],
    detail: (v) => `${v} distinct active day${v === 1 ? "" : "s"}`,
  },
  {
    key: "sessions",
    label: "Multiple separate sessions",
    value: (i) => i.sessions,
    tiers: [
      { at: 2, points: 6 },
      { at: 3, points: 10 },
      { at: 5, points: 14 },
      { at: 8, points: 16 },
    ],
    detail: (v) => `${v} session${v === 1 ? "" : "s"}`,
  },
  {
    key: "page_views",
    label: "Pageview volume",
    value: (i) => i.pageViews,
    tiers: [
      { at: 3, points: 2 },
      { at: 6, points: 4 },
      { at: 12, points: 6 },
      { at: 25, points: 8 },
    ],
    detail: (v) => `${v} pageview${v === 1 ? "" : "s"}`,
  },
  {
    key: "engaged_seconds",
    label: "Sustained reading time",
    value: (i) => i.engagedSeconds,
    tiers: [
      { at: 60, points: 3 },
      { at: 180, points: 6 },
      { at: 600, points: 10 },
      { at: 1800, points: 13 },
    ],
    detail: (v) => `${Math.round(v / 60)} min on pages`,
  },
  {
    key: "pages_completed",
    label: "Read pages to the end",
    value: (i) => i.articlesCompleted,
    tiers: [
      { at: 1, points: 3 },
      { at: 3, points: 6 },
      { at: 6, points: 9 },
    ],
    detail: (v) => `${v} page${v === 1 ? "" : "s"} read to the end`,
  },
  {
    key: "scroll_depth",
    label: "Scrolled deep into a page",
    value: (i) => i.maxScrollPct,
    tiers: [
      { at: 50, points: 2 },
      { at: 80, points: 4 },
      { at: 95, points: 5 },
    ],
    detail: (v) => `${Math.round(v)}% max scroll`,
  },
  {
    key: "cta_clicks",
    label: "Clicked a call-to-action",
    value: (i) => i.ctaClicks,
    tiers: [
      { at: 1, points: 8 },
      { at: 2, points: 11 },
      { at: 4, points: 13 },
    ],
    detail: (v) => `${v} CTA click${v === 1 ? "" : "s"}`,
  },
];

function tierPoints(tiers: readonly Tier[], value: number): number {
  let points = 0;
  for (const tier of tiers) if (value >= tier.at && tier.points > points) points = tier.points;
  return points;
}

type FlagRule = { key: string; label: string; when: (i: IntentInput) => boolean; points: number; detail?: string };

const FLAG_RULES: readonly FlagRule[] = [
  {
    key: "checkout_start",
    label: "Started a checkout",
    when: (i) => i.checkoutStarts > 0,
    points: 16,
    detail: "Created an order at checkout",
  },
  {
    key: "paid_click",
    label: "Arrived from a paid ad",
    when: (i) => i.paidClick,
    points: 5,
    detail: "First touch carried a paid click-id",
  },
  {
    key: "ai_referral",
    label: "Referred by an AI assistant",
    when: (i) => i.channel === "ai_assistant",
    points: 5,
    detail: "First session arrived from an AI assistant",
  },
  {
    key: "long_evaluation",
    label: "Long evaluation window",
    when: (i) => i.activeDays >= 3 && i.daysSinceFirstSeen >= 7,
    points: 6,
    detail: "Repeat visits spread over a week or more",
  },
];

const RECENCY_DECAY: readonly { withinDays: number; factor: number; label: string }[] = [
  { withinDays: 1, factor: 1.0, label: "Active today" },
  { withinDays: 3, factor: 0.97, label: "Active in the last 3 days" },
  { withinDays: 7, factor: 0.9, label: "Active this week" },
  { withinDays: 14, factor: 0.78, label: "Last seen 1-2 weeks ago" },
  { withinDays: 30, factor: 0.6, label: "Last seen 2-4 weeks ago" },
  { withinDays: 60, factor: 0.42, label: "Last seen 1-2 months ago" },
  { withinDays: 90, factor: 0.3, label: "Last seen 2-3 months ago" },
  { withinDays: Number.POSITIVE_INFINITY, factor: 0.2, label: "Last seen over 3 months ago" },
];

/** A Map, so an unknown org type string can never hit Object.prototype. */
const ORG_PENALTY: ReadonlyMap<string, { factor: number; label: string }> = new Map([
  ["hosting", { factor: 0.2, label: "Datacenter / hosting network" }],
  ["vpn_proxy", { factor: 0.35, label: "VPN / anonymiser network" }],
]);

const BOT_FACTOR = 0.02;
const THIN_VISIT_CEILING = 12;
const THIN_VISIT_DWELL_SECONDS = 20;

/** hot ≥ 70 · warm ≥ 45 · cool ≥ 20 · cold < 20. */
export function bandFor(score: number): IntentBand {
  if (score >= 70) return "hot";
  if (score >= 45) return "warm";
  if (score >= 20) return "cool";
  return "cold";
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function count(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.max(0, n) : 0;
}

function sanitise(raw: IntentInput): IntentInput {
  const src: Partial<IntentInput> = raw ?? {};
  const paths: string[] = [];
  if (Array.isArray(src.paths)) {
    for (const p of src.paths) {
      if (typeof p !== "string" || p === "") continue;
      paths.push(p.length > MAX_PATH_CHARS ? p.slice(0, MAX_PATH_CHARS) : p);
      if (paths.length >= MAX_SCORED_PATHS) break;
    }
  }
  return {
    paths,
    pageViews: count(src.pageViews),
    activeDays: count(src.activeDays),
    sessions: count(src.sessions),
    daysSinceLastSeen: count(src.daysSinceLastSeen),
    daysSinceFirstSeen: count(src.daysSinceFirstSeen),
    engagedSeconds: count(src.engagedSeconds),
    maxScrollPct: clamp(count(src.maxScrollPct), 0, 100),
    articlesCompleted: count(src.articlesCompleted),
    ctaClicks: count(src.ctaClicks),
    checkoutStarts: count(src.checkoutStarts),
    channel: typeof src.channel === "string" ? src.channel.trim().toLowerCase() : null,
    paidClick: Boolean(src.paidClick),
    orgType: typeof src.orgType === "string" ? (src.orgType as OrgType) : null,
    isKnownPerson: Boolean(src.isKnownPerson),
    isBot: Boolean(src.isBot),
  };
}

/** Score one visitor. Pure; the returned signals sum exactly to `score`. */
export function scoreIntent(rawInput: IntentInput): IntentScore {
  const input = sanitise(rawInput);
  const signals: IntentSignal[] = [];

  const paths = Array.from(new Set(input.paths.map(normalisePath)));

  let pathPoints = 0;
  for (const [index, rule] of HIGH_INTENT_PATHS.entries()) {
    let firstHit: string | undefined;
    let hits = 0;
    for (const p of paths) {
      if (!rule.re.test(p)) continue;
      hits += 1;
      if (firstHit === undefined) firstHit = p;
    }
    if (hits === 0 || firstHit === undefined) continue;
    pathPoints += rule.points;
    signals.push({
      key: `path:${index}`,
      label: rule.label,
      points: rule.points,
      detail: hits > 1 ? `${firstHit} +${hits - 1} more` : firstHit,
    });
  }
  if (pathPoints > PATH_POINT_CAP) {
    signals.push({
      key: "path_cap",
      label: "Page-breadth cap",
      points: PATH_POINT_CAP - pathPoints,
      detail: `Page signals capped at ${PATH_POINT_CAP}`,
    });
    pathPoints = PATH_POINT_CAP;
  }

  let base = pathPoints;
  for (const rule of NUMERIC_RULES) {
    const value = rule.value(input);
    if (!Number.isFinite(value) || value <= 0) continue;
    const points = tierPoints(rule.tiers, value);
    if (points === 0) continue;
    base += points;
    signals.push({ key: rule.key, label: rule.label, points, detail: rule.detail(value) });
  }
  for (const rule of FLAG_RULES) {
    if (!rule.when(input)) continue;
    base += rule.points;
    signals.push({ key: rule.key, label: rule.label, points: rule.points, detail: rule.detail });
  }

  if (base > 100) {
    signals.push({ key: "score_cap", label: "Score ceiling", points: 100 - base, detail: "Additive signals exceeded 100" });
    base = 100;
  }
  if (base < 0) {
    signals.push({ key: "score_floor", label: "Score floor", points: -base, detail: "Additive signals fell below 0" });
    base = 0;
  }
  let running = Math.round(base);

  const applyFactor = (key: string, label: string, factor: number, detail: string): void => {
    if (factor === 1 || running === 0) return;
    const next = Math.round(running * factor);
    const delta = next - running;
    running = next;
    if (delta !== 0) signals.push({ key, label, points: delta, detail });
  };

  const days = input.daysSinceLastSeen;
  const decay = RECENCY_DECAY.find((d) => days <= d.withinDays) ?? RECENCY_DECAY[RECENCY_DECAY.length - 1];
  if (decay) applyFactor("recency", decay.label, decay.factor, `Last seen ${Math.round(days)}d ago`);

  const internal = INTERNAL_PATHS.filter((rule) => paths.some((p) => rule.re.test(p))).sort((a, b) => a.factor - b.factor)[0];
  if (internal) applyFactor("internal_surface", internal.label, internal.factor, "Not a prospect visit");

  const orgPenalty = input.orgType ? ORG_PENALTY.get(String(input.orgType)) : undefined;
  if (orgPenalty) applyFactor("org_penalty", orgPenalty.label, orgPenalty.factor, "Not a buyer network");

  if (input.isBot) applyFactor("bot", "Automated traffic", BOT_FACTOR, "Classified as automated");

  const thin =
    input.pageViews <= 1 &&
    input.sessions <= 1 &&
    input.engagedSeconds < THIN_VISIT_DWELL_SECONDS &&
    input.ctaClicks === 0 &&
    input.checkoutStarts === 0;
  if (thin && running > THIN_VISIT_CEILING) {
    signals.push({
      key: "thin_visit",
      label: "Single bounced pageview",
      points: THIN_VISIT_CEILING - running,
      detail: "One pageview, no dwell, no interaction",
    });
    running = THIN_VISIT_CEILING;
  }

  if (input.isKnownPerson) {
    signals.push({
      key: "known_person",
      label: "Known contact (not scored)",
      points: 0,
      detail: "Identity is shown on its own axis so it cannot inflate intent",
    });
  }

  const score = Number.isFinite(running) ? clamp(Math.round(running), 0, 100) : 0;
  signals.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return { score, band: bandFor(score), signals };
}
