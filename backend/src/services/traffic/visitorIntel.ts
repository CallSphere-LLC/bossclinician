import { pool } from "../../db/pool";
import { siteTimeZone } from "../siteTime";
import { CHANNEL_LABELS, SOURCE_LABELS, classifyChannel, type Channel } from "./classify";
import { scoreIntent } from "./intent";
import { MIN_ORG_CONFIDENCE, ownHosts } from "./tracking";
import { readTrafficSettings } from "./settings";
import {
  isIdentifiableOrg,
  type IdentityState,
  type IntentBand,
  type IntentInput,
  type IntentScore,
  type OrgType,
} from "./visitorTypes";

/**
 * Visitor Intelligence — the read layer behind /api/admin/traffic/visitors.
 *
 * SQL aggregates the window and applies a hard CANDIDATE filter (engaged
 * visitors: more than one page, real reading time, a CTA, a conversion, a
 * known contact or an identified organisation). JS then scores, filters, sorts
 * and paginates that small set, so there is exactly ONE scoring implementation
 * (intent.ts). Headline rates are computed over the FULL population in their
 * own query so "% identified" is quoted against the real denominator.
 *
 * Identity is all-time (a contact linked in June is still known in August);
 * activity is windowed. Visitor keys never leave the server: the API speaks in
 * numeric `traffic_visitors.id`.
 */

const CANDIDATE_CAP = 20000;
const ENGAGED_SECONDS_FLOOR = 30;
const DETAIL_DAYS = 3650;

export type VisitorSort = "recent" | "intent" | "pageviews" | "first_seen" | "value";

export interface VisitorFilters {
  days: number;
  identity: IdentityState | "all";
  band: IntentBand | "all";
  orgType: string;
  country: string;
  channel: string;
  converted: "all" | "yes" | "no";
  q: string;
  sort: VisitorSort;
  page: number;
  pageSize: number;
  includeBots: boolean;
  /** False for a role that may not see contacts: search must not match names or emails. */
  searchContacts?: boolean;
}

export interface VisitorRow {
  id: number;
  identityState: IdentityState;
  contactId: number | null;
  email: string | null;
  contactName: string | null;
  identifiedAt: string | null;
  companyName: string | null;
  companyDomain: string | null;
  orgType: OrgType | null;
  asn: string | null;
  asnOrg: string | null;
  orgConfidence: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  pageViews: number;
  sessions: number;
  activeDays: number;
  engagedSeconds: number;
  maxScrollPct: number;
  ctaClicks: number;
  checkoutStarts: number;
  lastPath: string | null;
  topPaths: string[];
  channel: Channel | null;
  channelLabel: string;
  source: string;
  sourceLabel: string;
  landingPath: string | null;
  referrerHost: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  paidClick: boolean;
  country: string | null;
  region: string | null;
  city: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  isBot: boolean;
  conversions: number;
  conversionKinds: string[];
  purchases: number;
  revenueCents: number;
  lastConversionAt: string | null;
  intent: IntentScore;
}

interface RosterSqlRow {
  visitor_id: string;
  last_seen: Date;
  sessions: number;
  page_views: number;
  active_days: number;
  is_bot: boolean;
  paid_click: boolean;
  first_seen_at: Date;
  contact_id: number | null;
  identified_at: Date | null;
  email: string | null;
  contact_name: string | null;
  first_channel: string | null;
  first_landing: string | null;
  first_referrer_host: string | null;
  first_utm_source: string | null;
  first_utm_medium: string | null;
  first_utm_campaign: string | null;
  first_gclid: string | null;
  first_gbraid: string | null;
  first_wbraid: string | null;
  first_msclkid: string | null;
  first_fbclid: string | null;
  top_paths: string[] | null;
  engaged_seconds: number | null;
  max_scroll: number | null;
  pages_completed: number | null;
  last_path: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  cta_clicks: number | null;
  checkout_starts: number | null;
  org_type: string | null;
  org_name: string | null;
  org_domain: string | null;
  asn: string | null;
  asn_org: string | null;
  org_confidence: number | null;
  conversions: number | null;
  conversion_kinds: string[] | null;
  purchases: number | null;
  revenue_cents: string | number | null;
  last_conversion_at: Date | null;
}

const ROSTER_SQL = `
WITH s AS (
  SELECT *
    FROM traffic_sessions
   WHERE visitor_id IS NOT NULL
     AND started_at >= now() - ($1::int * interval '1 day')
     AND ($2::bool OR NOT is_bot)
     AND ($4::bigint IS NULL OR visitor_id = $4::bigint)
     AND ($7::bool IS NOT TRUE OR $4::bigint IS NOT NULL OR NOT EXISTS (
           SELECT 1 FROM traffic_visitors iv JOIN contacts ic ON ic.id = iv.contact_id
            WHERE iv.id = traffic_sessions.visitor_id AND COALESCE(ic.is_internal, false)))
),
agg AS (
  SELECT visitor_id,
         max(last_seen_at) AS last_seen,
         count(*)::int AS sessions,
         COALESCE(sum(pageviews), 0)::int AS page_views,
         count(DISTINCT (started_at AT TIME ZONE $5::text)::date)::int AS active_days,
         bool_or(is_bot) AS is_bot,
         bool_or(gclid IS NOT NULL OR gbraid IS NOT NULL OR wbraid IS NOT NULL OR msclkid IS NOT NULL) AS paid_click
    FROM s
   GROUP BY visitor_id
),
pv AS (
  SELECT p.visitor_id,
         (
           ARRAY(SELECT DISTINCT x FROM unnest(array_agg(p.path)) x
                  WHERE x IS NOT NULL AND x NOT LIKE '/blog/%' LIMIT 60)
           ||
           ARRAY(SELECT DISTINCT x FROM unnest(array_agg(p.path)) x
                  WHERE x LIKE '/blog/%' LIMIT 5)
         ) AS top_paths,
         COALESCE(sum(p.seconds_on_page), 0)::int AS engaged_seconds,
         COALESCE(max(p.scroll_pct), 0)::int AS max_scroll,
         count(*) FILTER (WHERE p.scroll_pct >= 90)::int AS pages_completed
    FROM traffic_pageviews p
    JOIN s ON s.id = p.session_id
   GROUP BY p.visitor_id
),
last_pv AS (
  SELECT DISTINCT ON (p.visitor_id) p.visitor_id, p.path AS last_path
    FROM traffic_pageviews p
    JOIN s ON s.id = p.session_id
   ORDER BY p.visitor_id, p.occurred_at DESC
),
last_s AS (
  SELECT DISTINCT ON (visitor_id) visitor_id, country, region, city, device, browser, os
    FROM s
   ORDER BY visitor_id, last_seen_at DESC
),
ev AS (
  SELECT e.visitor_id,
         count(*) FILTER (WHERE e.name IN ('cta_click', 'outbound_click'))::int AS cta_clicks,
         count(*) FILTER (WHERE e.name = 'checkout_start')::int AS checkout_starts
    FROM traffic_events e
   WHERE e.visitor_id IN (SELECT visitor_id FROM agg)
     AND e.occurred_at >= now() - ($1::int * interval '1 day')
   GROUP BY e.visitor_id
),
org AS (
  SELECT DISTINCT ON (s.visitor_id)
         s.visitor_id, s.org_type, s.org_name, s.org_domain,
         c.asn, c.asn_org, c.confidence AS org_confidence
    FROM s
    LEFT JOIN traffic_org_cache c ON c.ip_prefix = s.ip_prefix
   WHERE s.org_type IS NOT NULL
   ORDER BY s.visitor_id, (s.org_name IS NOT NULL) DESC, c.confidence DESC NULLS LAST, s.last_seen_at DESC
),
conv AS (
  SELECT visitor_id,
         count(*)::int AS conversions,
         array_agg(DISTINCT kind) AS conversion_kinds,
         count(*) FILTER (WHERE kind = 'purchase')::int AS purchases,
         COALESCE(sum(value_cents) FILTER (WHERE kind = 'purchase'), 0)::bigint AS revenue_cents,
         max(occurred_at) AS last_conversion_at
    FROM traffic_conversions
   WHERE visitor_id IN (SELECT visitor_id FROM agg)
   GROUP BY visitor_id
)
SELECT a.visitor_id, a.last_seen, a.sessions, a.page_views, a.active_days, a.is_bot, a.paid_click,
       v.first_seen_at, v.contact_id, v.identified_at,
       ct.email::text AS email, NULLIF(ct.name, '') AS contact_name,
       fs.channel AS first_channel, fs.landing_path AS first_landing, fs.referrer_host AS first_referrer_host,
       fs.utm_source AS first_utm_source, fs.utm_medium AS first_utm_medium, fs.utm_campaign AS first_utm_campaign,
       fs.gclid AS first_gclid, fs.gbraid AS first_gbraid, fs.wbraid AS first_wbraid,
       fs.msclkid AS first_msclkid, fs.fbclid AS first_fbclid,
       pv.top_paths, pv.engaged_seconds, pv.max_scroll, pv.pages_completed,
       lp.last_path,
       ls.country, ls.region, ls.city, ls.device, ls.browser, ls.os,
       ev.cta_clicks, ev.checkout_starts,
       o.org_type, o.org_name, o.org_domain, o.asn, o.asn_org, o.org_confidence,
       cv.conversions, cv.conversion_kinds, cv.purchases, cv.revenue_cents, cv.last_conversion_at
  FROM agg a
  JOIN traffic_visitors v ON v.id = a.visitor_id
  LEFT JOIN contacts ct ON ct.id = v.contact_id
  LEFT JOIN traffic_sessions fs ON fs.id = v.first_session_id
  LEFT JOIN pv ON pv.visitor_id = a.visitor_id
  LEFT JOIN last_pv lp ON lp.visitor_id = a.visitor_id
  LEFT JOIN last_s ls ON ls.visitor_id = a.visitor_id
  LEFT JOIN ev ON ev.visitor_id = a.visitor_id
  LEFT JOIN org o ON o.visitor_id = a.visitor_id
  LEFT JOIN conv cv ON cv.visitor_id = a.visitor_id
 WHERE $4::bigint IS NOT NULL
    OR $3::bool IS TRUE
    OR a.page_views > 1
    OR a.sessions > 1
    OR v.contact_id IS NOT NULL
    OR o.org_name IS NOT NULL
    OR COALESCE(pv.engaged_seconds, 0) >= ${ENGAGED_SECONDS_FLOOR}
    OR COALESCE(ev.cta_clicks, 0) > 0
    OR COALESCE(ev.checkout_starts, 0) > 0
    OR COALESCE(cv.conversions, 0) > 0
 ORDER BY a.last_seen DESC
 LIMIT $6::int
`;

