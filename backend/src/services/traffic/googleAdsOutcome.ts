import { pool } from "../../db/pool";
import { siteTimeZone } from "../siteTime";
import { REPORTABLE_CONVERSION } from "../reports/orderExclusion";
import { getServiceAccountToken, serviceAccountConfigured, trafficEnv } from "./googleAuth";
import {
  adsConfigured,
  aggregateImpressionShare,
  classifySearchTerm,
  conversionActionId,
  errorMessage,
  microsToCents,
  missingAdsEnv,
  runGAQL,
  shiftDay,
  todayIn,
  toNum,
  toOptNum,
  type ImpressionShare,
  type JunkReason,
} from "./googleAds";

/**
 * Google Ads OUTCOME dashboard payload.
 *
 * "What business outcome did the ad spend produce?" The spine is first-party:
 * spend/clicks/impressions come from the synced daily tables (googleAdsSync),
 * and leads + revenue are attributed from our own traffic_conversions joined to
 * traffic_sessions where the visit was paid (channel 'paid_search' or a Google
 * click id was captured). Google's own `metrics.conversions` is shown beside it
 * but is not the truth — it is zero whenever the conversion tag is not wired.
 *
 * Diagnostics that are not stored (serving state, conversion-action wiring,
 * invalid clicks, click surfaces, landing pages, device/hour/day splits, bids)
 * are fetched live, each call individually caught, so one refusal from Google
 * never blanks the page.
 *
 * Money is integer CENTS everywhere in this payload.
 */

export interface CampaignOutcomeRow {
  id: string;
  name: string;
  status: string | null;
  channel: string | null;
  costCents: number;
  clicks: number;
  impressions: number;
  ctr: number;
  avgCpcCents: number;
  conversions: number;
  conversionsValue: number;
  cpaCents: number | null;
  impressionShare: number | null;
}

export interface KeywordOutcomeRow {
  adGroupId: string;
  criterionId: string;
  campaignId: string;
  campaignName: string;
  adGroupName: string;
  text: string;
  matchType: string | null;
  qualityScore: number | null;
  costCents: number;
  clicks: number;
  impressions: number;
  conversions: number;
}

export interface SearchTermOutcomeRow {
  term: string;
  campaignId: string;
  campaignName: string;
  status: string | null;
  costCents: number;
  clicks: number;
  impressions: number;
  conversions: number;
  junk: boolean;
  junkReasons: JunkReason[];
  junkLabels: string[];
}

export interface DailyPoint {
  date: string;
  costCents: number;
  clicks: number;
  impressions: number;
  conversions: number;
  paidSessions: number;
  leads: number;
  revenueCents: number;
}

export interface FirstPartyOutcome {
  available: boolean;
  note: string | null;
  paidSessions: number;
  paidVisitors: number;
  clickIds: number;
  leads: number;
  purchases: number;
  revenueCents: number;
}

export interface LiveDiagnostics {
  error: string | null;
  serving: {
    status: string;
    primaryStatus: string | null;
    reasons: string[];
    dailyBudgetCents: number | null;
    recommendedBudgetCents: number | null;
    eligibleAdGroups: number;
    totalAdGroups: number;
  } | null;
  conversionActions: { name: string; status: string; category: string; counted: boolean; primaryForGoal: boolean; conversions: number }[];
  invalidClicks: { clicks: number; invalid: number; rate: number } | null;
  phone: { calls: number; impressions: number; throughRate: number } | null;
  clickTypes: { type: string; costCents: number; clicks: number }[];
  landingPages: { url: string; costCents: number; clicks: number; impressions: number; ctr: number }[];
  devices: { device: string; costCents: number; clicks: number; conversions: number }[];
  hourly: { hour: number; costCents: number; clicks: number }[];
  dayOfWeek: { day: string; costCents: number; clicks: number }[];
  adGroups: { name: string; costCents: number; clicks: number; conversions: number }[];
  bids: { text: string; matchType: string; bidCents: number | null; topOfPageCpcCents: number | null; landingPageExperience: string | null; adRelevance: string | null; expectedCtr: string | null }[];
}

export interface AdsOutcome {
  generatedAt: string;
  timeZone: string;
  range: { startDate: string; endDate: string; days: number };
  previousRange: { startDate: string; endDate: string };
  connection: {
    configured: boolean;
    missing: string[];
    conversionUploadsOn: boolean;
    customerIdMasked: string | null;
    lastSync: { status: string; completedAt: string | null; startedAt: string; errorMessage: string | null } | null;
    hasSyncedData: boolean;
  };
  // headline (synced Google Ads)
  spendCents: number;
  clicks: number;
  impressions: number;
  ctr: number;
  avgCpcCents: number;
  adsConversions: number;
  adsConversionsValue: number;
  allConversions: number;
  cpaCents: number | null;
  impressionShare: ImpressionShare | null;
  // first-party attribution
  firstParty: FirstPartyOutcome;
  costPerLeadCents: number | null;
  costPerPurchaseCents: number | null;
  roas: number | null;
  previous: { spendCents: number; clicks: number; impressions: number; adsConversions: number; leads: number; revenueCents: number };
  trackingHealth: { status: "ok" | "broken" | "unknown"; note: string; clickCaptureRate: number | null };
  funnel: { label: string; value: number; costPerCents: number | null }[];
  daily: DailyPoint[];
  campaigns: CampaignOutcomeRow[];
  keywords: KeywordOutcomeRow[];
  searchTerms: SearchTermOutcomeRow[];
  wastedSpendCents: number;
  junkSpendCents: number;
  /** Keyword behind each tracked paid visit (gclid → click_view), with the outcomes it led to. */
  clickKeywords: { keyword: string; matchType: string | null; campaignName: string | null; clicks: number; leads: number; revenueCents: number }[];
  live: LiveDiagnostics;
  cannibalization: { available: boolean; overlapSpendCents: number; overlapTerms: { term: string; costCents: number; organicPosition: number }[]; note: string };
}

