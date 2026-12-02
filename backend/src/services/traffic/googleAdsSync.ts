import { pool } from "../../db/pool";
import {
  adsConfigured,
  errorMessage,
  gaqlWithRetry,
  getCustomerId,
  isYmd,
  missingAdsEnv,
  shiftDay,
  toNum,
  toOptNum,
  todayIn,
} from "./googleAds";

/**
 * Google Ads → Postgres daily SPEND sync (campaign, keyword, search term).
 *
 * Read-only against Google: every call is a GAQL searchStream. Safe to re-run
 * for any range — every write is an upsert on the natural key — so the nightly
 * job and a manual backfill share one code path.
 *
 * Why a ROLLING re-pull (default 30 days) and not "yesterday only": Google
 * restates recent days (conversions land days after the click, invalid-click
 * credits adjust cost). A day pulled once stays wrong; re-pulled, it converges.
 *
 * The window is anchored to the AD ACCOUNT's calendar day (segments.date is
 * account-timezone), not the pod's UTC day.
 */

const DEFAULT_LOOKBACK_DAYS = 30;
const MAX_LOOKBACK_DAYS = 400;
const CHUNK = 200;
const SEARCH_TERM_MAX = 500;
/** A "running" row older than this is a crashed run and gets stepped over. */
const STALE_RUN_MS = 30 * 60_000;

export interface GoogleAdsSyncResult {
  runId: number | null;
  status: "success" | "failed" | "partial" | "skipped";
  durationMs: number;
  rowsWritten: number;
  reportCounts: Record<string, number>;
  errors: string[];
  range: { startDate: string; endDate: string };
  configured: boolean;
  missing: string[];
}

export interface GoogleAdsSyncOptions {
  startDate?: string;
  endDate?: string;
  lookbackDays?: number;
  triggeredBy?: string;
}

/* ============================== row mapping ============================== */

/** One upsertable campaign-day row (pure mapping from a GAQL result row). */
export interface CampaignDayRow {
  date: string;
  campaignId: string;
  campaignName: string;
  campaignStatus: string | null;
  channelType: string | null;
  impressions: number;
  clicks: number;
  interactions: number;
  costMicros: number;
  conversions: number;
  conversionsValue: number;
  allConversions: number;
  allConversionsValue: number;
  searchImpressionShare: number | null;
  searchBudgetLostIs: number | null;
  searchRankLostIs: number | null;
  searchTopIs: number | null;
  searchAbsTopIs: number | null;
}

interface GaqlCampaign {
  campaign?: { id?: string; name?: string; status?: string; advertisingChannelType?: string };
  segments?: { date?: string };
  metrics?: Record<string, unknown>;
}

export function mapCampaignRow(r: GaqlCampaign): CampaignDayRow | null {
  if (!r.campaign?.id || !r.segments?.date) return null;
  const m = r.metrics ?? {};
  return {
    date: r.segments.date,
    campaignId: String(r.campaign.id),
    campaignName: r.campaign.name ?? "",
    campaignStatus: r.campaign.status ?? null,
    channelType: r.campaign.advertisingChannelType ?? null,
    impressions: toNum(m.impressions),
    clicks: toNum(m.clicks),
    interactions: toNum(m.interactions),
    costMicros: toNum(m.costMicros),
    conversions: toNum(m.conversions),
    conversionsValue: toNum(m.conversionsValue),
    allConversions: toNum(m.allConversions),
    allConversionsValue: toNum(m.allConversionsValue),
    searchImpressionShare: toOptNum(m.searchImpressionShare),
    searchBudgetLostIs: toOptNum(m.searchBudgetLostImpressionShare),
    searchRankLostIs: toOptNum(m.searchRankLostImpressionShare),
    searchTopIs: toOptNum(m.searchTopImpressionShare),
    searchAbsTopIs: toOptNum(m.searchAbsoluteTopImpressionShare),
  };
}

