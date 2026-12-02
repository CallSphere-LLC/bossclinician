import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Database,
  FileText,
  Lightbulb,
  Megaphone,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, PageHeader, Select, Skeleton } from "@/pages/admin/ui/primitives";
import { CHART_COLORS, DonutChart, Sparkline, TrendAreaChart } from "@/pages/admin/ui/Charts";
import {
  KpiTile,
  NotConnected,
  RangePicker,
  SectionCard,
  fmtDateTime,
  fmtDuration,
  fmtMoney,
  fmtNumber,
  fmtPct,
  trafficPost,
  trafficRequest,
  useTrafficApi,
} from "@/pages/admin/traffic/shared";

/**
 * Website Traffic → Google Analytics 4.
 *
 * Port of CallSphere's admin/google-analytics (+ /pages). The dashboard reads
 * the GA4 tables the daily sync fills (migration 246) plus live range-level
 * KPIs with deltas against the previous period; the pages view is a live
 * page-by-page deep dive; realtime shows who is on the site right now; the AI
 * growth analyst turns the synced data into recommendations.
 *
 * Until the server has GA4 credentials the page shows only an honest
 * "not connected" card — never placeholder numbers.
 */

const BASE = "/analytics";

/* ------------------------------------------------------------------ types */

interface NotConnectedBody {
  connected: false;
  missing: string[];
  serviceAccountEmail: string | null;
  propertyId: string | null;
}

