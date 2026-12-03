import { pool } from "../../db/pool";
import { siteTimeZone } from "../siteTime";
import { REPORTABLE_ORDER } from "../reports/orderExclusion";

/**
 * Website Traffic → Lead conversion & attribution.
 *
 * Ported from the CallSphere admin's lead attribution (lead-revenue ledger,
 * first-touch trace, revenue by channel), rebuilt on Boss's own data:
 *
 *  - WHO converted comes from the tables the rest of the admin already reads:
 *    `leads`, `form_submissions`, `assessment_attempts` (public quizzes only),
 *    `event_registrations`, book-a-call `coaching_sessions` and paid `orders`.
 *    Form replies and event registrations imported from Kajabi are left out:
 *    they happened on the old site, before any visit could be recorded here.
 *    Every row is resolved to one person (contact id, else the contact with
 *    that email) and team/test contacts (`contacts.is_internal`) are dropped.
 *  - WHERE they came from comes from first-party tracking (`traffic_sessions`,
 *    `traffic_visitors`, `traffic_conversions`, migration 244). Exactly ONE
 *    session is picked per conversion (LATERAL … LIMIT 1), so a contact with
 *    several browsers never multiplies revenue.
 *  - MONEY is the orders themselves, never `traffic_conversions.value_cents`:
 *    `GREATEST(total_cents, amount_cents) - refunded_cents` (the contact
 *    lifetime-value expression) on orders with status 'paid' — fully refunded
 *    orders are status 'refunded' and drop out, partial refunds are netted —
 *    and only when that is above zero, which drops free claims and 100%-off
 *    coupons. An order is the checkout charge: a payment plan's later
 *    instalments and subscription renewals are transactions, not orders, and
 *    are not counted here. Admin grants have no order at all. Manual /
 *    imported orders (bank transfer, Kajabi history) are real money but carry
 *    no web trace, so they are reported as "offline" rather than guessed at.
 *
 * Touch models
 *  - first touch: the person's earliest non-bot session that started at or
 *    before the conversion.
 *  - last touch: the latest non-direct session at or before the conversion,
 *    else the latest direct one ("last non-direct click", as GA reports it).
 *
 * Every breakdown carries explicit "(not tracked)" / "(offline)" rows so the
 * buckets always add back up to the funnel totals.
 *
 * Until migration 244 has created the traffic tables the queries skip the
 * traffic joins (checked with to_regclass), so leads, customers and revenue
 * still report and every conversion shows as not tracked.
 */

/* ------------------------------------------------------------------ types */

export type TouchModel = "first" | "last";

export const DIMENSIONS = ["channel", "source", "medium", "campaign", "landing", "referrer", "company"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const CONVERSION_KINDS = ["lead", "form", "quiz", "signup", "booking", "purchase"] as const;
export type ConversionKind = (typeof CONVERSION_KINDS)[number];

/** Kinds that make someone a lead (everything but a purchase). */
export const LEAD_KINDS: ReadonlySet<string> = new Set(["lead", "form", "quiz", "signup", "booking"]);

export const NOT_TRACKED = "(not tracked)";
export const OFFLINE = "(offline)";

export interface Touch {
  sessionId: number;
  visitorId: number;
  at: Date;
  channel: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  landingPath: string | null;
  referrerHost: string | null;
  orgName: string | null;
  gclid: string | null;
}

export interface LedgerRow {
  kind: string;
  sourceTable: string;
  sourceId: string;
  occurredAt: Date;
  valueCents: number;
  currency: string;
  detail: string;
  offline: boolean;
  contactId: number | null;
  contactName: string | null;
  email: string | null;
  /** Visitor named by the matching traffic_conversions row, when there is one. */
  conversionVisitorId: number | null;
  conversionGclid: string | null;
  adsUploadStatus: string | null;
  adsUploadedAt: Date | null;
  firstTouch: Touch | null;
  lastTouch: Touch | null;
}

export interface Range {
  days: number;
  start: Date;
  end: Date;
  prevStart: Date;
  timeZone: string;
}

/* ------------------------------------------------------- param parsing */

export function parseDays(raw: unknown, fallback = 28): number {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, 730);
}

export function parseModel(raw: unknown): TouchModel {
  return raw === "last" ? "last" : "first";
}

export function parseDimension(raw: unknown): Dimension {
  return (DIMENSIONS as readonly string[]).includes(String(raw)) ? (raw as Dimension) : "channel";
}

export function parseKind(raw: unknown): ConversionKind | null {
  return (CONVERSION_KINDS as readonly string[]).includes(String(raw)) ? (raw as ConversionKind) : null;
}

/* ----------------------------------------------------- dimension values */

/** "/offer/x?utm=…#top" → "/offer/x". Mirrors LANDING_SQL exactly. */
export function normalizeLandingPath(path: string | null | undefined): string {
  const bare = (path ?? "").split("?")[0].split("#")[0];
  return bare === "" ? "/" : bare;
}

function blank(v: string | null | undefined): v is null | undefined | "" {
  return v === null || v === undefined || v === "";
}

/**
 * The bucket a touch falls in for a dimension. Every branch has a SQL twin in
 * DIMENSION_SQL so session counts and attributed conversions line up.
 */
export function touchDimensionValue(touch: Touch, dim: Dimension): string {
  switch (dim) {
    case "channel":
      return blank(touch.channel) ? "other" : touch.channel;
    case "source":
      if (!blank(touch.utmSource)) return touch.utmSource.toLowerCase();
      if (!blank(touch.referrerHost)) return touch.referrerHost.toLowerCase();
      return "(direct)";
    case "medium":
      if (!blank(touch.utmMedium)) return touch.utmMedium.toLowerCase();
      return blank(touch.referrerHost) ? "(none)" : "referral";
    case "campaign":
      return blank(touch.utmCampaign) ? "(not set)" : touch.utmCampaign;
    case "landing":
      return normalizeLandingPath(touch.landingPath);
    case "referrer":
      return blank(touch.referrerHost) ? "(none)" : touch.referrerHost.toLowerCase();
    case "company":
      return blank(touch.orgName) ? "(unknown)" : touch.orgName;
  }
}