/* ============================== helpers ============================== */

export function clampDays(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(365, Math.max(7, n)) : 30;
}

/** [start, end] inclusive window of `days` calendar days ending today (site zone). */
export function windowFor(days: number, today: string): { startDate: string; endDate: string; prevStart: string; prevEnd: string } {
  const startDate = shiftDay(today, -(days - 1));
  return { startDate, endDate: today, prevStart: shiftDay(startDate, -days), prevEnd: shiftDay(startDate, -1) };
}

/** Show only the last 4 digits of the account id (never needed in full on screen). */
export function maskCustomerId(id: string | null): string | null {
  if (!id) return null;
  return id.length <= 4 ? id : `•••${id.slice(-4)}`;
}

const safeDiv = (a: number, b: number): number | null => (b > 0 ? a / b : null);

async function tableExists(name: string): Promise<boolean> {
  const res = await pool.query<{ ok: boolean }>(`SELECT to_regclass($1) IS NOT NULL AS ok`, [name]);
  return Boolean(res.rows[0]?.ok);
}

/* ============================ synced tables ============================ */

async function loadCampaignStats(customerId: string, start: string, end: string) {
  const res = await pool.query(
    `SELECT to_char(date, 'YYYY-MM-DD') AS date, campaign_id, campaign_name, campaign_status, channel_type,
            impressions::float8 AS impressions, clicks::float8 AS clicks, cost_micros::float8 AS cost_micros,
            conversions, conversions_value, all_conversions, all_conversions_value,
            search_impression_share, search_budget_lost_is, search_rank_lost_is, search_top_is, search_abs_top_is
       FROM google_ads_daily_campaign_stats
      WHERE customer_id = $1 AND date BETWEEN $2::date AND $3::date
      ORDER BY date`,
    [customerId, start, end],
  );
  return res.rows.map((r) => ({
    date: r.date as string,
    campaignId: r.campaign_id as string,
    campaignName: r.campaign_name as string,
    status: (r.campaign_status as string | null) ?? null,
    channel: (r.channel_type as string | null) ?? null,
    impressions: toNum(r.impressions),
    clicks: toNum(r.clicks),
    costMicros: toNum(r.cost_micros),
    conversions: toNum(r.conversions),
    conversionsValue: toNum(r.conversions_value),
    allConversions: toNum(r.all_conversions),
    allConversionsValue: toNum(r.all_conversions_value),
    searchImpressionShare: toOptNum(r.search_impression_share),
    searchBudgetLostIs: toOptNum(r.search_budget_lost_is),
    searchRankLostIs: toOptNum(r.search_rank_lost_is),
    searchTopIs: toOptNum(r.search_top_is),
    searchAbsTopIs: toOptNum(r.search_abs_top_is),
  }));
}

type CampaignStat = Awaited<ReturnType<typeof loadCampaignStats>>[number];

/** Roll campaign-day rows up into the campaigns table (pure). */
export function rollupCampaigns(rows: CampaignStat[]): CampaignOutcomeRow[] {
  const by = new Map<string, CampaignStat[]>();
  for (const r of rows) {
    if (!by.has(r.campaignId)) by.set(r.campaignId, []);
    by.get(r.campaignId)!.push(r);
  }
  const out: CampaignOutcomeRow[] = [];
  for (const [id, list] of by) {
    const last = list[list.length - 1];
    const costMicros = list.reduce((s, r) => s + r.costMicros, 0);
    const clicks = list.reduce((s, r) => s + r.clicks, 0);
    const impressions = list.reduce((s, r) => s + r.impressions, 0);
    const conversions = list.reduce((s, r) => s + r.conversions, 0);
    const costCents = microsToCents(costMicros);
    out.push({
      id,
      name: last.campaignName,
      status: last.status,
      channel: last.channel,
      costCents,
      clicks,
      impressions,
      ctr: impressions > 0 ? clicks / impressions : 0,
      avgCpcCents: clicks > 0 ? Math.round(costCents / clicks) : 0,
      conversions,
      conversionsValue: list.reduce((s, r) => s + r.conversionsValue, 0),
      cpaCents: conversions > 0 ? Math.round(costCents / conversions) : null,
      impressionShare: aggregateImpressionShare(list)?.search ?? null,
    });
  }
  return out.sort((a, b) => b.costCents - a.costCents);
}

async function loadKeywords(customerId: string, start: string, end: string): Promise<KeywordOutcomeRow[]> {
  const res = await pool.query(
    `SELECT ad_group_id, criterion_id,
            (array_agg(campaign_id ORDER BY date DESC))[1] AS campaign_id,
            (array_agg(campaign_name ORDER BY date DESC))[1] AS campaign_name,
            (array_agg(ad_group_name ORDER BY date DESC))[1] AS ad_group_name,
            (array_agg(keyword_text ORDER BY date DESC))[1] AS keyword_text,
            (array_agg(match_type ORDER BY date DESC))[1] AS match_type,
            (array_agg(quality_score ORDER BY date DESC) FILTER (WHERE quality_score IS NOT NULL))[1] AS quality_score,
            sum(cost_micros)::float8 AS cost_micros, sum(clicks)::float8 AS clicks,
            sum(impressions)::float8 AS impressions, sum(conversions)::float8 AS conversions
       FROM google_ads_daily_keyword_stats
      WHERE customer_id = $1 AND date BETWEEN $2::date AND $3::date
      GROUP BY ad_group_id, criterion_id
      ORDER BY sum(cost_micros) DESC, sum(impressions) DESC
      LIMIT 100`,
    [customerId, start, end],
  );
  return res.rows.map((r) => ({
    adGroupId: r.ad_group_id,
    criterionId: r.criterion_id,
    campaignId: r.campaign_id ?? "",
    campaignName: r.campaign_name ?? "",
    adGroupName: r.ad_group_name ?? "",
    text: r.keyword_text ?? "",
    matchType: r.match_type ?? null,
    qualityScore: r.quality_score == null ? null : Number(r.quality_score),
    costCents: microsToCents(r.cost_micros),
    clicks: toNum(r.clicks),
    impressions: toNum(r.impressions),
    conversions: toNum(r.conversions),
  }));
}