export interface KeywordDayRow {
  date: string;
  campaignId: string;
  campaignName: string;
  adGroupId: string;
  adGroupName: string;
  criterionId: string;
  keywordText: string;
  matchType: string | null;
  qualityScore: number | null;
  impressions: number;
  clicks: number;
  costMicros: number;
  conversions: number;
  conversionsValue: number;
  allConversions: number;
  allConversionsValue: number;
}

interface GaqlKeyword {
  campaign?: { id?: string; name?: string };
  adGroup?: { id?: string; name?: string };
  adGroupCriterion?: {
    criterionId?: string;
    keyword?: { text?: string; matchType?: string };
    qualityInfo?: { qualityScore?: number };
  };
  segments?: { date?: string };
  metrics?: Record<string, unknown>;
}

export function mapKeywordRow(r: GaqlKeyword): KeywordDayRow | null {
  const c = r.adGroupCriterion;
  if (!r.segments?.date || !r.adGroup?.id || !c?.criterionId) return null;
  const m = r.metrics ?? {};
  const qs = toOptNum(c.qualityInfo?.qualityScore);
  return {
    date: r.segments.date,
    campaignId: String(r.campaign?.id ?? ""),
    campaignName: r.campaign?.name ?? "",
    adGroupId: String(r.adGroup.id),
    adGroupName: r.adGroup.name ?? "",
    criterionId: String(c.criterionId),
    keywordText: c.keyword?.text ?? "",
    matchType: c.keyword?.matchType ?? null,
    qualityScore: qs == null ? null : Math.round(qs),
    impressions: toNum(m.impressions),
    clicks: toNum(m.clicks),
    costMicros: toNum(m.costMicros),
    conversions: toNum(m.conversions),
    conversionsValue: toNum(m.conversionsValue),
    allConversions: toNum(m.allConversions),
    allConversionsValue: toNum(m.allConversionsValue),
  };
}

export interface SearchTermDayRow {
  date: string;
  campaignId: string;
  campaignName: string;
  adGroupId: string;
  adGroupName: string;
  searchTerm: string;
  status: string | null;
  impressions: number;
  clicks: number;
  costMicros: number;
  conversions: number;
  conversionsValue: number;
}

interface GaqlSearchTerm {
  campaign?: { id?: string; name?: string };
  adGroup?: { id?: string; name?: string };
  searchTermView?: { searchTerm?: string; status?: string };
  segments?: { date?: string };
  metrics?: Record<string, unknown>;
}

/**
 * Map + fold search-term rows. Google can emit the same (campaign, ad group,
 * day, term) more than once; ON CONFLICT cannot touch a row twice in one
 * statement, so duplicates are summed here.
 */
export function foldSearchTermRows(rows: GaqlSearchTerm[]): SearchTermDayRow[] {
  const folded = new Map<string, SearchTermDayRow>();
  for (const r of rows) {
    const term = (r.searchTermView?.searchTerm ?? "").slice(0, SEARCH_TERM_MAX);
    if (!term || !r.segments?.date || !r.campaign?.id || !r.adGroup?.id) continue;
    const key = `${r.campaign.id}|${r.adGroup.id}|${r.segments.date}|${term}`;
    const m = r.metrics ?? {};
    const prev = folded.get(key);
    if (prev) {
      prev.impressions += toNum(m.impressions);
      prev.clicks += toNum(m.clicks);
      prev.costMicros += toNum(m.costMicros);
      prev.conversions += toNum(m.conversions);
      prev.conversionsValue += toNum(m.conversionsValue);
    } else {
      folded.set(key, {
        date: r.segments.date,
        campaignId: String(r.campaign.id),
        campaignName: r.campaign.name ?? "",
        adGroupId: String(r.adGroup.id),
        adGroupName: r.adGroup.name ?? "",
        searchTerm: term,
        status: r.searchTermView?.status ?? null,
        impressions: toNum(m.impressions),
        clicks: toNum(m.clicks),
        costMicros: toNum(m.costMicros),
        conversions: toNum(m.conversions),
        conversionsValue: toNum(m.conversionsValue),
      });
    }
  }
  return [...folded.values()];
}

/* ============================== upserts ============================== */

