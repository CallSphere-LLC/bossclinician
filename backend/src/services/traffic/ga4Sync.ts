import { pool } from "../../db/pool";
import {
  dim,
  ga4Status,
  gaErrorMessage,
  isValidGaDate,
  isoDate,
  met,
  runRealtimeReport,
  runReportAll,
  type GaDateRange,
  type GaRow,
} from "./ga4";

/**
 * GA4 → Postgres sync (port of CallSphere lib/ga-sync.ts).
 *
 * Pulls daily reports from the Data API and upserts them into the ga_* tables
 * (migration 246). Every report carries `date` as a dimension, so re-running a
 * range is idempotent. Each run is recorded in `ga_sync_runs` with per-report
 * row counts; a report that fails marks the run `partial` instead of throwing
 * the whole sync away.
 *
 * Differences from the Prisma original:
 * - rows are written in multi-row `INSERT … ON CONFLICT DO UPDATE` batches, so
 *   rows that land on the same conflict key (e.g. two page titles for one path,
 *   or several blank sources folded into `(direct)`) are merged first —
 *   Postgres refuses to update one row twice in a single statement;
 * - reports page through `rowCount` with `offset`, so a 90-day backfill is not
 *   silently truncated at the first 10k rows.
 */

export type Row = Record<string, string | number>;

export type ColAgg = "key" | "sum" | "wavg" | "first";
export interface ColSpec {
  name: string;
  agg: ColAgg;
  /** For `wavg`: the column the average is weighted by (falls back to a plain mean when it sums to 0). */
  weight?: string;
}

/**
 * Collapse rows that share every `key` column. Sums add, weighted averages are
 * re-weighted, and `first` keeps the first non-empty value seen. Pure — tested.
 */
export function mergeByKey(rows: Row[], cols: ColSpec[]): Row[] {
  const keys = cols.filter((c) => c.agg === "key").map((c) => c.name);
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keys.map((n) => String(r[n] ?? "")).join("\u0001");
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  const out: Row[] = [];
  for (const g of groups.values()) {
    if (g.length === 1) {
      out.push(g[0]);
      continue;
    }
    const merged: Row = {};
    for (const c of cols) {
      if (c.agg === "key") merged[c.name] = g[0][c.name];
      else if (c.agg === "sum") merged[c.name] = g.reduce((s, r) => s + Number(r[c.name] ?? 0), 0);
      else if (c.agg === "first") merged[c.name] = g.find((r) => String(r[c.name] ?? "") !== "")?.[c.name] ?? "";
      else {
        const w = c.weight;
        const totalW = w ? g.reduce((s, r) => s + Number(r[w] ?? 0), 0) : 0;
        merged[c.name] =
          w && totalW > 0
            ? g.reduce((s, r) => s + Number(r[c.name] ?? 0) * Number(r[w] ?? 0), 0) / totalW
            : g.reduce((s, r) => s + Number(r[c.name] ?? 0), 0) / g.length;
      }
    }
    out.push(merged);
  }
  return out;
}

const BATCH = 400;

/** Multi-row upsert keyed on (property_id, …key columns). Returns rows written. */
async function upsert(table: string, propertyId: string, cols: ColSpec[], rows: Row[]): Promise<number> {
  if (rows.length === 0) return 0;
  const merged = mergeByKey(rows, cols);
  const names = ["property_id", ...cols.map((c) => c.name)];
  const keyNames = ["property_id", ...cols.filter((c) => c.agg === "key").map((c) => c.name)];
  const updates = cols
    .filter((c) => c.agg !== "key")
    .map((c) => `${c.name} = EXCLUDED.${c.name}`)
    .concat("synced_at = now()")
    .join(", ");
  let written = 0;
  for (let i = 0; i < merged.length; i += BATCH) {
    const chunk = merged.slice(i, i + BATCH);
    const params: unknown[] = [];
    const tuples = chunk.map((r) => {
      const ph = names.map((n) => {
        params.push(n === "property_id" ? propertyId : r[n]);
        return `$${params.length}`;
      });
      return `(${ph.join(", ")})`;
    });
    await pool.query(
      `INSERT INTO ${table} (${names.join(", ")}) VALUES ${tuples.join(", ")}
       ON CONFLICT (${keyNames.join(", ")}) DO UPDATE SET ${updates}`,
      params,
    );
    written += chunk.length;
  }
  return written;
}

