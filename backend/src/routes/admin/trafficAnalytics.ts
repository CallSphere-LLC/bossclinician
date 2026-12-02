import { Router, type Response } from "express";
import { pool } from "../../db/pool";
import { asyncHandler } from "../../utils/asyncHandler";
import { requirePermission } from "../../services/permissions";
import { recordAdminAction } from "../../services/adminAudit";
import { siteTimeZone } from "../../services/siteTime";
import {
  buildExclusionFilter,
  configuredExclusions,
  deltaOf,
  dim,
  ga4Status,
  gaErrorMessage,
  isValidGaDate,
  isoDate,
  met,
  runReport,
  type GaFilterExpression,
  type RunReportResponse,
} from "../../services/traffic/ga4";
import { captureRealtime, startGaSync, SyncAlreadyRunningError } from "../../services/traffic/ga4Sync";
import { gaCoverage } from "../../services/traffic/gaCoverage";
import {
  generateInsights,
  getInsightsRun,
  InsightsError,
  listInsightsRuns,
  NoGaDataError,
} from "../../services/traffic/ga4Insights";

/**
 * Website Traffic → Google Analytics 4 — mounted by the traffic hub at
 * /api/admin/traffic/analytics (behind requireAuth + the reports module gate).
 *
 * Port of CallSphere's /api/admin/google-analytics (+ /pages, /insights, /sync).
 *
 *   GET  /              dashboard for ?days=N: range-level KPIs with deltas vs the
 *                       previous N days (live Data API, cached 2 min; falls back
 *                       to the synced tables), daily series and every breakdown
 *                       (pages, landing pages, sources, campaigns, channels,
 *                       countries, cities, devices, browsers, OS, events) from
 *                       the synced ga_* tables
 *   GET  /status        connection state (missing env names, service account email)
 *   GET  /pages         page-wise deep dive (live): table + per-page daily trend
 *   GET  /realtime      active users in the last 30 minutes (+ 24 h of snapshots)
 *   GET  /sync          recent sync runs; GET /sync/:id one run
 *   POST /sync          start a sync ({days}); answers 202 with the run id at once
 *   GET  /insights      past AI insight runs; GET /insights/:id one run
 *   POST /insights      generate AI insights from the synced data
 *
 * Not connected is a 200 with `connected:false` and the missing env names — the
 * page renders an honest "not connected" card, never fake numbers.
 */
export const adminTrafficAnalyticsRouter = Router();

const manage = requirePermission("marketing.manage");

/* ----------------------------------------------------------- helpers */

const CACHE_TTL_MS = 120_000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 50);
    for (const [k] of oldest) cache.delete(k);
  }
  return value;
}

function clampDays(raw: unknown, fallback = 28): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, 400);
}

function todayIn(zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
}