/** `($1,$2,…),($n+1,…)` for a multi-row VALUES list. */
export function valuesPlaceholders(rowCount: number, width: number, casts: string[] = []): string {
  const rows: string[] = [];
  for (let r = 0; r < rowCount; r++) {
    const cells: string[] = [];
    for (let c = 0; c < width; c++) cells.push(`$${r * width + c + 1}${casts[c] ?? ""}`);
    rows.push(`(${cells.join(",")})`);
  }
  return rows.join(",");
}

/**
 * Upsert in chunks; a failed chunk is retried row by row so one bad record
 * cannot cost the other 199. Never throws.
 */
async function upsertChunked<T>(
  rows: T[],
  toParams: (row: T) => unknown[],
  sqlFor: (count: number) => string,
  label: string,
): Promise<{ written: number; errors: string[] }> {
  const errors: string[] = [];
  let written = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK);
    try {
      await pool.query(sqlFor(slice.length), slice.flatMap(toParams));
      written += slice.length;
    } catch {
      for (const row of slice) {
        try {
          await pool.query(sqlFor(1), toParams(row));
          written += 1;
        } catch (rowErr) {
          if (errors.length < 10) errors.push(`${label} row: ${errorMessage(rowErr)}`);
        }
      }
    }
  }
  return { written, errors };
}

async function upsertCampaigns(customerId: string, rows: CampaignDayRow[], currency: string | null) {
  const width = 20;
  return upsertChunked(
    rows,
    (r) => [
      r.date, customerId, r.campaignId, r.campaignName, r.campaignStatus, r.channelType,
      Math.round(r.impressions), Math.round(r.clicks), Math.round(r.interactions), Math.round(r.costMicros),
      r.conversions, r.conversionsValue, r.allConversions, r.allConversionsValue,
      r.searchImpressionShare, r.searchBudgetLostIs, r.searchRankLostIs, r.searchTopIs, r.searchAbsTopIs,
      currency,
    ],
    (n) => `
      INSERT INTO google_ads_daily_campaign_stats (
        date, customer_id, campaign_id, campaign_name, campaign_status, channel_type,
        impressions, clicks, interactions, cost_micros,
        conversions, conversions_value, all_conversions, all_conversions_value,
        search_impression_share, search_budget_lost_is, search_rank_lost_is, search_top_is, search_abs_top_is,
        currency_code, synced_at
      )
      SELECT v1::date, v2, v3, v4, v5, v6, v7::bigint, v8::bigint, v9::bigint, v10::bigint,
             v11::float8, v12::float8, v13::float8, v14::float8,
             v15::float8, v16::float8, v17::float8, v18::float8, v19::float8, v20, now()
        FROM (VALUES ${valuesPlaceholders(n, width)})
          AS t(v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14, v15, v16, v17, v18, v19, v20)
      ON CONFLICT (customer_id, campaign_id, date) DO UPDATE SET
        campaign_name = EXCLUDED.campaign_name,
        campaign_status = EXCLUDED.campaign_status,
        channel_type = EXCLUDED.channel_type,
        impressions = EXCLUDED.impressions,
        clicks = EXCLUDED.clicks,
        interactions = EXCLUDED.interactions,
        cost_micros = EXCLUDED.cost_micros,
        conversions = EXCLUDED.conversions,
        conversions_value = EXCLUDED.conversions_value,
        all_conversions = EXCLUDED.all_conversions,
        all_conversions_value = EXCLUDED.all_conversions_value,
        search_impression_share = EXCLUDED.search_impression_share,
        search_budget_lost_is = EXCLUDED.search_budget_lost_is,
        search_rank_lost_is = EXCLUDED.search_rank_lost_is,
        search_top_is = EXCLUDED.search_top_is,
        search_abs_top_is = EXCLUDED.search_abs_top_is,
        currency_code = EXCLUDED.currency_code,
        synced_at = now()`,
    "campaign",
  );
}