function n(v: unknown, dflt = 0): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : dflt;
}

function iso(d: Date | string | null | undefined): string {
  if (!d) return new Date(0).toISOString();
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString();
}

function isoOrNull(d: Date | string | null | undefined): string | null {
  return d ? iso(d) : null;
}

function daysBetween(a: Date | string, b: Date): number {
  const t1 = new Date(a).getTime();
  return Number.isFinite(t1) ? Math.max(0, (b.getTime() - t1) / 86_400_000) : 0;
}

/**
 * `org_name` is written to a session only when the classifier was confident
 * (tracking.ts), so a stored name is trusted even after its cache row expired;
 * a live cache row below the bar still vetoes it.
 */
function isNameable(orgType: unknown, confidence: unknown, name: unknown): boolean {
  if (!isIdentifiableOrg(orgType as string) || typeof name !== "string" || name === "") return false;
  return confidence === null || confidence === undefined || n(confidence) >= MIN_ORG_CONFIDENCE;
}

function toRow(r: RosterSqlRow, now: Date): VisitorRow {
  const known = r.contact_id !== null;
  const nameable = isNameable(r.org_type, r.org_confidence, r.org_name);
  const identityState: IdentityState = known ? "person" : nameable ? "company" : "anonymous";
  const src = classifyChannel({
    referrerHost: r.first_referrer_host,
    utmSource: r.first_utm_source,
    utmMedium: r.first_utm_medium,
    gclid: r.first_gclid,
    gbraid: r.first_gbraid,
    wbraid: r.first_wbraid,
    msclkid: r.first_msclkid,
    fbclid: r.first_fbclid,
    ownHosts: ownHosts(),
  });
  const channel = (r.first_channel as Channel | null) ?? null;
  const input: IntentInput = {
    paths: r.top_paths ?? [],
    pageViews: n(r.page_views),
    activeDays: n(r.active_days, 1),
    sessions: n(r.sessions, 1),
    daysSinceLastSeen: daysBetween(r.last_seen, now),
    daysSinceFirstSeen: daysBetween(r.first_seen_at, now),
    engagedSeconds: n(r.engaged_seconds),
    maxScrollPct: n(r.max_scroll),
    articlesCompleted: n(r.pages_completed),
    ctaClicks: n(r.cta_clicks),
    checkoutStarts: n(r.checkout_starts),
    channel,
    paidClick: Boolean(r.paid_click),
    orgType: r.org_type,
    isKnownPerson: known,
    isBot: Boolean(r.is_bot),
  };
  return {
    id: n(r.visitor_id),
    identityState,
    contactId: r.contact_id,
    email: r.email,
    contactName: r.contact_name,
    identifiedAt: isoOrNull(r.identified_at),
    companyName: nameable ? r.org_name : null,
    companyDomain: nameable ? r.org_domain : null,
    orgType: (r.org_type as OrgType | null) ?? null,
    asn: r.asn,
    asnOrg: r.asn_org,
    orgConfidence: r.org_confidence === null ? null : n(r.org_confidence),
    firstSeenAt: iso(r.first_seen_at),
    lastSeenAt: iso(r.last_seen),
    pageViews: n(r.page_views),
    sessions: n(r.sessions, 1),
    activeDays: n(r.active_days, 1),
    engagedSeconds: n(r.engaged_seconds),
    maxScrollPct: n(r.max_scroll),
    ctaClicks: n(r.cta_clicks),
    checkoutStarts: n(r.checkout_starts),
    lastPath: r.last_path,
    topPaths: (r.top_paths ?? []).slice(0, 12),
    channel,
    channelLabel: channel ? (CHANNEL_LABELS[channel] ?? channel) : "Untracked",
    source: src.source,
    sourceLabel: r.first_referrer_host && src.source === "referral" ? r.first_referrer_host : src.sourceLabel,
    landingPath: r.first_landing,
    referrerHost: r.first_referrer_host,
    utmSource: r.first_utm_source,
    utmCampaign: r.first_utm_campaign,
    paidClick: Boolean(r.paid_click),
    country: r.country,
    region: r.region,
    city: r.city,
    device: r.device,
    browser: r.browser,
    os: r.os,
    isBot: Boolean(r.is_bot),
    conversions: n(r.conversions),
    conversionKinds: r.conversion_kinds ?? [],
    purchases: n(r.purchases),
    revenueCents: n(r.revenue_cents),
    lastConversionAt: isoOrNull(r.last_conversion_at),
    intent: scoreIntent(input),
  };
}

