import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, notFound } from "../../utils/httpError";
import { recordAdminAction } from "../../services/adminAudit";
import { siteTimeZone } from "../../services/siteTime";
import { SettingValidationError } from "../../services/settings";
import { enqueue } from "../../jobs/queue";
import { trafficEnv } from "../../services/traffic/googleAuth";
import {
  EDITABLE_TRAFFIC_FIELDS,
  readTrafficSettings,
  trafficConnections,
  trafficEnvPresence,
  writeTrafficSettings,
  type TrafficSettings,
} from "../../services/traffic/settings";
import { adminTrafficVisitorsRouter } from "./trafficVisitors";
import { adminTrafficGoogleAdsRouter } from "./trafficGoogleAds";
import { adminTrafficAnalyticsRouter } from "./trafficAnalytics";
import { adminTrafficSeoRouter } from "./trafficSeo";
import { adminTrafficAttributionRouter } from "./trafficAttribution";
import { adminTrafficFunnelsRouter } from "./trafficFunnels";
import { getSummary } from "../../services/traffic/attribution";
import { REPORTABLE_CONVERSION } from "../../services/reports/orderExclusion";
import { friendlyGoogleError, jobService, trafficHealth } from "../../services/traffic/syncHealth";
import { gaCoverage, type GaCoverage } from "../../services/traffic/gaCoverage";
import { aiCitationsConfigured } from "../../services/traffic/citations";

/**
 * Website Traffic hub — mounted at /api/admin/traffic behind
 * `requireAuth, moduleGate("reports")` (GET = reports.view, anything else =
 * reports.manage, i.e. owner/admin).
 *
 * Sub-sections own their own routers and sub-paths:
 *   /visitors     → trafficVisitors.ts     (first-party visitor intelligence)
 *   /google-ads   → trafficGoogleAds.ts
 *   /analytics    → trafficAnalytics.ts    (GA4)
 *   /seo          → trafficSeo.ts          (Search Console, coverage, citations)
 *   /attribution  → trafficAttribution.ts  (lead conversion & attribution)
 *
 * This file adds the cross-source pieces:
 *   GET  /overview?days=28   KPIs from every source, previous-period deltas
 *   GET  /status             which Google services are connected, missing env names
 *   GET  /settings           env presence (booleans only), DB switches, job status
 *   PUT  /settings           update DB switches (audited)
 *   POST /jobs/:name/run     run one traffic job schedule now ("Sync now")
 */
export const adminTrafficRouter = Router();

adminTrafficRouter.use("/visitors", adminTrafficVisitorsRouter);
adminTrafficRouter.use("/google-ads", adminTrafficGoogleAdsRouter);
adminTrafficRouter.use("/analytics", adminTrafficAnalyticsRouter);
adminTrafficRouter.use("/seo", adminTrafficSeoRouter);
adminTrafficRouter.use("/attribution", adminTrafficAttributionRouter);
adminTrafficRouter.use("/funnels", adminTrafficFunnelsRouter);

/* ------------------------------------------------------------------ helpers */

/** Job kinds that belong to the Website Traffic section. */
const TRAFFIC_KIND_PATTERNS = ["traffic.%", "googleAds.%", "ga4.%", "seo.%", "gsc.%"];

export function isTrafficJobKind(kind: string): boolean {
  return /^(traffic|googleAds|ga4|seo|gsc)\./.test(kind);
}

function parseDays(raw: unknown, fallback = 28): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(730, Math.max(1, Math.round(n)));
}

/**
 * Runs a query that reads a table another migration creates. Returns null when
 * the table does not exist yet (42P01) so the overview still answers on a
 * database where that migration has not run.
 */
async function safeQuery<T extends Record<string, unknown>>(sql: string, params: unknown[]): Promise<T[] | null> {
  try {
    const res = await pool.query<T>(sql, params);
    return res.rows;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "42P01" || code === "42703") return null;
    throw err;
  }
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Ratio change, null when there is nothing to compare against. */
function delta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / previous;
}