const LANDING_SQL = `COALESCE(NULLIF(split_part(split_part(COALESCE(s.landing_path, ''), '?', 1), '#', 1), ''), '/')`;

/** Fixed SQL fragments per dimension — never built from request input. */
export const DIMENSION_SQL: Record<Dimension, string> = {
  channel: `COALESCE(NULLIF(s.channel, ''), 'other')`,
  source: `COALESCE(NULLIF(lower(s.utm_source), ''), NULLIF(lower(s.referrer_host), ''), '(direct)')`,
  medium: `COALESCE(NULLIF(lower(s.utm_medium), ''), CASE WHEN COALESCE(s.referrer_host, '') = '' THEN '(none)' ELSE 'referral' END)`,
  campaign: `COALESCE(NULLIF(s.utm_campaign, ''), '(not set)')`,
  landing: LANDING_SQL,
  referrer: `COALESCE(NULLIF(lower(s.referrer_host), ''), '(none)')`,
  company: `COALESCE(NULLIF(s.org_name, ''), '(unknown)')`,
};

/** GA4's engaged session: 10s+, or 2+ pages, or a conversion. */
export const ENGAGED_SESSION_SQL = `(s.pageviews >= 2 OR s.duration_seconds >= 10 OR s.converted)`;
export const ENGAGED_SESSION_DEFINITION = "A session that lasted 10 seconds or more, viewed 2+ pages, or converted.";

/* ------------------------------------------------------- pure helpers */

export function personKey(row: Pick<LedgerRow, "contactId" | "email" | "sourceTable" | "sourceId">): string {
  if (row.contactId !== null) return `c:${row.contactId}`;
  if (row.email) return `e:${row.email.toLowerCase()}`;
  return `r:${row.sourceTable}:${row.sourceId}`;
}

export function touchFor(row: LedgerRow, model: TouchModel): Touch | null {
  return model === "first" ? row.firstTouch : row.lastTouch ?? row.firstTouch;
}

/** The bucket a ledger row is credited to, with explicit untracked/offline buckets. */
export function bucketFor(row: LedgerRow, model: TouchModel, dim: Dimension): string {
  const touch = touchFor(row, model);
  if (touch) return touchDimensionValue(touch, dim);
  return row.offline ? OFFLINE : NOT_TRACKED;
}

export function inWindow(row: { occurredAt: Date }, start: Date, end: Date): boolean {
  const t = row.occurredAt.getTime();
  return t >= start.getTime() && t < end.getTime();
}

/** One lead per person: their earliest lead-kind event in the window. */
export function firstLeadPerPerson(rows: LedgerRow[], start: Date, end: Date): Map<string, LedgerRow> {
  const out = new Map<string, LedgerRow>();
  for (const row of rows) {
    if (!LEAD_KINDS.has(row.kind) || !inWindow(row, start, end)) continue;
    const key = personKey(row);
    const seen = out.get(key);
    if (!seen || row.occurredAt < seen.occurredAt) out.set(key, row);
  }
  return out;
}

export function purchasesIn(rows: LedgerRow[], start: Date, end: Date): LedgerRow[] {
  return rows.filter((r) => r.kind === "purchase" && inWindow(r, start, end));
}

export function ratio(num: number, den: number): number | null {
  return den > 0 ? num / den : null;
}

/**
 * A conversion rate: a share of people, so never above 100%. Null when there
 * is nobody to divide by (the UI shows "—").
 */