interface Kpis {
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

interface SyncRun {
  id: number;
  status: "running" | "success" | "partial" | "failed";
  startDate?: string;
  endDate?: string;
  startedAt: string;
  completedAt: string | null;
  durationMs?: number | null;
  rowsWritten: number;
  reportCounts?: Record<string, number> | null;
  errorMessage: string | null;
  triggeredBy?: string | null;
}

interface Dashboard {
  connected: true;
  propertyId: string;
  serviceAccountEmail: string | null;
  timeZone: string;
  days: number;
  range: { startDate: string; endDate: string };
  previousRange: { startDate: string; endDate: string };
  view: "all" | "people";
  viewAvailable: boolean;
  kpi: Kpis;
  previousKpi: Kpis;
  deltas: Record<keyof Kpis, number | null>;
  kpiSource: "live" | "tables";
  kpiError: { error: string; hint?: string } | null;
  synced: { firstDate: string | null; lastDate: string | null; lastRun: SyncRun | null };
  timeseries: Array<{ date: string; activeUsers: number; newUsers: number; sessions: number; pageViews: number; conversions: number }>;
  topPages: Array<{ path: string; title: string; views: number; users: number; avgEngagementSec: number; engagementRate: number; bounceRate: number }>;
  landingPages: Array<{ path: string; sessions: number; users: number; conversions: number; bounceRate: number; engagementRate: number }>;
  landingUnattributed: number;
  sources: Array<{ source: string; medium: string; sessions: number; users: number; newUsers: number; conversions: number; revenue: number; engagementRate: number }>;
  campaigns: Array<{ campaign: string; source: string; medium: string; sessions: number; users: number; conversions: number; revenue: number; engagementRate: number }>;
  channels: Array<{ channel: string; sessions: number; users: number; newUsers: number; conversions: number; revenue: number; engagementRate: number }>;
  countries: Array<{ country: string; countryId: string; users: number; sessions: number }>;
  cities: Array<{ city: string; region: string; country: string; users: number; sessions: number }>;
  devices: Array<{ device: string; users: number; sessions: number; bounceRate: number; engagementRate: number }>;
  browsers: Array<{ browser: string; users: number; sessions: number }>;
  operatingSystems: Array<{ os: string; users: number; sessions: number }>;
  events: Array<{ name: string; count: number; perUser: number }>;
}

interface Realtime {
  connected: true;
  activeUsers: number;
  byCountry: { country: string; activeUsers: number }[];
  byDevice: { device: string; activeUsers: number }[];
  byPage: { page: string; activeUsers: number }[];
  capturedAt: string;
  history: { at: string; activeUsers: number }[];
}

interface Recommendation {
  id: string;
  category: string;
  title: string;
  rationale: string;
  impact: "high" | "medium" | "low";
  effort: "low" | "medium" | "high";
  expectedLift: string;
  steps: string[];
  metricsToWatch: string[];
}
interface CampaignIdea {
  id: string;
  title: string;
  channel: string;
  targetAudience: string;
  hook: string;
  landingPage: string;
  budget: string;
  rationale: string;
}
interface ContentIdea {
  title: string;
  angle: string;
  targetKeyword: string;
  linkedTo: string;
}
interface Insights {
  id: number;
  summary: string;
  keyFindings: string[];
  recommendations: Recommendation[];
  campaignIdeas: CampaignIdea[];
  contentIdeas: ContentIdea[];
  generatedAt: string;
  model: string;
  startDate: string;
  endDate: string;
  tokensUsed: number | null;
}
interface InsightsRunSummary {
  id: number;
  generatedAt: string;
  startDate: string;
  endDate: string;
  model: string;
  summary: string;
}

/* ---------------------------------------------------------------- helpers */

/** A GA4 report day (already a calendar date) — formatted without a zone shift. */
function fmtDay(day: string | null | undefined): string {
  if (!day) return "—";
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** GA4 revenue is in currency units; shared fmtMoney takes cents. */
const fmtRevenue = (units: number) => fmtMoney(Math.round(units * 100));

const Num = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={cn("font-sans font-bold tabular-nums", className)}>{children}</span>
);

const PALETTE = [CHART_COLORS.gold, CHART_COLORS.lilac, CHART_COLORS.green, CHART_COLORS.slate, "#c084fc", "#38bdf8", "#f472b6", "#a3e635"];

function useSyncPoller(onDone: (run: SyncRun) => void) {
  const [runId, setRunId] = useState<number | null>(null);
  const [run, setRun] = useState<SyncRun | null>(null);
  useEffect(() => {
    if (runId === null) return;
    let stopped = false;
    let ticks = 0;
    const tick = async () => {
      // Give up after ~20 minutes (the server marks a run stuck after 20).
      if (++ticks > 400) {
        setRunId(null);
        return;
      }
      try {
        const { run: r } = await trafficRequest<{ run: SyncRun }>(`${BASE}/sync/${runId}`);
        if (stopped) return;
        setRun(r);
        if (r.status !== "running") {
          setRunId(null);
          onDone(r);
        }
      } catch {
        /* keep polling; a transient failure should not abandon the run */
      }
    };
    void tick();
    const t = window.setInterval(tick, 3000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);
  return { syncingRunId: runId, syncRun: run, startPolling: setRunId };
}

function SimpleTable({
  head,
  rows,
  empty,
}: {
  head: { label: string; align?: "right" }[];
  rows: ReactNode[][];
  empty: string;
}) {
  if (rows.length === 0) return <p className="px-5 py-8 text-center text-sm text-ink-soft">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] text-sm">
        <thead>
          <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
            {head.map((h) => (
              <th key={h.label} className={cn("px-5 py-2.5 font-semibold", h.align === "right" && "text-right")}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline/40">
          {rows.map((cells, i) => (
            <tr key={i} className="hover:bg-white/[0.02]">
              {cells.map((c, j) => (
                <td
                  key={j}
                  className={cn("px-5 py-2.5 align-top text-ink", head[j]?.align === "right" && "text-right font-bold tabular-nums")}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PathCell({ primary, secondary }: { primary: string; secondary?: string }) {
  return (
    <div className="min-w-0 max-w-[28rem]">
      <p className="truncate text-ink" title={primary}>
        {primary}
      </p>
      {secondary && (
        <p className="truncate text-xs text-ink-soft" title={secondary}>
          {secondary}
        </p>
      )}
    </div>
  );
}

function NotConnectedCard({ body }: { body: NotConnectedBody }) {
  return (
    <NotConnected
      service="Google Analytics 4"
      missing={body.missing}
      serviceAccountEmail={body.serviceAccountEmail}
      help={
        <ol className="list-decimal space-y-1 pl-5">
          <li>Create a Google Cloud service account with a JSON key and enable the Google Analytics Data API in its project.</li>
          <li>
            Put the key in <code>TRAFFIC_GA_SERVICE_ACCOUNT_JSON</code> and the numeric GA4 property id in{" "}
            <code>TRAFFIC_GA4_PROPERTY_ID</code> (server secret), then redeploy.
          </li>
          <li>
            In GA4 → Admin → Property access management, add the service account email
            {body.serviceAccountEmail ? " above" : ""} as a <strong>Viewer</strong>.
          </li>
        </ol>
      }
    />
  );
}

function SyncBanner({ run }: { run: SyncRun }) {
  const tone =
    run.status === "success" ? "border-green-bright/30 bg-green-bright/[0.06]" : run.status === "running" ? "border-hairline" : run.status === "partial" ? "border-gold/40 bg-gold/[0.06]" : "border-red-400/30 bg-red-500/10";
  const title =
    run.status === "running"
      ? "Syncing Google Analytics…"
      : run.status === "success"
        ? "Sync complete"
        : run.status === "partial"
          ? "Sync finished with warnings"
          : "Sync failed";
  return (
    <Card className={cn("px-5 py-4", tone)}>
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 text-xs text-ink-soft">
        {run.status === "running" ? (
          <>Started {fmtDateTime(run.startedAt)} — this page refreshes when it finishes.</>
        ) : (
          <>
            <Num>{fmtNumber(run.rowsWritten)}</Num> rows written
            {run.durationMs != null && (
              <>
                {" "}
                in <Num>{(run.durationMs / 1000).toFixed(1)}</Num>s
              </>
            )}
            {run.reportCounts && (
              <> · {Object.entries(run.reportCounts).map(([k, v]) => `${k} ${v}`).join(", ")}</>
            )}
          </>
        )}
      </p>
      {run.errorMessage && <p className="mt-2 whitespace-pre-wrap text-xs text-red-200">{run.errorMessage}</p>}
    </Card>
  );
}

/* =============================================================== dashboard */

export default function GoogleAnalytics() {
  const location = useLocation();
  // The pages deep dive also lives here so either route wiring works.
  if (/\/analytics\/pages\/?$/.test(location.pathname)) return <GoogleAnalyticsPages />;
  return <GoogleAnalyticsDashboard />;
}

function GoogleAnalyticsDashboard() {
  const [days, setDays] = useState(28);
  const [view, setView] = useState<"all" | "people">("all");
  const { data, error, loading, reload } = useTrafficApi<Dashboard | NotConnectedBody>(`${BASE}?days=${days}&view=${view}`, []);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<SyncRun | null>(null);
  const { syncingRunId, syncRun, startPolling } = useSyncPoller((run) => {
    setLastSync(run);
    reload();
  });

  const syncNow = async () => {
    setActionError(null);
    setLastSync(null);
    try {
      const r = await trafficPost<{ runId: number }>(`${BASE}/sync`, { days: Math.max(days, 28) });
      startPolling(r.runId);
    } catch (err) {
      const e = err as { status?: number; message?: string };
      setActionError(e.message ?? "Could not start the sync.");
    }
  };

  if (!data && loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-16" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  const header = (
    <PageHeader
      eyebrow="Website Traffic"
      title="Google Analytics"
      description="Traffic, engagement and acquisition from Google Analytics 4, synced daily."
      actions={
        data?.connected ? (
          <>
            <Link to="/admin/traffic/analytics/pages">
              <Button variant="secondary" size="sm">
                <FileText /> Page analytics
              </Button>
            </Link>
            <Button variant="secondary" size="sm" onClick={reload} disabled={loading}>
              <RefreshCw className={cn(loading && "animate-spin")} /> Refresh
            </Button>
            <Button size="sm" onClick={syncNow} disabled={syncingRunId !== null}>
              <Database /> {syncingRunId !== null ? "Syncing…" : "Sync now"}
            </Button>
          </>
        ) : undefined
      }
    />
  );

  if (error && !data) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorNotice message={error} />
      </div>
    );
  }
  if (!data) return null;
  if (!data.connected) {
    return (
      <div className="space-y-6">
        {header}
        <NotConnectedCard body={data} />
      </div>
    );
  }

  const d = data;
  const hasData = Boolean(d.synced.lastDate);

  return (
    <div className="space-y-6">
      {header}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker value={days} onChange={setDays} />
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
          <Badge tone="blue">GA4</Badge>
          <span>
            {fmtDay(d.range.startDate)} – {fmtDay(d.range.endDate)} · compared with {fmtDay(d.previousRange.startDate)} –{" "}
            {fmtDay(d.previousRange.endDate)}
          </span>
          {d.viewAvailable && (
            <Select
              aria-label="Traffic view"
              value={view}
              onChange={(e) => setView(e.target.value as "all" | "people")}
              className="h-9 w-auto text-xs"
            >
              <option value="all">All traffic</option>
              <option value="people">People only (excludes configured automation)</option>
            </Select>
          )}
        </div>
      </div>

      {actionError && <ErrorNotice message={actionError} />}
      {error && <ErrorNotice message={error} />}
      {syncRun && syncingRunId !== null && <SyncBanner run={syncRun} />}
      {lastSync && syncingRunId === null && <SyncBanner run={lastSync} />}

      {d.kpiSource === "tables" && (
        <Card className="border-gold/40 px-5 py-4 text-sm text-ink-soft">
          <p className="font-semibold text-ink">Live GA4 figures could not be loaded — showing totals from the last sync.</p>
          <p className="mt-1">
            Daily users are summed, so returning visitors may be counted more than once. {d.kpiError?.error}
          </p>
          {d.kpiError?.hint && <p className="mt-1 text-ink">{d.kpiError.hint}</p>}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Active users" value={fmtNumber(d.kpi.activeUsers)} delta={d.deltas.activeUsers} />
        <KpiTile label="New users" value={fmtNumber(d.kpi.newUsers)} delta={d.deltas.newUsers} />
        <KpiTile label="Sessions" value={fmtNumber(d.kpi.sessions)} delta={d.deltas.sessions} />
        <KpiTile label="Page views" value={fmtNumber(d.kpi.pageViews)} delta={d.deltas.pageViews} />
        <KpiTile label="Avg. session" value={fmtDuration(d.kpi.avgSessionDurationSec)} delta={d.deltas.avgSessionDurationSec} />
        <KpiTile label="Engagement rate" value={fmtPct(d.kpi.engagementRate)} delta={d.deltas.engagementRate} />
        <KpiTile label="Bounce rate" value={fmtPct(d.kpi.bounceRate)} delta={d.deltas.bounceRate} invertDelta />
        <KpiTile
          label="Key events"
          value={fmtNumber(d.kpi.conversions)}
          delta={d.deltas.conversions}
          hint={d.kpi.revenue > 0 ? `${fmtRevenue(d.kpi.revenue)} revenue` : `${fmtNumber(d.kpi.eventCount)} events`}
        />
      </div>

      <RealtimeCard />

      {!hasData ? (
        <Card>
          <EmptyState
            icon={<Database />}
            title="Nothing synced yet"
            description="The daily sync fills the charts and tables below (the first run backfills 90 days). Start it now if you don't want to wait for tonight's run."
            action={
              <Button size="sm" onClick={syncNow} disabled={syncingRunId !== null}>
                <Database /> Sync now
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <SectionCard
            title="Traffic over time"
            subtitle={`Synced through ${fmtDay(d.synced.lastDate)}${d.synced.lastRun?.completedAt ? ` · last sync ${fmtDateTime(d.synced.lastRun.completedAt)}` : ""}`}
          >
            <div className="px-3 py-4">
              <TrendAreaChart
                data={d.timeseries}
                series={[
                  { key: "activeUsers", label: "Active users", color: CHART_COLORS.gold },
                  { key: "sessions", label: "Sessions", color: CHART_COLORS.lilac },
                  { key: "pageViews", label: "Page views", color: CHART_COLORS.green },
                ]}
                emptyMessage="No synced days in this range."
              />
            </div>
          </SectionCard>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <SectionCard
              title="Top pages"
              subtitle="Time on page = engaged seconds per visitor"
              action={
                <Link to="/admin/traffic/analytics/pages" className="text-xs font-semibold text-gold hover:underline">
                  Page analytics <ArrowUpRight className="inline size-3.5" />
                </Link>
              }
            >
              <SimpleTable
                head={[{ label: "Page" }, { label: "Views", align: "right" }, { label: "Users", align: "right" }, { label: "Time on page", align: "right" }]}
                rows={d.topPages.slice(0, 12).map((p) => [
                  <PathCell key="p" primary={p.title || p.path} secondary={p.title ? p.path : undefined} />,
                  fmtNumber(p.views),
                  fmtNumber(p.users),
                  fmtDuration(p.avgEngagementSec),
                ])}
                empty="No page data in this range."
              />
            </SectionCard>

            <SectionCard title="Landing pages" subtitle="Where sessions started">
              <SimpleTable
                head={[{ label: "Landing page" }, { label: "Sessions", align: "right" }, { label: "Engaged", align: "right" }, { label: "Bounce", align: "right" }]}
                rows={d.landingPages.slice(0, 12).map((l) => [
                  <PathCell key="p" primary={l.path} />,
                  fmtNumber(l.sessions),
                  fmtPct(l.engagementRate),
                  fmtPct(l.bounceRate),
                ])}
                empty="No landing page data in this range."
              />
              {d.landingUnattributed > 0 && (
                <p className="border-t border-hairline/40 px-5 py-3 text-xs text-ink-soft">
                  <Num>{fmtNumber(d.landingUnattributed)}</Num> more sessions have no landing page in GA4 (&ldquo;not set&rdquo;):
                  sessions whose first hit was not a page view — cookieless consent pings, bots, and the last ~48 hours still
                  processing. Not a page, so not ranked here.
                </p>
              )}
            </SectionCard>

            <SectionCard title="Channels" subtitle="GA4 default channel grouping">
              <div className="grid gap-4 p-4 sm:grid-cols-[12rem_1fr]">
                <DonutChart
                  height={180}
                  totalLabel="Sessions"
                  data={d.channels.slice(0, 8).map((c, i) => ({ name: c.channel, value: c.sessions, color: PALETTE[i % PALETTE.length] }))}
                  emptyMessage="No channel data."
                />
                <SimpleTable
                  head={[{ label: "Channel" }, { label: "Sessions", align: "right" }, { label: "Engaged", align: "right" }, { label: "Key events", align: "right" }]}
                  rows={d.channels.map((c) => [c.channel, fmtNumber(c.sessions), fmtPct(c.engagementRate), fmtNumber(c.conversions)])}
                  empty="No channel data."
                />
              </div>
            </SectionCard>

            <SectionCard title="Sources / mediums">
              <SimpleTable
                head={[{ label: "Source / medium" }, { label: "Sessions", align: "right" }, { label: "Users", align: "right" }, { label: "Engaged", align: "right" }, { label: "Key events", align: "right" }]}
                rows={d.sources.slice(0, 15).map((s) => [
                  <PathCell key="s" primary={s.source} secondary={s.medium} />,
                  fmtNumber(s.sessions),
                  fmtNumber(s.users),
                  fmtPct(s.engagementRate),
                  fmtNumber(s.conversions),
                ])}
                empty="No source data in this range."
              />
            </SectionCard>

            <SectionCard title="Campaigns" subtitle="Sessions tagged with a campaign (utm_campaign or Google Ads)">
              <SimpleTable
                head={[{ label: "Campaign" }, { label: "Sessions", align: "right" }, { label: "Key events", align: "right" }, { label: "Revenue", align: "right" }]}
                rows={d.campaigns.slice(0, 15).map((c) => [
                  <PathCell key="c" primary={c.campaign} secondary={`${c.source} / ${c.medium}`} />,
                  fmtNumber(c.sessions),
                  fmtNumber(c.conversions),
                  c.revenue > 0 ? fmtRevenue(c.revenue) : "—",
                ])}
                empty="No campaign-tagged sessions in this range."
              />
            </SectionCard>

            <SectionCard title="Events">
              <SimpleTable
                head={[{ label: "Event" }, { label: "Count", align: "right" }, { label: "Per user", align: "right" }]}
                rows={d.events.slice(0, 15).map((e) => [e.name, fmtNumber(e.count), e.perUser.toFixed(2)])}
                empty="No events in this range."
              />
            </SectionCard>

            <SectionCard title="Countries">
              <SimpleTable
                head={[{ label: "Country" }, { label: "Users", align: "right" }, { label: "Sessions", align: "right" }]}
                rows={d.countries.slice(0, 12).map((c) => [c.country, fmtNumber(c.users), fmtNumber(c.sessions)])}
                empty="No country data."
              />
            </SectionCard>

            <SectionCard title="Cities">
              <SimpleTable
                head={[{ label: "City" }, { label: "Users", align: "right" }, { label: "Sessions", align: "right" }]}
                rows={d.cities.slice(0, 12).map((c) => [
                  <PathCell key="c" primary={c.city} secondary={[c.region, c.country].filter(Boolean).join(", ")} />,
                  fmtNumber(c.users),
                  fmtNumber(c.sessions),
                ])}
                empty="No city data."
              />
            </SectionCard>

            <SectionCard title="Devices">
              <div className="grid gap-4 p-4 sm:grid-cols-[12rem_1fr]">
                <DonutChart
                  height={180}
                  totalLabel="Users"
                  data={d.devices.map((x, i) => ({ name: x.device, value: x.users, color: PALETTE[i % PALETTE.length] }))}
                  emptyMessage="No device data."
                />
                <SimpleTable
                  head={[{ label: "Device" }, { label: "Users", align: "right" }, { label: "Engaged", align: "right" }, { label: "Bounce", align: "right" }]}
                  rows={d.devices.map((x) => [x.device, fmtNumber(x.users), fmtPct(x.engagementRate), fmtPct(x.bounceRate)])}
                  empty="No device data."
                />
              </div>
            </SectionCard>

            <SectionCard title="Browsers & operating systems">
              <div className="grid gap-0 sm:grid-cols-2">
                <SimpleTable
                  head={[{ label: "Browser" }, { label: "Users", align: "right" }]}
                  rows={d.browsers.slice(0, 8).map((b) => [b.browser, fmtNumber(b.users)])}
                  empty="No browser data."
                />
                <SimpleTable
                  head={[{ label: "OS" }, { label: "Users", align: "right" }]}
                  rows={d.operatingSystems.slice(0, 8).map((o) => [o.os, fmtNumber(o.users)])}
                  empty="No OS data."
                />
              </div>
            </SectionCard>
          </div>

          <SyncHistory />
          <InsightsSection days={days} />
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- realtime */

function RealtimeCard() {
  const [data, setData] = useState<Realtime | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await trafficRequest<Realtime | NotConnectedBody>(`${BASE}/realtime`);
      if (r.connected) {
        setData(r);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Realtime is unavailable.");
    }
  }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <Radio className="size-4 text-green-bright" aria-hidden="true" /> Right now
        </span>
      }
      subtitle="Active users in the last 30 minutes · refreshes every minute"
      action={data ? <span className="text-xs text-ink-soft">Updated {fmtDateTime(data.capturedAt)}</span> : undefined}
    >
      {error && !data ? (
        <p className="px-5 py-6 text-sm text-ink-soft">{error}</p>
      ) : !data ? (
        <Skeleton className="m-5 h-24" />
      ) : (
        <div className="grid gap-5 p-5 md:grid-cols-[14rem_1fr_1fr_1fr]">
          <div>
            <p className="font-sans text-4xl font-bold tabular-nums text-ink">{fmtNumber(data.activeUsers)}</p>
            <p className="text-xs text-ink-soft">active users</p>
            {data.history.length > 1 && (
              <div className="mt-3">
                <Sparkline data={data.history} dataKey="activeUsers" color={CHART_COLORS.green} height={40} />
                <p className="mt-1 text-[0.68rem] text-ink-soft">Last 24 hours of snapshots</p>
              </div>
            )}
          </div>
          <RealtimeList title="Pages" rows={data.byPage.map((p) => [p.page, p.activeUsers])} />
          <RealtimeList title="Countries" rows={data.byCountry.map((c) => [c.country, c.activeUsers])} />
          <RealtimeList title="Devices" rows={data.byDevice.map((x) => [x.device, x.activeUsers])} />
        </div>
      )}
    </SectionCard>
  );
}

function RealtimeList({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink-soft">{title}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-soft">Nobody right now.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.slice(0, 6).map(([label, n]) => (
            <li key={label} className="flex items-center justify-between gap-3">
              <span className="truncate text-ink" title={label}>
                {label}
              </span>
              <Num>{fmtNumber(n)}</Num>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ sync history */

function SyncHistory() {
  const { data } = useTrafficApi<{ runs: SyncRun[] }>(`${BASE}/sync`, []);
  const runs = data?.runs ?? [];
  if (runs.length === 0) return null;
  return (
    <SectionCard title="Sync history" subtitle="Daily at 4:30 AM site time; the first run backfills 90 days">
      <SimpleTable
        head={[{ label: "Started" }, { label: "Range" }, { label: "By" }, { label: "Status" }, { label: "Rows", align: "right" }]}
        rows={runs.slice(0, 8).map((r) => [
          fmtDateTime(r.startedAt),
          `${r.startDate ?? ""} → ${r.endDate ?? ""}`,
          r.triggeredBy ?? "—",
          <Badge key="s" tone={r.status === "success" ? "green" : r.status === "running" ? "blue" : r.status === "partial" ? "gold" : "red"}>
            {r.status}
          </Badge>,
          fmtNumber(r.rowsWritten),
        ])}
        empty="No syncs yet."
      />
    </SectionCard>
  );
}

/* ----------------------------------------------------------- AI insights */

function InsightsSection({ days }: { days: number }) {
  const [runs, setRuns] = useState<InsightsRunSummary[]>([]);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRun = useCallback(async (id: number) => {
    try {
      const r = await trafficRequest<{ insights: Insights }>(`${BASE}/insights/${id}`);
      setInsights(r.insights);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load that run.");
    }
  }, []);

  const loadList = useCallback(async (openLatest: boolean) => {
    try {
      const r = await trafficRequest<{ runs: InsightsRunSummary[] }>(`${BASE}/insights`);
      setRuns(r.runs);
      if (openLatest && r.runs[0]) void loadRun(r.runs[0].id);
    } catch {
      /* the section still offers Generate */
    }
  }, [loadRun]);

  useEffect(() => {
    void loadList(true);
  }, [loadList]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await trafficPost<{ insights: Insights }>(`${BASE}/insights`, { days });
      setInsights(r.insights);
      void loadList(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate insights.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <Sparkles className="size-4 text-gold" aria-hidden="true" /> AI growth analyst
        </span>
      }
      subtitle="Recommendations grounded in the synced GA4 data — review before acting"
      action={
        <div className="flex flex-wrap items-center gap-2">
          {runs.length > 1 && (
            <Select
              aria-label="Past insight runs"
              value={insights?.id ?? ""}
              onChange={(e) => void loadRun(Number(e.target.value))}
              className="h-10 w-auto text-xs"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {fmtDateTime(r.generatedAt)}
                </option>
              ))}
            </Select>
          )}
          {insights && <DownloadMenu insights={insights} />}
          <Button size="sm" onClick={generate} disabled={busy}>
            <Sparkles /> {busy ? "Analysing…" : "Generate insights"}
          </Button>
        </div>
      }
    >
      <div className="space-y-5 p-5">
        {error && <ErrorNotice message={error} />}
        {busy && <p className="text-sm text-ink-soft">Reading the last {days} days of synced data. This takes up to a minute.</p>}
        {!insights && !busy && (
          <EmptyState
            icon={<Lightbulb />}
            title="No insights generated yet"
            description="Generate a data-backed list of site changes, campaign ideas and content ideas from your GA4 numbers."
          />
        )}
        {insights && (
          <>
            <div>
              <p className="text-xs text-ink-soft">
                {fmtDay(insights.startDate)} – {fmtDay(insights.endDate)} · generated {fmtDateTime(insights.generatedAt)} ·{" "}
                {insights.model}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ink">{insights.summary}</p>
            </div>
            {insights.keyFindings.length > 0 && (
              <div>
                <h3 className="mb-2 text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-ink-soft">Key findings</h3>
                <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
                  {insights.keyFindings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
            {insights.recommendations.length > 0 && (
              <div>
                <h3 className="mb-2 text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-ink-soft">Recommendations</h3>
                <div className="grid gap-3 lg:grid-cols-2">
                  {insights.recommendations.map((r) => (
                    <RecommendationCard key={r.id} rec={r} />
                  ))}
                </div>
              </div>
            )}
            {insights.campaignIdeas.length > 0 && (
              <div>
                <h3 className="mb-2 text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-ink-soft">Campaign ideas</h3>
                <div className="grid gap-3 lg:grid-cols-2">
                  {insights.campaignIdeas.map((c) => (
                    <Card key={c.id} className="space-y-2 px-4 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Megaphone className="size-4 text-ink-soft" aria-hidden="true" />
                        <p className="font-semibold text-ink">{c.title}</p>
                        <Badge tone="slate">{c.channel}</Badge>
                        <Badge tone="neutral">budget {c.budget}</Badge>
                      </div>
                      <p className="text-sm text-ink-soft">{c.rationale}</p>
                      <dl className="grid gap-1 text-xs text-ink-soft">
                        <div>
                          <dt className="inline font-semibold text-ink">Audience: </dt>
                          <dd className="inline">{c.targetAudience}</dd>
                        </div>
                        <div>
                          <dt className="inline font-semibold text-ink">Hook: </dt>
                          <dd className="inline">{c.hook}</dd>
                        </div>
                        <div>
                          <dt className="inline font-semibold text-ink">Landing page: </dt>
                          <dd className="inline">{c.landingPage}</dd>
                        </div>
                      </dl>
                    </Card>
                  ))}
                </div>
              </div>
            )}
            {insights.contentIdeas.length > 0 && (
              <div>
                <h3 className="mb-2 text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-ink-soft">Content ideas</h3>
                <SimpleTable
                  head={[{ label: "Title" }, { label: "Angle" }, { label: "Keyword" }, { label: "Links to" }]}
                  rows={insights.contentIdeas.map((c) => [c.title, c.angle, c.targetKeyword, c.linkedTo])}
                  empty="—"
                />
              </div>
            )}
          </>
        )}
      </div>
    </SectionCard>
  );
}

function RecommendationCard({ rec }: { rec: Recommendation }) {
  const impactTone = rec.impact === "high" ? "green" : rec.impact === "medium" ? "gold" : "neutral";
  const effortTone = rec.effort === "low" ? "green" : rec.effort === "medium" ? "gold" : "red";
  return (
    <Card className="space-y-2 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="slate">{rec.category}</Badge>
        <Badge tone={impactTone}>impact {rec.impact}</Badge>
        <Badge tone={effortTone}>effort {rec.effort}</Badge>
      </div>
      <p className="font-semibold text-ink">{rec.title}</p>
      <p className="text-sm text-ink-soft">{rec.rationale}</p>
      {rec.expectedLift && <p className="text-xs text-ink">Expected: {rec.expectedLift}</p>}
      {rec.steps.length > 0 && (
        <ol className="list-decimal space-y-0.5 pl-5 text-sm text-ink">
          {rec.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
      {rec.metricsToWatch.length > 0 && (
        <p className="text-xs text-ink-soft">Watch: {rec.metricsToWatch.join(", ")}</p>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ downloads */

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function csvCell(v: string | number): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function insightsToTxt(ins: Insights): string {
  const lines: string[] = [
    "Boss Clinician — AI growth analyst",
    `Data: ${ins.startDate} to ${ins.endDate} · generated ${ins.generatedAt} · ${ins.model}`,
    "",
    "SUMMARY",
    ins.summary,
    "",
    "KEY FINDINGS",
    ...ins.keyFindings.map((f) => `- ${f}`),
    "",
    "RECOMMENDATIONS",
  ];
  ins.recommendations.forEach((r, i) => {
    lines.push(`${i + 1}. ${r.title} [${r.category}; impact ${r.impact}; effort ${r.effort}]`, `   ${r.rationale}`);
    if (r.expectedLift) lines.push(`   Expected: ${r.expectedLift}`);
    r.steps.forEach((s, j) => lines.push(`   ${j + 1}) ${s}`));
    if (r.metricsToWatch.length) lines.push(`   Watch: ${r.metricsToWatch.join(", ")}`);
    lines.push("");
  });
  lines.push("CAMPAIGN IDEAS");
  ins.campaignIdeas.forEach((c, i) => {
    lines.push(`${i + 1}. ${c.title} (${c.channel}, budget ${c.budget})`, `   Audience: ${c.targetAudience}`, `   Hook: ${c.hook}`, `   Landing page: ${c.landingPage}`, `   ${c.rationale}`, "");
  });
  lines.push("CONTENT IDEAS");
  ins.contentIdeas.forEach((c, i) => lines.push(`${i + 1}. ${c.title} — ${c.angle} (keyword: ${c.targetKeyword}; link to ${c.linkedTo})`));
  return lines.join("\n");
}

export function insightsToCsv(ins: Insights): string {
  const rows: (string | number)[][] = [["type", "title", "category/channel", "impact", "effort/budget", "detail", "steps/hook", "metrics/landing"]];
  for (const r of ins.recommendations) {
    rows.push(["recommendation", r.title, r.category, r.impact, r.effort, r.rationale, r.steps.join(" | "), r.metricsToWatch.join(" | ")]);
  }
  for (const c of ins.campaignIdeas) {
    rows.push(["campaign", c.title, c.channel, "", c.budget, `${c.targetAudience} — ${c.rationale}`, c.hook, c.landingPage]);
  }
  for (const c of ins.contentIdeas) {
    rows.push(["content", c.title, "", "", "", c.angle, c.targetKeyword, c.linkedTo]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

function insightsToWordHtml(ins: Insights): string {
  const section = (label: string, body: string) => `<h2>${escHtml(label)}</h2>${body}`;
  const recs = ins.recommendations
    .map(
      (r, i) =>
        `<h3>${i + 1}. ${escHtml(r.title)}</h3><p><em>${escHtml(r.category)} · impact ${escHtml(r.impact)} · effort ${escHtml(r.effort)}</em></p><p>${escHtml(r.rationale)}</p>${
          r.steps.length ? `<ol>${r.steps.map((s) => `<li>${escHtml(s)}</li>`).join("")}</ol>` : ""
        }`,
    )
    .join("");
  const camps = ins.campaignIdeas
    .map((c, i) => `<h3>${i + 1}. ${escHtml(c.title)}</h3><p>${escHtml(c.channel)} · budget ${escHtml(c.budget)}</p><p>${escHtml(c.hook)}</p><p>${escHtml(c.rationale)}</p>`)
    .join("");
  const content = ins.contentIdeas.map((c) => `<li><strong>${escHtml(c.title)}</strong> — ${escHtml(c.angle)}</li>`).join("");
  return `<html><head><meta charset="utf-8"><title>AI growth analyst</title></head><body style="font-family:Calibri,Arial,sans-serif">
<h1>Boss Clinician — AI growth analyst</h1><p>${escHtml(ins.startDate)} to ${escHtml(ins.endDate)}</p>
${section("Summary", `<p>${escHtml(ins.summary)}</p>`)}
${section("Key findings", `<ul>${ins.keyFindings.map((f) => `<li>${escHtml(f)}</li>`).join("")}</ul>`)}
${section("Recommendations", recs)}${section("Campaign ideas", camps)}${section("Content ideas", `<ul>${content}</ul>`)}
</body></html>`;
}

function downloadBlob(filename: string, mime: string, data: string) {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DownloadMenu({ insights }: { insights: Insights }) {
  const stem = `ga4-insights-${insights.endDate}`;
  return (
    <Select
      aria-label="Download recommendations"
      value=""
      onChange={(e) => {
        const f = e.target.value;
        if (f === "txt") downloadBlob(`${stem}.txt`, "text/plain;charset=utf-8", insightsToTxt(insights));
        if (f === "csv") downloadBlob(`${stem}.csv`, "text/csv;charset=utf-8", insightsToCsv(insights));
        if (f === "doc") downloadBlob(`${stem}.doc`, "application/msword", insightsToWordHtml(insights));
      }}
      className="h-10 w-auto text-xs"
    >
      <option value="" disabled>
        Download…
      </option>
      <option value="doc">Word (.doc)</option>
      <option value="csv">Spreadsheet (.csv)</option>
      <option value="txt">Text (.txt)</option>
    </Select>
  );
}

/* ============================================================ pages view */

interface PagesResponse {
  connected: true;
  dateRange: { startDate: string; endDate: string };
  totals: { pagesReturned: number; distinctPages: number; views: number; engagementSec: number; keyEvents: number; revenue: number };
  pages: Array<{
    path: string;
    title: string;
    views: number;
    users: number;
    newUsers: number;
    sessions: number;
    avgEngagementSec: number;
    engagementRate: number;
    bounceRate: number;
    keyEvents: number;
    revenue: number;
    scrollRate: number;
    viewsPerUser: number;
  }>;
  trendDates: string[];
  trend: Array<{ path: string; title: string; users: number[]; views: number[]; avgEngagementSec: number[] }>;
  trendPaths: string[];
}

type PageSort = "views" | "users" | "engagement" | "keyEvents" | "revenue" | "bounceRate";
type TrendMetric = "views" | "users" | "avgEngagementSec";

/** Pages deep dive: which pages hold attention, and how that moves day by day. */
export function GoogleAnalyticsPages() {
  const [days, setDays] = useState(28);
  const [sort, setSort] = useState<PageSort>("views");
  const [minViews, setMinViews] = useState(0);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [metric, setMetric] = useState<TrendMetric>("views");

  useEffect(() => {
    const t = window.setTimeout(() => setQ(qInput.trim()), 350);
    return () => window.clearTimeout(t);
  }, [qInput]);

  const params = new URLSearchParams({ days: String(days), sort, minViews: String(minViews), limit: "100" });
  if (q) params.set("q", q);
  if (selected.length) params.set("paths", selected.join(","));
  const { data, error, loading, reload } = useTrafficApi<PagesResponse | NotConnectedBody>(`${BASE}/pages?${params}`, []);

  const toggle = (path: string) =>
    setSelected((cur) => (cur.includes(path) ? cur.filter((p) => p !== path) : cur.length >= 8 ? cur : [...cur, path]));

  const chart = useMemo(() => {
    if (!data || !data.connected) return { rows: [], series: [] };
    const rows = data.trendDates.map((date, i) => {
      const r: Record<string, unknown> = { date };
      data.trend.forEach((t, j) => {
        const v = t[metric][i] ?? 0;
        r[`p${j}`] = metric === "avgEngagementSec" ? Math.round(v) : v;
      });
      return r;
    });
    const series = data.trend.map((t, j) => ({ key: `p${j}`, label: t.path, color: PALETTE[j % PALETTE.length] }));
    return { rows, series };
  }, [data, metric]);

  const header = (
    <PageHeader
      eyebrow="Website Traffic · Google Analytics"
      title="Page analytics"
      description="Which pages hold attention: views, engaged time per visitor, scroll and key events — live from GA4."
      actions={
        <>
          <Link to="/admin/traffic/analytics">
            <Button variant="secondary" size="sm">
              <ArrowLeft /> Overview
            </Button>
          </Link>
          <Button variant="secondary" size="sm" onClick={reload} disabled={loading}>
            <RefreshCw className={cn(loading && "animate-spin")} /> Refresh
          </Button>
        </>
      }
    />
  );

  if (data && !data.connected) {
    return (
      <div className="space-y-6">
        {header}
        <NotConnectedCard body={data} />
      </div>
    );
  }

  const d = data && data.connected ? data : null;

  return (
    <div className="space-y-6">
      {header}
      <div className="flex flex-wrap items-end gap-3">
        <RangePicker value={days} onChange={setDays} />
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-semibold text-ink-soft">
          Path contains
          <span className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
            <Input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="/blog" className="pl-9" />
          </span>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
          Sort by
          <Select value={sort} onChange={(e) => setSort(e.target.value as PageSort)}>
            <option value="views">Views</option>
            <option value="users">Users</option>
            <option value="engagement">Engaged time</option>
            <option value="keyEvents">Key events</option>
            <option value="revenue">Revenue</option>
            <option value="bounceRate">Bounce rate</option>
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
          Min. views
          <Select value={minViews} onChange={(e) => setMinViews(Number(e.target.value))}>
            {[0, 5, 10, 25, 100].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Any" : `${n}+`}
              </option>
            ))}
          </Select>
        </label>
      </div>

      {error && <ErrorNotice message={error} />}
      {!d && loading && <Skeleton className="h-96" />}

      {d && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <KpiTile label="Pages" value={fmtNumber(d.totals.distinctPages)} hint={`${fmtNumber(d.totals.pagesReturned)} shown`} />
            <KpiTile label="Views" value={fmtNumber(d.totals.views)} />
            <KpiTile label="Key events" value={fmtNumber(d.totals.keyEvents)} />
            <KpiTile label="Revenue" value={d.totals.revenue > 0 ? fmtRevenue(d.totals.revenue) : "—"} />
          </div>

          <SectionCard
            title="Daily trend"
            subtitle={selected.length ? "Selected pages (tick up to 8 below)" : "Top pages by views — tick pages below to compare others"}
            action={
              <Select value={metric} onChange={(e) => setMetric(e.target.value as TrendMetric)} className="h-10 w-auto text-xs" aria-label="Trend metric">
                <option value="views">Views</option>
                <option value="users">Users</option>
                <option value="avgEngagementSec">Engaged seconds per visitor</option>
              </Select>
            }
          >
            <div className="px-3 py-4">
              <TrendAreaChart data={chart.rows} series={chart.series} emptyMessage="No page views in this range." />
            </div>
          </SectionCard>

          <SectionCard
            title="All pages"
            subtitle={`${fmtDay(d.dateRange.startDate)} – ${fmtDay(d.dateRange.endDate)} · time on page = engaged seconds per visitor (not session length)`}
          >
            <SimpleTable
              head={[
                { label: "Trend" },
                { label: "Page" },
                { label: "Views", align: "right" },
                { label: "Users", align: "right" },
                { label: "New", align: "right" },
                { label: "Time on page", align: "right" },
                { label: "Engaged", align: "right" },
                { label: "Bounce", align: "right" },
                { label: "Scrolled", align: "right" },
                { label: "Key events", align: "right" },
                { label: "Revenue", align: "right" },
              ]}
              rows={d.pages.map((p) => [
                <input
                  key="c"
                  type="checkbox"
                  aria-label={`Trend ${p.path}`}
                  className="size-4 accent-[var(--accent)]"
                  checked={selected.includes(p.path) || (!selected.length && d.trendPaths.includes(p.path))}
                  onChange={() => toggle(p.path)}
                />,
                <PathCell key="p" primary={p.title || p.path} secondary={p.title ? p.path : undefined} />,
                fmtNumber(p.views),
                fmtNumber(p.users),
                fmtNumber(p.newUsers),
                fmtDuration(p.avgEngagementSec),
                fmtPct(p.engagementRate),
                fmtPct(p.bounceRate),
                fmtPct(p.scrollRate),
                fmtNumber(p.keyEvents),
                p.revenue > 0 ? fmtRevenue(p.revenue) : "—",
              ])}
              empty={q ? `No pages match “${q}”.` : "No page views in this range."}
            />
          </SectionCard>
          <p className="flex items-center gap-2 text-xs text-ink-soft">
            <BarChart3 className="size-3.5" aria-hidden="true" /> Users are not totalled: GA4 counts a visitor once per page,
            so a column sum would double-count.
          </p>
        </>
      )}
    </div>
  );
}