interface Kpi {
  current: number;
  previous: number;
  delta: number | null;
}

function kpi(current: unknown, previous: unknown): Kpi {
  const c = num(current);
  const p = num(previous);
  return { current: c, previous: p, delta: delta(c, p) };
}

/**
 * SQL fragment that keeps a session row (alias `s`) in the figures given the
 * switches: bots out when botFiltering, internal contacts out when asked.
 */
function sessionFilter(settings: TrafficSettings): string {
  const parts: string[] = [];
  if (settings.botFiltering) parts.push("s.is_bot = false");
  if (settings.excludeInternalContacts) {
    parts.push(
      `NOT EXISTS (SELECT 1 FROM traffic_visitors v JOIN contacts c ON c.id = v.contact_id
                    WHERE v.id = s.visitor_id AND COALESCE(c.is_internal, false) = true)`,
    );
  }
  return parts.length ? parts.join(" AND ") : "true";
}

/* ----------------------------------------------------------------- overview */

adminTrafficRouter.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const days = parseDays(req.query.days);
    const tz = await siteTimeZone();
    const settings = await readTrafficSettings();
    const keep = sessionFilter(settings);
    const connections = trafficConnections();
    const env = trafficEnv();

    // Leads, customers, revenue and the visit -> lead rate come from the lead
    // attribution funnel (services/traffic/attribution.ts) so this page and
    // Lead Conversion always show the same figures for the same range.
    const [summary, health] = await Promise.all([getSummary(days), trafficHealth(connections)]);
    const funnel = summary.funnel;
    const prevFunnel = summary.previous;

    // Windows: the same calendar-day range the funnel uses (today included, site
    // timezone): current = [start, now), previous = [previousStart, start).
    const windowParams = [new Date(summary.range.start), new Date(summary.range.previousStart)];
    const cur = `$1::timestamptz`;
    const prev = `$2::timestamptz`;
    // Queries that only read the current window bind just its start.
    const currentOnly = [windowParams[0]];

    const [sessionsRow] =
      (await safeQuery<{ cur_sessions: string; prev_sessions: string; cur_visitors: string; prev_visitors: string; cur_pageviews: string; prev_pageviews: string; cur_duration: string; prev_duration: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE s.started_at >= ${cur})                                  AS cur_sessions,
           COUNT(*) FILTER (WHERE s.started_at <  ${cur} AND s.started_at >= ${prev})      AS prev_sessions,
           COUNT(DISTINCT s.visitor_id) FILTER (WHERE s.started_at >= ${cur})              AS cur_visitors,
           COUNT(DISTINCT s.visitor_id) FILTER (WHERE s.started_at < ${cur} AND s.started_at >= ${prev}) AS prev_visitors,
           COALESCE(SUM(s.pageviews) FILTER (WHERE s.started_at >= ${cur}), 0)            AS cur_pageviews,
           COALESCE(SUM(s.pageviews) FILTER (WHERE s.started_at < ${cur} AND s.started_at >= ${prev}), 0) AS prev_pageviews,
           COALESCE(AVG(s.duration_seconds) FILTER (WHERE s.started_at >= ${cur}), 0)     AS cur_duration,
           COALESCE(AVG(s.duration_seconds) FILTER (WHERE s.started_at < ${cur} AND s.started_at >= ${prev}), 0) AS prev_duration
         FROM traffic_sessions s
         WHERE s.started_at >= ${prev} AND ${keep}`,
        windowParams,
      )) ?? [];

    // Tracked conversions (traffic_conversions), and how much of the revenue
    // above could be tied to a tracked visit.
    const [convRow] =
      (await safeQuery<{ cur: string; prev: string; cur_value: string; cur_ads_value: string; cur_identified: string }>(
        `SELECT COUNT(*) FILTER (WHERE occurred_at >= ${cur}) AS cur,
                COUNT(*) FILTER (WHERE occurred_at < ${cur} AND occurred_at >= ${prev}) AS prev,
                COALESCE(SUM(value_cents) FILTER (WHERE occurred_at >= ${cur} AND kind = 'purchase'), 0) AS cur_value,
                COALESCE(SUM(value_cents) FILTER (WHERE occurred_at >= ${cur} AND kind = 'purchase' AND gclid IS NOT NULL), 0) AS cur_ads_value,
                COUNT(*) FILTER (WHERE occurred_at >= ${cur} AND visitor_id IS NOT NULL) AS cur_identified
           FROM traffic_conversions c WHERE c.occurred_at >= ${prev} AND ${REPORTABLE_CONVERSION("c")}`,
        windowParams,
      )) ?? [];

    const channels =
      (await safeQuery<{ channel: string | null; sessions: string; visitors: string; conversions: string }>(
        `SELECT COALESCE(s.channel, 'other') AS channel,
                COUNT(*) AS sessions,
                COUNT(DISTINCT s.visitor_id) AS visitors,
                COUNT(*) FILTER (WHERE s.converted) AS conversions
           FROM traffic_sessions s
          WHERE s.started_at >= ${cur} AND ${keep}
          GROUP BY 1 ORDER BY 2 DESC`,
        currentOnly,
      )) ?? [];

    const landingPages =
      (await safeQuery<{ path: string | null; sessions: string; conversions: string }>(
        `SELECT COALESCE(s.landing_path, '/') AS path,
                COUNT(*) AS sessions,
                COUNT(*) FILTER (WHERE s.converted) AS conversions
           FROM traffic_sessions s
          WHERE s.started_at >= ${cur} AND ${keep}
          GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
        currentOnly,
      )) ?? [];

    const topPages =
      (await safeQuery<{ path: string | null; views: string; visitors: string }>(
        `SELECT p.path, COUNT(*) AS views, COUNT(DISTINCT p.visitor_id) AS visitors
           FROM traffic_pageviews p
           JOIN traffic_sessions s ON s.id = p.session_id
          WHERE p.occurred_at >= ${cur} AND ${keep}
          GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
        currentOnly,
      )) ?? [];

    const topSources =
      (await safeQuery<{ source: string | null; sessions: string }>(
        `SELECT COALESCE(NULLIF(s.utm_source, ''), NULLIF(s.referrer_host, ''), '(direct)') AS source,
                COUNT(*) AS sessions
           FROM traffic_sessions s
          WHERE s.started_at >= ${cur} AND ${keep}
          GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
        currentOnly,
      )) ?? [];

    const daily =
      (await safeQuery<{ date: string; sessions: string; visitors: string }>(
        `SELECT to_char((s.started_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS date,
                COUNT(*) AS sessions, COUNT(DISTINCT s.visitor_id) AS visitors
           FROM traffic_sessions s
          WHERE s.started_at >= ${cur} AND ${keep}
          GROUP BY 1 ORDER BY 1`,
        [windowParams[0], tz],
      )) ?? [];

    // Recently identified visitors: name/email only for contacts already in the CRM.
    const recentIdentified =
      (await safeQuery<{ visitor_id: string; contact_id: number; name: string | null; email: string | null; identified_at: string | null; last_seen_at: string; sessions_count: number }>(
        `SELECT v.id AS visitor_id, v.contact_id, c.name, c.email::text AS email,
                v.identified_at, v.last_seen_at, v.sessions_count
           FROM traffic_visitors v
           JOIN contacts c ON c.id = v.contact_id
          WHERE v.contact_id IS NOT NULL
            ${settings.excludeInternalContacts ? "AND COALESCE(c.is_internal, false) = false" : ""}
          ORDER BY COALESCE(v.identified_at, v.last_seen_at) DESC
          LIMIT 8`,
        [],
      )) ?? [];

    const recentConversions =
      (await safeQuery<{ id: string; kind: string; value_cents: number | null; currency: string | null; occurred_at: string; contact_id: number | null; name: string | null; email: string | null; visitor_id: string | null; channel: string | null }>(
        `SELECT tc.id, tc.kind, tc.value_cents, tc.currency, tc.occurred_at, tc.contact_id,
                c.name, c.email::text AS email, tc.visitor_id,
                COALESCE(tc.last_touch->>'channel', s.channel) AS channel
           FROM traffic_conversions tc
           LEFT JOIN contacts c ON c.id = tc.contact_id
           LEFT JOIN traffic_sessions s ON s.id = tc.session_id
          ORDER BY tc.occurred_at DESC
          LIMIT 8`,
        [],
      )) ?? [];

    // Google sources: read from the synced daily tables only (no live API call
    // on page load). Null when not connected or nothing synced yet.
    const dateCur = `((now() AT TIME ZONE $2)::date - ($1::int - 1))`;
    const datePrev = `((now() AT TIME ZONE $2)::date - (2 * $1::int - 1))`;

    let ga4: Record<string, Kpi> | null = null;
    let ga4Coverage: (GaCoverage & { today: string }) | null = null;
    if (connections.ga4.connected && env.ga4PropertyId) {
      const rows = await safeQuery<{ cur_users: string; prev_users: string; cur_sessions: string; prev_sessions: string; cur_views: string; prev_views: string; cur_conv: string; prev_conv: string; n: string; first_date: string | null; last_date: string | null; cur_start: string; today: string; prev_start: string; prev_end: string }>(
        `SELECT COALESCE(SUM(total_users) FILTER (WHERE date >= ${dateCur}), 0) AS cur_users,
                COALESCE(SUM(total_users) FILTER (WHERE date < ${dateCur}), 0) AS prev_users,
                COALESCE(SUM(sessions) FILTER (WHERE date >= ${dateCur}), 0) AS cur_sessions,
                COALESCE(SUM(sessions) FILTER (WHERE date < ${dateCur}), 0) AS prev_sessions,
                COALESCE(SUM(screen_page_views) FILTER (WHERE date >= ${dateCur}), 0) AS cur_views,
                COALESCE(SUM(screen_page_views) FILTER (WHERE date < ${dateCur}), 0) AS prev_views,
                COALESCE(SUM(conversions) FILTER (WHERE date >= ${dateCur}), 0) AS cur_conv,
                COALESCE(SUM(conversions) FILTER (WHERE date < ${dateCur}), 0) AS prev_conv,
                COUNT(*) AS n,
                -- Synced span: GA stops at the last day the site sent anything,
                -- which can be well before today.
                (SELECT to_char(MIN(g.date), 'YYYY-MM-DD') FROM ga_daily_overview g WHERE g.property_id = $3) AS first_date,
                (SELECT to_char(MAX(g.date), 'YYYY-MM-DD') FROM ga_daily_overview g WHERE g.property_id = $3) AS last_date,
                to_char(${dateCur}, 'YYYY-MM-DD') AS cur_start,
                to_char((now() AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS today,
                to_char(${datePrev}, 'YYYY-MM-DD') AS prev_start,
                to_char(${dateCur} - 1, 'YYYY-MM-DD') AS prev_end
           FROM ga_daily_overview
          WHERE property_id = $3 AND date >= ${datePrev}`,
        [days, tz, env.ga4PropertyId],
      );
      const r = rows?.[0];
      // Coverage is reported even when the range has no GA rows at all (e.g. a
      // 7-day range entirely after the last day GA has data for).
      if (r && r.last_date) {
        ga4Coverage = {
          ...gaCoverage({
            firstDate: r.first_date,
            lastDate: r.last_date,
            current: { startDate: r.cur_start, endDate: r.today },
            previous: { startDate: r.prev_start, endDate: r.prev_end },
          }),
          today: r.today,
        };
      }
      if (r && num(r.n) > 0) {
        const comparable = ga4Coverage?.comparable ?? false;
        // Periods covered for different numbers of days (e.g. 4 vs 28) give a
        // fake change: no delta then (the UI shows "—").
        const k = (c: unknown, p: unknown): Kpi => {
          const v = kpi(c, p);
          return comparable ? v : { ...v, delta: null };
        };
        ga4 = {
          users: k(r.cur_users, r.prev_users),
          sessions: k(r.cur_sessions, r.prev_sessions),
          pageviews: k(r.cur_views, r.prev_views),
          conversions: k(r.cur_conv, r.prev_conv),
        };
      }
    }

    let gsc: Record<string, Kpi> | null = null;
    if (connections.gsc.connected && env.gscSiteUrl) {
      const rows = await safeQuery<{ cur_clicks: string; prev_clicks: string; cur_impr: string; prev_impr: string; cur_pos: string | null; prev_pos: string | null; n: string }>(
        `SELECT COALESCE(SUM(clicks) FILTER (WHERE date >= ${dateCur}), 0) AS cur_clicks,
                COALESCE(SUM(clicks) FILTER (WHERE date < ${dateCur}), 0) AS prev_clicks,
                COALESCE(SUM(impressions) FILTER (WHERE date >= ${dateCur}), 0) AS cur_impr,
                COALESCE(SUM(impressions) FILTER (WHERE date < ${dateCur}), 0) AS prev_impr,
                SUM(position * impressions) FILTER (WHERE date >= ${dateCur}) / NULLIF(SUM(impressions) FILTER (WHERE date >= ${dateCur}), 0) AS cur_pos,
                SUM(position * impressions) FILTER (WHERE date < ${dateCur}) / NULLIF(SUM(impressions) FILTER (WHERE date < ${dateCur}), 0) AS prev_pos,
                COUNT(*) AS n
           FROM gsc_daily_stats
          WHERE site_url = $3 AND date >= ${datePrev}`,
        [days, tz, env.gscSiteUrl],
      );
      const r = rows?.[0];
      if (r && num(r.n) > 0) {
        const clicks = kpi(r.cur_clicks, r.prev_clicks);
        const impressions = kpi(r.cur_impr, r.prev_impr);
        gsc = {
          clicks,
          impressions,
          ctr: kpi(
            impressions.current ? clicks.current / impressions.current : 0,
            impressions.previous ? clicks.previous / impressions.previous : 0,
          ),
          position: kpi(r.cur_pos, r.prev_pos),
        };
      }
    }

    let ads: (Record<string, Kpi> & { currency?: string }) | null = null;
    let adsCurrency: string | null = null;
    if (connections.ads.connected && env.adsCustomerId) {
      const rows = await safeQuery<{ cur_cost: string; prev_cost: string; cur_clicks: string; prev_clicks: string; cur_conv: string; prev_conv: string; cur_impr: string; prev_impr: string; currency: string | null; n: string }>(
        `SELECT COALESCE(SUM(cost_micros) FILTER (WHERE date >= ${dateCur}), 0) AS cur_cost,
                COALESCE(SUM(cost_micros) FILTER (WHERE date < ${dateCur}), 0) AS prev_cost,
                COALESCE(SUM(clicks) FILTER (WHERE date >= ${dateCur}), 0) AS cur_clicks,
                COALESCE(SUM(clicks) FILTER (WHERE date < ${dateCur}), 0) AS prev_clicks,
                COALESCE(SUM(impressions) FILTER (WHERE date >= ${dateCur}), 0) AS cur_impr,
                COALESCE(SUM(impressions) FILTER (WHERE date < ${dateCur}), 0) AS prev_impr,
                COALESCE(SUM(conversions) FILTER (WHERE date >= ${dateCur}), 0) AS cur_conv,
                COALESCE(SUM(conversions) FILTER (WHERE date < ${dateCur}), 0) AS prev_conv,
                MAX(currency_code) AS currency,
                COUNT(*) AS n
           FROM google_ads_daily_campaign_stats
          WHERE customer_id = $3 AND date >= ${datePrev}`,
        [days, tz, env.adsCustomerId],
      );
      const r = rows?.[0];
      if (r && num(r.n) > 0) {
        adsCurrency = r.currency ?? null;
        ads = {
          // Cost in cents (micros / 10,000) so the UI formats it like every other amount.
          costCents: kpi(Math.round(num(r.cur_cost) / 10_000), Math.round(num(r.prev_cost) / 10_000)),
          clicks: kpi(r.cur_clicks, r.prev_clicks),
          impressions: kpi(r.cur_impr, r.prev_impr),
          conversions: kpi(r.cur_conv, r.prev_conv),
        };
      }
    }

    // ROAS numerator: tracked purchase value on visits that came from a Google
    // ad click (gclid), not all revenue — the same basis the Google Ads page uses.
    const adsRevenueCur = num(convRow?.cur_ads_value);
    const adsCostCur = ads?.costCents.current ?? null;

    res.json({
      days,
      timezone: tz,
      generatedAt: new Date().toISOString(),
      definitions: {
        revenue:
          "Paid orders by order date, net of refunds, including orders with no tracked visit (offline or before tracking). Same as Lead Conversion.",
        leads:
          "People who enquired, filled in a form, took a quiz, signed up or booked a call, counted once each, including people with no tracked visit. Same as Lead Conversion.",
        customers: "People who paid for an order in the range. Same as Lead Conversion.",
        conversionRate: "Leads with a tracked visit divided by tracked visitors. Never above 100%.",
        roas: "Tracked purchase value from visits with a Google ad click id, divided by Google Ads spend.",
        sessions: settings.botFiltering ? "First-party sessions, bots excluded." : "First-party sessions, bots included.",
      },
      firstParty: {
        visitors: kpi(sessionsRow?.cur_visitors, sessionsRow?.prev_visitors),
        sessions: kpi(sessionsRow?.cur_sessions, sessionsRow?.prev_sessions),
        pageviews: kpi(sessionsRow?.cur_pageviews, sessionsRow?.prev_pageviews),
        avgSessionSeconds: kpi(sessionsRow?.cur_duration, sessionsRow?.prev_duration),
        leads: kpi(funnel.leads, prevFunnel.leads),
        leadsTracked: funnel.tracking.leadsTracked,
        customers: kpi(funnel.customers, prevFunnel.customers),
        customersTracked: funnel.tracking.customersTracked,
        orders: kpi(funnel.orders, prevFunnel.orders),
        revenueCents: kpi(funnel.revenueCents, prevFunnel.revenueCents),
        revenueTrackedCents: funnel.tracking.revenueTrackedCents,
        offlineRevenueCents: funnel.offlineRevenueCents,
        conversions: kpi(convRow?.cur, convRow?.prev),
        trackedPurchaseValueCents: num(convRow?.cur_value),
        conversionsWithVisit: num(convRow?.cur_identified),
        // Tracked leads / tracked visitors (the funnel's visitor -> lead rate);
        // null when there are no tracked visitors.
        conversionRate: {
          current: funnel.rates.visitorToLead,
          previous: prevFunnel.rates.visitorToLead,
          delta:
            funnel.rates.visitorToLead === null || prevFunnel.rates.visitorToLead === null
              ? null
              : delta(funnel.rates.visitorToLead, prevFunnel.rates.visitorToLead),
        },
        trackedVisitors: funnel.visitors,
        trackingEnabled: settings.trackingEnabled,
      },
      ga4,
      ga4Coverage,
      gsc,
      ads: ads
        ? {
            ...ads,
            currency: adsCurrency,
            // Return on ad spend: first-party purchase value from ad-click visits / spend.
            adsRevenueCents: adsRevenueCur,
            roas: adsCostCur && adsCostCur > 0 ? adsRevenueCur / adsCostCur : null,
          }
        : null,
      channels: channels.map((c) => ({
        channel: c.channel ?? "other",
        sessions: num(c.sessions),
        visitors: num(c.visitors),
        conversions: num(c.conversions),
      })),
      landingPages: landingPages.map((p) => ({ path: p.path ?? "/", sessions: num(p.sessions), conversions: num(p.conversions) })),
      topPages: topPages.map((p) => ({ path: p.path ?? "/", views: num(p.views), visitors: num(p.visitors) })),
      topSources: topSources.map((s) => ({ source: s.source ?? "(direct)", sessions: num(s.sessions) })),
      daily: daily.map((d) => ({ date: d.date, sessions: num(d.sessions), visitors: num(d.visitors) })),
      recentIdentified: recentIdentified.map((v) => ({
        visitorId: String(v.visitor_id),
        contactId: v.contact_id,
        name: v.name,
        email: v.email,
        identifiedAt: v.identified_at,
        lastSeenAt: v.last_seen_at,
        sessions: num(v.sessions_count),
      })),
      recentConversions: recentConversions.map((c) => ({
        id: String(c.id),
        kind: c.kind,
        valueCents: c.value_cents,
        currency: c.currency,
        occurredAt: c.occurred_at,
        contactId: c.contact_id,
        name: c.name,
        email: c.email,
        visitorId: c.visitor_id === null ? null : String(c.visitor_id),
        channel: c.channel,
      })),
      connections: {
        ga4: connections.ga4.connected,
        gsc: connections.gsc.connected,
        ads: connections.ads.connected,
      },
      // Truthful status from the latest import (see services/traffic/syncHealth.ts).
      health,
    });
  }),
);