export function rate(num: number, den: number): number | null {
  return den > 0 ? Math.min(1, Math.max(0, num / den)) : null;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface FunnelCounts {
  visitors: number;
  sessions: number;
  engagedSessions: number;
  leads: number;
  customers: number;
  orders: number;
  revenueCents: number;
  offlineRevenueCents: number;
}

export interface Funnel extends FunnelCounts {
  /**
   * Rates over visitors use TRACKED conversions only (people with a recorded
   * visit) ÷ tracked visitors, so untracked leads never inflate them; all
   * rates are capped at 100%.
   */
  rates: {
    engagedRate: number | null;
    visitorToLead: number | null;
    leadToCustomer: number | null;
    visitorToCustomer: number | null;
    revenuePerLeadCents: number | null;
    revenuePerVisitorCents: number | null;
  };
  tracking: {
    leadsTracked: number;
    customersTracked: number;
    revenueTrackedCents: number;
  };
}

/** Funnel totals from the ledger plus the session counts SQL already made. */
export function buildFunnel(
  rows: LedgerRow[],
  start: Date,
  end: Date,
  sessionCounts: { visitors: number; sessions: number; engagedSessions: number },
): Funnel {
  const leads = firstLeadPerPerson(rows, start, end);
  const purchases = purchasesIn(rows, start, end);
  const customers = new Map<string, LedgerRow>();
  for (const p of purchases) {
    const key = personKey(p);
    const seen = customers.get(key);
    if (!seen || p.occurredAt < seen.occurredAt) customers.set(key, p);
  }
  const revenueCents = purchases.reduce((s, p) => s + p.valueCents, 0);
  const offlineRevenueCents = purchases.filter((p) => p.offline).reduce((s, p) => s + p.valueCents, 0);
  const tracked = (r: LedgerRow) => r.firstTouch !== null || r.lastTouch !== null;
  const leadsTracked = [...leads.values()].filter(tracked).length;
  const customersTracked = [...customers.values()].filter(tracked).length;
  const revenueTrackedCents = purchases.filter(tracked).reduce((s, p) => s + p.valueCents, 0);
  const { visitors, sessions, engagedSessions } = sessionCounts;
  return {
    visitors,
    sessions,
    engagedSessions,
    leads: leads.size,
    customers: customers.size,
    orders: purchases.length,
    revenueCents,
    offlineRevenueCents,
    rates: {
      engagedRate: rate(engagedSessions, sessions),
      visitorToLead: rate(leadsTracked, visitors),
      leadToCustomer: rate(customers.size, leads.size),
      visitorToCustomer: rate(customersTracked, visitors),
      revenuePerLeadCents: leads.size > 0 ? Math.round(revenueCents / leads.size) : null,
      revenuePerVisitorCents: visitors > 0 ? Math.round(revenueTrackedCents / visitors) : null,
    },
    tracking: { leadsTracked, customersTracked, revenueTrackedCents },
  };
}

export interface BreakdownRow {
  key: string;
  sessions: number;
  visitors: number;
  engagedSessions: number;
  leads: number;
  customers: number;
  orders: number;
  revenueCents: number;
  /** leads / visitors in this bucket. */
  conversionRate: number | null;
  revenuePerLeadCents: number | null;
}

export interface SessionBucket {
  key: string;
  sessions: number;
  visitors: number;
  engagedSessions: number;
}

/**
 * Period view: sessions/visitors by the session's own dimension value, leads
 * credited to the touch of each person's first lead in the window, customers
 * to the touch of their first purchase, revenue per purchase. Sums equal the
 * funnel totals.
 */
export function buildBreakdown(
  rows: LedgerRow[],
  start: Date,
  end: Date,
  model: TouchModel,
  dim: Dimension,
  sessionBuckets: SessionBucket[],
): BreakdownRow[] {
  const map = new Map<string, BreakdownRow>();
  const get = (key: string): BreakdownRow => {
    let row = map.get(key);
    if (!row) {
      row = {
        key,
        sessions: 0,
        visitors: 0,
        engagedSessions: 0,
        leads: 0,
        customers: 0,
        orders: 0,
        revenueCents: 0,
        conversionRate: null,
        revenuePerLeadCents: null,
      };
      map.set(key, row);
    }
    return row;
  };
  for (const b of sessionBuckets) {
    const row = get(b.key);
    row.sessions += b.sessions;
    row.visitors += b.visitors;
    row.engagedSessions += b.engagedSessions;
  }
  for (const lead of firstLeadPerPerson(rows, start, end).values()) get(bucketFor(lead, model, dim)).leads += 1;
  const firstPurchase = new Map<string, LedgerRow>();
  for (const p of purchasesIn(rows, start, end)) {
    const row = get(bucketFor(p, model, dim));
    row.orders += 1;
    row.revenueCents += p.valueCents;
    const key = personKey(p);
    const seen = firstPurchase.get(key);
    if (!seen || p.occurredAt < seen.occurredAt) firstPurchase.set(key, p);
  }
  for (const p of firstPurchase.values()) get(bucketFor(p, model, dim)).customers += 1;
  return [...map.values()]
    .map((r) => ({
      ...r,
      conversionRate: rate(r.leads, r.visitors),
      revenuePerLeadCents: r.leads > 0 ? Math.round(r.revenueCents / r.leads) : null,
    }))
    .sort((a, b) => b.revenueCents - a.revenueCents || b.leads - a.leads || b.sessions - a.sessions || a.key.localeCompare(b.key));
}

export interface QualityRow {
  key: string;
  leads: number;
  customers: number;
  leadToCustomer: number | null;
  revenueCents: number;
  revenuePerLeadCents: number | null;
  medianDaysToPurchase: number | null;
}

const DAY_MS = 86_400_000;

/**
 * Cohort view ("lead-source quality"): the people who became a lead in the
 * window, bucketed by the touch of that lead, and what they bought from that
 * moment on (`rows` must include purchases up to now).
 */
export function buildLeadQuality(
  rows: LedgerRow[],
  start: Date,
  end: Date,
  model: TouchModel,
  dim: Dimension,
): QualityRow[] {
  const purchasesByPerson = new Map<string, LedgerRow[]>();
  for (const p of rows) {
    if (p.kind !== "purchase") continue;
    const key = personKey(p);
    const list = purchasesByPerson.get(key) ?? [];
    list.push(p);
    purchasesByPerson.set(key, list);
  }
  const acc = new Map<string, { leads: number; customers: number; revenueCents: number; days: number[] }>();
  for (const [key, lead] of firstLeadPerPerson(rows, start, end)) {
    const bucket = bucketFor(lead, model, dim);
    const e = acc.get(bucket) ?? { leads: 0, customers: 0, revenueCents: 0, days: [] };
    e.leads += 1;
    const after = (purchasesByPerson.get(key) ?? []).filter((p) => p.occurredAt >= lead.occurredAt);
    if (after.length > 0) {
      e.customers += 1;
      e.revenueCents += after.reduce((s, p) => s + p.valueCents, 0);
      const firstBuy = after.reduce((a, b) => (a.occurredAt <= b.occurredAt ? a : b));
      e.days.push((firstBuy.occurredAt.getTime() - lead.occurredAt.getTime()) / DAY_MS);
    }
    acc.set(bucket, e);
  }
  return [...acc.entries()]
    .map(([key, e]) => ({
      key,
      leads: e.leads,
      customers: e.customers,
      leadToCustomer: rate(e.customers, e.leads),
      revenueCents: e.revenueCents,
      revenuePerLeadCents: e.leads > 0 ? Math.round(e.revenueCents / e.leads) : null,
      medianDaysToPurchase: median(e.days),
    }))
    .sort((a, b) => b.revenueCents - a.revenueCents || b.leads - a.leads || a.key.localeCompare(b.key));
}

export const TIME_BUCKETS = [
  { key: "same_visit", label: "Same visit (< 30 min)", maxMs: 30 * 60_000 },
  { key: "under_1d", label: "Under a day", maxMs: DAY_MS },
  { key: "1_7d", label: "1–7 days", maxMs: 7 * DAY_MS },
  { key: "8_30d", label: "8–30 days", maxMs: 30 * DAY_MS },
  { key: "31_90d", label: "31–90 days", maxMs: 90 * DAY_MS },
  { key: "over_90d", label: "Over 90 days", maxMs: Number.POSITIVE_INFINITY },
] as const;

export interface Distribution {
  count: number;
  medianDays: number | null;
  buckets: { key: string; label: string; count: number }[];
}

export function distribution(durationsMs: number[]): Distribution {
  const buckets = TIME_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: 0 }));
  const valid = durationsMs.filter((d) => Number.isFinite(d) && d >= 0);
  for (const d of valid) {
    const i = TIME_BUCKETS.findIndex((b) => d < b.maxMs);
    buckets[i === -1 ? buckets.length - 1 : i].count += 1;
  }
  const med = median(valid);
  return { count: valid.length, medianDays: med === null ? null : med / DAY_MS, buckets };
}