export function shiftDay(from: string, days: number): string {
  const at = new Date(`${from}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** Current and previous period, both `days` long, ending today in the site zone. */
export function periodsFor(today: string, days: number) {
  const start = shiftDay(today, -(days - 1));
  return {
    current: { startDate: start, endDate: today },
    previous: { startDate: shiftDay(start, -days), endDate: shiftDay(start, -1) },
  };
}

function notConnected(res: Response): void {
  const s = ga4Status();
  res.json({
    connected: false,
    missing: s.missing,
    serviceAccountEmail: s.serviceAccountEmail,
    propertyId: s.propertyId,
  });
}

function sendGaError(res: Response, err: unknown, fallbackStatus = 502): void {
  const { error, hint } = gaErrorMessage(err);
  console.error("[ga4] request failed:", error);
  res.status(fallbackStatus).json({ error, hint });
}

const KPI_METRICS = [
  "activeUsers",
  "newUsers",
  "sessions",
  "screenPageViews",
  "averageSessionDuration",
  "bounceRate",
  "engagementRate",
  "eventCount",
  "keyEvents",
  "totalRevenue",
] as const;

export interface Kpis {
  activeUsers: number;
  newUsers: number;
  sessions: number;
  pageViews: number;
  avgSessionDurationSec: number;
  bounceRate: number;
  engagementRate: number;
  eventCount: number;
  conversions: number;
  revenue: number;
}

export function kpisFromReport(resp: RunReportResponse): Kpis {
  const r = resp.rows?.[0] ?? {};
  return {
    activeUsers: met(r, 0),
    newUsers: met(r, 1),
    sessions: met(r, 2),
    pageViews: met(r, 3),
    avgSessionDurationSec: met(r, 4),
    bounceRate: met(r, 5),
    engagementRate: met(r, 6),
    eventCount: met(r, 7),
    conversions: met(r, 8),
    revenue: met(r, 9),
  };
}

export function kpiDeltas(cur: Kpis, prev: Kpis): Record<keyof Kpis, number | null> {
  const out = {} as Record<keyof Kpis, number | null>;
  for (const k of Object.keys(cur) as (keyof Kpis)[]) out[k] = deltaOf(cur[k], prev[k]);
  return out;
}

export function nullDeltas(cur: Kpis): Record<keyof Kpis, number | null> {
  const out = {} as Record<keyof Kpis, number | null>;
  for (const k of Object.keys(cur) as (keyof Kpis)[]) out[k] = null;
  return out;
}

async function kpisFromTables(propertyId: string, startDate: string, endDate: string): Promise<Kpis> {
  // Summing daily users over-counts returning visitors; only used when the live
  // range report is unavailable, and flagged as `kpiSource: "tables"`.
  const r = await pool.query(
    `SELECT coalesce(sum(active_users),0) au, coalesce(sum(new_users),0) nu, coalesce(sum(sessions),0) s,
            coalesce(sum(screen_page_views),0) pv, coalesce(sum(event_count),0) ev,
            coalesce(sum(conversions),0) conv, coalesce(sum(total_revenue),0) rev,
            coalesce(sum(average_session_duration * sessions) / NULLIF(sum(sessions),0),0) asd,
            coalesce(sum(bounce_rate * sessions) / NULLIF(sum(sessions),0),0) br,
            coalesce(sum(engagement_rate * sessions) / NULLIF(sum(sessions),0),0) er
       FROM ga_daily_overview WHERE property_id = $1 AND date BETWEEN $2::date AND $3::date`,
    [propertyId, startDate, endDate],
  );
  const o = r.rows[0] ?? {};
  const n = (v: unknown) => Number(v) || 0;
  return {
    activeUsers: n(o.au),
    newUsers: n(o.nu),
    sessions: n(o.s),
    pageViews: n(o.pv),
    avgSessionDurationSec: n(o.asd),
    bounceRate: n(o.br),
    engagementRate: n(o.er),
    eventCount: n(o.ev),
    conversions: n(o.conv),
    revenue: n(o.rev),
  };
}

const UNATTRIBUTED_LANDING = ["(not set)", "(none)", ""];

/* ---------------------------------------------------------- routes */

adminTrafficAnalyticsRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const s = ga4Status();
    const last = s.propertyId
      ? await pool.query(
          `SELECT id, status, started_at, completed_at, rows_written, error_message
             FROM ga_sync_runs WHERE property_id = $1 ORDER BY started_at DESC LIMIT 1`,
          [s.propertyId],
        )
      : null;
    const lastRow = last?.rows[0];
    res.json({
      connected: s.connected,
      missing: s.missing,
      serviceAccountEmail: s.serviceAccountEmail,
      propertyId: s.propertyId,
      lastSync: lastRow
        ? {
            id: Number(lastRow.id),
            status: lastRow.status,
            startedAt: lastRow.started_at,
            completedAt: lastRow.completed_at,
            rowsWritten: Number(lastRow.rows_written),
            errorMessage: lastRow.error_message,
          }
        : null,
    });
  }),
);

adminTrafficAnalyticsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const status = ga4Status();
    if (!status.connected || !status.propertyId) return notConnected(res);
    const propertyId = status.propertyId;
    const days = clampDays(req.query.days);
    const timeZone = await siteTimeZone();
    const { current, previous } = periodsFor(todayIn(timeZone), days);
    const exclusions = configuredExclusions();
    const view = req.query.view === "people" && exclusions.length > 0 ? "people" : "all";
    const filter = view === "people" ? buildExclusionFilter(exclusions) : undefined;

    // 1. Range-level KPIs (users are not additive across days, so these come
    //    from GA4 for the whole range, current and previous, as two requests).
    let kpi: Kpis;
    let previousKpi: Kpis;
    let kpiSource: "live" | "tables" = "live";
    let kpiError: { error: string; hint?: string } | null = null;
    try {
      [kpi, previousKpi] = await cached(
        `kpi|${propertyId}|${current.startDate}|${current.endDate}|${view}`,
        CACHE_TTL_MS,
        () =>
          Promise.all(
            [current, previous].map((range) =>
              runReport(
                {
                  dateRanges: [range],
                  metrics: KPI_METRICS.map((name) => ({ name })),
                  ...(filter ? { dimensionFilter: filter } : {}),
                },
                propertyId,
              ).then(kpisFromReport),
            ),
          ),
      );
    } catch (err) {
      kpiError = gaErrorMessage(err);
      kpiSource = "tables";
      [kpi, previousKpi] = await Promise.all([
        kpisFromTables(propertyId, current.startDate, current.endDate),
        kpisFromTables(propertyId, previous.startDate, previous.endDate),
      ]);
    }

    // 2. Everything else from the synced tables.
    const p = [propertyId, current.startDate, current.endDate];
    const where = `property_id = $1 AND date BETWEEN $2::date AND $3::date`;
    const wavg = (col: string, by = "sessions") =>
      `coalesce(sum(${col} * ${by}) / NULLIF(sum(${by}), 0), 0)`;
    const q = (sql: string, params: unknown[] = p) => pool.query(sql, params).then((r) => r.rows);

    const [
      series,
      pages,
      landing,
      landingUnattributed,
      sources,
      campaigns,
      channels,
      countries,
      cities,
      devices,
      browsers,
      os,
      events,
      lastRun,
      coverage,
    ] = await Promise.all([
      q(
        `SELECT to_char(date, 'YYYY-MM-DD') date, active_users, new_users, sessions, screen_page_views,
                engaged_sessions, event_count, conversions, total_revenue, engagement_rate, bounce_rate
           FROM ga_daily_overview WHERE ${where} ORDER BY date`,
      ),
      q(
        `SELECT page_path, max(page_title) title, sum(screen_page_views) views, sum(active_users) users,
                sum(sessions) sessions,
                coalesce(sum(user_engagement_duration) / NULLIF(sum(active_users), 0), 0) avg_engagement_sec,
                ${wavg("engagement_rate")} engagement_rate, ${wavg("bounce_rate")} bounce_rate
           FROM ga_daily_pages WHERE ${where} GROUP BY page_path ORDER BY views DESC LIMIT 50`,
      ),
      q(
        `SELECT landing_page, sum(sessions) sessions, sum(active_users) users, sum(conversions) conversions,
                ${wavg("bounce_rate")} bounce_rate, ${wavg("engagement_rate")} engagement_rate
           FROM ga_daily_landing_pages WHERE ${where} AND NOT (landing_page = ANY($4::text[]))
          GROUP BY landing_page ORDER BY sessions DESC LIMIT 25`,
        [...p, UNATTRIBUTED_LANDING],
      ),
      q(
        `SELECT coalesce(sum(sessions), 0) sessions FROM ga_daily_landing_pages
          WHERE ${where} AND landing_page = ANY($4::text[])`,
        [...p, UNATTRIBUTED_LANDING],
      ),
      q(
        `SELECT source, medium, sum(sessions) sessions, sum(active_users) users, sum(new_users) new_users,
                sum(conversions) conversions, sum(total_revenue) revenue, ${wavg("engagement_rate")} engagement_rate
           FROM ga_daily_sources WHERE ${where} GROUP BY source, medium ORDER BY sessions DESC LIMIT 25`,
      ),
      q(
        `SELECT campaign, source, medium, sum(sessions) sessions, sum(active_users) users,
                sum(conversions) conversions, sum(total_revenue) revenue, ${wavg("engagement_rate")} engagement_rate
           FROM ga_daily_campaigns WHERE ${where} AND campaign <> '(not set)'
          GROUP BY campaign, source, medium ORDER BY sessions DESC LIMIT 25`,
      ),
      q(
        `SELECT channel, sum(sessions) sessions, sum(active_users) users, sum(new_users) new_users,
                sum(conversions) conversions, sum(total_revenue) revenue, ${wavg("engagement_rate")} engagement_rate
           FROM ga_daily_channels WHERE ${where} GROUP BY channel ORDER BY sessions DESC`,
      ),
      q(
        `SELECT country, max(country_id) country_id, sum(active_users) users, sum(sessions) sessions
           FROM ga_daily_countries WHERE ${where} GROUP BY country ORDER BY users DESC LIMIT 25`,
      ),
      q(
        `SELECT city, region, country, sum(active_users) users, sum(sessions) sessions
           FROM ga_daily_cities WHERE ${where} GROUP BY city, region, country ORDER BY users DESC LIMIT 25`,
      ),
      q(
        `SELECT device_category device, sum(active_users) users, sum(sessions) sessions,
                ${wavg("bounce_rate")} bounce_rate, ${wavg("engagement_rate")} engagement_rate
           FROM ga_daily_devices WHERE ${where} GROUP BY device_category ORDER BY users DESC`,
      ),
      q(
        `SELECT browser, sum(active_users) users, sum(sessions) sessions
           FROM ga_daily_browsers WHERE ${where} GROUP BY browser ORDER BY users DESC LIMIT 12`,
      ),
      q(
        `SELECT operating_system os, sum(active_users) users, sum(sessions) sessions
           FROM ga_daily_os WHERE ${where} GROUP BY operating_system ORDER BY users DESC LIMIT 12`,
      ),
      q(
        `SELECT event_name, sum(event_count) count,
                coalesce(sum(event_count)::float / NULLIF(sum(total_users), 0), 0) per_user
           FROM ga_daily_events WHERE ${where} GROUP BY event_name ORDER BY count DESC LIMIT 25`,
      ),
      q(
        `SELECT id, status, started_at, completed_at, rows_written, error_message, triggered_by
           FROM ga_sync_runs WHERE property_id = $1 ORDER BY started_at DESC LIMIT 1`,
        [propertyId],
      ),
      q(
        `SELECT to_char(min(date), 'YYYY-MM-DD') first_date, to_char(max(date), 'YYYY-MM-DD') last_date
           FROM ga_daily_overview WHERE property_id = $1`,
        [propertyId],
      ),
    ]);

    const n = (v: unknown) => Number(v) || 0;
    const run = lastRun[0];
    const span = gaCoverage({
      firstDate: coverage[0]?.first_date ?? null,
      lastDate: coverage[0]?.last_date ?? null,
      current,
      previous,
    });
    const dataCoverage = { ...span, rangeDays: days };
    res.json({
      connected: true,
      propertyId,
      serviceAccountEmail: status.serviceAccountEmail,
      timeZone,
      days,
      range: current,
      previousRange: previous,
      view,
      viewAvailable: exclusions.length > 0,
      kpi,
      previousKpi,
      // No change is shown when one period has fewer days of data than the
      // other: comparing 4 days against 28 would read as a fake collapse.
      deltas: dataCoverage.comparable ? kpiDeltas(kpi, previousKpi) : nullDeltas(kpi),
      coverage: dataCoverage,
      kpiSource,
      kpiError,
      synced: {
        firstDate: coverage[0]?.first_date ?? null,
        lastDate: coverage[0]?.last_date ?? null,
        lastRun: run
          ? {
              id: Number(run.id),
              status: run.status,
              startedAt: run.started_at,
              completedAt: run.completed_at,
              rowsWritten: n(run.rows_written),
              errorMessage: run.error_message,
              triggeredBy: run.triggered_by,
            }
          : null,
      },
      timeseries: series.map((r) => ({
        date: r.date,
        activeUsers: n(r.active_users),
        newUsers: n(r.new_users),
        sessions: n(r.sessions),
        pageViews: n(r.screen_page_views),
        engagedSessions: n(r.engaged_sessions),
        events: n(r.event_count),
        conversions: n(r.conversions),
        revenue: n(r.total_revenue),
        engagementRate: n(r.engagement_rate),
        bounceRate: n(r.bounce_rate),
      })),
      topPages: pages.map((r) => ({
        path: r.page_path,
        title: r.title ?? "",
        views: n(r.views),
        users: n(r.users),
        sessions: n(r.sessions),
        avgEngagementSec: n(r.avg_engagement_sec),
        engagementRate: n(r.engagement_rate),
        bounceRate: n(r.bounce_rate),
      })),
      landingPages: landing.map((r) => ({
        path: r.landing_page,
        sessions: n(r.sessions),
        users: n(r.users),
        conversions: n(r.conversions),
        bounceRate: n(r.bounce_rate),
        engagementRate: n(r.engagement_rate),
      })),
      landingUnattributed: n(landingUnattributed[0]?.sessions),
      sources: sources.map((r) => ({
        source: r.source,
        medium: r.medium,
        sessions: n(r.sessions),
        users: n(r.users),
        newUsers: n(r.new_users),
        conversions: n(r.conversions),
        revenue: n(r.revenue),
        engagementRate: n(r.engagement_rate),
      })),
      campaigns: campaigns.map((r) => ({
        campaign: r.campaign,
        source: r.source,
        medium: r.medium,
        sessions: n(r.sessions),
        users: n(r.users),
        conversions: n(r.conversions),
        revenue: n(r.revenue),
        engagementRate: n(r.engagement_rate),
      })),
      channels: channels.map((r) => ({
        channel: r.channel,
        sessions: n(r.sessions),
        users: n(r.users),
        newUsers: n(r.new_users),
        conversions: n(r.conversions),
        revenue: n(r.revenue),
        engagementRate: n(r.engagement_rate),
      })),
      countries: countries.map((r) => ({
        country: r.country,
        countryId: r.country_id ?? "",
        users: n(r.users),
        sessions: n(r.sessions),
      })),
      cities: cities.map((r) => ({
        city: r.city,
        region: r.region,
        country: r.country,
        users: n(r.users),
        sessions: n(r.sessions),
      })),
      devices: devices.map((r) => ({
        device: r.device,
        users: n(r.users),
        sessions: n(r.sessions),
        bounceRate: n(r.bounce_rate),
        engagementRate: n(r.engagement_rate),
      })),
      browsers: browsers.map((r) => ({ browser: r.browser, users: n(r.users), sessions: n(r.sessions) })),
      operatingSystems: os.map((r) => ({ os: r.os, users: n(r.users), sessions: n(r.sessions) })),
      events: events.map((r) => ({ name: r.event_name, count: n(r.count), perUser: n(r.per_user) })),
    });
  }),
);

/* ------------------------------------------------------------ pages */

const PAGE_SORTS = {
  views: "screenPageViews",
  users: "activeUsers",
  engagement: "userEngagementDuration",
  keyEvents: "keyEvents",
  revenue: "totalRevenue",
  bounceRate: "bounceRate",
} as const;
type PageSort = keyof typeof PAGE_SORTS;

const PAGE_METRICS = [
  "screenPageViews",
  "activeUsers",
  "newUsers",
  "sessions",
  "userEngagementDuration",
  "engagementRate",
  "bounceRate",
  "keyEvents",
  "totalRevenue",
  "scrolledUsers",
] as const;

const MAX_TREND_PATHS = 8;

/** A plain site path, safe for an IN_LIST filter and a cache key. */
export function isSafePath(p: string): boolean {
  return p.startsWith("/") && p.length <= 512 && !/[\s,]/.test(p) && !/[\u0000-\u001f]/.test(p);
}

/** Page table row from a GA4 row (metrics in PAGE_METRICS order). Pure — tested. */
export function pageRowFrom(r: { dimensionValues?: Array<{ value?: string | null }>; metricValues?: Array<{ value?: string | null }> }) {
  const [views, users, newUsers, sessions, engagementSec, engagementRate, bounceRate, keyEvents, revenue, scrolledUsers] =
    PAGE_METRICS.map((_, i) => met(r, i));
  return {
    path: dim(r, 0),
    title: dim(r, 1),
    views,
    users,
    newUsers,
    sessions,
    /** Foreground, engaged seconds per visitor — the real time on page. */
    avgEngagementSec: users > 0 ? engagementSec / users : 0,
    totalEngagementSec: engagementSec,
    engagementRate,
    bounceRate,
    keyEvents,
    revenue,
    scrollRate: users > 0 ? scrolledUsers / users : 0,
    viewsPerUser: users > 0 ? views / users : 0,
  };
}

adminTrafficAnalyticsRouter.get(
  "/pages",
  asyncHandler(async (req, res) => {
    const status = ga4Status();
    if (!status.connected || !status.propertyId) return notConnected(res);
    const propertyId = status.propertyId;

    const timeZone = await siteTimeZone();
    let startDate: string;
    let endDate: string;
    if (typeof req.query.startDate === "string" && typeof req.query.endDate === "string") {
      startDate = req.query.startDate;
      endDate = req.query.endDate;
      if (!isValidGaDate(startDate) || !isValidGaDate(endDate)) {
        res.status(400).json({ error: "Invalid date format" });
        return;
      }
    } else {
      ({ startDate, endDate } = periodsFor(todayIn(timeZone), clampDays(req.query.days)).current);
    }

    const limit = Math.min(250, Math.max(10, Number(req.query.limit) || 100));
    const minViews = Math.min(10_000, Math.max(0, Number(req.query.minViews) || 0));
    const sortParam = String(req.query.sort ?? "views") as PageSort;
    const sort: PageSort = sortParam in PAGE_SORTS ? sortParam : "views";
    const q = String(req.query.q ?? "").trim().slice(0, 200);
    const requestedPaths = String(req.query.paths ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => x && isSafePath(x))
      .slice(0, MAX_TREND_PATHS);
    const dateRanges = [{ startDate, endDate }];

    try {
      const payload = await cached(
        `pages|${propertyId}|${startDate}|${endDate}|${limit}|${minViews}|${sort}|${q}|${requestedPaths.join("|")}`,
        CACHE_TTL_MS,
        async () => {
          const pathContains: GaFilterExpression | undefined = q
            ? { filter: { fieldName: "pagePath", stringFilter: { matchType: "CONTAINS", value: q, caseSensitive: false } } }
            : undefined;
          const tableRes = await runReport(
            {
              dateRanges,
              dimensions: [{ name: "pagePath" }, { name: "pageTitle" }],
              metrics: PAGE_METRICS.map((name) => ({ name })),
              ...(pathContains ? { dimensionFilter: pathContains } : {}),
              ...(minViews > 0
                ? {
                    metricFilter: {
                      filter: {
                        fieldName: "screenPageViews",
                        numericFilter: { operation: "GREATER_THAN_OR_EQUAL", value: { int64Value: String(minViews) } },
                      },
                    },
                  }
                : {}),
              orderBys: [{ metric: { metricName: PAGE_SORTS[sort] }, desc: true }],
              limit,
            },
            propertyId,
          );
          const pages = (tableRes.rows ?? []).map(pageRowFrom);

          // Only trend paths that actually appear in this range: a flat zero line
          // for a path with no rows would imply "measured, and it was nothing".
          const present = new Set(pages.map((pg) => pg.path));
          const selected = requestedPaths.filter((x) => present.has(x));
          const trendPaths = (
            selected.length ? selected : [...pages].sort((a, b) => b.views - a.views).slice(0, 6).map((pg) => pg.path)
          ).slice(0, MAX_TREND_PATHS);

          const [trendRes, axisRes] = await Promise.all([
            trendPaths.length
              ? runReport(
                  {
                    dateRanges,
                    dimensions: [{ name: "date" }, { name: "pagePath" }],
                    metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "userEngagementDuration" }],
                    dimensionFilter: { filter: { fieldName: "pagePath", inListFilter: { values: trendPaths } } },
                    orderBys: [{ dimension: { dimensionName: "date" } }],
                    limit: 10_000,
                  },
                  propertyId,
                )
              : Promise.resolve({ rows: [] } as RunReportResponse),
            // The axis is site-wide daily traffic, so a day the chosen page had no
            // visitors is a real zero that still occupies a slot.
            runReport(
              {
                dateRanges,
                dimensions: [{ name: "date" }],
                metrics: [{ name: "screenPageViews" }],
                orderBys: [{ dimension: { dimensionName: "date" } }],
                limit: 400,
              },
              propertyId,
            ),
          ]);

          const trendDates = (axisRes.rows ?? []).map((r) => isoDate(dim(r, 0))).filter(Boolean).sort();
          const dateIndex = new Map(trendDates.map((d, i) => [d, i]));
          const zero = () => new Array<number>(trendDates.length).fill(0);
          const byPath = new Map(trendPaths.map((x) => [x, { users: zero(), views: zero(), engagementSec: zero() }]));
          for (const r of trendRes.rows ?? []) {
            const i = dateIndex.get(isoDate(dim(r, 0)));
            const s = byPath.get(dim(r, 1));
            if (i === undefined || !s) continue;
            s.users[i] += met(r, 0);
            s.views[i] += met(r, 1);
            s.engagementSec[i] += met(r, 2);
          }
          const trend = trendPaths.map((x) => {
            const s = byPath.get(x)!;
            return {
              path: x,
              title: pages.find((pg) => pg.path === x)?.title ?? x,
              users: s.users,
              views: s.views,
              avgEngagementSec: s.users.map((u, i) => (u > 0 ? s.engagementSec[i] / u : 0)),
            };
          });

          // `users` is deliberately not totalled: GA4 de-duplicates visitors
          // across pages, so a column sum would double-count.
          const totals = {
            pagesReturned: pages.length,
            distinctPages: Number(tableRes.rowCount ?? pages.length),
            views: pages.reduce((a, pg) => a + pg.views, 0),
            engagementSec: pages.reduce((a, pg) => a + pg.totalEngagementSec, 0),
            keyEvents: pages.reduce((a, pg) => a + pg.keyEvents, 0),
            revenue: pages.reduce((a, pg) => a + pg.revenue, 0),
          };
          return {
            connected: true,
            propertyId,
            timeZone,
            dateRange: { startDate, endDate },
            query: { limit, minViews, sort, q },
            totals,
            pages,
            trendDates,
            trend,
            trendPaths,
          };
        },
      );
      res.json(payload);
    } catch (err) {
      sendGaError(res, err);
    }
  }),
);

/* --------------------------------------------------------- realtime */

adminTrafficAnalyticsRouter.get(
  "/realtime",
  asyncHandler(async (_req, res) => {
    const status = ga4Status();
    if (!status.connected || !status.propertyId) return notConnected(res);
    const propertyId = status.propertyId;
    try {
      const snapshot = await cached(`rt|${propertyId}`, 30_000, () => captureRealtime(propertyId));
      const history = await pool.query(
        `SELECT captured_at, active_users FROM ga_realtime_snapshots
          WHERE property_id = $1 AND captured_at > now() - interval '24 hours' ORDER BY captured_at`,
        [propertyId],
      );
      res.json({
        connected: true,
        ...snapshot,
        history: history.rows.map((r) => ({ at: new Date(r.captured_at).toISOString(), activeUsers: Number(r.active_users) })),
      });
    } catch (err) {
      sendGaError(res, err);
    }
  }),
);

/* ------------------------------------------------------------- sync */

function runRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    status: r.status,
    startDate: r.start_date,
    endDate: r.end_date,
    startedAt: r.started_at,
    completedAt: r.completed_at,
    durationMs: r.duration_ms == null ? null : Number(r.duration_ms),
    rowsWritten: Number(r.rows_written ?? 0),
    reportCounts: r.report_counts ?? null,
    errorMessage: r.error_message ?? null,
    triggeredBy: r.triggered_by ?? null,
  };
}

adminTrafficAnalyticsRouter.get(
  "/sync",
  asyncHandler(async (_req, res) => {
    const status = ga4Status();
    if (!status.propertyId) {
      res.json({ runs: [] });
      return;
    }
    const r = await pool.query(
      `SELECT * FROM ga_sync_runs WHERE property_id = $1 ORDER BY started_at DESC LIMIT 20`,
      [status.propertyId],
    );
    res.json({ runs: r.rows.map(runRow) });
  }),
);

adminTrafficAnalyticsRouter.get(
  "/sync/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = Number.isInteger(id) ? await pool.query(`SELECT * FROM ga_sync_runs WHERE id = $1`, [id]) : null;
    if (!r?.rows[0]) {
      res.status(404).json({ error: "Sync run not found" });
      return;
    }
    res.json({ run: runRow(r.rows[0]) });
  }),
);

adminTrafficAnalyticsRouter.post(
  "/sync",
  manage,
  asyncHandler(async (req, res) => {
    const status = ga4Status();
    if (!status.connected) {
      res.status(503).json({ error: "Google Analytics is not connected yet. Ask your developer to connect it." });
      return;
    }
    const days = clampDays((req.body as { days?: unknown } | undefined)?.days, 28);
    try {
      const { runId, done } = await startGaSync({
        startDate: `${days - 1}daysAgo`,
        endDate: "today",
        triggeredBy: "admin",
      });
      // The sync can take minutes (longer than the proxy timeout), so the
      // browser gets the run id now and polls GET /sync/:id.
      done
        .then(() => cache.clear())
        .catch((e) => console.error("[ga4-sync] background run failed:", e instanceof Error ? e.message : e));
      await recordAdminAction({ req, action: "traffic.ga4.sync", entityType: "ga_sync_run", entityId: runId, after: { days } });
      res.status(202).json({ ok: true, runId });
    } catch (err) {
      if (err instanceof SyncAlreadyRunningError) {
        res.status(409).json({ error: err.message, runId: err.runId });
        return;
      }
      throw err;
    }
  }),
);

/* --------------------------------------------------------- insights */

adminTrafficAnalyticsRouter.get(
  "/insights",
  asyncHandler(async (_req, res) => {
    const status = ga4Status();
    if (!status.propertyId) {
      res.json({ runs: [] });
      return;
    }
    res.json({ runs: await listInsightsRuns(status.propertyId, 20) });
  }),
);

adminTrafficAnalyticsRouter.get(
  "/insights/:id",
  asyncHandler(async (req, res) => {
    const status = ga4Status();
    const id = Number(req.params.id);
    const run = status.propertyId && Number.isInteger(id) ? await getInsightsRun(status.propertyId, id) : null;
    if (!run) {
      res.status(404).json({ error: "Insights run not found" });
      return;
    }
    res.json({ insights: run });
  }),
);

adminTrafficAnalyticsRouter.post(
  "/insights",
  manage,
  asyncHandler(async (req, res) => {
    const status = ga4Status();
    if (!status.propertyId) {
      res.status(503).json({ error: "Google Analytics is not connected yet. Ask your developer to connect it." });
      return;
    }
    const days = clampDays((req.body as { days?: unknown } | undefined)?.days, 28);
    try {
      const insights = await generateInsights(status.propertyId, "admin", days);
      await recordAdminAction({ req, action: "traffic.ga4.insights", entityType: "ga_insights_run", entityId: insights.id });
      res.json({ ok: true, insights });
    } catch (err) {
      if (err instanceof NoGaDataError) {
        res.status(409).json({ error: err.message, hint: 'Click "Import now" first, then generate insights.' });
        return;
      }
      if (err instanceof InsightsError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  }),
);