async function loadSearchTerms(customerId: string, start: string, end: string): Promise<SearchTermOutcomeRow[]> {
  const res = await pool.query(
    `SELECT search_term, campaign_id,
            (array_agg(campaign_name ORDER BY date DESC))[1] AS campaign_name,
            (array_agg(status ORDER BY date DESC))[1] AS status,
            sum(cost_micros)::float8 AS cost_micros, sum(clicks)::float8 AS clicks,
            sum(impressions)::float8 AS impressions, sum(conversions)::float8 AS conversions
       FROM google_ads_daily_search_term_stats
      WHERE customer_id = $1 AND date BETWEEN $2::date AND $3::date
      GROUP BY search_term, campaign_id
      ORDER BY sum(cost_micros) DESC, sum(clicks) DESC
      LIMIT 300`,
    [customerId, start, end],
  );
  return res.rows.map((r) => {
    const verdict = classifySearchTerm(r.search_term);
    return {
      term: r.search_term,
      campaignId: r.campaign_id,
      campaignName: r.campaign_name ?? "",
      status: r.status ?? null,
      costCents: microsToCents(r.cost_micros),
      clicks: toNum(r.clicks),
      impressions: toNum(r.impressions),
      conversions: toNum(r.conversions),
      junk: verdict.junk,
      junkReasons: verdict.reasons,
      junkLabels: verdict.labels,
    };
  });
}

/* ============================ first-party ============================ */

/** Paid visit predicate over traffic_sessions alias `s`. */
const PAID_SESSION_SQL = `(s.channel = 'paid_search' OR COALESCE(s.gclid,'') <> '' OR COALESCE(s.gbraid,'') <> '' OR COALESCE(s.wbraid,'') <> '')`;
const LEAD_KINDS = ["lead", "form", "quiz", "booking", "signup"];

interface FirstPartyDaily {
  date: string;
  paidSessions: number;
  leads: number;
  revenueCents: number;
}

async function loadFirstParty(
  start: string,
  end: string,
  tz: string,
): Promise<{ totals: FirstPartyOutcome; daily: FirstPartyDaily[] }> {
  const empty = (note: string): { totals: FirstPartyOutcome; daily: FirstPartyDaily[] } => ({
    totals: { available: false, note, paidSessions: 0, paidVisitors: 0, clickIds: 0, leads: 0, purchases: 0, revenueCents: 0 },
    daily: [],
  });
  if (!(await tableExists("traffic_sessions")) || !(await tableExists("traffic_conversions"))) {
    return empty("First-party tracking tables are not installed yet.");
  }
  // [start 00:00, end+1 00:00) in the site time zone.
  const params = [start, shiftDay(end, 1), tz];
  const sessions = await pool.query(
    `SELECT count(*)::int AS sessions,
            count(DISTINCT s.visitor_id)::int AS visitors,
            count(DISTINCT COALESCE(NULLIF(s.gclid,''), NULLIF(s.gbraid,''), NULLIF(s.wbraid,'')))::int AS click_ids
       FROM traffic_sessions s
      WHERE s.started_at >= ($1::date)::timestamp AT TIME ZONE $3
        AND s.started_at <  ($2::date)::timestamp AT TIME ZONE $3
        AND NOT COALESCE(s.is_bot, false)
        AND ${PAID_SESSION_SQL}`,
    params,
  );
  // A conversion is paid when its own row carries a gclid or its session was paid.
  const conversions = await pool.query(
    `SELECT count(*) FILTER (WHERE c.kind = ANY($4::text[]))::int AS leads,
            count(*) FILTER (WHERE c.kind = 'purchase')::int AS purchases,
            COALESCE(sum(c.value_cents) FILTER (WHERE c.kind = 'purchase'), 0)::float8 AS revenue
       FROM traffic_conversions c
       LEFT JOIN traffic_sessions s ON s.id = c.session_id
      WHERE c.occurred_at >= ($1::date)::timestamp AT TIME ZONE $3
        AND c.occurred_at <  ($2::date)::timestamp AT TIME ZONE $3
        AND ${REPORTABLE_CONVERSION("c")}
        AND (COALESCE(c.gclid,'') <> '' OR c.first_touch->>'channel' = 'paid_search' OR (s.id IS NOT NULL AND ${PAID_SESSION_SQL}))`,
    [...params, LEAD_KINDS],
  );
  const daily = await pool.query(
    `WITH ses AS (
        SELECT to_char((s.started_at AT TIME ZONE $3)::date, 'YYYY-MM-DD') AS d, count(*)::int AS n
          FROM traffic_sessions s
         WHERE s.started_at >= ($1::date)::timestamp AT TIME ZONE $3
           AND s.started_at <  ($2::date)::timestamp AT TIME ZONE $3
           AND NOT COALESCE(s.is_bot, false) AND ${PAID_SESSION_SQL}
         GROUP BY 1),
      conv AS (
        SELECT to_char((c.occurred_at AT TIME ZONE $3)::date, 'YYYY-MM-DD') AS d,
               count(*) FILTER (WHERE c.kind = ANY($4::text[]))::int AS leads,
               COALESCE(sum(c.value_cents) FILTER (WHERE c.kind = 'purchase'), 0)::float8 AS revenue
          FROM traffic_conversions c
          LEFT JOIN traffic_sessions s ON s.id = c.session_id
         WHERE c.occurred_at >= ($1::date)::timestamp AT TIME ZONE $3
           AND c.occurred_at <  ($2::date)::timestamp AT TIME ZONE $3
           AND ${REPORTABLE_CONVERSION("c")}
           AND (COALESCE(c.gclid,'') <> '' OR c.first_touch->>'channel' = 'paid_search' OR (s.id IS NOT NULL AND ${PAID_SESSION_SQL}))
         GROUP BY 1)
     SELECT COALESCE(ses.d, conv.d) AS d, COALESCE(ses.n, 0) AS sessions,
            COALESCE(conv.leads, 0) AS leads, COALESCE(conv.revenue, 0) AS revenue
       FROM ses FULL OUTER JOIN conv ON conv.d = ses.d`,
    [...params, LEAD_KINDS],
  );
  const s = sessions.rows[0] ?? {};
  const c = conversions.rows[0] ?? {};
  return {
    totals: {
      available: true,
      note: null,
      paidSessions: toNum(s.sessions),
      paidVisitors: toNum(s.visitors),
      clickIds: toNum(s.click_ids),
      leads: toNum(c.leads),
      purchases: toNum(c.purchases),
      revenueCents: Math.round(toNum(c.revenue)),
    },
    daily: daily.rows.map((r) => ({
      date: r.d,
      paidSessions: toNum(r.sessions),
      leads: toNum(r.leads),
      revenueCents: Math.round(toNum(r.revenue)),
    })),
  };
}