/* ------------------------------------------------------ report specs */

interface ReportSpec {
  name: string;
  table: string;
  dimensions: string[];
  metrics: string[];
  cols: ColSpec[];
  /** GA row → table row, or null to skip. */
  map: (r: GaRow) => Row | null;
}

const k = (name: string): ColSpec => ({ name, agg: "key" });
const s = (name: string): ColSpec => ({ name, agg: "sum" });
const w = (name: string, weight = "sessions"): ColSpec => ({ name, agg: "wavg", weight });
const f = (name: string): ColSpec => ({ name, agg: "first" });
const int = (n: number) => Math.round(n);

/** Exported for tests: the per-report shapes, in sync order. */
export const REPORTS: ReportSpec[] = [
  {
    name: "pages",
    table: "ga_daily_pages",
    dimensions: ["date", "pagePath", "pageTitle"],
    metrics: [
      "screenPageViews",
      "activeUsers",
      "sessions",
      "averageSessionDuration",
      "bounceRate",
      "engagementRate",
      "userEngagementDuration",
      "eventCount",
    ],
    cols: [
      k("date"), k("page_path"), f("page_title"), s("screen_page_views"), s("active_users"), s("sessions"),
      w("average_session_duration"), w("bounce_rate"), w("engagement_rate"), s("user_engagement_duration"), s("event_count"),
    ],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      const page_path = dim(r, 1);
      if (!date || !page_path) return null;
      return {
        date, page_path, page_title: dim(r, 2).slice(0, 500),
        screen_page_views: int(met(r, 0)), active_users: int(met(r, 1)), sessions: int(met(r, 2)),
        average_session_duration: met(r, 3), bounce_rate: met(r, 4), engagement_rate: met(r, 5),
        user_engagement_duration: met(r, 6), event_count: int(met(r, 7)),
      };
    },
  },
  {
    name: "sources",
    table: "ga_daily_sources",
    dimensions: ["date", "sessionSource", "sessionMedium"],
    metrics: [
      "sessions", "activeUsers", "newUsers", "engagedSessions", "engagementRate", "bounceRate",
      "averageSessionDuration", "keyEvents", "totalRevenue",
    ],
    cols: [
      k("date"), k("source"), k("medium"), s("sessions"), s("active_users"), s("new_users"), s("engaged_sessions"),
      w("engagement_rate"), w("bounce_rate"), w("average_session_duration"), s("conversions"), s("total_revenue"),
    ],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return {
        date, source: dim(r, 1) || "(direct)", medium: dim(r, 2) || "(none)",
        sessions: int(met(r, 0)), active_users: int(met(r, 1)), new_users: int(met(r, 2)), engaged_sessions: int(met(r, 3)),
        engagement_rate: met(r, 4), bounce_rate: met(r, 5), average_session_duration: met(r, 6),
        conversions: met(r, 7), total_revenue: met(r, 8),
      };
    },
  },
  {
    name: "campaigns",
    table: "ga_daily_campaigns",
    dimensions: ["date", "sessionCampaignName", "sessionSource", "sessionMedium"],
    metrics: ["sessions", "activeUsers", "newUsers", "engagedSessions", "engagementRate", "keyEvents", "totalRevenue"],
    cols: [
      k("date"), k("campaign"), k("source"), k("medium"), s("sessions"), s("active_users"), s("new_users"),
      s("engaged_sessions"), w("engagement_rate"), s("conversions"), s("total_revenue"),
    ],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return {
        date, campaign: dim(r, 1) || "(not set)", source: dim(r, 2) || "(direct)", medium: dim(r, 3) || "(none)",
        sessions: int(met(r, 0)), active_users: int(met(r, 1)), new_users: int(met(r, 2)), engaged_sessions: int(met(r, 3)),
        engagement_rate: met(r, 4), conversions: met(r, 5), total_revenue: met(r, 6),
      };
    },
  },
  {
    name: "channels",
    table: "ga_daily_channels",
    dimensions: ["date", "sessionDefaultChannelGroup"],
    metrics: [
      "sessions", "activeUsers", "newUsers", "engagedSessions", "engagementRate", "averageSessionDuration",
      "keyEvents", "totalRevenue",
    ],
    cols: [
      k("date"), k("channel"), s("sessions"), s("active_users"), s("new_users"), s("engaged_sessions"),
      w("engagement_rate"), w("average_session_duration"), s("conversions"), s("total_revenue"),
    ],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return {
        date, channel: dim(r, 1) || "(other)",
        sessions: int(met(r, 0)), active_users: int(met(r, 1)), new_users: int(met(r, 2)), engaged_sessions: int(met(r, 3)),
        engagement_rate: met(r, 4), average_session_duration: met(r, 5), conversions: met(r, 6), total_revenue: met(r, 7),
      };
    },
  },
  {
    name: "landingPages",
    table: "ga_daily_landing_pages",
    dimensions: ["date", "landingPage"],
    metrics: [
      "sessions", "activeUsers", "engagedSessions", "bounceRate", "engagementRate", "averageSessionDuration", "keyEvents",
    ],
    cols: [
      k("date"), k("landing_page"), s("sessions"), s("active_users"), s("engaged_sessions"), w("bounce_rate"),
      w("engagement_rate"), w("average_session_duration"), s("conversions"),
    ],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      const landing_page = dim(r, 1);
      if (!date || !landing_page) return null;
      return {
        date, landing_page,
        sessions: int(met(r, 0)), active_users: int(met(r, 1)), engaged_sessions: int(met(r, 2)),
        bounce_rate: met(r, 3), engagement_rate: met(r, 4), average_session_duration: met(r, 5), conversions: met(r, 6),
      };
    },
  },
  {
    name: "countries",
    table: "ga_daily_countries",
    dimensions: ["date", "country", "countryId"],
    metrics: ["activeUsers", "newUsers", "sessions", "engagedSessions"],
    cols: [k("date"), k("country"), f("country_id"), s("active_users"), s("new_users"), s("sessions"), s("engaged_sessions")],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return {
        date, country: dim(r, 1) || "(unknown)", country_id: dim(r, 2),
        active_users: int(met(r, 0)), new_users: int(met(r, 1)), sessions: int(met(r, 2)), engaged_sessions: int(met(r, 3)),
      };
    },
  },
  {
    name: "cities",
    table: "ga_daily_cities",
    dimensions: ["date", "country", "region", "city"],
    metrics: ["activeUsers", "sessions"],
    cols: [k("date"), k("country"), k("region"), k("city"), s("active_users"), s("sessions")],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return {
        date, country: dim(r, 1) || "(unknown)", region: dim(r, 2), city: dim(r, 3) || "(unknown)",
        active_users: int(met(r, 0)), sessions: int(met(r, 1)),
      };
    },
  },
  {
    name: "devices",
    table: "ga_daily_devices",
    dimensions: ["date", "deviceCategory"],
    metrics: ["activeUsers", "newUsers", "sessions", "bounceRate", "engagementRate", "averageSessionDuration"],
    cols: [
      k("date"), k("device_category"), s("active_users"), s("new_users"), s("sessions"), w("bounce_rate"),
      w("engagement_rate"), w("average_session_duration"),
    ],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return {
        date, device_category: dim(r, 1) || "(unknown)",
        active_users: int(met(r, 0)), new_users: int(met(r, 1)), sessions: int(met(r, 2)),
        bounce_rate: met(r, 3), engagement_rate: met(r, 4), average_session_duration: met(r, 5),
      };
    },
  },
  {
    name: "browsers",
    table: "ga_daily_browsers",
    dimensions: ["date", "browser"],
    metrics: ["activeUsers", "sessions"],
    cols: [k("date"), k("browser"), s("active_users"), s("sessions")],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return { date, browser: dim(r, 1) || "(unknown)", active_users: int(met(r, 0)), sessions: int(met(r, 1)) };
    },
  },
  {
    name: "os",
    table: "ga_daily_os",
    dimensions: ["date", "operatingSystem"],
    metrics: ["activeUsers", "sessions"],
    cols: [k("date"), k("operating_system"), s("active_users"), s("sessions")],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      if (!date) return null;
      return { date, operating_system: dim(r, 1) || "(unknown)", active_users: int(met(r, 0)), sessions: int(met(r, 1)) };
    },
  },
  {
    name: "events",
    table: "ga_daily_events",
    dimensions: ["date", "eventName"],
    metrics: ["eventCount", "eventCountPerUser", "totalUsers"],
    cols: [k("date"), k("event_name"), s("event_count"), w("event_count_per_user", "total_users"), s("total_users")],
    map: (r) => {
      const date = isoDate(dim(r, 0));
      const event_name = dim(r, 1);
      if (!date || !event_name) return null;
      return { date, event_name, event_count: int(met(r, 0)), event_count_per_user: met(r, 1), total_users: int(met(r, 2)) };
    },
  },
];