async function fetchCandidates(
  days: number,
  includeBots: boolean,
  includeBounces: boolean,
  visitorId: number | null,
): Promise<{ rows: RosterSqlRow[]; tz: string }> {
  const tz = await siteTimeZone();
  const { rows } = await pool.query<RosterSqlRow>(ROSTER_SQL, [
    days,
    includeBots,
    includeBounces,
    visitorId,
    tz,
    CANDIDATE_CAP,
    await excludeInternal(),
  ]);
  return { rows, tz };
}

/** Honour the Traffic Settings switch that keeps staff (contacts.is_internal) out of every figure. */
async function excludeInternal(): Promise<boolean> {
  try {
    return (await readTrafficSettings()).excludeInternalContacts;
  } catch {
    return true;
  }
}

function clampDays(days: number): number {
  return Math.min(400, Math.max(1, Math.trunc(days) || 30));
}

/** Hide a contact's email and name from a role that may not see contacts. */
export function redactPeople<T extends { email: string | null; contactName: string | null }>(row: T, canSeeContacts: boolean): T {
  return canSeeContacts ? row : { ...row, email: row.email ? "hidden" : null, contactName: null };
}

// ─────────────────────────────────────────────────────────────────────────────
// Population stats
// ─────────────────────────────────────────────────────────────────────────────

const STATS_SQL = `
WITH s AS (
  SELECT s.*, v.contact_id, v.first_seen_at AS visitor_first_seen
    FROM traffic_sessions s
    JOIN traffic_visitors v ON v.id = s.visitor_id
   LEFT JOIN contacts ic ON ic.id = v.contact_id
   WHERE s.started_at >= now() - (($1::int + $2::int) * interval '1 day')
     AND s.started_at <  now() - ($2::int * interval '1 day')
     AND ($3::bool IS NOT TRUE OR NOT COALESCE(ic.is_internal, false))
)
SELECT
  count(DISTINCT visitor_id) FILTER (WHERE NOT is_bot)::int AS visitors,
  count(DISTINCT visitor_id) FILTER (WHERE NOT is_bot
    AND visitor_first_seen >= now() - (($1::int + $2::int) * interval '1 day'))::int AS new_visitors,
  count(*) FILTER (WHERE NOT is_bot)::int AS sessions,
  COALESCE(sum(pageviews) FILTER (WHERE NOT is_bot), 0)::int AS page_views,
  count(*) FILTER (WHERE is_bot)::int AS bot_sessions,
  count(*) FILTER (WHERE NOT is_bot AND pageviews <= 1)::int AS bounce_sessions,
  COALESCE(round(avg(duration_seconds) FILTER (WHERE NOT is_bot)), 0)::int AS avg_duration,
  count(DISTINCT visitor_id) FILTER (WHERE NOT is_bot AND contact_id IS NOT NULL)::int AS known_people,
  count(DISTINCT visitor_id) FILTER (WHERE NOT is_bot AND org_name IS NOT NULL)::int AS company_visitors,
  count(DISTINCT lower(COALESCE(org_domain, org_name))) FILTER (WHERE NOT is_bot AND org_name IS NOT NULL)::int AS identified_companies,
  count(DISTINCT visitor_id) FILTER (WHERE NOT is_bot AND org_type IS NOT NULL)::int AS org_resolved_visitors,
  count(DISTINCT visitor_id) FILTER (WHERE NOT is_bot AND converted)::int AS converted_visitors
FROM s
`;

interface StatsRow {
  visitors: number;
  new_visitors: number;
  sessions: number;
  page_views: number;
  bot_sessions: number;
  bounce_sessions: number;
  avg_duration: number;
  known_people: number;
  company_visitors: number;
  identified_companies: number;
  org_resolved_visitors: number;
  converted_visitors: number;
}

async function populationStats(days: number, offsetDays = 0): Promise<StatsRow> {
  const { rows } = await pool.query<StatsRow>(STATS_SQL, [days, offsetDays, await excludeInternal()]);
  const r = rows[0];
  return {
    visitors: n(r?.visitors),
    new_visitors: n(r?.new_visitors),
    sessions: n(r?.sessions),
    page_views: n(r?.page_views),
    bot_sessions: n(r?.bot_sessions),
    bounce_sessions: n(r?.bounce_sessions),
    avg_duration: n(r?.avg_duration),
    known_people: n(r?.known_people),
    company_visitors: n(r?.company_visitors),
    identified_companies: n(r?.identified_companies),
    org_resolved_visitors: n(r?.org_resolved_visitors),
    converted_visitors: n(r?.converted_visitors),
  };
}

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// People (roster)
// ─────────────────────────────────────────────────────────────────────────────

export interface PeopleResponse {
  days: number;
  timeZone: string;
  stats: {
    visitors: number;
    knownPeople: number;
    identifiedCompanies: number;
    hotVisitors: number;
    pageViews: number;
    companyIdRate: number;
    personIdRate: number;
    orgResolvedPct: number;
    botSessions: number;
  };
  rows: VisitorRow[];
  total: number;
  truncated: boolean;
  facets: {
    countries: Array<{ label: string; count: number }>;
    orgTypes: Array<{ label: string; count: number }>;
    channels: Array<{ label: string; count: number }>;
  };
}

function facet(rows: VisitorRow[], pick: (r: VisitorRow) => string | null): Array<{ label: string; count: number }> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = pick(r);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 30);
}