async function loadPreviousFirstParty(start: string, end: string, tz: string): Promise<{ leads: number; revenueCents: number }> {
  try {
    const fp = await loadFirstParty(start, end, tz);
    return { leads: fp.totals.leads, revenueCents: fp.totals.revenueCents };
  } catch {
    return { leads: 0, revenueCents: 0 };
  }
}

/** Merge Ads daily rows and first-party daily rows into one continuous series (pure). */
export function buildDailySeries(
  start: string,
  end: string,
  ads: Array<{ date: string; costMicros: number; clicks: number; impressions: number; conversions: number }>,
  firstParty: FirstPartyDaily[],
): DailyPoint[] {
  const map = new Map<string, DailyPoint>();
  for (let d = start; d <= end; d = shiftDay(d, 1)) {
    map.set(d, { date: d, costCents: 0, clicks: 0, impressions: 0, conversions: 0, paidSessions: 0, leads: 0, revenueCents: 0 });
  }
  const costMicrosByDay = new Map<string, number>();
  for (const r of ads) {
    const p = map.get(r.date);
    if (!p) continue;
    costMicrosByDay.set(r.date, (costMicrosByDay.get(r.date) ?? 0) + r.costMicros);
    p.clicks += r.clicks;
    p.impressions += r.impressions;
    p.conversions += r.conversions;
  }
  for (const [d, micros] of costMicrosByDay) map.get(d)!.costCents = microsToCents(micros);
  for (const r of firstParty) {
    const p = map.get(r.date);
    if (!p) continue;
    p.paidSessions += r.paidSessions;
    p.leads += r.leads;
    p.revenueCents += r.revenueCents;
  }
  return [...map.values()];
}

