import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowUpRight, BarChart3, Globe, Megaphone, RefreshCw, Search, Settings2, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, Button, Card, ErrorNotice, PageHeader, Skeleton } from "@/pages/admin/ui/primitives";
import { MiniBarChart, TrendAreaChart, CHART_COLORS } from "@/pages/admin/ui/Charts";
import {
  KpiTile,
  NoDelta,
  RangePicker,
  SectionCard,
  TechnicalDetails,
  channelLabel,
  connectionTone,
  fmtDate,
  fmtDateTime,
  fmtDuration,
  fmtMoney,
  fmtNumber,
  fmtPct,
  plural,
  useTrafficApi,
  type ConnectionHealth,
} from "@/pages/admin/traffic/shared";

/**
 * Website Traffic → Overview: everything in one place. First-party tracking
 * always answers; each Google source shows its figures only once it is
 * connected and synced, and an honest "not connected" card otherwise.
 */

interface Kpi {
  current: number;
  previous: number;
  delta: number | null;
}

interface OverviewData {
  days: number;
  timezone: string;
  generatedAt: string;
  definitions: Record<string, string>;
  firstParty: {
    visitors: Kpi;
    sessions: Kpi;
    pageviews: Kpi;
    avgSessionSeconds: Kpi;
    leads: Kpi;
    leadsTracked: number;
    customers: Kpi;
    customersTracked: number;
    orders: Kpi;
    revenueCents: Kpi;
    revenueTrackedCents: number;
    offlineRevenueCents: number;
    conversions: Kpi;
    /** Tracked leads / tracked visitors; null when there are no tracked visitors. */
    conversionRate: { current: number | null; previous: number | null; delta: number | null };
    trackedVisitors: number;
    trackedPurchaseValueCents: number;
    conversionsWithVisit: number;
    trackingEnabled: boolean;
  };
  ga4: { users: Kpi; sessions: Kpi; pageviews: Kpi; conversions: Kpi } | null;
  ga4Coverage: {
    latestDate: string | null;
    endsBeforeRange: boolean;
    today: string;
    currentDays: number;
    previousDays: number;
    comparable: boolean;
  } | null;
  gsc: { clicks: Kpi; impressions: Kpi; ctr: Kpi; position: Kpi } | null;
  ads: {
    costCents: Kpi;
    clicks: Kpi;
    impressions: Kpi;
    conversions: Kpi;
    currency: string | null;
    roas: number | null;
  } | null;
  channels: { channel: string; sessions: number; visitors: number; conversions: number }[];
  landingPages: { path: string; sessions: number; conversions: number }[];
  topPages: { path: string; views: number; visitors: number }[];
  topSources: { source: string; sessions: number }[];
  daily: { date: string; sessions: number; visitors: number }[];
  recentIdentified: {
    visitorId: string;
    contactId: number;
    name: string | null;
    email: string | null;
    identifiedAt: string | null;
    lastSeenAt: string;
    sessions: number;
  }[];
  recentConversions: {
    id: string;
    kind: string;
    valueCents: number | null;
    currency: string | null;
    occurredAt: string;
    contactId: number | null;
    name: string | null;
    email: string | null;
    visitorId: string | null;
    channel: string | null;
  }[];
  connections: { ga4: boolean; gsc: boolean; ads: boolean };
  health: { ga4: ConnectionHealth; gsc: ConnectionHealth; ads: ConnectionHealth };
}

const NOT_COMPARABLE = "Not enough data in one of the periods";

const KIND_LABEL: Record<string, string> = {
  lead: "Enquiry",
  form: "Form",
  quiz: "Quiz",
  booking: "Booking",
  signup: "Sign-up",
  purchase: "Purchase",
};