const OVERVIEW_COLS: ColSpec[] = [
  k("date"), s("active_users"), s("new_users"), s("total_users"), s("sessions"), s("engaged_sessions"),
  s("screen_page_views"), s("event_count"), s("conversions"), s("total_revenue"), w("bounce_rate"),
  w("engagement_rate"), w("average_session_duration"), s("user_engagement_duration"),
  w("screen_page_views_per_session"), w("sessions_per_user", "active_users"), w("event_count_per_user", "active_users"),
];

/**
 * GA4 caps a request at 10 metrics, so the daily overview is two reports
 * merged by date. Pure — tested.
 */
export function mergeOverviewRows(a: GaRow[], b: GaRow[]): Row[] {
  const bByDate = new Map<string, GaRow>();
  for (const r of b) {
    const d = isoDate(dim(r, 0));
    if (d) bByDate.set(d, r);
  }
  const out: Row[] = [];
  for (const r of a) {
    const date = isoDate(dim(r, 0));
    if (!date) continue;
    const rb = bByDate.get(date);
    out.push({
      date,
      active_users: int(met(r, 0)),
      new_users: int(met(r, 1)),
      total_users: int(met(r, 2)),
      sessions: int(met(r, 3)),
      engaged_sessions: int(met(r, 4)),
      screen_page_views: int(met(r, 5)),
      event_count: int(met(r, 6)),
      conversions: met(r, 7),
      total_revenue: met(r, 8),
      bounce_rate: met(r, 9),
      engagement_rate: rb ? met(rb, 0) : 0,
      average_session_duration: rb ? met(rb, 1) : 0,
      user_engagement_duration: rb ? met(rb, 2) : 0,
      screen_page_views_per_session: rb ? met(rb, 3) : 0,
      sessions_per_user: rb ? met(rb, 4) : 0,
      event_count_per_user: rb ? met(rb, 5) : 0,
    });
  }
  return out;
}