/**
 * Time to convert, three ways. `rows` should reach back before `start` for
 * lead events so "first lead → purchase" sees leads from before the window.
 */
export function buildTimeToConvert(rows: LedgerRow[], start: Date, end: Date) {
  const earliestLead = new Map<string, Date>();
  for (const r of rows) {
    if (!LEAD_KINDS.has(r.kind)) continue;
    const key = personKey(r);
    const seen = earliestLead.get(key);
    if (!seen || r.occurredAt < seen) earliestLead.set(key, r.occurredAt);
  }
  const visitToLead: number[] = [];
  for (const lead of firstLeadPerPerson(rows, start, end).values()) {
    if (lead.firstTouch) visitToLead.push(lead.occurredAt.getTime() - lead.firstTouch.at.getTime());
  }
  const visitToPurchase: number[] = [];
  const leadToPurchase: number[] = [];
  for (const p of purchasesIn(rows, start, end)) {
    if (p.offline) continue;
    if (p.firstTouch) visitToPurchase.push(p.occurredAt.getTime() - p.firstTouch.at.getTime());
    const lead = earliestLead.get(personKey(p));
    if (lead && lead <= p.occurredAt) leadToPurchase.push(p.occurredAt.getTime() - lead.getTime());
  }
  return {
    firstVisitToLead: distribution(visitToLead),
    firstVisitToPurchase: distribution(visitToPurchase),
    firstLeadToPurchase: distribution(leadToPurchase),
  };
}