async function upsertKeywords(customerId: string, rows: KeywordDayRow[]) {
  const width = 17;
  return upsertChunked(
    rows,
    (r) => [
      r.date, customerId, r.campaignId, r.campaignName, r.adGroupId, r.adGroupName,
      r.criterionId, r.keywordText, r.matchType, r.qualityScore,
      Math.round(r.impressions), Math.round(r.clicks), Math.round(r.costMicros),
      r.conversions, r.conversionsValue, r.allConversions, r.allConversionsValue,
    ],
    (n) => `
      INSERT INTO google_ads_daily_keyword_stats (
        date, customer_id, campaign_id, campaign_name, ad_group_id, ad_group_name,
        criterion_id, keyword_text, match_type, quality_score,
        impressions, clicks, cost_micros,
        conversions, conversions_value, all_conversions, all_conversions_value, synced_at
      )
      SELECT v1::date, v2, v3, v4, v5, v6, v7, v8, v9, v10::int, v11::bigint, v12::bigint, v13::bigint,
             v14::float8, v15::float8, v16::float8, v17::float8, now()
        FROM (VALUES ${valuesPlaceholders(n, width)})
          AS t(v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14, v15, v16, v17)
      ON CONFLICT (customer_id, ad_group_id, criterion_id, date) DO UPDATE SET
        campaign_id = EXCLUDED.campaign_id,
        campaign_name = EXCLUDED.campaign_name,
        ad_group_name = EXCLUDED.ad_group_name,
        keyword_text = EXCLUDED.keyword_text,
        match_type = EXCLUDED.match_type,
        quality_score = EXCLUDED.quality_score,
        impressions = EXCLUDED.impressions,
        clicks = EXCLUDED.clicks,
        cost_micros = EXCLUDED.cost_micros,
        conversions = EXCLUDED.conversions,
        conversions_value = EXCLUDED.conversions_value,
        all_conversions = EXCLUDED.all_conversions,
        all_conversions_value = EXCLUDED.all_conversions_value,
        synced_at = now()`,
    "keyword",
  );
}

async function upsertSearchTerms(customerId: string, rows: SearchTermDayRow[]) {
  const width = 13;
  return upsertChunked(
    rows,
    (r) => [
      r.date, customerId, r.campaignId, r.campaignName, r.adGroupId, r.adGroupName,
      r.searchTerm, r.status, Math.round(r.impressions), Math.round(r.clicks), Math.round(r.costMicros),
      r.conversions, r.conversionsValue,
    ],
    (n) => `
      INSERT INTO google_ads_daily_search_term_stats (
        date, customer_id, campaign_id, campaign_name, ad_group_id, ad_group_name,
        search_term, status, impressions, clicks, cost_micros, conversions, conversions_value, synced_at
      )
      SELECT v1::date, v2, v3, v4, v5, v6, v7, v8, v9::bigint, v10::bigint, v11::bigint,
             v12::float8, v13::float8, now()
        FROM (VALUES ${valuesPlaceholders(n, width)})
          AS t(v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13)
      ON CONFLICT (customer_id, campaign_id, ad_group_id, date, search_term) DO UPDATE SET
        campaign_name = EXCLUDED.campaign_name,
        ad_group_name = EXCLUDED.ad_group_name,
        status = EXCLUDED.status,
        impressions = EXCLUDED.impressions,
        clicks = EXCLUDED.clicks,
        cost_micros = EXCLUDED.cost_micros,
        conversions = EXCLUDED.conversions,
        conversions_value = EXCLUDED.conversions_value,
        synced_at = now()`,
    "searchTerm",
  );
}

/* ============================== reports ============================== */

interface AccountInfo {
  timeZone: string;
  currencyCode: string | null;
}

export async function fetchAccountInfo(): Promise<AccountInfo> {
  try {
    const rows = await gaqlWithRetry<{ customer?: { timeZone?: string; currencyCode?: string } }>(
      "SELECT customer.id, customer.time_zone, customer.currency_code FROM customer LIMIT 1",
    );
    return {
      timeZone: rows[0]?.customer?.timeZone || "America/Los_Angeles",
      currencyCode: rows[0]?.customer?.currencyCode ?? null,
    };
  } catch {
    return { timeZone: "America/Los_Angeles", currencyCode: null };
  }
}