/* --------------------------------------------------------- realtime */

export interface RealtimeSnapshot {
  activeUsers: number;
  byCountry: { country: string; activeUsers: number }[];
  byDevice: { device: string; activeUsers: number }[];
  byPage: { page: string; activeUsers: number }[];
  bySource: { source: string; activeUsers: number }[];
  capturedAt: string;
}

/**
 * "Active users in the last 30 minutes", total and by country / device / page.
 * (The Realtime API has no session-source dimension, so `bySource` stays empty.)
 * Persists a snapshot unless one was taken in the last `minGapMinutes`.
 */
export async function captureRealtime(
  propertyId: string,
  { persist = true, minGapMinutes = 5 } = {},
): Promise<RealtimeSnapshot> {
  const [total, byCountry, byDevice, byPage] = await Promise.all([
    runRealtimeReport({ metrics: [{ name: "activeUsers" }] }, propertyId),
    runRealtimeReport(
      { dimensions: [{ name: "country" }], metrics: [{ name: "activeUsers" }], limit: 50 },
      propertyId,
    ),
    runRealtimeReport({ dimensions: [{ name: "deviceCategory" }], metrics: [{ name: "activeUsers" }] }, propertyId),
    runRealtimeReport(
      {
        dimensions: [{ name: "unifiedScreenName" }],
        metrics: [{ name: "activeUsers" }],
        limit: 25,
        orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
      },
      propertyId,
    ),
  ]);
  const snap: RealtimeSnapshot = {
    activeUsers: int(met((total.rows ?? [])[0] ?? {}, 0)),
    byCountry: (byCountry.rows ?? []).map((r) => ({ country: dim(r, 0) || "(unknown)", activeUsers: int(met(r, 0)) })),
    byDevice: (byDevice.rows ?? []).map((r) => ({ device: dim(r, 0) || "(unknown)", activeUsers: int(met(r, 0)) })),
    byPage: (byPage.rows ?? []).map((r) => ({ page: dim(r, 0) || "(not set)", activeUsers: int(met(r, 0)) })),
    bySource: [],
    capturedAt: new Date().toISOString(),
  };
  if (persist) {
    await pool.query(
      `INSERT INTO ga_realtime_snapshots (property_id, active_users, by_country, by_device, by_source, by_page)
       SELECT $1::text, $2::int, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM ga_realtime_snapshots
           WHERE property_id = $1 AND captured_at > now() - make_interval(mins => $7::int))`,
      [
        propertyId,
        snap.activeUsers,
        JSON.stringify(snap.byCountry),
        JSON.stringify(snap.byDevice),
        JSON.stringify(snap.bySource),
        JSON.stringify(snap.byPage),
        minGapMinutes,
      ],
    );
    await pool.query(
      `DELETE FROM ga_realtime_snapshots WHERE property_id = $1 AND captured_at < now() - interval '7 days'`,
      [propertyId],
    );
  }
  return snap;
}