/** YYYY-MM-DD of an instant in `timeZone`. */
export function dayKey(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function buildDailySeries(
  rows: LedgerRow[],
  range: Pick<Range, "start" | "end" | "timeZone">,
  sessionsByDay: Map<string, number>,
) {
  const days: string[] = [];
  for (let t = range.start.getTime(); t < range.end.getTime(); t += DAY_MS) {
    const k = dayKey(new Date(t), range.timeZone);
    if (days[days.length - 1] !== k) days.push(k);
  }
  const lastDay = dayKey(new Date(range.end.getTime() - 1), range.timeZone);
  if (days[days.length - 1] !== lastDay) days.push(lastDay);
  const series = new Map(days.map((d) => [d, { date: d, sessions: sessionsByDay.get(d) ?? 0, leads: 0, customers: 0, revenueCents: 0 }]));
  for (const lead of firstLeadPerPerson(rows, range.start, range.end).values()) {
    const point = series.get(dayKey(lead.occurredAt, range.timeZone));
    if (point) point.leads += 1;
  }
  const seen = new Set<string>();
  const purchases = purchasesIn(rows, range.start, range.end).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  for (const p of purchases) {
    const point = series.get(dayKey(p.occurredAt, range.timeZone));
    if (!point) continue;
    point.revenueCents += p.valueCents;
    const key = personKey(p);
    if (!seen.has(key)) {
      seen.add(key);
      point.customers += 1;
    }
  }
  return [...series.values()];
}

/* ----------------------------------------------------------- lead score */

export interface LeadScoreInput {
  sessions: number;
  pageviews: number;
  /** Distinct conversion kinds this person has (lead, quiz, booking, …). */
  kinds: string[];
  startedCheckout: boolean;
  daysSinceLastSeen: number | null;
  purchased: boolean;
}

export type LeadTier = "customer" | "hot" | "warm" | "cold";

/**
 * 0–100 readiness score for a Boss lead. CallSphere's `scoreProspect` rates
 * cold outbound prospects on Google reviews and vertical, which has no meaning
 * here, so this keeps its shape (pure, additive, capped) with Boss's signals:
 *   engagement (0–35)  pageviews, return visits
 *   intent     (0–40)  a booked call, quiz, event, form; checkout started
 *   recency    (0–25)  last seen on the site
 * A buyer is a customer, not a score.
 */
export function scoreLead(input: LeadScoreInput): { score: number; tier: LeadTier } {
  if (input.purchased) return { score: 100, tier: "customer" };
  let score = 0;
  score += Math.min(20, Math.max(0, input.pageviews) * 2);
  score += Math.min(15, Math.max(0, input.sessions - 1) * 5);
  const kinds = new Set(input.kinds);
  let intent = 0;
  if (kinds.has("booking")) intent += 20;
  if (kinds.has("quiz")) intent += 10;
  if (kinds.has("signup")) intent += 8;
  if (kinds.has("form") || kinds.has("lead")) intent += 8;
  if (input.startedCheckout) intent += 15;
  score += Math.min(40, intent);
  const d = input.daysSinceLastSeen;
  if (d !== null) score += d <= 7 ? 25 : d <= 30 ? 15 : d <= 90 ? 5 : 0;
  const final = Math.max(0, Math.min(100, Math.round(score)));
  return { score: final, tier: final >= 70 ? "hot" : final >= 40 ? "warm" : "cold" };
}

/* ------------------------------------------------------------- database */

const TRAFFIC_TABLES = ["traffic_visitors", "traffic_sessions", "traffic_conversions", "traffic_events"] as const;
let trafficReadyCache: { ready: boolean; at: number } | null = null;

/** Whether agent A's tracking tables exist yet. Re-checked every minute until they do. */
export async function trafficTablesReady(): Promise<boolean> {
  if (trafficReadyCache && (trafficReadyCache.ready || Date.now() - trafficReadyCache.at < 60_000)) {
    return trafficReadyCache.ready;
  }
  const res = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM unnest($1::text[]) t(name) WHERE to_regclass('public.' || t.name) IS NOT NULL`,
    [TRAFFIC_TABLES],
  );
  const ready = (res.rows[0]?.n ?? 0) === TRAFFIC_TABLES.length;
  trafficReadyCache = { ready, at: Date.now() };
  return ready;
}

/** Trailing `days` calendar days in the site zone, today included, ending now. */
export async function resolveRange(days: number): Promise<Range> {
  const timeZone = await siteTimeZone();
  const res = await pool.query<{ start: Date; end: Date; prev_start: Date }>(
    `SELECT (((now() AT TIME ZONE $2)::date - ($1::int - 1))::timestamp AT TIME ZONE $2)        AS start,
            now()                                                                             AS end,
            (((now() AT TIME ZONE $2)::date - ($1::int * 2 - 1))::timestamp AT TIME ZONE $2)  AS prev_start`,
    [days, timeZone],
  );
  const r = res.rows[0];
  return { days, start: r.start, end: r.end, prevStart: r.prev_start, timeZone };
}

const TOUCH_COLUMNS: [string, string][] = [
  ["session_id", "bigint"],
  ["visitor_id", "bigint"],
  ["at", "timestamptz"],
  ["channel", "text"],
  ["utm_source", "text"],
  ["utm_medium", "text"],
  ["utm_campaign", "text"],
  ["landing_path", "text"],
  ["referrer_host", "text"],
  ["org_name", "text"],
  ["gclid", "text"],
];

function touchSelect(prefix: string): string {
  return `s.id AS ${prefix}session_id, s.visitor_id AS ${prefix}visitor_id, s.started_at AS ${prefix}at,
          s.channel AS ${prefix}channel, s.utm_source AS ${prefix}utm_source, s.utm_medium AS ${prefix}utm_medium,
          s.utm_campaign AS ${prefix}utm_campaign, s.landing_path AS ${prefix}landing_path,
          s.referrer_host AS ${prefix}referrer_host, s.org_name AS ${prefix}org_name, s.gclid AS ${prefix}gclid`;
}

function nullTouch(prefix: string): string {
  return TOUCH_COLUMNS.map(([c, t]) => `NULL::${t} AS ${prefix}${c}`).join(", ");
}

/**
 * The person's sessions: the visitor the conversion row names, plus every
 * visitor identified as this contact. `p` and `tc` come from the outer query.
 */
const PERSON_SESSIONS = `
  FROM traffic_sessions s
 WHERE NOT s.is_bot
   AND s.started_at <= p.occurred_at + interval '1 minute'
   AND s.visitor_id IN (
         SELECT tc.visitor_id WHERE tc.visitor_id IS NOT NULL
         UNION
         SELECT v.id FROM traffic_visitors v WHERE p.cid IS NOT NULL AND v.contact_id = p.cid
       )`;

/**
 * Every conversion in one ledger. $1 = lead-events start, $2 = end,
 * $3 = purchases start.
 */
export function ledgerSql(withTraffic: boolean): string {
  const base = `
    WITH raw AS (
      SELECT 'lead'::text AS kind, 'leads'::text AS source_table, l.id::text AS source_id,
             l.contact_id, NULL::int AS member_id, lower(NULLIF(l.email, '')) AS email,
             l.created_at AS occurred_at, 0::bigint AS value_cents, 'usd'::text AS currency,
             COALESCE(NULLIF(l.source, ''), 'contact') AS detail, false AS offline
        FROM leads l
       WHERE l.created_at >= $1 AND l.created_at < $2
      UNION ALL
      SELECT 'form', 'form_submissions', fs.id::text, fs.contact_id, NULL, lower(NULLIF(fs.email, '')),
             fs.created_at, 0, 'usd', f.name, false
        FROM form_submissions fs JOIN forms f ON f.id = fs.form_id
       WHERE fs.created_at >= $1 AND fs.created_at < $2
         AND COALESCE(fs.source, '') <> 'kajabi' AND fs.kajabi_id IS NULL
      UNION ALL
      SELECT 'quiz', 'assessment_attempts', a.id::text, a.contact_id, a.member_id, lower(NULLIF(a.email::text, '')),
             a.completed_at, 0, 'usd', q.title, false
        FROM assessment_attempts a JOIN assessments q ON q.id = a.assessment_id
       WHERE q.kind = 'quiz' AND a.completed_at >= $1 AND a.completed_at < $2
      UNION ALL
      SELECT 'signup', 'event_registrations', r.id::text, r.contact_id, r.member_id, lower(NULLIF(r.email::text, '')),
             r.created_at, 0, 'usd', e.title, false
        FROM event_registrations r JOIN events e ON e.id = r.event_id
       WHERE r.created_at >= $1 AND r.created_at < $2
         AND COALESCE(r.source, '') <> 'kajabi' AND r.kajabi_id IS NULL
      UNION ALL
      SELECT 'booking', 'coaching_sessions', cs.id::text, cs.contact_id, cs.member_id, lower(NULLIF(cs.guest_email, '')),
             COALESCE(cs.booked_at, cs.created_at), 0, 'usd', t.title, false
        FROM coaching_sessions cs JOIN book_a_call_types t ON t.id = cs.call_type_id
       WHERE COALESCE(cs.booked_at, cs.created_at) >= $1 AND COALESCE(cs.booked_at, cs.created_at) < $2
      UNION ALL
      SELECT 'purchase', 'orders', o.id::text, o.contact_id, o.member_id, lower(NULLIF(o.email, '')),
             o.created_at, (GREATEST(o.total_cents, o.amount_cents) - o.refunded_cents)::bigint, lower(o.currency),
             COALESCE(NULLIF(f.title, ''), NULLIF(o.course_title, ''), 'Order'),
             o.source IN ('manual', 'kajabi', 'import')
        FROM orders o LEFT JOIN offers f ON f.id = o.offer_id
       WHERE o.status = 'paid'
         AND ${REPORTABLE_ORDER("o")}
         AND GREATEST(o.total_cents, o.amount_cents) - o.refunded_cents > 0
         AND o.created_at >= $3 AND o.created_at < $2
    ),
    p AS (
      SELECT r.*, c.id AS cid, c.name AS contact_name, c.email::text AS contact_email
        FROM raw r
        LEFT JOIN members m ON r.contact_id IS NULL AND m.id = r.member_id
        LEFT JOIN LATERAL (
          SELECT ce.id FROM contacts ce
           WHERE r.contact_id IS NULL AND m.contact_id IS NULL AND r.email IS NOT NULL
             AND ce.email = r.email::citext
           LIMIT 1
        ) by_email ON true
        LEFT JOIN contacts c ON c.id = COALESCE(r.contact_id, m.contact_id, by_email.id)
       WHERE NOT COALESCE(c.is_internal, false)
    )`;
  if (!withTraffic) {
    return `${base}
      SELECT p.*, NULL::bigint AS tc_visitor_id, NULL::text AS tc_gclid, NULL::text AS ads_upload_status,
             NULL::timestamptz AS ads_uploaded_at, ${nullTouch("ft_")}, ${nullTouch("lt_")}
        FROM p
       ORDER BY p.occurred_at DESC`;
  }
  return `${base}
    SELECT p.*, tc.visitor_id AS tc_visitor_id, tc.gclid AS tc_gclid, tc.ads_upload_status, tc.ads_uploaded_at,
           ft.*, lt.*
      FROM p
      LEFT JOIN LATERAL (
        SELECT x.visitor_id, x.gclid, x.ads_upload_status, x.ads_uploaded_at
          FROM traffic_conversions x
         WHERE x.source_table = p.source_table AND x.source_id = p.source_id
         ORDER BY x.id
         LIMIT 1
      ) tc ON true
      LEFT JOIN LATERAL (
        SELECT ${touchSelect("ft_")} ${PERSON_SESSIONS}
         ORDER BY s.started_at ASC, s.id ASC
         LIMIT 1
      ) ft ON true
      LEFT JOIN LATERAL (
        SELECT ${touchSelect("lt_")} ${PERSON_SESSIONS}
         ORDER BY (COALESCE(s.channel, 'direct') = 'direct') ASC, s.started_at DESC, s.id DESC
         LIMIT 1
      ) lt ON true
     ORDER BY p.occurred_at DESC`;
}

type DbRow = Record<string, unknown>;

function str(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v);
}
function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function date(v: unknown): Date | null {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function touchFromRow(row: DbRow, prefix: string): Touch | null {
  const sessionId = num(row[`${prefix}session_id`]);
  const at = date(row[`${prefix}at`]);
  if (sessionId === null || at === null) return null;
  return {
    sessionId,
    visitorId: num(row[`${prefix}visitor_id`]) ?? 0,
    at,
    channel: str(row[`${prefix}channel`]),
    utmSource: str(row[`${prefix}utm_source`]),
    utmMedium: str(row[`${prefix}utm_medium`]),
    utmCampaign: str(row[`${prefix}utm_campaign`]),
    landingPath: str(row[`${prefix}landing_path`]),
    referrerHost: str(row[`${prefix}referrer_host`]),
    orgName: str(row[`${prefix}org_name`]),
    gclid: str(row[`${prefix}gclid`]),
  };
}

export function mapLedgerRow(row: DbRow): LedgerRow {
  return {
    kind: String(row.kind),
    sourceTable: String(row.source_table),
    sourceId: String(row.source_id),
    occurredAt: date(row.occurred_at) ?? new Date(0),
    valueCents: num(row.value_cents) ?? 0,
    currency: str(row.currency) ?? "usd",
    detail: str(row.detail) ?? "",
    offline: row.offline === true,
    contactId: num(row.cid),
    contactName: str(row.contact_name),
    email: str(row.contact_email) ?? str(row.email),
    conversionVisitorId: num(row.tc_visitor_id),
    conversionGclid: str(row.tc_gclid),
    adsUploadStatus: str(row.ads_upload_status),
    adsUploadedAt: date(row.ads_uploaded_at),
    firstTouch: touchFromRow(row, "ft_"),
    lastTouch: touchFromRow(row, "lt_"),
  };
}

export async function fetchLedger(opts: {
  leadStart: Date;
  purchaseStart: Date;
  end: Date;
  withTraffic: boolean;
}): Promise<LedgerRow[]> {
  const res = await pool.query(ledgerSql(opts.withTraffic), [opts.leadStart, opts.end, opts.purchaseStart]);
  return res.rows.map(mapLedgerRow);
}

const NO_SESSIONS = { visitors: 0, sessions: 0, engagedSessions: 0 };

export async function sessionCounts(start: Date, end: Date, ready: boolean) {
  if (!ready) return NO_SESSIONS;
  const res = await pool.query<{ visitors: number; sessions: number; engaged: number }>(
    `SELECT count(DISTINCT s.visitor_id)::int AS visitors,
            count(*)::int AS sessions,
            count(*) FILTER (WHERE ${ENGAGED_SESSION_SQL})::int AS engaged
       FROM traffic_sessions s
      WHERE NOT s.is_bot AND s.started_at >= $1 AND s.started_at < $2`,
    [start, end],
  );
  const r = res.rows[0];
  return { visitors: r?.visitors ?? 0, sessions: r?.sessions ?? 0, engagedSessions: r?.engaged ?? 0 };
}

export async function sessionsByDay(range: Range, ready: boolean): Promise<Map<string, number>> {
  if (!ready) return new Map();
  const res = await pool.query<{ day: string; n: number }>(
    `SELECT to_char((s.started_at AT TIME ZONE $3)::date, 'YYYY-MM-DD') AS day, count(*)::int AS n
       FROM traffic_sessions s
      WHERE NOT s.is_bot AND s.started_at >= $1 AND s.started_at < $2
      GROUP BY 1`,
    [range.start, range.end, range.timeZone],
  );
  return new Map(res.rows.map((r) => [r.day, r.n]));
}

export async function sessionBuckets(start: Date, end: Date, dim: Dimension, ready: boolean): Promise<SessionBucket[]> {
  if (!ready) return [];
  const res = await pool.query<{ key: string; sessions: number; visitors: number; engaged: number }>(
    `SELECT ${DIMENSION_SQL[dim]} AS key,
            count(*)::int AS sessions,
            count(DISTINCT s.visitor_id)::int AS visitors,
            count(*) FILTER (WHERE ${ENGAGED_SESSION_SQL})::int AS engaged
       FROM traffic_sessions s
      WHERE NOT s.is_bot AND s.started_at >= $1 AND s.started_at < $2
      GROUP BY 1`,
    [start, end],
  );
  return res.rows.map((r) => ({ key: r.key, sessions: r.sessions, visitors: r.visitors, engagedSessions: r.engaged }));
}

/* ------------------------------------------------------------- reports */

export async function getSummary(days: number) {
  const range = await resolveRange(days);
  const ready = await trafficTablesReady();
  const [rows, prevRows, counts, prevCounts, byDay] = await Promise.all([
    fetchLedger({ leadStart: range.start, purchaseStart: range.start, end: range.end, withTraffic: ready }),
    // With traffic too: the previous period's tracked rates need its touches.
    fetchLedger({ leadStart: range.prevStart, purchaseStart: range.prevStart, end: range.start, withTraffic: ready }),
    sessionCounts(range.start, range.end, ready),
    sessionCounts(range.prevStart, range.start, ready),
    sessionsByDay(range, ready),
  ]);
  return {
    range: rangeJson(range),
    trackingReady: ready,
    engagedSessionDefinition: ENGAGED_SESSION_DEFINITION,
    funnel: buildFunnel(rows, range.start, range.end, counts),
    previous: buildFunnel(prevRows, range.prevStart, range.start, prevCounts),
    series: buildDailySeries(rows, range, byDay),
    leadsByKind: countLeadKinds(rows, range.start, range.end),
  };
}

/** Lead events in the window by kind (events, not people — one person can do several). */
export function countLeadKinds(rows: LedgerRow[], start: Date, end: Date): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (!LEAD_KINDS.has(r.kind) || !inWindow(r, start, end)) continue;
    out[r.kind] = (out[r.kind] ?? 0) + 1;
  }
  return out;
}

function rangeJson(range: Range) {
  return {
    days: range.days,
    start: range.start.toISOString(),
    end: range.end.toISOString(),
    previousStart: range.prevStart.toISOString(),
    timeZone: range.timeZone,
  };
}

export async function getBreakdown(days: number, model: TouchModel, dim: Dimension) {
  const range = await resolveRange(days);
  const ready = await trafficTablesReady();
  const [rows, buckets, counts] = await Promise.all([
    fetchLedger({ leadStart: range.start, purchaseStart: range.start, end: range.end, withTraffic: ready }),
    sessionBuckets(range.start, range.end, dim, ready),
    sessionCounts(range.start, range.end, ready),
  ]);
  return {
    range: rangeJson(range),
    trackingReady: ready,
    model,
    dimension: dim,
    totals: buildFunnel(rows, range.start, range.end, counts),
    rows: buildBreakdown(rows, range.start, range.end, model, dim, buckets),
  };
}

export async function getLeadQuality(days: number, model: TouchModel, dim: Dimension) {
  const range = await resolveRange(days);
  const ready = await trafficTablesReady();
  // Purchases from the window start to now: the cohort's buying after its lead.
  const rows = await fetchLedger({ leadStart: range.start, purchaseStart: range.start, end: range.end, withTraffic: ready });
  return {
    range: rangeJson(range),
    trackingReady: ready,
    model,
    dimension: dim,
    definition:
      "People who became a lead in this period, grouped by where that lead came from, and what they bought from then until now.",
    rows: buildLeadQuality(rows, range.start, range.end, model, dim),
  };
}

export interface LandingPageRow {
  path: string;
  sessions: number;
  visitors: number;
  engagedSessions: number;
  bounces: number;
  convertingSessions: number;
  /** converting sessions / sessions on this landing page. */
  conversionRate: number | null;
  bounceRate: number | null;
  leads: number;
  customers: number;
  revenueCents: number;
}

export function mergeLandingPages(
  sessionRows: { path: string; sessions: number; visitors: number; engaged: number; bounces: number; converting: number }[],
  rows: LedgerRow[],
  start: Date,
  end: Date,
  model: TouchModel,
): LandingPageRow[] {
  const map = new Map<string, LandingPageRow>();
  const get = (path: string) => {
    let row = map.get(path);
    if (!row) {
      row = {
        path,
        sessions: 0,
        visitors: 0,
        engagedSessions: 0,
        bounces: 0,
        convertingSessions: 0,
        conversionRate: null,
        bounceRate: null,
        leads: 0,
        customers: 0,
        revenueCents: 0,
      };
      map.set(path, row);
    }
    return row;
  };
  for (const s of sessionRows) {
    const row = get(s.path);
    row.sessions += s.sessions;
    row.visitors += s.visitors;
    row.engagedSessions += s.engaged;
    row.bounces += s.bounces;
    row.convertingSessions += s.converting;
  }
  const breakdown = buildBreakdown(rows, start, end, model, "landing", []);
  for (const b of breakdown) {
    if (b.key === NOT_TRACKED || b.key === OFFLINE) continue;
    const row = get(b.key);
    row.leads += b.leads;
    row.customers += b.customers;
    row.revenueCents += b.revenueCents;
  }
  return [...map.values()]
    .map((r) => ({ ...r, conversionRate: ratio(r.convertingSessions, r.sessions), bounceRate: ratio(r.bounces, r.sessions) }))
    .sort((a, b) => b.sessions - a.sessions || b.leads - a.leads || a.path.localeCompare(b.path));
}

export async function getLandingPages(days: number, model: TouchModel) {
  const range = await resolveRange(days);
  const ready = await trafficTablesReady();
  const [rows, sessionRows] = await Promise.all([
    fetchLedger({ leadStart: range.start, purchaseStart: range.start, end: range.end, withTraffic: ready }),
    ready
      ? pool
          .query<{ path: string; sessions: number; visitors: number; engaged: number; bounces: number; converting: number }>(
            `SELECT ${LANDING_SQL} AS path,
                    count(*)::int AS sessions,
                    count(DISTINCT s.visitor_id)::int AS visitors,
                    count(*) FILTER (WHERE ${ENGAGED_SESSION_SQL})::int AS engaged,
                    count(*) FILTER (WHERE NOT ${ENGAGED_SESSION_SQL})::int AS bounces,
                    count(*) FILTER (WHERE s.converted
                                        OR EXISTS (SELECT 1 FROM traffic_conversions c WHERE c.session_id = s.id))::int AS converting
               FROM traffic_sessions s
              WHERE NOT s.is_bot AND s.started_at >= $1 AND s.started_at < $2
              GROUP BY 1`,
            [range.start, range.end],
          )
          .then((r) => r.rows)
      : Promise.resolve([]),
  ]);
  return {
    range: rangeJson(range),
    trackingReady: ready,
    model,
    definition:
      "Conversion rate = sessions that started on the page and converted in that session ÷ sessions that started on it. Leads, customers and revenue are credited to the " +
      (model === "first" ? "first" : "last") +
      "-touch landing page.",
    rows: mergeLandingPages(sessionRows, rows, range.start, range.end, model).slice(0, 200),
  };
}

export async function getTimeToConvert(days: number) {
  const range = await resolveRange(days);
  const ready = await trafficTablesReady();
  // Leads from a year before the window so "first lead → purchase" sees them.
  const leadStart = new Date(range.start.getTime() - 365 * DAY_MS);
  const rows = await fetchLedger({ leadStart, purchaseStart: range.start, end: range.end, withTraffic: ready });
  return { range: rangeJson(range), trackingReady: ready, ...buildTimeToConvert(rows, range.start, range.end) };
}

export interface ConversionListItem {
  kind: string;
  sourceTable: string;
  sourceId: string;
  occurredAt: string;
  detail: string;
  valueCents: number;
  currency: string;
  offline: boolean;
  contact: { id: number | null; name: string | null; email: string | null };
  visitorId: number | null;
  firstTouch: TouchJson | null;
  lastTouch: TouchJson | null;
  gclid: string | null;
  adsUploadStatus: string | null;
  adsUploadedAt: string | null;
  score: { score: number; tier: LeadTier } | null;
}

export interface TouchJson {
  at: string;
  sessionId: number;
  visitorId: number;
  channel: string | null;
  source: string;
  medium: string;
  campaign: string | null;
  landingPath: string;
  referrerHost: string | null;
  company: string | null;
}

export function touchJson(t: Touch | null): TouchJson | null {
  if (!t) return null;
  return {
    at: t.at.toISOString(),
    sessionId: t.sessionId,
    visitorId: t.visitorId,
    channel: t.channel,
    source: touchDimensionValue(t, "source"),
    medium: touchDimensionValue(t, "medium"),
    campaign: blank(t.utmCampaign) ? null : t.utmCampaign,
    landingPath: normalizeLandingPath(t.landingPath),
    referrerHost: blank(t.referrerHost) ? null : t.referrerHost,
    company: blank(t.orgName) ? null : t.orgName,
  };
}

export function matchesQuery(row: LedgerRow, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [row.contactName, row.email, row.detail].some((v) => (v ?? "").toLowerCase().includes(needle));
}

export async function getConversions(opts: { days: number; kind: ConversionKind | null; q: string; limit: number; offset: number }) {
  const range = await resolveRange(opts.days);
  const ready = await trafficTablesReady();
  const rows = await fetchLedger({ leadStart: range.start, purchaseStart: range.start, end: range.end, withTraffic: ready });
  const filtered = rows.filter((r) => inWindow(r, range.start, range.end) && (!opts.kind || r.kind === opts.kind) && matchesQuery(r, opts.q));
  const page = filtered.slice(opts.offset, opts.offset + opts.limit);

  // Per-person signals for the score: kinds and purchases from this window,
  // engagement from every visitor identified as the contact.
  const kindsByPerson = new Map<string, Set<string>>();
  for (const r of rows) {
    const key = personKey(r);
    const set = kindsByPerson.get(key) ?? new Set<string>();
    set.add(r.kind);
    kindsByPerson.set(key, set);
  }
  const contactIds = [...new Set(page.map((r) => r.contactId).filter((id): id is number => id !== null))];
  const engagement = new Map<number, { sessions: number; pageviews: number; lastSeen: Date | null; checkout: boolean }>();
  if (ready && contactIds.length > 0) {
    const res = await pool.query<{ contact_id: number; sessions: string; pageviews: string; last_seen: Date | null; checkout: boolean }>(
      `SELECT v.contact_id,
              COALESCE(SUM(v.sessions_count), 0)::bigint  AS sessions,
              COALESCE(SUM(v.pageviews_count), 0)::bigint AS pageviews,
              MAX(v.last_seen_at)                          AS last_seen,
              COALESCE(bool_or(EXISTS (SELECT 1 FROM traffic_events e
                                        WHERE e.visitor_id = v.id AND e.name = 'checkout_start')), false) AS checkout
         FROM traffic_visitors v
        WHERE v.contact_id = ANY ($1::int[])
        GROUP BY v.contact_id`,
      [contactIds],
    );
    for (const r of res.rows) {
      engagement.set(r.contact_id, {
        sessions: Number(r.sessions),
        pageviews: Number(r.pageviews),
        lastSeen: r.last_seen,
        checkout: r.checkout === true,
      });
    }
  }

  const now = range.end.getTime();
  const items: ConversionListItem[] = page.map((r) => {
    const kinds = kindsByPerson.get(personKey(r)) ?? new Set<string>();
    const eng = r.contactId !== null ? engagement.get(r.contactId) : undefined;
    const score =
      r.contactId === null && !r.email
        ? null
        : scoreLead({
            sessions: eng?.sessions ?? 0,
            pageviews: eng?.pageviews ?? 0,
            kinds: [...kinds],
            startedCheckout: eng?.checkout ?? false,
            daysSinceLastSeen: eng?.lastSeen ? (now - eng.lastSeen.getTime()) / DAY_MS : null,
            purchased: kinds.has("purchase"),
          });
    return {
      kind: r.kind,
      sourceTable: r.sourceTable,
      sourceId: r.sourceId,
      occurredAt: r.occurredAt.toISOString(),
      detail: r.detail,
      valueCents: r.valueCents,
      currency: r.currency,
      offline: r.offline,
      contact: { id: r.contactId, name: r.contactName, email: r.email },
      visitorId: r.conversionVisitorId ?? r.lastTouch?.visitorId ?? r.firstTouch?.visitorId ?? null,
      firstTouch: touchJson(r.firstTouch),
      lastTouch: touchJson(r.lastTouch),
      gclid: r.conversionGclid ?? r.lastTouch?.gclid ?? r.firstTouch?.gclid ?? null,
      adsUploadStatus: r.adsUploadStatus,
      adsUploadedAt: r.adsUploadedAt ? r.adsUploadedAt.toISOString() : null,
      score,
    };
  });

  const byKind: Record<string, number> = {};
  for (const r of rows) if (inWindow(r, range.start, range.end)) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;

  return {
    range: rangeJson(range),
    trackingReady: ready,
    total: filtered.length,
    limit: opts.limit,
    offset: opts.offset,
    byKind,
    items,
  };
}