/** Name what is wrong with conversion tracking, if anything (pure). */
export function trackingHealthFor(input: {
  spendCents: number;
  clicks: number;
  adsConversions: number;
  allConversions: number;
  firstPartyAvailable: boolean;
  firstPartyLeads: number;
  clickIds: number;
}): { status: "ok" | "broken" | "unknown"; note: string; clickCaptureRate: number | null } {
  const clickCaptureRate = input.clicks > 0 && input.firstPartyAvailable ? Math.min(1, input.clickIds / input.clicks) : null;
  if (input.spendCents <= 0) return { status: "unknown", note: "No paid activity in this range.", clickCaptureRate };
  if (input.allConversions > input.adsConversions) {
    return {
      status: "broken",
      note: `Google recorded ${round1(input.allConversions)} conversion(s) but counts only ${round1(input.adsConversions)} — a conversion action is excluded from the "Conversions" column, so Smart Bidding never sees it.`,
      clickCaptureRate,
    };
  }
  if (!input.firstPartyAvailable) {
    return { status: "unknown", note: "First-party tracking is not installed, so leads cannot be attributed yet.", clickCaptureRate };
  }
  if (input.adsConversions === 0 && input.firstPartyLeads > 0) {
    return {
      status: "broken",
      note: "Google Ads reports 0 conversions but the site recorded real paid leads — the Ads conversion tag or offline upload is not wired, so bidding is blind.",
      clickCaptureRate,
    };
  }
  if (input.adsConversions === 0 && input.firstPartyLeads === 0) {
    return {
      status: "broken",
      note:
        clickCaptureRate != null && clickCaptureRate > 0.5
          ? `Paid clicks arrive (${Math.round(clickCaptureRate * 100)}% carry a click id) but none converted — the landing pages are not closing.`
          : "Spend with zero Ads conversions and zero attributed leads: either click ids are not captured or the campaigns produced no leads.",
      clickCaptureRate,
    };
  }
  return { status: "ok", note: "Ads conversions and first-party leads are both populated.", clickCaptureRate };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

async function loadClickKeywords(start: string, end: string): Promise<AdsOutcome["clickKeywords"]> {
  if (!(await tableExists("traffic_conversions"))) return [];
  const res = await pool.query(
    `WITH g AS (
        SELECT gclid, keyword, match_type, campaign_name
          FROM google_ads_click_keywords
         WHERE keyword IS NOT NULL AND click_date BETWEEN $1::date AND $2::date)
     SELECT g.keyword, g.match_type, g.campaign_name,
            count(DISTINCT g.gclid)::int AS clicks,
            count(DISTINCT c.id) FILTER (WHERE c.kind = ANY($3::text[]))::int AS leads,
            COALESCE(sum(c.value_cents) FILTER (WHERE c.kind = 'purchase'), 0)::float8 AS revenue
       FROM g LEFT JOIN traffic_conversions c ON c.gclid = g.gclid AND ${REPORTABLE_CONVERSION("c")}
      GROUP BY 1, 2, 3
      ORDER BY 5 DESC, 4 DESC
      LIMIT 30`,
    [start, end, LEAD_KINDS],
  );
  return res.rows.map((r) => ({
    keyword: r.keyword,
    matchType: r.match_type ?? null,
    campaignName: r.campaign_name ?? null,
    clicks: toNum(r.clicks),
    leads: toNum(r.leads),
    revenueCents: Math.round(toNum(r.revenue)),
  }));
}

/* ============================ live diagnostics ============================ */

const EMPTY_LIVE: LiveDiagnostics = {
  error: null,
  serving: null,
  conversionActions: [],
  invalidClicks: null,
  phone: null,
  clickTypes: [],
  landingPages: [],
  devices: [],
  hourly: [],
  dayOfWeek: [],
  adGroups: [],
  bids: [],
};

const DOW_ORDER = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

async function fetchLiveDiagnostics(start: string, end: string): Promise<LiveDiagnostics> {
  const dateFilter = `segments.date BETWEEN '${start}' AND '${end}'`;
  const errors: string[] = [];
  const safe = async <T>(label: string, fn: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await fn();
    } catch (err) {
      if (errors.length < 3) errors.push(`${label}: ${errorMessage(err)}`);
      return [];
    }
  };
  type M = Record<string, unknown>;
  const [campaignState, adGroupState, actions, actionConv, totals, clickTypeRows, lp, device, hour, dow, ag, kw] =
    await Promise.all([
      safe("serving", () =>
        runGAQL<{ campaign: { status?: string; primaryStatus?: string; primaryStatusReasons?: string[] }; campaignBudget?: { amountMicros?: string; recommendedBudgetAmountMicros?: string }; metrics?: M }>(
          `SELECT campaign.status, campaign.primary_status, campaign.primary_status_reasons,
                  campaign_budget.amount_micros, campaign_budget.recommended_budget_amount_micros
           FROM campaign WHERE campaign.status != 'REMOVED'`,
        ),
      ),
      safe("ad groups", () => runGAQL<{ adGroup: { primaryStatus?: string } }>(`SELECT ad_group.primary_status FROM ad_group WHERE ad_group.status != 'REMOVED'`)),
      safe("conversion actions", () =>
        runGAQL<{ conversionAction: { name?: string; status?: string; category?: string; includeInConversionsMetric?: boolean; primaryForGoal?: boolean } }>(
          `SELECT conversion_action.name, conversion_action.status, conversion_action.category,
                  conversion_action.include_in_conversions_metric, conversion_action.primary_for_goal
           FROM conversion_action`,
        ),
      ),
      safe("conversions by action", () =>
        runGAQL<{ segments: { conversionActionName?: string }; metrics: M }>(
          `SELECT segments.conversion_action_name, metrics.all_conversions FROM campaign WHERE ${dateFilter}`,
        ),
      ),
      safe("totals", () =>
        runGAQL<{ metrics: M }>(
          `SELECT metrics.clicks, metrics.invalid_clicks, metrics.phone_calls, metrics.phone_impressions
           FROM campaign WHERE ${dateFilter}`,
        ),
      ),
      safe("click types", () =>
        runGAQL<{ segments: { clickType?: string }; metrics: M }>(`SELECT segments.click_type, metrics.cost_micros, metrics.clicks FROM campaign WHERE ${dateFilter}`),
      ),
      safe("landing pages", () =>
        runGAQL<{ landingPageView: { unexpandedFinalUrl?: string }; metrics: M }>(
          `SELECT landing_page_view.unexpanded_final_url, metrics.clicks, metrics.impressions, metrics.cost_micros, metrics.ctr
           FROM landing_page_view WHERE ${dateFilter} ORDER BY metrics.cost_micros DESC`,
        ),
      ),
      safe("devices", () =>
        runGAQL<{ segments: { device: string }; metrics: M }>(`SELECT segments.device, metrics.cost_micros, metrics.clicks, metrics.conversions FROM campaign WHERE ${dateFilter}`),
      ),
      safe("hours", () => runGAQL<{ segments: { hour: number }; metrics: M }>(`SELECT segments.hour, metrics.cost_micros, metrics.clicks FROM campaign WHERE ${dateFilter}`)),
      safe("weekdays", () =>
        runGAQL<{ segments: { dayOfWeek: string }; metrics: M }>(`SELECT segments.day_of_week, metrics.cost_micros, metrics.clicks FROM campaign WHERE ${dateFilter}`),
      ),
      safe("ad group spend", () =>
        runGAQL<{ adGroup: { name: string }; metrics: M }>(`SELECT ad_group.name, metrics.cost_micros, metrics.clicks, metrics.conversions FROM ad_group WHERE ${dateFilter}`),
      ),
      safe("bids", () =>
        runGAQL<{
          adGroupCriterion: {
            keyword?: { text?: string; matchType?: string };
            qualityInfo?: { postClickQualityScore?: string; creativeQualityScore?: string; searchPredictedCtr?: string };
            effectiveCpcBidMicros?: string;
            positionEstimates?: { topOfPageCpcMicros?: string };
          };
          metrics: M;
        }>(
          `SELECT ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type,
                  ad_group_criterion.quality_info.post_click_quality_score,
                  ad_group_criterion.quality_info.creative_quality_score,
                  ad_group_criterion.quality_info.search_predicted_ctr,
                  ad_group_criterion.effective_cpc_bid_micros,
                  ad_group_criterion.position_estimates.top_of_page_cpc_micros,
                  metrics.cost_micros
           FROM keyword_view WHERE ${dateFilter} ORDER BY metrics.cost_micros DESC LIMIT 25`,
        ),
      ),
    ]);

  // Serving state across every live campaign: the account is "running" if any campaign is enabled.
  const enabled = campaignState.filter((c) => c.campaign?.status === "ENABLED");
  const lead = enabled[0] ?? campaignState[0];
  const sumBudget = (key: "amountMicros" | "recommendedBudgetAmountMicros") => {
    const vals = enabled.map((c) => toOptNum(c.campaignBudget?.[key])).filter((v): v is number => v != null);
    return vals.length ? microsToCents(vals.reduce((a, b) => a + b, 0)) : null;
  };
  const serving = lead
    ? {
        status: enabled.length > 0 ? "ENABLED" : lead.campaign?.status ?? "UNKNOWN",
        primaryStatus: lead.campaign?.primaryStatus ?? null,
        reasons: lead.campaign?.primaryStatusReasons ?? [],
        dailyBudgetCents: sumBudget("amountMicros"),
        recommendedBudgetCents: sumBudget("recommendedBudgetAmountMicros"),
        eligibleAdGroups: adGroupState.filter((a) => a.adGroup?.primaryStatus === "ELIGIBLE").length,
        totalAdGroups: adGroupState.length,
      }
    : null;

  const convByName = new Map<string, number>();
  for (const r of actionConv) {
    const name = r.segments?.conversionActionName;
    if (name) convByName.set(name, (convByName.get(name) ?? 0) + toNum(r.metrics?.allConversions));
  }
  const conversionActions = actions
    .map((r) => {
      const a = r.conversionAction ?? {};
      const name = a.name ?? "(unnamed)";
      return {
        name,
        status: a.status ?? "UNKNOWN",
        category: a.category ?? "",
        counted: a.includeInConversionsMetric === true,
        primaryForGoal: a.primaryForGoal === true,
        conversions: convByName.get(name) ?? 0,
      };
    })
    .sort((x, y) => y.conversions - x.conversions || Number(y.counted) - Number(x.counted));

  // One row per campaign: sum them, then derive the rates ourselves.
  const sumMetric = (k: string) => totals.reduce((acc, r) => acc + toNum(r.metrics?.[k]), 0);
  const invalid = sumMetric("invalidClicks");
  const rawClicks = sumMetric("clicks");
  const calls = sumMetric("phoneCalls");
  const phoneImpressions = sumMetric("phoneImpressions");

  const sumBy = <K extends string | number>(rows: Array<{ key: K; m: M }>) => {
    const map = new Map<K, { costMicros: number; clicks: number; conversions: number }>();
    for (const r of rows) {
      const e = map.get(r.key) ?? { costMicros: 0, clicks: 0, conversions: 0 };
      e.costMicros += toNum(r.m.costMicros);
      e.clicks += toNum(r.m.clicks);
      e.conversions += toNum(r.m.conversions);
      map.set(r.key, e);
    }
    return map;
  };
  const grade = (v: string | undefined): string | null => (!v || v === "UNKNOWN" || v === "UNSPECIFIED" ? null : v);

  const devMap = sumBy(device.map((r) => ({ key: r.segments?.device ?? "UNKNOWN", m: r.metrics ?? {} })));
  const hourMap = sumBy(hour.map((r) => ({ key: Number(r.segments?.hour ?? 0), m: r.metrics ?? {} })));
  const dowMap = sumBy(dow.map((r) => ({ key: r.segments?.dayOfWeek ?? "", m: r.metrics ?? {} })));
  const agMap = sumBy(ag.map((r) => ({ key: r.adGroup?.name ?? "(unnamed)", m: r.metrics ?? {} })));
  const ctMap = sumBy(clickTypeRows.map((r) => ({ key: r.segments?.clickType ?? "UNKNOWN", m: r.metrics ?? {} })));

  return {
    error: errors.length ? errors.join(" | ") : null,
    serving,
    conversionActions,
    // Google's invalid-click rate is invalid / (valid + invalid) clicks.
    invalidClicks: rawClicks > 0 || invalid > 0 ? { clicks: rawClicks, invalid, rate: invalid / Math.max(1, rawClicks + invalid) } : null,
    phone: calls > 0 || phoneImpressions > 0 ? { calls, impressions: phoneImpressions, throughRate: phoneImpressions > 0 ? calls / phoneImpressions : 0 } : null,
    clickTypes: [...ctMap.entries()]
      .map(([type, v]) => ({ type, costCents: microsToCents(v.costMicros), clicks: v.clicks }))
      .filter((r) => r.costCents > 0 || r.clicks > 0)
      .sort((a, b) => b.costCents - a.costCents),
    landingPages: lp
      .map((r) => ({
        url: r.landingPageView?.unexpandedFinalUrl ?? "(unknown)",
        costCents: microsToCents(r.metrics?.costMicros),
        clicks: toNum(r.metrics?.clicks),
        impressions: toNum(r.metrics?.impressions),
        ctr: toNum(r.metrics?.ctr),
      }))
      .filter((r) => r.impressions > 0)
      .slice(0, 12),
    devices: [...devMap.entries()]
      .map(([d, v]) => ({ device: d, costCents: microsToCents(v.costMicros), clicks: v.clicks, conversions: v.conversions }))
      .sort((a, b) => b.costCents - a.costCents),
    hourly: Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      costCents: microsToCents(hourMap.get(h)?.costMicros ?? 0),
      clicks: hourMap.get(h)?.clicks ?? 0,
    })),
    dayOfWeek: DOW_ORDER.filter((d) => dowMap.has(d)).map((d) => ({
      day: d,
      costCents: microsToCents(dowMap.get(d)!.costMicros),
      clicks: dowMap.get(d)!.clicks,
    })),
    adGroups: [...agMap.entries()]
      .map(([name, v]) => ({ name, costCents: microsToCents(v.costMicros), clicks: v.clicks, conversions: v.conversions }))
      .sort((a, b) => b.costCents - a.costCents)
      .slice(0, 12),
    bids: kw.map((r) => {
      const c = r.adGroupCriterion ?? {};
      const bid = toOptNum(c.effectiveCpcBidMicros);
      const top = toOptNum(c.positionEstimates?.topOfPageCpcMicros);
      return {
        text: c.keyword?.text ?? "(unknown)",
        matchType: c.keyword?.matchType ?? "",
        bidCents: bid == null ? null : microsToCents(bid),
        topOfPageCpcCents: top == null ? null : microsToCents(top),
        landingPageExperience: grade(c.qualityInfo?.postClickQualityScore),
        adRelevance: grade(c.qualityInfo?.creativeQualityScore),
        expectedCtr: grade(c.qualityInfo?.searchPredictedCtr),
      };
    }),
  };
}