export async function loadPeople(filters: VisitorFilters): Promise<PeopleResponse> {
  const days = clampDays(filters.days);
  const now = new Date();
  const [{ rows: raw, tz }, stats] = await Promise.all([
    fetchCandidates(days, filters.includeBots, false, null),
    populationStats(days),
  ]);
  const scored = raw.map((r) => ({ row: toRow(r, now), allPaths: r.top_paths ?? [] }));
  const all = scored.map((x) => x.row);

  const q = filters.q.trim().toLowerCase();
  let rows = scored
    .filter(({ row: r, allPaths }) => {
      if (filters.identity !== "all" && r.identityState !== filters.identity) return false;
      if (filters.band !== "all" && r.intent.band !== filters.band) return false;
      if (filters.orgType !== "all" && r.orgType !== filters.orgType) return false;
      if (filters.country !== "all" && r.country !== filters.country) return false;
      if (filters.channel !== "all" && r.channel !== filters.channel && r.source !== filters.channel) return false;
      if (filters.converted === "yes" && r.conversions === 0) return false;
      if (filters.converted === "no" && r.conversions > 0) return false;
      if (q) {
        const contactText = filters.searchContacts === false ? [] : [r.email, r.contactName];
        const hay = [r.companyName, r.companyDomain, ...contactText, r.lastPath, r.asnOrg, r.city, r.referrerHost, r.utmCampaign, ...allPaths]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((x) => x.row);

  const cmp: Record<VisitorSort, (a: VisitorRow, b: VisitorRow) => number> = {
    recent: (a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt),
    first_seen: (a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt),
    pageviews: (a, b) => b.pageViews - a.pageViews,
    value: (a, b) => b.revenueCents - a.revenueCents || b.conversions - a.conversions,
    intent: (a, b) => b.intent.score - a.intent.score || b.lastSeenAt.localeCompare(a.lastSeenAt),
  };
  rows = rows.sort(cmp[filters.sort] ?? cmp.intent);

  const total = rows.length;
  const pageSize = Math.min(200, Math.max(10, Math.trunc(filters.pageSize) || 50));
  const page = Math.max(1, Math.trunc(filters.page) || 1);

  return {
    days,
    timeZone: tz,
    stats: {
      visitors: stats.visitors,
      knownPeople: stats.known_people,
      identifiedCompanies: stats.identified_companies,
      hotVisitors: all.filter((r) => r.intent.band === "hot").length,
      pageViews: stats.page_views,
      companyIdRate: pct(stats.company_visitors, stats.visitors),
      personIdRate: pct(stats.known_people, stats.visitors),
      orgResolvedPct: pct(stats.org_resolved_visitors, stats.visitors),
      botSessions: stats.bot_sessions,
    },
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    total,
    truncated: raw.length >= CANDIDATE_CAP,
    facets: {
      countries: facet(all, (r) => r.country),
      orgTypes: facet(all, (r) => r.orgType),
      channels: facet(all, (r) => r.channel),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Companies
// ─────────────────────────────────────────────────────────────────────────────

export interface CompanyRow {
  key: string;
  companyName: string;
  companyDomain: string | null;
  orgType: OrgType;
  asn: string | null;
  visitors: number;
  knownPeople: number;
  pageViews: number;
  sessions: number;
  conversions: number;
  revenueCents: number;
  firstSeenAt: string;
  lastSeenAt: string;
  country: string | null;
  topIntent: number;
  topBand: IntentBand;
  topPaths: string[];
  visitorIds: number[];
}

export interface CompaniesResponse {
  days: number;
  rows: CompanyRow[];
  total: number;
  stats: { companies: number; visitors: number; knownPeople: number; pageViews: number; hotCompanies: number };
  networkMix: Array<{ orgType: string; visitors: number }>;
}

export async function loadCompanies(filters: { days: number; q: string; orgType: string; page: number; pageSize: number }): Promise<CompaniesResponse> {
  const days = clampDays(filters.days);
  const now = new Date();
  const { rows: raw } = await fetchCandidates(days, false, true, null);

  const byKey = new Map<string, CompanyRow & { _paths: Map<string, number> }>();
  const mix = new Map<string, number>();
  for (const sql of raw) {
    const row = toRow(sql, now);
    if (row.orgType) mix.set(row.orgType, (mix.get(row.orgType) ?? 0) + 1);
    if (!row.companyName) continue;
    const key = (row.companyDomain ?? row.companyName).toLowerCase();
    let c = byKey.get(key);
    if (!c) {
      c = {
        key,
        companyName: row.companyName,
        companyDomain: row.companyDomain,
        orgType: row.orgType ?? "business",
        asn: row.asn,
        visitors: 0,
        knownPeople: 0,
        pageViews: 0,
        sessions: 0,
        conversions: 0,
        revenueCents: 0,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        country: row.country,
        topIntent: 0,
        topBand: "cold",
        topPaths: [],
        visitorIds: [],
        _paths: new Map(),
      };
      byKey.set(key, c);
    }
    c.visitors += 1;
    if (row.identityState === "person") c.knownPeople += 1;
    c.pageViews += row.pageViews;
    c.sessions += row.sessions;
    c.conversions += row.conversions;
    c.revenueCents += row.revenueCents;
    if (row.firstSeenAt < c.firstSeenAt) c.firstSeenAt = row.firstSeenAt;
    if (row.lastSeenAt > c.lastSeenAt) c.lastSeenAt = row.lastSeenAt;
    if (row.intent.score > c.topIntent) {
      c.topIntent = row.intent.score;
      c.topBand = row.intent.band;
    }
    c.country = c.country ?? row.country;
    if (c.visitorIds.length < 50) c.visitorIds.push(row.id);
    for (const p of row.topPaths) c._paths.set(p, (c._paths.get(p) ?? 0) + 1);
  }

  let rows: CompanyRow[] = [...byKey.values()].map(({ _paths, ...rest }) => ({
    ...rest,
    topPaths: [..._paths.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([p]) => p),
  }));
  const q = filters.q.trim().toLowerCase();
  if (q) rows = rows.filter((r) => [r.companyName, r.companyDomain, r.asn, r.country].filter(Boolean).join(" ").toLowerCase().includes(q));
  if (filters.orgType !== "all") rows = rows.filter((r) => r.orgType === filters.orgType);
  rows.sort((a, b) => b.topIntent - a.topIntent || b.visitors - a.visitors);

  const total = rows.length;
  const pageSize = Math.min(200, Math.max(10, Math.trunc(filters.pageSize) || 50));
  const page = Math.max(1, Math.trunc(filters.page) || 1);
  return {
    days,
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    total,
    stats: {
      companies: total,
      visitors: rows.reduce((s, r) => s + r.visitors, 0),
      knownPeople: rows.reduce((s, r) => s + r.knownPeople, 0),
      pageViews: rows.reduce((s, r) => s + r.pageViews, 0),
      hotCompanies: rows.filter((r) => r.topIntent >= 70).length,
    },
    networkMix: [...mix.entries()].map(([orgType, visitors]) => ({ orgType, visitors })).sort((a, b) => b.visitors - a.visitors),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Overview
// ─────────────────────────────────────────────────────────────────────────────

export interface Segment {
  key: string;
  label: string;
  visitors: number;
  salesReady: number;
  converted: number;
  purchasers: number;
  revenueCents: number;
  avgIntent: number;
}

export interface OverviewResponse {
  generatedAt: string;
  days: number;
  timeZone: string;
  trackingStartedAt: string | null;
  truncated: boolean;
  current: {
    visitors: number;
    newVisitors: number;
    returningVisitors: number;
    sessions: number;
    pageViews: number;
    bounceRate: number;
    avgSessionSeconds: number;
    engagedVisitors: number;
    salesReadyVisitors: number;
    knownPeople: number;
    identifiedCompanies: number;
    convertedVisitors: number;
    conversions: number;
    attributedConversions: number;
    purchases: number;
    revenueCents: number;
    attributedRevenueCents: number;
    avgIntent: number;
    botSessions: number;
  };
  previous: { visitors: number; sessions: number; pageViews: number; conversions: number; revenueCents: number };
  trend: Array<{ date: string; visitors: number; sessions: number; pageViews: number; conversions: number; revenueCents: number }>;
  funnel: Array<{ key: string; label: string; value: number; description: string }>;
  conversionsByKind: Array<{ kind: string; count: number; valueCents: number; attributed: number }>;
  intentOutcomes: Array<{ band: IntentBand; visitors: number; converted: number; purchasers: number; revenueCents: number }>;
  channels: Segment[];
  sources: Segment[];
  pages: Segment[];
  countries: Segment[];
  topPages: Array<{ path: string; views: number; visitors: number; avgSeconds: number }>;
  landingPages: Array<{ path: string; sessions: number; converted: number; bounceRate: number }>;
  referrers: Array<{ host: string; sessions: number }>;
  devices: Array<{ label: string; sessions: number }>;
  browsers: Array<{ label: string; sessions: number }>;
  opportunities: Array<{
    visitorId: number;
    identityState: IdentityState;
    name: string;
    companyName: string | null;
    score: number;
    band: IntentBand;
    lastSeenAt: string;
    lastPath: string | null;
    source: string;
    strongestSignal: string;
    nextAction: string;
    priority: "now" | "today" | "nurture";
  }>;
  leaks: Array<{ key: string; title: string; count: number; description: string; action: string; tab: "people" | "companies" }>;
  recentConversions: Array<{
    id: number;
    kind: string;
    occurredAt: string;
    valueCents: number | null;
    currency: string | null;
    visitorId: number | null;
    contactName: string | null;
    email: string | null;
    channel: string | null;
    source: string | null;
  }>;
  coverage: { personIdRate: number; companyIdRate: number; orgResolvedPct: number; attributedConversionRate: number };
}

function pageBucket(raw: string): string | null {
  let path = String(raw || "").split("#")[0]?.split("?")[0] || "/";
  path = path.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  if (/^\/(?:admin|api)(?:\/|$)/i.test(path)) return null;
  if (/^\/checkout\/success(?:\/|$)/i.test(path)) return null;
  const fam = path.match(/^\/(blog|podcasts|resources|downloads|events|f|quiz|funnel)(?:\/|$)/i);
  if (fam) return `/${(fam[1] ?? "").toLowerCase()}/*`;
  const parts = path.split("/").filter(Boolean);
  if (parts.length > 2) return `/${parts.slice(0, 2).join("/")}`;
  return path.toLowerCase();
}

type Acc = { key: string; label: string; visitors: number; salesReady: number; converted: number; purchasers: number; revenueCents: number; intent: number };

function add(map: Map<string, Acc>, key: string, label: string, row: VisitorRow): void {
  const a = map.get(key) ?? { key, label, visitors: 0, salesReady: 0, converted: 0, purchasers: 0, revenueCents: 0, intent: 0 };
  a.visitors += 1;
  a.intent += row.intent.score;
  if (row.intent.band === "hot" || row.intent.band === "warm") a.salesReady += 1;
  if (row.conversions > 0) a.converted += 1;
  if (row.purchases > 0) a.purchasers += 1;
  a.revenueCents += row.revenueCents;
  map.set(key, a);
}

function finish(map: Map<string, Acc>, limit: number): Segment[] {
  return [...map.values()]
    .map((a) => ({
      key: a.key,
      label: a.label,
      visitors: a.visitors,
      salesReady: a.salesReady,
      converted: a.converted,
      purchasers: a.purchasers,
      revenueCents: a.revenueCents,
      avgIntent: a.visitors > 0 ? Math.round((a.intent / a.visitors) * 10) / 10 : 0,
    }))
    .sort((a, b) => b.revenueCents - a.revenueCents || b.converted - a.converted || b.salesReady - a.salesReady || b.visitors - a.visitors)
    .slice(0, limit);
}

function nextAction(row: VisitorRow): string {
  if (row.identityState === "person" && row.purchases > 0) return "Existing customer researching again — offer the next step";
  if (row.identityState === "person") return "Known contact showing intent — send a personal follow-up";
  if (row.identityState === "company") return "Verify the organisation before any outreach, then research the account";
  if (row.checkoutStarts > 0) return "Started checkout without paying — check the checkout recovery sequence";
  if (row.intent.band === "hot") return `Strengthen the call-to-action on ${row.lastPath ?? "the money page"} and retarget this cohort`;
  return "Keep nurturing and watch for a repeat visit";
}

function priority(row: VisitorRow): "now" | "today" | "nurture" {
  if (row.intent.band === "hot" && row.identityState === "person") return "now";
  if (row.intent.band === "hot" || row.intent.band === "warm") return "today";
  return "nurture";
}

const MONEY_PATH_RE = /^\/(?:checkout|cart|book-a-call|apply|contact|club|lounge|boardroom|services|retreats)(?:\/|$)/i;

export async function loadOverview(rawDays: number): Promise<OverviewResponse> {
  const days = clampDays(rawDays);
  const now = new Date();
  const tz = await siteTimeZone();

  const [{ rows: raw }, stats, prev, trend, convKinds, prevConv, topPages, landing, referrers, devices, browsers, recent, started] =
    await Promise.all([
      fetchCandidates(days, false, false, null),
      populationStats(days),
      populationStats(days, days),
      pool.query<{ day: string; visitors: number; sessions: number; page_views: number; conversions: number; revenue_cents: string }>(
        `WITH cal AS (
           SELECT generate_series((now() AT TIME ZONE $2::text)::date - ($1::int - 1),
                                  (now() AT TIME ZONE $2::text)::date, interval '1 day')::date AS day
         ),
         t AS (
           SELECT (started_at AT TIME ZONE $2::text)::date AS day,
                  count(DISTINCT visitor_id)::int AS visitors, count(*)::int AS sessions,
                  COALESCE(sum(pageviews), 0)::int AS page_views
             FROM traffic_sessions
            WHERE NOT is_bot AND visitor_id IS NOT NULL
              AND started_at >= now() - (($1::int + 1) * interval '1 day')
            GROUP BY 1
         ),
         c AS (
           SELECT (occurred_at AT TIME ZONE $2::text)::date AS day, count(*)::int AS conversions,
                  COALESCE(sum(value_cents) FILTER (WHERE kind = 'purchase'), 0)::bigint AS revenue_cents
             FROM traffic_conversions
            WHERE occurred_at >= now() - (($1::int + 1) * interval '1 day')
            GROUP BY 1
         )
         SELECT to_char(cal.day, 'YYYY-MM-DD') AS day,
                COALESCE(t.visitors, 0) AS visitors, COALESCE(t.sessions, 0) AS sessions,
                COALESCE(t.page_views, 0) AS page_views, COALESCE(c.conversions, 0) AS conversions,
                COALESCE(c.revenue_cents, 0) AS revenue_cents
           FROM cal LEFT JOIN t ON t.day = cal.day LEFT JOIN c ON c.day = cal.day
          ORDER BY cal.day`,
        [days, tz],
      ),
      pool.query<{ kind: string; count: number; value_cents: string; attributed: number }>(
        `SELECT kind, count(*)::int AS count,
                COALESCE(sum(value_cents), 0)::bigint AS value_cents,
                count(*) FILTER (WHERE visitor_id IS NOT NULL)::int AS attributed
           FROM traffic_conversions
          WHERE occurred_at >= now() - ($1::int * interval '1 day')
          GROUP BY kind ORDER BY count(*) DESC`,
        [days],
      ),
      pool.query<{ conversions: number; revenue_cents: string }>(
        `SELECT count(*)::int AS conversions,
                COALESCE(sum(value_cents) FILTER (WHERE kind = 'purchase'), 0)::bigint AS revenue_cents
           FROM traffic_conversions
          WHERE occurred_at >= now() - ($1::int * 2 * interval '1 day')
            AND occurred_at <  now() - ($1::int * interval '1 day')`,
        [days],
      ),
      pool.query<{ path: string; views: number; visitors: number; avg_seconds: number }>(
        `SELECT p.path, count(*)::int AS views, count(DISTINCT p.visitor_id)::int AS visitors,
                COALESCE(round(avg(p.seconds_on_page)), 0)::int AS avg_seconds
           FROM traffic_pageviews p JOIN traffic_sessions s ON s.id = p.session_id
          WHERE p.occurred_at >= now() - ($1::int * interval '1 day') AND NOT s.is_bot
          GROUP BY p.path ORDER BY count(*) DESC LIMIT 15`,
        [days],
      ),
      pool.query<{ path: string; sessions: number; converted: number; bounces: number }>(
        `SELECT landing_path AS path, count(*)::int AS sessions,
                count(*) FILTER (WHERE converted)::int AS converted,
                count(*) FILTER (WHERE pageviews <= 1)::int AS bounces
           FROM traffic_sessions
          WHERE started_at >= now() - ($1::int * interval '1 day') AND NOT is_bot AND landing_path IS NOT NULL
          GROUP BY landing_path ORDER BY count(*) DESC LIMIT 15`,
        [days],
      ),
      pool.query<{ host: string; sessions: number }>(
        `SELECT referrer_host AS host, count(*)::int AS sessions
           FROM traffic_sessions
          WHERE started_at >= now() - ($1::int * interval '1 day') AND NOT is_bot AND referrer_host IS NOT NULL
          GROUP BY referrer_host ORDER BY count(*) DESC LIMIT 12`,
        [days],
      ),
      pool.query<{ label: string; sessions: number }>(
        `SELECT COALESCE(device, 'unknown') AS label, count(*)::int AS sessions
           FROM traffic_sessions
          WHERE started_at >= now() - ($1::int * interval '1 day') AND NOT is_bot
          GROUP BY 1 ORDER BY 2 DESC`,
        [days],
      ),
      pool.query<{ label: string; sessions: number }>(
        `SELECT COALESCE(browser, 'Other') AS label, count(*)::int AS sessions
           FROM traffic_sessions
          WHERE started_at >= now() - ($1::int * interval '1 day') AND NOT is_bot
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
        [days],
      ),
      pool.query<{
        id: string;
        kind: string;
        occurred_at: Date;
        value_cents: number | null;
        currency: string | null;
        visitor_id: string | null;
        contact_name: string | null;
        email: string | null;
        first_touch: Record<string, unknown> | null;
      }>(
        `SELECT c.id, c.kind, c.occurred_at, c.value_cents, c.currency, c.visitor_id,
                NULLIF(ct.name, '') AS contact_name, ct.email::text AS email, c.first_touch
           FROM traffic_conversions c
           LEFT JOIN contacts ct ON ct.id = c.contact_id
          WHERE c.occurred_at >= now() - ($1::int * interval '1 day')
          ORDER BY c.occurred_at DESC LIMIT 12`,
        [days],
      ),
      pool.query<{ started_at: Date | null }>(`SELECT min(started_at) AS started_at FROM traffic_sessions`),
    ]);

  const rows = raw.map((r) => ({ row: toRow(r, now), allPaths: r.top_paths ?? [] }));
  const visitors = rows.map((x) => x.row);

  const channelMap = new Map<string, Acc>();
  const sourceMap = new Map<string, Acc>();
  const pageMap = new Map<string, Acc>();
  const countryMap = new Map<string, Acc>();
  for (const { row, allPaths } of rows) {
    const ch = row.channel ?? "direct";
    add(channelMap, ch, CHANNEL_LABELS[ch as Channel] ?? ch, row);
    add(sourceMap, row.source, SOURCE_LABELS[row.source] ?? row.source, row);
    if (row.country) add(countryMap, row.country, row.country, row);
    for (const p of new Set(allPaths.map(pageBucket).filter((x): x is string => Boolean(x)))) add(pageMap, p, p, row);
  }

  const salesReady = visitors.filter((r) => r.intent.band === "hot" || r.intent.band === "warm");
  const bands: IntentBand[] = ["hot", "warm", "cool", "cold"];
  const kinds = convKinds.rows.map((k) => ({ kind: k.kind, count: n(k.count), valueCents: n(k.value_cents), attributed: n(k.attributed) }));
  const conversions = kinds.reduce((s, k) => s + k.count, 0);
  const attributedConversions = kinds.reduce((s, k) => s + k.attributed, 0);
  const purchaseKind = kinds.find((k) => k.kind === "purchase");
  const attributedRevenueCents = visitors.reduce((s, r) => s + r.revenueCents, 0);

  const opportunityScore = (r: VisitorRow) => {
    const identityBoost = r.identityState === "person" ? 40 : r.identityState === "company" ? 12 : 0;
    const ageHours = Math.max(0, (now.getTime() - new Date(r.lastSeenAt).getTime()) / 3_600_000);
    return r.intent.score + identityBoost + (r.checkoutStarts > 0 && r.purchases === 0 ? 15 : 0) - Math.min(30, ageHours / 8);
  };

  const hasMoney = (paths: string[]) => paths.some((p) => MONEY_PATH_RE.test(p));
  const leaks: OverviewResponse["leaks"] = [
    {
      key: "checkout-abandoned",
      title: "Started checkout, did not buy",
      count: visitors.filter((r) => r.checkoutStarts > 0 && r.purchases === 0).length,
      description: "Visitors created an order at checkout in this period but have no paid order.",
      action: "Check the checkout recovery emails and the offer page",
      tab: "people",
    },
    {
      key: "money-page-no-conversion",
      title: "Money-page interest not captured",
      count: rows.filter((x) => x.row.conversions === 0 && hasMoney(x.allPaths)).length,
      description: "Visitors read checkout, booking, application, programme or retreat pages without converting.",
      action: "Tighten the call-to-action and add a lighter next step",
      tab: "people",
    },
    {
      key: "known-ready",
      title: "Known contacts showing intent",
      count: salesReady.filter((r) => r.identityState === "person").length,
      description: "People already in your contacts are warm or hot on the site right now.",
      action: "Send a personal follow-up",
      tab: "people",
    },
    {
      key: "paid-no-conversion",
      title: "Paid visitors without a conversion",
      count: visitors.filter((r) => r.paidClick && r.conversions === 0).length,
      description: "Visitors who arrived from a paid ad engaged but did not convert.",
      action: "Review the landing page and the ad's promise",
      tab: "people",
    },
    {
      key: "anonymous-ready",
      title: "Sales-ready but anonymous",
      count: salesReady.filter((r) => r.identityState === "anonymous").length,
      description: "High-intent visitors who have not told you who they are yet.",
      action: "Offer a free resource or quiz to capture them",
      tab: "people",
    },
    {
      key: "company-signals",
      title: "Organisations to verify",
      count: visitors.filter((r) => r.identityState === "company" && r.intent.band !== "cold").length,
      description: "Network-derived organisation matches with real engagement. Verify before any outreach.",
      action: "Open Organisations and research the account",
      tab: "companies",
    },
  ];

  const pv = stats.page_views;
  return {
    generatedAt: now.toISOString(),
    days,
    timeZone: tz,
    trackingStartedAt: isoOrNull(started.rows[0]?.started_at ?? null),
    truncated: raw.length >= CANDIDATE_CAP,
    current: {
      visitors: stats.visitors,
      newVisitors: stats.new_visitors,
      returningVisitors: visitors.filter((r) => r.activeDays >= 2).length,
      sessions: stats.sessions,
      pageViews: pv,
      bounceRate: pct(stats.bounce_sessions, stats.sessions),
      avgSessionSeconds: stats.avg_duration,
      engagedVisitors: visitors.length,
      salesReadyVisitors: salesReady.length,
      knownPeople: stats.known_people,
      identifiedCompanies: stats.identified_companies,
      convertedVisitors: stats.converted_visitors,
      conversions,
      attributedConversions,
      purchases: purchaseKind?.count ?? 0,
      revenueCents: purchaseKind?.valueCents ?? 0,
      attributedRevenueCents,
      avgIntent: visitors.length ? Math.round((visitors.reduce((s, r) => s + r.intent.score, 0) / visitors.length) * 10) / 10 : 0,
      botSessions: stats.bot_sessions,
    },
    previous: {
      visitors: prev.visitors,
      sessions: prev.sessions,
      pageViews: prev.page_views,
      conversions: n(prevConv.rows[0]?.conversions),
      revenueCents: n(prevConv.rows[0]?.revenue_cents),
    },
    trend: trend.rows.map((t) => ({
      date: t.day,
      visitors: n(t.visitors),
      sessions: n(t.sessions),
      pageViews: n(t.page_views),
      conversions: n(t.conversions),
      revenueCents: n(t.revenue_cents),
    })),
    funnel: [
      { key: "visitors", label: "Visitors", value: stats.visitors, description: "Every consenting, non-automated visitor in the period." },
      { key: "engaged", label: "Engaged", value: visitors.length, description: "More than one page, real reading time, a click, a conversion, or a known identity." },
      { key: "salesReady", label: "Sales-ready", value: salesReady.length, description: "Warm or hot on the explainable intent score." },
      { key: "converted", label: "Converted", value: stats.converted_visitors, description: "Submitted a form, booked, subscribed, took a quiz or bought." },
      { key: "purchased", label: "Purchased", value: visitors.filter((r) => r.purchases > 0).length, description: "Engaged visitors with a paid order linked to their browser." },
    ],
    conversionsByKind: kinds,
    intentOutcomes: bands.map((band) => {
      const inBand = visitors.filter((r) => r.intent.band === band);
      return {
        band,
        visitors: inBand.length,
        converted: inBand.filter((r) => r.conversions > 0).length,
        purchasers: inBand.filter((r) => r.purchases > 0).length,
        revenueCents: inBand.reduce((s, r) => s + r.revenueCents, 0),
      };
    }),
    channels: finish(channelMap, 8),
    sources: finish(sourceMap, 12),
    pages: finish(pageMap, 15),
    countries: finish(countryMap, 12),
    topPages: topPages.rows.map((r) => ({ path: r.path, views: n(r.views), visitors: n(r.visitors), avgSeconds: n(r.avg_seconds) })),
    landingPages: landing.rows.map((r) => ({ path: r.path, sessions: n(r.sessions), converted: n(r.converted), bounceRate: pct(n(r.bounces), n(r.sessions)) })),
    referrers: referrers.rows.map((r) => ({ host: r.host, sessions: n(r.sessions) })),
    devices: devices.rows.map((r) => ({ label: r.label, sessions: n(r.sessions) })),
    browsers: browsers.rows.map((r) => ({ label: r.label, sessions: n(r.sessions) })),
    opportunities: visitors
      .filter((r) => r.intent.band !== "cold")
      .sort((a, b) => opportunityScore(b) - opportunityScore(a))
      .slice(0, 15)
      .map((r) => ({
        visitorId: r.id,
        identityState: r.identityState,
        name: r.contactName || r.email || r.companyName || `Visitor #${r.id}`,
        companyName: r.companyName,
        score: r.intent.score,
        band: r.intent.band,
        lastSeenAt: r.lastSeenAt,
        lastPath: r.lastPath,
        source: r.sourceLabel,
        strongestSignal: r.intent.signals[0]?.label ?? "Engaged website visit",
        nextAction: nextAction(r),
        priority: priority(r),
      })),
    leaks: leaks.filter((l) => l.count > 0),
    recentConversions: recent.rows.map((r) => ({
      id: n(r.id),
      kind: r.kind,
      occurredAt: iso(r.occurred_at),
      valueCents: r.value_cents,
      currency: r.currency,
      visitorId: r.visitor_id ? n(r.visitor_id) : null,
      contactName: r.contact_name,
      email: r.email,
      channel: typeof r.first_touch?.channel === "string" ? (r.first_touch.channel as string) : null,
      source: typeof r.first_touch?.source === "string" ? (SOURCE_LABELS[r.first_touch.source as string] ?? (r.first_touch.source as string)) : null,
    })),
    coverage: {
      personIdRate: pct(stats.known_people, stats.visitors),
      companyIdRate: pct(stats.company_visitors, stats.visitors),
      orgResolvedPct: pct(stats.org_resolved_visitors, stats.visitors),
      attributedConversionRate: pct(attributedConversions, conversions),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Single visitor journey
// ─────────────────────────────────────────────────────────────────────────────

export interface JourneySession {
  id: number;
  startedAt: string;
  lastSeenAt: string;
  durationSeconds: number;
  pageviews: number;
  channel: string | null;
  channelLabel: string;
  sourceLabel: string;
  landingPath: string | null;
  referrer: string | null;
  utm: string | null;
  device: string | null;
  location: string | null;
  orgType: string | null;
  orgName: string | null;
  isBot: boolean;
  converted: boolean;
}

export interface TimelineEvent {
  ts: string;
  kind: "pageview" | "event" | "conversion";
  sessionId: number | null;
  path: string | null;
  title: string | null;
  detail: string | null;
  seconds: number | null;
  scrollPct: number | null;
  valueCents: number | null;
}

export interface VisitorDetail extends VisitorRow {
  sessionsList: JourneySession[];
  timeline: TimelineEvent[];
  orgReasons: string[];
  orgPtrHost: string | null;
}

export async function loadVisitorDetail(visitorId: number): Promise<VisitorDetail | null> {
  if (!Number.isInteger(visitorId) || visitorId <= 0) return null;
  const now = new Date();
  const { rows } = await fetchCandidates(DETAIL_DAYS, true, true, visitorId);
  const base = rows[0];
  if (!base) return null;
  const row = toRow(base, now);

  const [sessions, timeline, orgInfo] = await Promise.all([
    pool.query<{
      id: string;
      started_at: Date;
      last_seen_at: Date;
      duration_seconds: number;
      pageviews: number;
      channel: string | null;
      landing_path: string | null;
      referrer: string | null;
      referrer_host: string | null;
      utm_source: string | null;
      utm_medium: string | null;
      utm_campaign: string | null;
      gclid: string | null;
      gbraid: string | null;
      wbraid: string | null;
      msclkid: string | null;
      fbclid: string | null;
      device: string | null;
      browser: string | null;
      os: string | null;
      country: string | null;
      region: string | null;
      city: string | null;
      org_type: string | null;
      org_name: string | null;
      is_bot: boolean;
      converted: boolean;
    }>(
      `SELECT id, started_at, last_seen_at, duration_seconds, pageviews, channel, landing_path, referrer, referrer_host,
              utm_source, utm_medium, utm_campaign, gclid, gbraid, wbraid, msclkid, fbclid,
              device, browser, os, country, region, city, org_type, org_name, is_bot, converted
         FROM traffic_sessions WHERE visitor_id = $1
        ORDER BY started_at DESC LIMIT 200`,
      [visitorId],
    ),
    pool.query<{
      ts: Date;
      kind: TimelineEvent["kind"];
      session_id: string | null;
      path: string | null;
      title: string | null;
      detail: string | null;
      seconds: number | null;
      scroll_pct: number | null;
      value_cents: number | null;
    }>(
      `SELECT * FROM (
         SELECT * FROM (
           SELECT occurred_at AS ts, 'pageview' AS kind, session_id, path, title, NULL::text AS detail,
                  seconds_on_page AS seconds, scroll_pct, NULL::int AS value_cents
             FROM traffic_pageviews WHERE visitor_id = $1
           UNION ALL
           SELECT occurred_at, 'event', session_id, path, replace(initcap(replace(name, '_', ' ')), 'Cta', 'CTA'),
                  NULLIF(COALESCE(props->>'label', props->>'href', props->>'orderId', ''), ''),
                  NULL::int, NULL::int, NULL::int
             FROM traffic_events WHERE visitor_id = $1
           UNION ALL
           SELECT occurred_at, 'conversion', session_id, NULL::text, initcap(kind),
                  source_table || ' #' || source_id, NULL::int, NULL::int, value_cents
             FROM traffic_conversions WHERE visitor_id = $1
         ) e ORDER BY ts DESC LIMIT 600
       ) recent ORDER BY ts ASC`,
      [visitorId],
    ),
    pool.query<{ reasons: unknown; ptr_host: string | null }>(
      `SELECT c.reasons, c.ptr_host
         FROM traffic_sessions s JOIN traffic_org_cache c ON c.ip_prefix = s.ip_prefix
        WHERE s.visitor_id = $1 AND s.org_type IS NOT NULL
        ORDER BY (s.org_name IS NOT NULL) DESC, s.last_seen_at DESC LIMIT 1`,
      [visitorId],
    ),
  ]);

  const own = ownHosts();
  return {
    ...row,
    sessionsList: sessions.rows.map((s) => {
      const src = classifyChannel({
        referrerHost: s.referrer_host,
        utmSource: s.utm_source,
        utmMedium: s.utm_medium,
        gclid: s.gclid,
        gbraid: s.gbraid,
        wbraid: s.wbraid,
        msclkid: s.msclkid,
        fbclid: s.fbclid,
        ownHosts: own,
      });
      const ch = (s.channel as Channel | null) ?? null;
      return {
        id: n(s.id),
        startedAt: iso(s.started_at),
        lastSeenAt: iso(s.last_seen_at),
        durationSeconds: n(s.duration_seconds),
        pageviews: n(s.pageviews),
        channel: ch,
        channelLabel: ch ? (CHANNEL_LABELS[ch] ?? ch) : "Untracked",
        sourceLabel: s.referrer_host && src.source === "referral" ? s.referrer_host : src.sourceLabel,
        landingPath: s.landing_path,
        referrer: s.referrer,
        utm: [s.utm_source, s.utm_medium, s.utm_campaign].filter(Boolean).join(" / ") || null,
        device: [s.device, s.browser, s.os].filter(Boolean).join(" · ") || null,
        location: [s.city, s.region, s.country].filter(Boolean).join(", ") || null,
        orgType: s.org_type,
        orgName: s.org_name,
        isBot: Boolean(s.is_bot),
        converted: Boolean(s.converted),
      };
    }),
    timeline: timeline.rows.map((t) => ({
      ts: iso(t.ts),
      kind: t.kind,
      sessionId: t.session_id ? n(t.session_id) : null,
      path: t.path,
      title: t.title,
      detail: t.detail,
      seconds: t.seconds === null ? null : n(t.seconds),
      scrollPct: t.scroll_pct === null ? null : n(t.scroll_pct),
      valueCents: t.value_cents === null ? null : n(t.value_cents),
    })),
    orgReasons: Array.isArray(orgInfo.rows[0]?.reasons)
      ? (orgInfo.rows[0]?.reasons as unknown[]).filter((r): r is string => typeof r === "string")
      : [],
    orgPtrHost: orgInfo.rows[0]?.ptr_host ?? null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Session list
// ─────────────────────────────────────────────────────────────────────────────

export interface SessionListRow {
  id: number;
  visitorId: number | null;
  startedAt: string;
  durationSeconds: number;
  pageviews: number;
  channel: string | null;
  channelLabel: string;
  landingPath: string | null;
  referrerHost: string | null;
  utmCampaign: string | null;
  device: string | null;
  browser: string | null;
  country: string | null;
  orgType: string | null;
  orgName: string | null;
  isBot: boolean;
  converted: boolean;
  contactName: string | null;
  email: string | null;
}

export async function loadSessions(filters: {
  days: number;
  channel: string;
  includeBots: boolean;
  converted: "all" | "yes" | "no";
  q: string;
  page: number;
  pageSize: number;
  searchContacts?: boolean;
}): Promise<{ rows: SessionListRow[]; total: number; days: number }> {
  const days = clampDays(filters.days);
  const pageSize = Math.min(200, Math.max(10, Math.trunc(filters.pageSize) || 50));
  const page = Math.max(1, Math.trunc(filters.page) || 1);
  const q = filters.q.trim().toLowerCase().slice(0, 100);
  const params = [
    days,
    filters.includeBots,
    filters.channel === "all" ? null : filters.channel,
    filters.converted,
    q ? `%${q}%` : null,
    filters.searchContacts !== false,
  ];
  const where = `
     s.started_at >= now() - ($1::int * interval '1 day')
     AND ($2::bool OR NOT s.is_bot)
     AND ($3::text IS NULL OR s.channel = $3::text)
     AND ($4::text = 'all' OR ($4::text = 'yes' AND s.converted) OR ($4::text = 'no' AND NOT s.converted))
     AND ($5::text IS NULL OR lower(COALESCE(s.landing_path, '') || ' ' || COALESCE(s.referrer_host, '') || ' '
          || COALESCE(s.utm_campaign, '') || ' ' || COALESCE(s.org_name, '')
          || CASE WHEN $6::bool THEN ' ' || COALESCE(ct.email::text, '') || ' ' || COALESCE(ct.name, '') ELSE '' END) LIKE $5::text)`;
  const [list, count] = await Promise.all([
    pool.query<{
      id: string;
      visitor_id: string | null;
      started_at: Date;
      duration_seconds: number;
      pageviews: number;
      channel: string | null;
      landing_path: string | null;
      referrer_host: string | null;
      utm_campaign: string | null;
      device: string | null;
      browser: string | null;
      country: string | null;
      org_type: string | null;
      org_name: string | null;
      is_bot: boolean;
      converted: boolean;
      contact_name: string | null;
      email: string | null;
    }>(
      `SELECT s.id, s.visitor_id, s.started_at, s.duration_seconds, s.pageviews, s.channel, s.landing_path,
              s.referrer_host, s.utm_campaign, s.device, s.browser, s.country, s.org_type, s.org_name,
              s.is_bot, s.converted, NULLIF(ct.name, '') AS contact_name, ct.email::text AS email
         FROM traffic_sessions s
         LEFT JOIN traffic_visitors v ON v.id = s.visitor_id
         LEFT JOIN contacts ct ON ct.id = v.contact_id
        WHERE ${where}
        ORDER BY s.started_at DESC
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params,
    ),
    pool.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM traffic_sessions s
         LEFT JOIN traffic_visitors v ON v.id = s.visitor_id
         LEFT JOIN contacts ct ON ct.id = v.contact_id
        WHERE ${where}`,
      params,
    ),
  ]);
  return {
    days,
    total: n(count.rows[0]?.total),
    rows: list.rows.map((s) => {
      const ch = (s.channel as Channel | null) ?? null;
      return {
        id: n(s.id),
        visitorId: s.visitor_id ? n(s.visitor_id) : null,
        startedAt: iso(s.started_at),
        durationSeconds: n(s.duration_seconds),
        pageviews: n(s.pageviews),
        channel: ch,
        channelLabel: ch ? (CHANNEL_LABELS[ch] ?? ch) : "Untracked",
        landingPath: s.landing_path,
        referrerHost: s.referrer_host,
        utmCampaign: s.utm_campaign,
        device: s.device,
        browser: s.browser,
        country: s.country,
        orgType: s.org_type,
        orgName: s.org_name,
        isBot: Boolean(s.is_bot),
        converted: Boolean(s.converted),
        contactName: s.contact_name,
        email: s.email,
      };
    }),
  };
}