/* ------------------------------------------------------------------- status */

adminTrafficRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const settings = await readTrafficSettings();
    const connections = trafficConnections();
    res.json({ connections, health: await trafficHealth(connections), trackingEnabled: settings.trackingEnabled });
  }),
);

/* ----------------------------------------------------------------- settings */

interface JobStatusRow {
  name: string;
  kind: string;
  enabled: boolean;
  every_minutes: number | null;
  daily_at_minute: number | null;
  timezone: string;
  last_run_at: string | null;
  next_run_at: string | null;
  last_status: string | null;
  last_finished_at: string | null;
  last_error: string | null;
}

async function trafficJobs(): Promise<JobStatusRow[]> {
  const rows = await safeQuery<JobStatusRow & Record<string, unknown>>(
    `SELECT js.name, js.kind, js.enabled, js.every_minutes, js.daily_at_minute, js.timezone,
            js.last_run_at, js.next_run_at,
            j.status AS last_status, j.finished_at AS last_finished_at,
            NULLIF(j.last_error, '') AS last_error
       FROM job_schedules js
       LEFT JOIN LATERAL (
         SELECT status, finished_at, last_error
           FROM jobs WHERE kind = js.kind
          ORDER BY created_at DESC LIMIT 1
       ) j ON true
      WHERE js.kind LIKE ANY($1::text[])
      ORDER BY js.kind, js.name`,
    [TRAFFIC_KIND_PATTERNS],
  );
  return rows ?? [];
}