/* -------------------------------------------------------------- sync */

export interface SyncOptions {
  startDate?: string;
  endDate?: string;
  triggeredBy?: string;
}

export interface SyncResult {
  runId: number;
  status: "success" | "partial" | "failed";
  durationMs: number;
  rowsWritten: number;
  reportCounts: Record<string, number>;
  errors: string[];
}

export class SyncAlreadyRunningError extends Error {
  constructor(readonly runId: number) {
    super("A Google Analytics sync is already running. It usually finishes within a few minutes.");
    this.name = "SyncAlreadyRunningError";
  }
}

const STUCK_MINUTES = 20;

/**
 * Creates the run row (refusing if one is already running) and returns its id
 * plus the promise of the work. The admin route answers with the id straight
 * away and lets the browser poll; the job awaits the promise.
 */
export async function startGaSync(opts: SyncOptions = {}): Promise<{ runId: number; done: Promise<SyncResult> }> {
  const status = ga4Status();
  if (!status.connected || !status.propertyId) {
    throw new Error(`Google Analytics is not connected (missing ${status.missing.join(", ")}).`);
  }
  const propertyId = status.propertyId;
  const startDate = opts.startDate || "27daysAgo";
  const endDate = opts.endDate || "today";
  if (!isValidGaDate(startDate)) throw new Error(`Invalid startDate: ${startDate}`);
  if (!isValidGaDate(endDate)) throw new Error(`Invalid endDate: ${endDate}`);

  await pool.query(
    `UPDATE ga_sync_runs
        SET status = 'failed', error_message = 'Timed out (stuck)', completed_at = now()
      WHERE property_id = $1 AND status = 'running'
        AND started_at < now() - make_interval(mins => $2)`,
    [propertyId, STUCK_MINUTES],
  );
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO ga_sync_runs (property_id, start_date, end_date, status, triggered_by)
     SELECT $1::text, $2::text, $3::text, 'running', $4::text
      WHERE NOT EXISTS (SELECT 1 FROM ga_sync_runs WHERE property_id = $1 AND status = 'running')
     RETURNING id`,
    [propertyId, startDate, endDate, opts.triggeredBy ?? "manual"],
  );
  if (!inserted.rows[0]) {
    const running = await pool.query<{ id: string }>(
      `SELECT id FROM ga_sync_runs WHERE property_id = $1 AND status = 'running' ORDER BY started_at DESC LIMIT 1`,
      [propertyId],
    );
    throw new SyncAlreadyRunningError(Number(running.rows[0]?.id ?? 0));
  }
  const runId = Number(inserted.rows[0].id);
  return { runId, done: doSync(runId, propertyId, { startDate, endDate }) };
}

export async function runGaSync(opts: SyncOptions = {}): Promise<SyncResult> {
  const { done } = await startGaSync(opts);
  return done;
}

async function doSync(runId: number, propertyId: string, range: GaDateRange): Promise<SyncResult> {
  const t0 = Date.now();
  const dateRanges = [range];
  const reportCounts: Record<string, number> = {};
  const errors: string[] = [];

  async function report(name: string, fn: () => Promise<number>): Promise<void> {
    try {
      reportCounts[name] = await fn();
    } catch (e) {
      errors.push(`${name}: ${gaErrorMessage(e).error}`);
      reportCounts[name] = 0;
    }
  }

  {
    await report("overview", async () => {
      const [a, b] = await Promise.all([
        runReportAll(
          {
            dateRanges,
            dimensions: [{ name: "date" }],
            metrics: [
              "activeUsers", "newUsers", "totalUsers", "sessions", "engagedSessions",
              "screenPageViews", "eventCount", "keyEvents", "totalRevenue", "bounceRate",
            ].map((name) => ({ name })),
          },
          { propertyId },
        ),
        runReportAll(
          {
            dateRanges,
            dimensions: [{ name: "date" }],
            metrics: [
              "engagementRate", "averageSessionDuration", "userEngagementDuration",
              "screenPageViewsPerSession", "sessionsPerUser", "eventCountPerUser",
            ].map((name) => ({ name })),
          },
          { propertyId },
        ),
      ]);
      return upsert("ga_daily_overview", propertyId, OVERVIEW_COLS, mergeOverviewRows(a, b));
    });

    for (const spec of REPORTS) {
      await report(spec.name, async () => {
        const rows = await runReportAll(
          {
            dateRanges,
            dimensions: spec.dimensions.map((name) => ({ name })),
            metrics: spec.metrics.map((name) => ({ name })),
          },
          { propertyId },
        );
        const mapped = rows.map(spec.map).filter((r): r is Row => r !== null);
        return upsert(spec.table, propertyId, spec.cols, mapped);
      });
    }

    await report("realtime", async () => {
      try {
        await captureRealtime(propertyId);
        return 1;
      } catch (e) {
        console.warn("[ga4-sync] realtime snapshot skipped:", gaErrorMessage(e).error);
        return 0;
      }
    });
  }

  const durationMs = Date.now() - t0;
  const rowsWritten = Object.values(reportCounts).reduce((a, b) => a + b, 0);
  const status: SyncResult["status"] =
    errors.length === 0 ? "success" : errors.length >= Object.keys(reportCounts).length - 1 ? "failed" : "partial";
  await pool
    .query(
      `UPDATE ga_sync_runs
          SET status = $2, completed_at = now(), duration_ms = $3, rows_written = $4,
              report_counts = $5::jsonb, error_message = $6
        WHERE id = $1`,
      [runId, status, durationMs, rowsWritten, JSON.stringify(reportCounts), errors.length ? errors.join("\n") : null],
    )
    .catch((e) => console.error("[ga4-sync] failed to finalise run:", e instanceof Error ? e.message : e));
  return { runId, status, durationMs, rowsWritten, reportCounts, errors };
}

/** Whether this property has any synced daily rows yet (decides the 90-day backfill). */
export async function hasSyncedData(propertyId: string): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM ga_daily_overview WHERE property_id = $1 LIMIT 1`, [propertyId]);
  return (r.rowCount ?? 0) > 0;
}