/* ============================ cannibalization ============================ */

/**
 * Paid spend on search terms the site already ranks top-3 for organically
 * (Search Console). Best-effort: needs the service account + TRAFFIC_GSC_SITE_URL.
 */
async function estimateCannibalization(terms: SearchTermOutcomeRow[], start: string, end: string): Promise<AdsOutcome["cannibalization"]> {
  const none = (note: string) => ({ available: false, overlapSpendCents: 0, overlapTerms: [], note });
  if (terms.length === 0) return none("No paid search terms in range.");
  const site = trafficEnv().gscSiteUrl;
  if (!site || !serviceAccountConfigured()) {
    return none("Search Console isn't connected yet.");
  }
  try {
    const token = await getServiceAccountToken(["https://www.googleapis.com/auth/webmasters.readonly"]);
    const res = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: start, endDate: end, dimensions: ["query"], rowLimit: 5000 }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return none(`Search Console refused the query (HTTP ${res.status}).`);
    const json = (await res.json()) as { rows?: Array<{ keys?: string[]; position?: number }> };
    const organic = new Map<string, number>();
    for (const row of json.rows ?? []) {
      const q = (row.keys?.[0] ?? "").toLowerCase().trim();
      if (q) organic.set(q, row.position ?? 99);
    }
    const byTerm = new Map<string, { costCents: number; pos: number }>();
    for (const t of terms) {
      const key = t.term.toLowerCase().trim();
      const pos = organic.get(key);
      if (pos === undefined || pos > 3 || t.costCents <= 0) continue;
      const e = byTerm.get(key) ?? { costCents: 0, pos };
      e.costCents += t.costCents;
      byTerm.set(key, e);
    }
    const overlapTerms = [...byTerm.entries()]
      .map(([term, v]) => ({ term, costCents: v.costCents, organicPosition: Math.round(v.pos * 10) / 10 }))
      .sort((a, b) => b.costCents - a.costCents);
    const overlapSpendCents = overlapTerms.reduce((s, t) => s + t.costCents, 0);
    return {
      available: true,
      overlapSpendCents,
      overlapTerms: overlapTerms.slice(0, 15),
      note: overlapTerms.length
        ? `${overlapTerms.length} paid term(s) already rank top-3 organically.`
        : "No overlap: paid terms are not ones the site ranks top-3 for organically.",
    };
  } catch (err) {
    return none(`Search Console not reachable: ${errorMessage(err)}`);
  }
}