async function settingsPayload() {
  const connections = trafficConnections();
  const [settings, jobs, health] = await Promise.all([readTrafficSettings(), trafficJobs(), trafficHealth(connections)]);
  return {
    settings,
    env: trafficEnvPresence(),
    connections,
    health,
    serviceAccountEmail: connections.serviceAccountEmail,
    jobs: jobs.map((j) => {
      const service = jobService(j.kind);
      return {
        name: j.name,
        kind: j.kind,
        // The Google service the job needs and whether it is set up: a job that
        // "succeeded" only because it skipped is waiting, not done.
        service,
        // AI citation checks need the AI key, not a Google service.
        serviceConnected:
          j.kind === "seo.aiCitations"
            ? aiCitationsConfigured().configured
            : service === null
              ? true
              : connections[service].connected,
        enabled: j.enabled,
        everyMinutes: j.every_minutes,
        dailyAtMinute: j.daily_at_minute,
        timezone: j.timezone,
        lastRunAt: j.last_run_at,
        nextRunAt: j.next_run_at,
        lastStatus: j.last_status,
        lastFinishedAt: j.last_finished_at,
        // Full text for the developer's "Technical details"; the owner sees
        // the short friendly line.
        lastError: j.last_error ? String(j.last_error).slice(0, 2000) : null,
        lastErrorFriendly: friendlyGoogleError(j.last_error),
      };
    }),
  };
}