function RankedList({
  rows,
  empty,
}: {
  rows: { key: string; label: ReactNode; value: number; sub?: ReactNode }[];
  empty: string;
}) {
  if (rows.length === 0) return <p className="px-5 py-8 text-center text-sm text-ink-soft">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="divide-y divide-hairline/60">
      {rows.map((r) => (
        <li key={r.key} className="relative px-5 py-2.5">
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-0 rounded-r-md bg-white/[0.04]"
            style={{ width: `${(r.value / max) * 100}%` }}
          />
          <div className="relative flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-ink">{r.label}</span>
            <span className="shrink-0 font-bold tabular-nums text-ink">
              {fmtNumber(r.value)}
              {r.sub && <span className="ml-2 font-normal text-ink-soft">{r.sub}</span>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SourceCard({
  title,
  icon,
  to,
  health,
  children,
}: {
  title: string;
  icon: ReactNode;
  to: string;
  health: ConnectionHealth;
  children: ReactNode;
}) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-hairline/60 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="text-ink-soft [&_svg]:size-4">{icon}</span>
          <h2 className="font-display text-base text-ink">{title}</h2>
        </div>
        <Badge tone={connectionTone(health.state)} className="whitespace-nowrap">
          {health.label}
        </Badge>
      </div>
      <div className="flex-1 px-5 py-4">{children}</div>
      <div className="border-t border-hairline/60 px-5 py-3">
        <Link to={to} className="inline-flex items-center gap-1 text-sm font-semibold text-gold hover:underline">
          Open {title}
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
    </Card>
  );
}

function MiniStat({
  label,
  value,
  delta,
  invert = false,
  noDeltaReason,
}: {
  label: string;
  value: string;
  delta?: number | null;
  invert?: boolean;
  noDeltaReason?: string | null;
}) {
  const has = !noDeltaReason && delta !== undefined && delta !== null && Number.isFinite(delta);
  const good = has && (invert ? (delta as number) < 0 : (delta as number) > 0);
  const bad = has && (invert ? (delta as number) > 0 : (delta as number) < 0);
  return (
    <div>
      <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink-soft">{label}</p>
      <p className="text-lg font-bold tabular-nums text-ink">{value}</p>
      {has && (
        <p className={cn("text-xs font-semibold tabular-nums", good && "text-green-bright", bad && "text-red-300", !good && !bad && "text-ink-soft")}>
          {(delta as number) > 0 ? "▲" : (delta as number) < 0 ? "▼" : "•"} {fmtPct(Math.abs(delta as number), 0)}
        </p>
      )}
      {noDeltaReason && (
        <p className="text-xs">
          <NoDelta reason={noDeltaReason} />
        </p>
      )}
    </div>
  );
}

/**
 * What a source card says when it has no figures, or above older figures when
 * the latest import failed. Plain English; the raw error stays collapsed.
 */
function HealthNote({ health, hasData }: { health: ConnectionHealth; hasData: boolean }) {
  if (health.state === "connected") {
    return hasData ? null : <p className="text-sm text-ink-soft">Connected. Nothing has been imported for this range yet.</p>;
  }
  if (health.state === "waiting") {
    return <p className="text-sm text-ink-soft">Set up. Figures appear after the first daily import.</p>;
  }
  const problem = health.state === "needs_access" || health.state === "failing";
  return (
    <div className={hasData ? "mb-4 space-y-1.5 rounded-xl border border-gold/30 px-3 py-2.5" : "space-y-1.5"}>
      <p className="text-sm text-ink-soft">
        {health.message}
        {hasData && problem && health.lastSuccessAt
          ? ` Figures below are from the last good import (${fmtDate(health.lastSuccessAt)}).`
          : ""}
      </p>
      {health.action && <p className="text-sm font-semibold text-ink">{health.action}</p>}
      {health.state === "not_connected" && (
        <Link to="/admin/traffic/settings" className="text-sm font-semibold text-gold hover:underline">
          Open Traffic Settings
        </Link>
      )}
      {(health.technical || health.missing.length > 0) && (
        <TechnicalDetails>
          {health.missing.length > 0 && <p>Missing server settings: {health.missing.join(", ")}</p>}
          {health.technical && <p>Last error: {health.technical}</p>}
        </TechnicalDetails>
      )}
    </div>
  );
}

export default function TrafficOverview() {
  const [days, setDays] = useState(28);
  const { data, error, loading, reload } = useTrafficApi<OverviewData>(`/overview?days=${days}`, [days]);
  const fp = data?.firstParty;
  const gaNoDelta = data?.ga4Coverage && !data.ga4Coverage.comparable ? NOT_COMPARABLE : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Website Traffic"
        title="Overview"
        description="Visitors, leads and sales from your own site, alongside Google Ads, Analytics and Search — in one place."
        actions={
          <>
            <RangePicker value={days} onChange={setDays} />
            <Button variant="secondary" size="sm" onClick={reload} disabled={loading}>
              <RefreshCw className={cn(loading && "animate-spin")} />
              {loading ? "Refreshing…" : "Refresh"}
            </Button>
          </>
        }
      />

      {error && <ErrorNotice message={error} />}

      {fp && !fp.trackingEnabled && (
        <Card className="border-gold/40 px-5 py-4 text-sm text-ink">
          Visit tracking is turned off, so no new visits are being recorded.{" "}
          <Link to="/admin/traffic/settings" className="font-semibold text-gold hover:underline">
            Turn it on in Traffic Settings
          </Link>
        </Card>
      )}

      {/* First-party KPIs */}
      {!data && loading ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : fp ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KpiTile label="Visitors" value={fmtNumber(fp.visitors.current)} delta={fp.visitors.delta} />
          <KpiTile label="Sessions" value={fmtNumber(fp.sessions.current)} delta={fp.sessions.delta} />
          <KpiTile label="Page views" value={fmtNumber(fp.pageviews.current)} delta={fp.pageviews.delta} />
          <KpiTile
            label="Avg. visit length"
            value={fmtDuration(fp.avgSessionSeconds.current)}
            delta={fp.avgSessionSeconds.delta}
          />
          <KpiTile
            label="All leads (incl. not tracked)"
            value={fmtNumber(fp.leads.current)}
            delta={fp.leads.delta}
            hint={`${fmtNumber(fp.leadsTracked)} with a tracked visit`}
          />
          <KpiTile
            label="All customers (incl. not tracked)"
            value={fmtNumber(fp.customers.current)}
            delta={fp.customers.delta}
            hint={`${fmtNumber(fp.customersTracked)} with a tracked visit`}
          />
          <KpiTile
            label="All revenue (incl. not tracked)"
            value={fmtMoney(fp.revenueCents.current)}
            delta={fp.revenueCents.delta}
            hint={`${fmtMoney(fp.revenueTrackedCents)} from tracked visits`}
          />
          <KpiTile
            label="Visitor to lead rate"
            value={fmtPct(fp.conversionRate.current)}
            delta={fp.conversionRate.delta}
            hint={
              fp.trackedVisitors > 0
                ? `${plural(fp.leadsTracked, "tracked lead")} from ${plural(fp.trackedVisitors, "tracked visitor")}`
                : "No tracked visitors in this range"
            }
          />
        </div>
      ) : null}

      {data && (
        <div className="grid gap-4 lg:grid-cols-3">
          <SectionCard
            className="lg:col-span-2"
            title="Visits per day"
            subtitle={`First-party sessions and visitors, ${data.timezone}`}
          >
            <div className="px-3 py-4">
              <TrendAreaChart
                data={data.daily}
                series={[
                  { key: "sessions", label: "Sessions", color: CHART_COLORS.plum },
                  { key: "visitors", label: "Visitors", color: CHART_COLORS.lilac },
                ]}
                emptyMessage="No visits recorded in this range yet. Visits appear once people accept analytics cookies on your site."
              />
            </div>
          </SectionCard>
          <SectionCard title="Channel mix" subtitle="Sessions by where people came from">
            <div className="px-3 py-4">
              <MiniBarChart
                data={data.channels.map((c) => ({ name: channelLabel(c.channel), sessions: c.sessions }))}
                dataKey="sessions"
                height={220}
                emptyMessage="No sessions in this range yet."
              />
            </div>
          </SectionCard>
        </div>
      )}

      {/* Google sources */}
      {data && (
        <div className="grid gap-4 md:grid-cols-3">
          <SourceCard title="Google Ads" icon={<Megaphone />} to="/admin/traffic/google-ads" health={data.health.ads}>
            <HealthNote health={data.health.ads} hasData={!!data.ads} />
            {data.ads && (
              <div className="grid grid-cols-2 gap-4">
                <MiniStat label="Spend" value={fmtMoney(data.ads.costCents.current, data.ads.currency ?? "USD")} delta={data.ads.costCents.delta} invert />
                <MiniStat label="Clicks" value={fmtNumber(data.ads.clicks.current)} delta={data.ads.clicks.delta} />
                <MiniStat label="Conversions" value={fmtNumber(data.ads.conversions.current)} delta={data.ads.conversions.delta} />
                <MiniStat label="Return on spend" value={data.ads.roas === null ? "—" : `${data.ads.roas.toFixed(2)}x`} />
              </div>
            )}
          </SourceCard>
          <SourceCard title="Google Analytics" icon={<BarChart3 />} to="/admin/traffic/analytics" health={data.health.ga4}>
            {data.ga4Coverage?.latestDate && data.ga4Coverage.endsBeforeRange ? (
              <p className="mb-3 text-xs text-ink-soft">
                Google Analytics data available through {fmtDate(data.ga4Coverage.latestDate)}.
              </p>
            ) : (
              <HealthNote health={data.health.ga4} hasData={!!data.ga4} />
            )}
            {data.ga4Coverage?.latestDate && data.ga4Coverage.endsBeforeRange && data.health.ga4.state !== "connected" && (
              <HealthNote health={data.health.ga4} hasData={!!data.ga4} />
            )}
            {data.ga4 && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <MiniStat label="Users" value={fmtNumber(data.ga4.users.current)} delta={data.ga4.users.delta} noDeltaReason={gaNoDelta} />
                  <MiniStat label="Sessions" value={fmtNumber(data.ga4.sessions.current)} delta={data.ga4.sessions.delta} noDeltaReason={gaNoDelta} />
                  <MiniStat label="Page views" value={fmtNumber(data.ga4.pageviews.current)} delta={data.ga4.pageviews.delta} noDeltaReason={gaNoDelta} />
                  <MiniStat label="Key events" value={fmtNumber(data.ga4.conversions.current)} delta={data.ga4.conversions.delta} noDeltaReason={gaNoDelta} />
                </div>
              </>
            )}
          </SourceCard>
          <SourceCard title="Organic Search" icon={<Search />} to="/admin/traffic/seo" health={data.health.gsc}>
            <HealthNote health={data.health.gsc} hasData={!!data.gsc} />
            {data.gsc && (
              <div className="grid grid-cols-2 gap-4">
                <MiniStat label="Clicks" value={fmtNumber(data.gsc.clicks.current)} delta={data.gsc.clicks.delta} />
                <MiniStat label="Impressions" value={fmtNumber(data.gsc.impressions.current)} delta={data.gsc.impressions.delta} />
                <MiniStat label="Click rate" value={fmtPct(data.gsc.ctr.current)} delta={data.gsc.ctr.delta} />
                <MiniStat
                  label="Avg. position"
                  value={data.gsc.position.current ? data.gsc.position.current.toFixed(1) : "—"}
                  delta={data.gsc.position.delta}
                  invert
                />
              </div>
            )}
          </SourceCard>
        </div>
      )}

      {data && (
        <div className="grid gap-4 lg:grid-cols-3">
          <SectionCard title="Top pages" subtitle="Page views">
            <RankedList
              rows={data.topPages.map((p) => ({ key: p.path, label: p.path, value: p.views }))}
              empty="No page views in this range yet."
            />
          </SectionCard>
          <SectionCard title="Top landing pages" subtitle="Sessions that started there">
            <RankedList
              rows={data.landingPages.map((p) => ({
                key: p.path,
                label: p.path,
                value: p.sessions,
                sub: p.conversions ? plural(p.conversions, "conversion") : undefined,
              }))}
              empty="No sessions in this range yet."
            />
          </SectionCard>
          <SectionCard title="Top sources" subtitle="Campaign source or referring site">
            <RankedList
              rows={data.topSources.map((s) => ({ key: s.source, label: s.source, value: s.sessions }))}
              empty="No sessions in this range yet."
            />
          </SectionCard>
        </div>
      )}

      {data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard
            title="Recently identified visitors"
            subtitle="Visitors matched to a contact when they filled in a form or bought"
            action={
              <Link to="/admin/traffic/visitors" className="text-sm font-semibold text-gold hover:underline">
                All visitors
              </Link>
            }
          >
            {data.recentIdentified.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-ink-soft">No visitors have been matched to a contact yet.</p>
            ) : (
              <ul className="divide-y divide-hairline/60">
                {data.recentIdentified.map((v) => (
                  <li key={v.visitorId} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <Link to={`/admin/traffic/visitors/${v.visitorId}`} className="font-semibold text-ink hover:text-gold">
                        {v.name || v.email || `Contact ${v.contactId}`}
                      </Link>
                      {v.email && v.name && <p className="truncate text-xs text-ink-soft">{v.email}</p>}
                    </div>
                    <div className="shrink-0 text-right text-xs text-ink-soft">
                      <p className="font-bold tabular-nums text-ink">{plural(v.sessions, "visit")}</p>
                      <p>{fmtDateTime(v.lastSeenAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
          <SectionCard
            title="Recent conversions"
            subtitle="Enquiries, sign-ups, bookings and purchases tied to a visit"
            action={
              <Link to="/admin/traffic/conversions" className="text-sm font-semibold text-gold hover:underline">
                All conversions
              </Link>
            }
          >
            {data.recentConversions.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-ink-soft">No conversions recorded yet.</p>
            ) : (
              <ul className="divide-y divide-hairline/60">
                {data.recentConversions.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2">
                        <Badge tone={c.kind === "purchase" ? "green" : "blue"}>{KIND_LABEL[c.kind] ?? c.kind}</Badge>
                        {c.visitorId ? (
                          <Link to={`/admin/traffic/visitors/${c.visitorId}`} className="truncate font-semibold text-ink hover:text-gold">
                            {c.name || c.email || "Visitor"}
                          </Link>
                        ) : (
                          <span className="truncate font-semibold text-ink">{c.name || c.email || "Unknown visitor"}</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-soft">
                        {channelLabel(c.channel)} · {fmtDateTime(c.occurredAt)}
                      </p>
                    </div>
                    {c.valueCents ? (
                      <span className="shrink-0 font-bold tabular-nums text-ink">{fmtMoney(c.valueCents, c.currency ?? "USD")}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { to: "/admin/traffic/visitors", label: "Visitor Intelligence", text: "Organisations and people visiting your site.", icon: <Users /> },
            { to: "/admin/traffic/attribution", label: "Lead Conversion", text: "Which channels bring leads and sales.", icon: <Globe /> },
            { to: "/admin/traffic/conversions", label: "Conversions", text: "Every tracked enquiry and sale.", icon: <ArrowUpRight /> },
            { to: "/admin/traffic/settings", label: "Traffic Settings", text: "Connections, tracking and syncs.", icon: <Settings2 /> },
          ].map((l) => (
            <Card key={l.to} className="transition-colors hover:border-gold/35">
              <Link to={l.to} className="flex items-start gap-3 rounded-2xl p-4">
                <span className="mt-0.5 text-ink-soft [&_svg]:size-4">{l.icon}</span>
                <span>
                  <span className="block font-display text-sm text-ink">{l.label}</span>
                  <span className="block text-xs text-ink-soft">{l.text}</span>
                </span>
              </Link>
            </Card>
          ))}
        </div>
      )}

      {data && (
        <p className="text-xs text-ink-soft">
          Last {data.days} days compared with the {data.days} days before. Leads, customers and revenue match Lead
          Conversion and include people with no tracked visit. Visitor to lead rate: {data.definitions.conversionRate}{" "}
          Updated {fmtDateTime(data.generatedAt)}.
        </p>
      )}
    </div>
  );
}