type ReportOutcome = { count: number; written: number; errors: string[] };

async function syncCampaigns(customerId: string, where: string, currency: string | null): Promise<ReportOutcome> {
  const raw = await gaqlWithRetry<GaqlCampaign>(
    `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type,
            segments.date,
            metrics.impressions, metrics.clicks, metrics.interactions, metrics.cost_micros,
            metrics.conversions, metrics.conversions_value,
            metrics.all_conversions, metrics.all_conversions_value,
            metrics.search_impression_share, metrics.search_budget_lost_impression_share,
            metrics.search_rank_lost_impression_share, metrics.search_top_impression_share,
            metrics.search_absolute_top_impression_share
     FROM campaign
     WHERE ${where}
     ORDER BY segments.date`,
  );
  const rows = raw.map(mapCampaignRow).filter((r): r is CampaignDayRow => r !== null);
  const res = await upsertCampaigns(customerId, rows, currency);
  return { count: raw.length, ...res };
}

async function syncKeywords(customerId: string, where: string): Promise<ReportOutcome> {
  const raw = await gaqlWithRetry<GaqlKeyword>(
    `SELECT campaign.id, campaign.name, ad_group.id, ad_group.name,
            ad_group_criterion.criterion_id, ad_group_criterion.keyword.text,
            ad_group_criterion.keyword.match_type, ad_group_criterion.quality_info.quality_score,
            segments.date,
            metrics.impressions, metrics.clicks, metrics.cost_micros,
            metrics.conversions, metrics.conversions_value,
            metrics.all_conversions, metrics.all_conversions_value
     FROM keyword_view
     WHERE ${where}`,
  );
  const rows = raw.map(mapKeywordRow).filter((r): r is KeywordDayRow => r !== null);
  const res = await upsertKeywords(customerId, rows);
  return { count: raw.length, ...res };
}

async function syncSearchTerms(customerId: string, where: string): Promise<ReportOutcome> {
  const raw = await gaqlWithRetry<GaqlSearchTerm>(
    `SELECT campaign.id, campaign.name, ad_group.id, ad_group.name,
            search_term_view.search_term, search_term_view.status,
            segments.date,
            metrics.impressions, metrics.clicks, metrics.cost_micros,
            metrics.conversions, metrics.conversions_value
     FROM search_term_view
     WHERE ${where}`,
  );
  const rows = foldSearchTermRows(raw);
  const res = await upsertSearchTerms(customerId, rows);
  return { count: raw.length, ...res };
}

/* ============================== runner ============================== */

export class SyncAlreadyRunningError extends Error {
  constructor() {
    super("A Google Ads sync is already running.");
    this.name = "SyncAlreadyRunningError";
  }
}

/** Resolve the [start, end] window; pure for testing. */
export function resolveSyncRange(
  opts: Pick<GoogleAdsSyncOptions, "startDate" | "endDate" | "lookbackDays">,
  accountToday: string,
): { startDate: string; endDate: string } {
  const endDate = opts.endDate && isYmd(opts.endDate) ? opts.endDate : accountToday;
  const lookback = Math.min(
    MAX_LOOKBACK_DAYS,
    Math.max(1, Math.floor(Number(opts.lookbackDays ?? DEFAULT_LOOKBACK_DAYS)) || DEFAULT_LOOKBACK_DAYS),
  );
  const startDate = opts.startDate && isYmd(opts.startDate) ? opts.startDate : shiftDay(endDate, -lookback);
  if (startDate > endDate) throw new Error(`Invalid range: ${startDate} is after ${endDate}`);
  return { startDate, endDate };
}