adminTrafficRouter.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    res.json(await settingsPayload());
  }),
);

const settingsPatch = z
  .object({
    trackingEnabled: z.boolean(),
    botFiltering: z.boolean(),
    excludeInternalContacts: z.boolean(),
    adsAutoUploadConversions: z.boolean(),
    aiAgentAutoRun: z.boolean(),
    retentionMonths: z.number().int().min(1).max(25),
    excludedIps: z.string().max(5000),
    excludedPaths: z.string().max(5000),
  })
  .partial()
  .strict();

/**
 * Belt and braces for the switches that gate scheduled work: the job handlers
 * should check `readTrafficSettings()` themselves, but the schedule rows are
 * also paused/resumed so a switch that is off really stops the work, and the
 * retention job's payload carries the chosen months.
 */
async function mirrorSwitchesToSchedules(s: TrafficSettings): Promise<void> {
  await safeQuery(
    `UPDATE job_schedules SET enabled = $1 WHERE kind = 'googleAds.uploadConversions'`,
    [s.adsAutoUploadConversions],
  );
  await safeQuery(
    `UPDATE job_schedules SET enabled = $1 WHERE kind IN ('googleAds.agent', 'googleAds.agentRun', 'googleAds.recommend')`,
    [s.aiAgentAutoRun],
  );
  await safeQuery(
    `UPDATE job_schedules SET payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object('retentionMonths', $1::int)
      WHERE kind = 'traffic.retention'`,
    [s.retentionMonths],
  );
}