/* ================================ builder ================================ */

async function lastSyncRun() {
  const res = await pool.query(
    `SELECT status, started_at AS "startedAt", completed_at AS "completedAt", error_message AS "errorMessage"
       FROM google_ads_sync_runs ORDER BY started_at DESC LIMIT 1`,
  );
  return (res.rows[0] as { status: string; startedAt: string; completedAt: string | null; errorMessage: string | null } | undefined) ?? null;
}

export async function buildAdsOutcome(daysInput: unknown): Promise<AdsOutcome> {
  const days = clampDays(daysInput);
  const tz = await siteTimeZone();
  const today = todayIn(tz);
  const { startDate, endDate, prevStart, prevEnd } = windowFor(days, today);

  const configured = adsConfigured();
  const missing = missingAdsEnv();
  const customerId = trafficEnv().adsCustomerId;

  const [campaignRows, prevRows, keywords, searchTerms, lastSync] = customerId
    ? await Promise.all([
        loadCampaignStats(customerId, startDate, endDate),
        loadCampaignStats(customerId, prevStart, prevEnd),
        loadKeywords(customerId, startDate, endDate),
        loadSearchTerms(customerId, startDate, endDate),
        lastSyncRun(),
      ])
    : [[], [], [], [], await lastSyncRun()];

  let fp: Awaited<ReturnType<typeof loadFirstParty>>;
  try {
    fp = await loadFirstParty(startDate, endDate, tz);
  } catch (err) {
    fp = {
      totals: { available: false, note: `First-party data unavailable: ${errorMessage(err)}`, paidSessions: 0, paidVisitors: 0, clickIds: 0, leads: 0, purchases: 0, revenueCents: 0 },
      daily: [],
    };
  }
  const prevFp = fp.totals.available ? await loadPreviousFirstParty(prevStart, prevEnd, tz) : { leads: 0, revenueCents: 0 };

  const spendCents = microsToCents(campaignRows.reduce((s, r) => s + r.costMicros, 0));
  const clicks = campaignRows.reduce((s, r) => s + r.clicks, 0);
  const impressions = campaignRows.reduce((s, r) => s + r.impressions, 0);
  const adsConversions = campaignRows.reduce((s, r) => s + r.conversions, 0);
  const adsConversionsValue = campaignRows.reduce((s, r) => s + r.conversionsValue, 0);
  const allConversions = campaignRows.reduce((s, r) => s + r.allConversions, 0);

  const leads = fp.totals.leads;
  const purchases = fp.totals.purchases;
  const revenueCents = fp.totals.revenueCents;

  const wastedSpendCents = searchTerms.filter((t) => t.conversions === 0).reduce((s, t) => s + t.costCents, 0);
  const junkSpendCents = searchTerms.filter((t) => t.junk).reduce((s, t) => s + t.costCents, 0);

  const clickKeywords = await loadClickKeywords(startDate, endDate).catch(() => []);
  const live = configured ? await fetchLiveDiagnostics(startDate, endDate).catch((err) => ({ ...EMPTY_LIVE, error: errorMessage(err) })) : EMPTY_LIVE;
  const cannibalization = await estimateCannibalization(searchTerms, startDate, endDate);

  const cpl = safeDiv(spendCents, leads);
  const cpp = safeDiv(spendCents, purchases);

  return {
    generatedAt: new Date().toISOString(),
    timeZone: tz,
    range: { startDate, endDate, days },
    previousRange: { startDate: prevStart, endDate: prevEnd },
    connection: {
      configured,
      missing,
      conversionUploadsOn: conversionActionId() !== null,
      customerIdMasked: maskCustomerId(customerId),
      lastSync: lastSync
        ? { status: lastSync.status, startedAt: lastSync.startedAt, completedAt: lastSync.completedAt, errorMessage: lastSync.errorMessage }
        : null,
      hasSyncedData: campaignRows.length > 0 || prevRows.length > 0,
    },
    spendCents,
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    avgCpcCents: clicks > 0 ? Math.round(spendCents / clicks) : 0,
    adsConversions,
    adsConversionsValue,
    allConversions,
    cpaCents: adsConversions > 0 ? Math.round(spendCents / adsConversions) : null,
    impressionShare: aggregateImpressionShare(campaignRows),
    firstParty: fp.totals,
    costPerLeadCents: cpl == null ? null : Math.round(cpl),
    costPerPurchaseCents: cpp == null ? null : Math.round(cpp),
    roas: spendCents > 0 && fp.totals.available ? revenueCents / spendCents : null,
    previous: {
      spendCents: microsToCents(prevRows.reduce((s, r) => s + r.costMicros, 0)),
      clicks: prevRows.reduce((s, r) => s + r.clicks, 0),
      impressions: prevRows.reduce((s, r) => s + r.impressions, 0),
      adsConversions: prevRows.reduce((s, r) => s + r.conversions, 0),
      leads: prevFp.leads,
      revenueCents: prevFp.revenueCents,
    },
    trackingHealth: trackingHealthFor({
      spendCents,
      clicks,
      adsConversions,
      allConversions,
      firstPartyAvailable: fp.totals.available,
      firstPartyLeads: leads,
      clickIds: fp.totals.clickIds,
    }),
    funnel: [
      { label: "Ad clicks", value: clicks, costPerCents: clicks > 0 ? Math.round(spendCents / clicks) : null },
      { label: "Paid visits tracked on the site", value: fp.totals.paidSessions, costPerCents: fp.totals.paidSessions > 0 ? Math.round(spendCents / fp.totals.paidSessions) : null },
      { label: "Paid visitors", value: fp.totals.paidVisitors, costPerCents: fp.totals.paidVisitors > 0 ? Math.round(spendCents / fp.totals.paidVisitors) : null },
      { label: "Leads from paid visits", value: leads, costPerCents: cpl == null ? null : Math.round(cpl) },
      { label: "Purchases from paid visits", value: purchases, costPerCents: cpp == null ? null : Math.round(cpp) },
    ],
    daily: buildDailySeries(startDate, endDate, campaignRows, fp.daily),
    campaigns: rollupCampaigns(campaignRows),
    keywords,
    searchTerms,
    wastedSpendCents,
    junkSpendCents,
    clickKeywords,
    live,
    cannibalization,
  };
}

/* ================================ cache ================================ */

const CACHE_MS = 5 * 60_000;
const cache = new Map<number, { at: number; value: Promise<AdsOutcome> }>();

/** Outcome with a 5-minute cache (Ads data lands with hours of lag anyway). */
export function cachedAdsOutcome(daysInput: unknown, fresh = false): Promise<AdsOutcome> {
  const days = clampDays(daysInput);
  const hit = cache.get(days);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = buildAdsOutcome(days);
  cache.set(days, { at: Date.now(), value });
  value.catch(() => cache.delete(days));
  return value;
}

export function clearAdsOutcomeCache(): void {
  cache.clear();
}