export async function runGoogleAdsSync(opts: GoogleAdsSyncOptions = {}): Promise<GoogleAdsSyncResult> {
  const started = Date.now();
  const missing = missingAdsEnv();
  if (!adsConfigured() || missing.length > 0) {
    return {
      runId: null,
      status: "skipped",
      durationMs: 0,
      rowsWritten: 0,
      reportCounts: {},
      errors: [`Google Ads is not connected (missing ${missing.join(", ") || "credentials"})`],
      range: { startDate: "", endDate: "" },
      configured: false,
      missing,
    };
  }

  const customerId = getCustomerId();
  const account = await fetchAccountInfo();
  const { startDate, endDate } = resolveSyncRange(opts, todayIn(account.timeZone));

  // Stale-runner guard: a live concurrent run is refused; a run that died
  // without finishing (>30 min) is marked failed and stepped over.
  const running = await pool.query<{ id: string; started_at: Date }>(
    `SELECT id, started_at FROM google_ads_sync_runs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1`,
  );
  const stale = running.rows[0];
  if (stale) {
    if (Date.now() - new Date(stale.started_at).getTime() < STALE_RUN_MS) throw new SyncAlreadyRunningError();
    await pool.query(
      `UPDATE google_ads_sync_runs SET status = 'failed', error_message = 'Timed out', completed_at = now() WHERE id = $1`,
      [stale.id],
    );
  }

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO google_ads_sync_runs (customer_id, start_date, end_date, status, triggered_by)
     VALUES ($1, $2::date, $3::date, 'running', $4) RETURNING id`,
    [customerId, startDate, endDate, (opts.triggeredBy ?? "admin").slice(0, 40)],
  );
  const runId = Number(inserted.rows[0].id);

  // Dates are validated YYYY-MM-DD above, so interpolation into GAQL is safe.
  const where = `segments.date BETWEEN '${startDate}' AND '${endDate}'`;
  const errors: string[] = [];
  const reportCounts: Record<string, number> = {};
  let rowsWritten = 0;
  let failedReports = 0;

  const reports: Array<[string, () => Promise<ReportOutcome>]> = [
    ["campaigns", () => syncCampaigns(customerId, where, account.currencyCode)],
    ["keywords", () => syncKeywords(customerId, where)],
    ["searchTerms", () => syncSearchTerms(customerId, where)],
  ];

  for (const [name, run] of reports) {
    try {
      const res = await run();
      reportCounts[name] = res.written;
      rowsWritten += res.written;
      errors.push(...res.errors);
      if (res.count > 0 && res.written === 0) failedReports++;
    } catch (err) {
      failedReports++;
      reportCounts[name] = 0;
      errors.push(`${name}: ${errorMessage(err)}`);
    }
  }

  const durationMs = Date.now() - started;
  const status: GoogleAdsSyncResult["status"] =
    failedReports === 0 && errors.length === 0 ? "success" : failedReports >= reports.length ? "failed" : "partial";

  await pool.query(
    `UPDATE google_ads_sync_runs
        SET status = $2, completed_at = now(), duration_ms = $3, rows_written = $4,
            error_message = $5, report_counts = $6::jsonb
      WHERE id = $1`,
    [runId, status, durationMs, rowsWritten, errors.length ? errors.join(" | ").slice(0, 1000) : null, JSON.stringify(reportCounts)],
  );

  return {
    runId,
    status,
    durationMs,
    rowsWritten,
    reportCounts,
    errors,
    range: { startDate, endDate },
    configured: true,
    missing: [],
  };
}

export interface SyncRunRow {
  id: number;
  startDate: string;
  endDate: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  rowsWritten: number;
  errorMessage: string | null;
  triggeredBy: string | null;
  reportCounts: Record<string, number> | null;
}

export async function listSyncRuns(limit = 20): Promise<SyncRunRow[]> {
  const res = await pool.query(
    `SELECT id::int AS id, to_char(start_date, 'YYYY-MM-DD') AS "startDate", to_char(end_date, 'YYYY-MM-DD') AS "endDate",
            status, started_at AS "startedAt", completed_at AS "completedAt", duration_ms AS "durationMs",
            rows_written AS "rowsWritten", error_message AS "errorMessage", triggered_by AS "triggeredBy",
            report_counts AS "reportCounts"
       FROM google_ads_sync_runs ORDER BY started_at DESC LIMIT $1`,
    [Math.min(100, Math.max(1, limit))],
  );
  return res.rows as SyncRunRow[];
}

/* ===================== gclid → keyword (click_view) ===================== */

interface ClickViewRow {
  clickView?: { gclid?: string; keywordInfo?: { text?: string; matchType?: string } };
  campaign?: { name?: string };
  adGroup?: { name?: string };
}

/**
 * Resolve the paid keyword behind gclids seen on first-party sessions, via the
 * click_view report (single-day filter, ~90-day retention, a few hours' lag).
 * One GAQL query per click day; results cached in google_ads_click_keywords,
 * including "no match" rows so an aged-out gclid is not retried forever.
 */
export async function resolveClickKeywords(opts: { lookbackDays?: number } = {}): Promise<{
  scanned: number;
  resolved: number;
  configured: boolean;
}> {
  if (!adsConfigured()) return { scanned: 0, resolved: 0, configured: false };
  const lookback = Math.min(88, Math.max(1, Math.floor(Number(opts.lookbackDays ?? 88)) || 88));
  // click_view's segments.date is the AD ACCOUNT's calendar day, so bucket the
  // click time in that zone — a UTC bucket would miss every evening click in
  // the Americas, and misses are cached.
  const { timeZone } = await fetchAccountInfo();
  let pending: Array<{ gclid: string; day: string }> = [];
  try {
    const res = await pool.query<{ gclid: string; day: string }>(
      `SELECT DISTINCT ON (s.gclid) s.gclid, to_char((s.started_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day
         FROM traffic_sessions s
        WHERE s.gclid IS NOT NULL AND s.gclid <> ''
          AND s.started_at >= now() - make_interval(days => $1)
          -- click_view lags a few hours; give it a day.
          AND s.started_at < now() - interval '1 day'
          AND NOT EXISTS (SELECT 1 FROM google_ads_click_keywords k WHERE k.gclid = s.gclid)
        ORDER BY s.gclid, s.started_at
        LIMIT 2000`,
      [lookback, timeZone],
    );
    pending = res.rows;
  } catch (err) {
    // traffic_sessions belongs to the first-party tracker (migration 244).
    console.warn("[google-ads] resolve keywords: traffic_sessions unavailable:", errorMessage(err));
    return { scanned: 0, resolved: 0, configured: true };
  }

  const byDay = new Map<string, Set<string>>();
  for (const p of pending) {
    if (!isYmd(p.day)) continue;
    if (!byDay.has(p.day)) byDay.set(p.day, new Set());
    byDay.get(p.day)!.add(p.gclid);
  }

  let resolved = 0;
  for (const [day, gclids] of byDay) {
    let rows: ClickViewRow[] = [];
    try {
      rows = await gaqlWithRetry<ClickViewRow>(
        `SELECT click_view.gclid, click_view.keyword_info.text, click_view.keyword_info.match_type,
                campaign.name, ad_group.name, segments.date
         FROM click_view WHERE segments.date = '${day}'`,
      );
    } catch (err) {
      console.warn(`[google-ads] click_view ${day} failed:`, errorMessage(err));
      continue; // leave unresolved; retried next run
    }
    const hits = new Map<string, ClickViewRow>();
    for (const r of rows) {
      const g = r.clickView?.gclid;
      if (g && gclids.has(g)) hits.set(g, r);
    }
    for (const gclid of gclids) {
      const hit = hits.get(gclid);
      if (hit) resolved++;
      await pool.query(
        `INSERT INTO google_ads_click_keywords (gclid, click_date, keyword, match_type, campaign_name, ad_group_name)
         VALUES ($1, $2::date, $3, $4, $5, $6)
         ON CONFLICT (gclid) DO UPDATE SET keyword = EXCLUDED.keyword, match_type = EXCLUDED.match_type,
           campaign_name = EXCLUDED.campaign_name, ad_group_name = EXCLUDED.ad_group_name, resolved_at = now()`,
        [
          gclid,
          day,
          hit?.clickView?.keywordInfo?.text ?? null,
          hit?.clickView?.keywordInfo?.matchType ?? null,
          hit?.campaign?.name ?? null,
          hit?.adGroup?.name ?? null,
        ],
      );
    }
  }
  return { scanned: pending.length, resolved, configured: true };
}