adminTrafficRouter.put(
  "/settings",
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if ("ipTruncation" in body) {
      throw badRequest("IP addresses are always shortened before they are stored. That can't be turned off.");
    }
    const parsed = settingsPatch.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Some traffic settings don't look right — check them and try again.", parsed.error.flatten());
    }
    const patch: Record<string, unknown> = {};
    for (const key of EDITABLE_TRAFFIC_FIELDS) {
      if (parsed.data[key] !== undefined) patch[key] = parsed.data[key];
    }
    if (Object.keys(patch).length === 0) throw badRequest("Nothing to save.");

    const before = await readTrafficSettings();
    try {
      await writeTrafficSettings(patch);
    } catch (err) {
      if (err instanceof SettingValidationError) {
        throw badRequest("Some traffic settings don't look right — check them and try again.", err.details);
      }
      throw err;
    }
    const after = await readTrafficSettings();
    await mirrorSwitchesToSchedules(after);
    await recordAdminAction({
      req,
      action: "settings.update",
      entityType: "setting",
      entityId: "traffic",
      before,
      after,
    });
    res.json(await settingsPayload());
  }),
);

/* --------------------------------------------------------------- run a job */

adminTrafficRouter.post(
  "/jobs/:name/run",
  asyncHandler(async (req, res) => {
    const name = String(req.params.name ?? "");
    const row = await pool.query<{ name: string; kind: string; payload: Record<string, unknown> | null }>(
      `SELECT name, kind, payload FROM job_schedules WHERE name = $1`,
      [name],
    );
    const schedule = row.rows[0];
    if (!schedule || !isTrafficJobKind(schedule.kind)) throw notFound("No traffic job by that name.");
    const jobId = await enqueue({
      kind: schedule.kind,
      payload: schedule.payload ?? {},
      dedupeKey: `traffic-manual:${schedule.name}`,
      maxAttempts: 1,
    });
    await recordAdminAction({
      req,
      action: "traffic.job.run",
      entityType: "job_schedule",
      entityId: schedule.name,
      after: { kind: schedule.kind, jobId },
    });
    res.status(202).json({ queued: jobId !== null, alreadyRunning: jobId === null, jobId, kind: schedule.kind });
  }),
);
