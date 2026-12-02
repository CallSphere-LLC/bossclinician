import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, Building2, Compass, Info, Radar, UserRound, Users } from "lucide-react";
import { DataTable } from "@/pages/admin/ui/DataTable";
import { TrendAreaChart, CHART_COLORS } from "@/pages/admin/ui/Charts";
import {
  Badge,
  Card,
  Chip,
  EmptyState,
  ErrorNotice,
  Input,
  PageHeader,
  Select,
  Skeleton,
  chipRowStyles,
} from "@/pages/admin/ui/primitives";
import {
  KpiTile,
  RangePicker,
  SectionCard,
  channelLabel,
  deltaRatio,
  fmtDate,
  fmtDateTime,
  fmtDuration,
  fmtMoney,
  fmtNumber,
  fmtPct,
  plural,
  useTrafficApi,
} from "@/pages/admin/traffic/shared";

/**
 * Website Traffic → Visitors (visitor intelligence).
 *
 * Ported from the CallSphere admin's visitor intelligence. Everything here is
 * this site's own first-party measurement — visitors who allowed analytics —
 * so it works with no Google connection at all.
 *
 *   Overview   KPIs, trend, funnel, whether intent predicts outcomes, the
 *              opportunities worth acting on, where valuable visitors cluster
 *   Companies  organisations identified from the network a visit came from
 *              (identified from the network the visit came from); a lead, never a fact
 *   People     engaged visitors, scored for intent, with identity where the
 *              visitor told us who they are
 *   Sessions   the raw visits
 *
 * /admin/traffic/visitors/:visitorId is one visitor's journey.
 */

/* ------------------------------------------------------------------ types */

type Band = "hot" | "warm" | "cool" | "cold";
type Identity = "person" | "company" | "anonymous";

interface Signal {
  key: string;
  label: string;
  points: number;
  detail?: string;
}

interface Intent {
  score: number;
  band: Band;
  signals: Signal[];
}

interface Segment {
  key: string;
  label: string;
  visitors: number;
  salesReady: number;
  converted: number;
  purchasers: number;
  revenueCents: number;
  avgIntent: number;
}

interface Overview {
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
  trend: { date: string; visitors: number; sessions: number; pageViews: number; conversions: number; revenueCents: number }[];
  funnel: { key: string; label: string; value: number; description: string }[];
  conversionsByKind: { kind: string; count: number; valueCents: number; attributed: number }[];
  intentOutcomes: { band: Band; visitors: number; converted: number; purchasers: number; revenueCents: number }[];
  channels: Segment[];
  sources: Segment[];
  pages: Segment[];
  countries: Segment[];
  topPages: { path: string; views: number; visitors: number; avgSeconds: number }[];
  landingPages: { path: string; sessions: number; converted: number; bounceRate: number }[];
  referrers: { host: string; sessions: number }[];
  devices: { label: string; sessions: number }[];
  browsers: { label: string; sessions: number }[];
  opportunities: {
    visitorId: number;
    identityState: Identity;
    name: string;
    companyName: string | null;
    score: number;
    band: Band;
    lastSeenAt: string;
    lastPath: string | null;
    source: string;
    strongestSignal: string;
    nextAction: string;
    priority: "now" | "today" | "nurture";
  }[];
  leaks: { key: string; title: string; count: number; description: string; action: string; tab: "people" | "companies" }[];
  recentConversions: {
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
  }[];
  coverage: { personIdRate: number; companyIdRate: number; orgResolvedPct: number; attributedConversionRate: number };
}

interface VisitorRow {
  id: number;
  identityState: Identity;
  contactId: number | null;
  email: string | null;
  contactName: string | null;
  companyName: string | null;
  companyDomain: string | null;
  orgType: string | null;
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
  channel: string | null;
  channelLabel: string;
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
  intent: Intent;
}

interface PeopleResponse {
  days: number;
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
    countries: { label: string; count: number }[];
    orgTypes: { label: string; count: number }[];
    channels: { label: string; count: number }[];
  };
}

interface CompanyRow {
  key: string;
  companyName: string;
  companyDomain: string | null;
  orgType: string;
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
  topBand: Band;
  topPaths: string[];
  visitorIds: number[];
}

interface CompaniesResponse {
  rows: CompanyRow[];
  total: number;
  stats: { companies: number; visitors: number; knownPeople: number; pageViews: number; hotCompanies: number };
  networkMix: { orgType: string; visitors: number }[];
}

interface SessionRow {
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

interface JourneySession {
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

interface TimelineEvent {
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

interface VisitorDetail extends VisitorRow {
  sessionsList: JourneySession[];
  timeline: TimelineEvent[];
  orgReasons: string[];
  orgPtrHost: string | null;
}

/* ---------------------------------------------------------------- helpers */

const BAND_TONE: Record<Band, "red" | "gold" | "blue" | "slate"> = { hot: "red", warm: "gold", cool: "blue", cold: "slate" };
const BAND_LABEL: Record<Band, string> = { hot: "Hot", warm: "Warm", cool: "Cool", cold: "Cold" };

const ORG_TYPE_LABEL: Record<string, string> = {
  business: "Business",
  education: "Education",
  government: "Government",
  consumer_isp: "Home internet",
  mobile_carrier: "Mobile network",
  hosting: "Hosting / data centre (often bots or VPNs)",
  vpn_proxy: "VPN / proxy",
  unknown: "Unknown",
};

const KIND_LABEL: Record<string, string> = {
  lead: "Enquiry",
  form: "Form reply",
  quiz: "Quiz",
  booking: "Booked call",
  signup: "Mailing list",
  purchase: "Purchase",
};

function orgTypeLabel(t: string | null | undefined): string {
  return t ? (ORG_TYPE_LABEL[t] ?? t.replace(/_/g, " ")) : "—";
}

function kindLabel(k: string): string {
  return KIND_LABEL[k] ?? k.replace(/_/g, " ");
}

/** Figures: body font, bold, tabular — never the display serif. */
function Num({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-bold tabular-nums ${className}`}>{children}</span>;
}

function IntentBadge({ intent }: { intent: Intent }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Num className="w-7 text-right text-ink">{intent.score}</Num>
      <Badge tone={BAND_TONE[intent.band]}>{BAND_LABEL[intent.band]}</Badge>
    </span>
  );
}

function visitorName(r: Pick<VisitorRow, "contactName" | "email" | "companyName" | "id">): string {
  return r.contactName || r.email || r.companyName || `Visitor #${r.id}`;
}

function IdentityIcon({ state }: { state: Identity }) {
  const Icon = state === "person" ? UserRound : state === "company" ? Building2 : Radar;
  const label = state === "person" ? "Known contact" : state === "company" ? "Organisation match" : "Anonymous";
  return <Icon className="size-4 shrink-0 text-ink-soft" aria-label={label} />;
}

function Loading() {
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

function PlainTable({ head, children, minWidth = "520px" }: { head: string[]; children: ReactNode; minWidth?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead>
          <tr className="border-b border-hairline/60 text-left text-[0.72rem] uppercase tracking-[0.08em] text-ink-soft">
            {head.map((h, i) => (
              <th key={h} className={`px-5 py-2.5 font-semibold ${i > 0 ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline/40">{children}</tbody>
      </table>
    </div>
  );
}

function Td({ children, right = false, num = false, className = "" }: { children: ReactNode; right?: boolean; num?: boolean; className?: string }) {
  return <td className={`px-5 py-2.5 ${right ? "text-right tabular-nums" : ""} ${num ? "font-bold" : ""} ${className}`}>{children}</td>;
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="px-5 py-6 text-sm text-ink-soft">{children}</p>;
}

/* ------------------------------------------------------------------- page */

type Tab = "overview" | "companies" | "people" | "sessions";
const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "companies", label: "Organisations" },
  { key: "people", label: "People" },
  { key: "sessions", label: "Sessions" },
];

export default function Visitors() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "overview") as Tab;
  const daysParam = Number(params.get("days"));
  const days = [7, 28, 90, 365].includes(daysParam) ? daysParam : 28;

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Visitor Intelligence"
        description="Who is on your website, how interested they look, and what they did — from this site's own measurement of visitors who allowed analytics. No Google account needed."
        actions={<RangePicker value={days} onChange={(d) => set({ days: String(d) })} />}
      />
      <div className={chipRowStyles} role="tablist" aria-label="Visitor views">
        {TABS.map((t) => (
          <Chip key={t.key} role="tab" aria-selected={tab === t.key} selected={tab === t.key} onClick={() => set({ tab: t.key === "overview" ? null : t.key })}>
            {t.label}
          </Chip>
        ))}
      </div>
      {tab === "overview" && <OverviewTab days={days} onTab={(t) => set({ tab: t })} />}
      {tab === "companies" && <CompaniesTab days={days} />}
      {tab === "people" && <PeopleTab days={days} params={params} set={set} />}
      {tab === "sessions" && <SessionsTab days={days} />}
    </div>
  );
}

/* --------------------------------------------------------------- overview */

function SegmentTable({ title, subtitle, rows }: { title: string; subtitle: string; rows: Segment[] }) {
  return (
    <SectionCard title={title} subtitle={subtitle}>
      {rows.length === 0 ? (
        <Muted>Nothing in this period yet.</Muted>
      ) : (
        <PlainTable head={["", "Visitors", "Sales-ready", "Converted", "Revenue"]}>
          {rows.map((r) => (
            <tr key={r.key}>
              <Td className="max-w-[16rem] truncate text-ink">{r.label}</Td>
              <Td right>
                <Num>{fmtNumber(r.visitors)}</Num>
              </Td>
              <Td right num>{fmtNumber(r.salesReady)}</Td>
              <Td right num>{fmtNumber(r.converted)}</Td>
              <Td right num>{r.revenueCents > 0 ? fmtMoney(r.revenueCents) : "—"}</Td>
            </tr>
          ))}
        </PlainTable>
      )}
    </SectionCard>
  );
}

function OverviewTab({ days, onTab }: { days: number; onTab: (t: Tab) => void }) {
  const { data, error, loading } = useTrafficApi<Overview>(`/visitors/overview?days=${days}`, [days]);
  if (error) return <ErrorNotice message={error} />;
  if (!data) return loading ? <Loading /> : null;

  const c = data.current;
  if (!data.trackingStartedAt) {
    return (
      <EmptyState
        icon={<Compass />}
        title="No visits recorded yet"
        description="Visits appear here as soon as people who allowed analytics in the cookie banner browse the public site. Admin pages, the member area and signed-in staff are never measured."
      />
    );
  }

  const maxFunnel = Math.max(1, ...data.funnel.map((f) => f.value));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <KpiTile label="Visitors" value={fmtNumber(c.visitors)} delta={deltaRatio(c.visitors, data.previous.visitors)} hint={`${fmtNumber(c.newVisitors)} new`} />
        <KpiTile label="Sales-ready" value={fmtNumber(c.salesReadyVisitors)} hint="warm or hot intent" />
        <KpiTile label="Known people" value={fmtNumber(c.knownPeople)} hint={`${fmtPct(data.coverage.personIdRate, 1, false)} of visitors`} />
        <KpiTile label="Organisations" value={fmtNumber(c.identifiedCompanies)} hint="identified from the network" />
        <KpiTile label="Conversions" value={fmtNumber(c.conversions)} delta={deltaRatio(c.conversions, data.previous.conversions)} hint={`${fmtNumber(c.attributedConversions)} linked to a visit`} />
        <KpiTile
          label="Revenue from tracked visits"
          value={fmtMoney(c.attributedRevenueCents)}
          hint="Only purchases tied to a tracked visit. All revenue, including not tracked, is on the Overview."
        />
      </div>

      <SectionCard title="Demand and conversions" subtitle={`Daily, in ${data.timeZone}`}>
        <div className="px-3 py-4">
          <TrendAreaChart
            data={data.trend}
            series={[
              { key: "visitors", label: "Visitors", color: CHART_COLORS.plum },
              { key: "conversions", label: "Conversions", color: CHART_COLORS.green },
            ]}
          />
        </div>
      </SectionCard>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="From visit to purchase" subtitle="Each step is a subset of the one above.">
          <ul className="space-y-3 px-5 py-4">
            {data.funnel.map((f) => (
              <li key={f.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-ink">{f.label}</span>
                  <Num className="text-ink">{fmtNumber(f.value)}</Num>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(2, (f.value / maxFunnel) * 100)}%` }} />
                </div>
                <p className="mt-1 text-xs text-ink-soft">{f.description}</p>
              </li>
            ))}
          </ul>
        </SectionCard>

        <SectionCard title="Does intent predict outcomes?" subtitle="Engaged visitors by intent band, and what each band went on to do.">
          <PlainTable head={["Band", "Visitors", "Converted", "Bought", "Revenue"]}>
            {data.intentOutcomes.map((b) => (
              <tr key={b.band}>
                <Td>
                  <Badge tone={BAND_TONE[b.band]}>{BAND_LABEL[b.band]}</Badge>
                </Td>
                <Td right>
                  <Num>{fmtNumber(b.visitors)}</Num>
                </Td>
                <Td right num>
                  {fmtNumber(b.converted)} <span className="text-ink-soft">({b.visitors ? fmtPct(b.converted / b.visitors, 0) : "—"})</span>
                </Td>
                <Td right num>{fmtNumber(b.purchasers)}</Td>
                <Td right num>{b.revenueCents ? fmtMoney(b.revenueCents) : "—"}</Td>
              </tr>
            ))}
          </PlainTable>
        </SectionCard>
      </div>

      <SectionCard title="Opportunities to act on" subtitle="Highest intent first, known contacts and recent activity weighted up.">
        {data.opportunities.length === 0 ? (
          <Muted>No warm or hot visitors in this period yet.</Muted>
        ) : (
          <ul className="divide-y divide-hairline/40">
            {data.opportunities.map((o) => (
              <li key={o.visitorId} className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-5 py-3">
                <IdentityIcon state={o.identityState} />
                <div className="min-w-0 flex-1">
                  <Link to={`/admin/traffic/visitors/${o.visitorId}`} className="font-semibold text-ink hover:underline">
                    {o.name}
                  </Link>
                  {o.companyName && o.name !== o.companyName && <span className="text-ink-soft"> · {o.companyName}</span>}
                  <p className="text-xs text-ink-soft">
                    {o.strongestSignal} · {o.source} · last on {o.lastPath ?? "—"} · {fmtDateTime(o.lastSeenAt)}
                  </p>
                  <p className="mt-0.5 text-sm text-ink">{o.nextAction}</p>
                </div>
                <div className="flex items-center gap-2">
                  {o.priority === "now" && <Badge tone="red">Act now</Badge>}
                  {o.priority === "today" && <Badge tone="gold">Today</Badge>}
                  <IntentBadge intent={{ score: o.score, band: o.band, signals: [] }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {data.leaks.length > 0 && (
        <SectionCard title="Where interest is leaking" subtitle="Counts of engaged visitors in this period.">
          <ul className="divide-y divide-hairline/40">
            {data.leaks.map((l) => (
              <li key={l.key} className="flex flex-wrap items-center gap-4 px-5 py-3">
                <Num className="w-12 text-right text-lg text-ink">{fmtNumber(l.count)}</Num>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{l.title}</p>
                  <p className="text-xs text-ink-soft">{l.description}</p>
                </div>
                <button type="button" className="text-sm font-semibold text-gold hover:underline" onClick={() => onTab(l.tab)}>
                  {l.action}
                </button>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <SegmentTable title="Channels" subtitle="How engaged visitors first arrived" rows={data.channels} />
        <SegmentTable title="Sources" subtitle="The site or campaign behind the first visit" rows={data.sources} />
        <SegmentTable title="Pages" subtitle="Engaged visitors who viewed each page or section" rows={data.pages} />
        <SegmentTable title="Countries" subtitle="From the network's registry, or the CDN when present" rows={data.countries} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <SectionCard title="Top pages" subtitle="All consenting visitors">
          <PlainTable head={["Page", "Views", "Avg time"]} minWidth="360px">
            {data.topPages.map((p) => (
              <tr key={p.path}>
                <Td className="max-w-[14rem] truncate text-ink">{p.path}</Td>
                <Td right>
                  <Num>{fmtNumber(p.views)}</Num>
                </Td>
                <Td right num>{fmtDuration(p.avgSeconds)}</Td>
              </tr>
            ))}
          </PlainTable>
        </SectionCard>
        <SectionCard title="Landing pages" subtitle="Where visits start">
          <PlainTable head={["Page", "Visits", "Bounce"]} minWidth="360px">
            {data.landingPages.map((p) => (
              <tr key={p.path}>
                <Td className="max-w-[14rem] truncate text-ink">{p.path}</Td>
                <Td right>
                  <Num>{fmtNumber(p.sessions)}</Num>
                </Td>
                <Td right num>{fmtPct(p.bounceRate, 0, false)}</Td>
              </tr>
            ))}
          </PlainTable>
        </SectionCard>
        <SectionCard title="Referring sites" subtitle="Other sites that sent visits">
          {data.referrers.length === 0 ? (
            <Muted>No referring sites in this period.</Muted>
          ) : (
            <PlainTable head={["Site", "Visits"]} minWidth="300px">
              {data.referrers.map((r) => (
                <tr key={r.host}>
                  <Td className="max-w-[14rem] truncate text-ink">{r.host}</Td>
                  <Td right>
                    <Num>{fmtNumber(r.sessions)}</Num>
                  </Td>
                </tr>
              ))}
            </PlainTable>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="Recent conversions" subtitle="Enquiries, forms, quizzes, bookings, sign-ups and purchases">
          {data.recentConversions.length === 0 ? (
            <Muted>No conversions in this period.</Muted>
          ) : (
            <PlainTable head={["What", "Who", "From", "When"]} minWidth="520px">
              {data.recentConversions.map((r) => (
                <tr key={r.id}>
                  <Td className="text-ink">
                    {kindLabel(r.kind)}
                    {r.valueCents ? <Num className="ml-2">{fmtMoney(r.valueCents, (r.currency ?? "usd").toUpperCase())}</Num> : null}
                  </Td>
                  <Td right>
                    {r.visitorId ? (
                      <Link to={`/admin/traffic/visitors/${r.visitorId}`} className="hover:underline">
                        {r.contactName || r.email || `Visitor #${r.visitorId}`}
                      </Link>
                    ) : (
                      <span className="text-ink-soft">{r.contactName || r.email || "Not tracked"}</span>
                    )}
                  </Td>
                  <Td right>{r.source ?? (r.channel ? channelLabel(r.channel) : "—")}</Td>
                  <Td right className="whitespace-nowrap">
                    {fmtDateTime(r.occurredAt)}
                  </Td>
                </tr>
              ))}
            </PlainTable>
          )}
        </SectionCard>

        <SectionCard title="Data coverage" subtitle="How much of the picture this page can see">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 text-sm">
            {[
              ["People identified", fmtPct(data.coverage.personIdRate, 1, false)],
              ["Visitors from a named organisation", fmtPct(data.coverage.companyIdRate, 0, false)],
              ["Organisation identified for", `${fmtPct(data.coverage.orgResolvedPct, 0, false)} of visits`],
              ["Conversions linked to a visit", fmtPct(data.coverage.attributedConversionRate, 1, false)],
              ["Bounce rate", fmtPct(c.bounceRate, 1, false)],
              ["Average visit", fmtDuration(c.avgSessionSeconds)],
              ["Automated visits filtered", fmtNumber(c.botSessions)],
              ["Measuring since", fmtDate(data.trackingStartedAt)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-ink-soft">{k}</dt>
                <dd className="mt-0.5">
                  <Num className="text-ink">{v}</Num>
                </dd>
              </div>
            ))}
          </dl>
          <p className="flex gap-2 border-t border-hairline/60 px-5 py-3 text-xs text-ink-soft">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Only visitors who allowed analytics are counted, so these figures are lower than your real traffic. Addresses are stored shortened (to the network, not the device).
          </p>
        </SectionCard>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- companies */

function CompaniesTab({ days }: { days: number }) {
  const [orgType, setOrgType] = useState("all");
  const { data, error, loading } = useTrafficApi<CompaniesResponse>(
    `/visitors/companies?days=${days}&orgType=${encodeURIComponent(orgType)}&pageSize=200`,
    [days, orgType],
  );

  const columns = useMemo<ColumnDef<CompanyRow, unknown>[]>(
    () => [
      {
        id: "company",
        header: "Organisation",
        accessorFn: (r) => `${r.companyName} ${r.companyDomain ?? ""}`,
        cell: ({ row: { original: r } }) => (
          <div className="min-w-0">
            <Link to={`/admin/traffic/visitors/${r.visitorIds[0]}`} className="font-semibold text-ink hover:underline">
              {r.companyName}
            </Link>
            <p className="truncate text-xs text-ink-soft">
              {[r.companyDomain, orgTypeLabel(r.orgType), r.asn ? `AS${r.asn}` : null, r.country].filter(Boolean).join(" · ")}
            </p>
          </div>
        ),
      },
      { id: "intent", header: "Top intent", accessorFn: (r) => r.topIntent, cell: ({ row: { original: r } }) => <IntentBadge intent={{ score: r.topIntent, band: r.topBand, signals: [] }} /> },
      { id: "visitors", header: "Visitors", accessorFn: (r) => r.visitors, cell: ({ getValue }) => <Num>{fmtNumber(getValue() as number)}</Num> },
      { id: "known", header: "Known", accessorFn: (r) => r.knownPeople, cell: ({ getValue }) => <Num>{fmtNumber(getValue() as number)}</Num> },
      { id: "pages", header: "Pages", accessorFn: (r) => r.pageViews, cell: ({ getValue }) => <Num>{fmtNumber(getValue() as number)}</Num> },
      {
        id: "topPaths",
        header: "Read",
        accessorFn: (r) => r.topPaths.join(" "),
        cell: ({ row: { original: r } }) => <span className="line-clamp-2 text-xs text-ink-soft">{r.topPaths.join(", ") || "—"}</span>,
      },
      { id: "last", header: "Last seen", accessorFn: (r) => r.lastSeenAt, cell: ({ getValue }) => <span className="whitespace-nowrap">{fmtDateTime(getValue() as string)}</span> },
    ],
    [],
  );

  if (error) return <ErrorNotice message={error} />;
  if (!data) return loading ? <Loading /> : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Organisations" value={fmtNumber(data.stats.companies)} />
        <KpiTile label="Their visitors" value={fmtNumber(data.stats.visitors)} />
        <KpiTile label="Known people" value={fmtNumber(data.stats.knownPeople)} />
        <KpiTile label="Hot organisations" value={fmtNumber(data.stats.hotCompanies)} />
      </div>
      <Card className="flex gap-3 px-5 py-4 text-sm text-ink-soft">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          Organisations are identified from the network the visit came from, and named only when the match is confident. Home internet, mobile and VPN networks are never named. Treat a match as a lead to verify, not as a fact about a person.
        </p>
      </Card>
      <DataTable
        columns={columns}
        data={data.rows}
        searchPlaceholder="Search organisations…"
        itemNoun={{ one: "organisation", many: "organisations" }}
        minWidth="900px"
        initialPageSize={25}
        toolbar={
          <Select aria-label="Network type" value={orgType} onChange={(e) => setOrgType(e.target.value)} className="w-48">
            <option value="all">All network types</option>
            <option value="business">Business</option>
            <option value="education">Education</option>
            <option value="government">Government</option>
          </Select>
        }
        emptyState={
          <EmptyState
            icon={<Building2 />}
            title="No organisations matched yet"
            description="When visitors browse from a company, university or public-sector network, the organisation appears here."
          />
        }
      />
      {data.networkMix.length > 0 && (
        <SectionCard title="Network mix" subtitle="What kind of network engaged visitors browsed from">
          <PlainTable head={["Network", "Visitors"]} minWidth="300px">
            {data.networkMix.map((m) => (
              <tr key={m.orgType}>
                <Td className="text-ink">{orgTypeLabel(m.orgType)}</Td>
                <Td right>
                  <Num>{fmtNumber(m.visitors)}</Num>
                </Td>
              </tr>
            ))}
          </PlainTable>
        </SectionCard>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- people */

function PeopleTab({
  days,
  params,
  set,
}: {
  days: number;
  params: URLSearchParams;
  set: (patch: Record<string, string | null>) => void;
}) {
  const identity = params.get("identity") ?? "all";
  const band = params.get("band") ?? "all";
  const orgType = params.get("orgType") ?? "all";
  const country = params.get("country") ?? "all";
  const channel = params.get("channel") ?? "all";
  const converted = params.get("converted") ?? "all";
  const sort = params.get("sort") ?? "intent";
  const [q, setQ] = useState(params.get("q") ?? "");
  const query = new URLSearchParams({ days: String(days), identity, band, orgType, country, channel, converted, sort, q: params.get("q") ?? "", pageSize: "200" });
  const { data, error, loading } = useTrafficApi<PeopleResponse>(`/visitors/people?${query.toString()}`, [query.toString()]);

  const columns = useMemo<ColumnDef<VisitorRow, unknown>[]>(
    () => [
      {
        id: "who",
        header: "Visitor",
        accessorFn: (r) => visitorName(r),
        cell: ({ row: { original: r } }) => (
          <div className="flex min-w-0 items-start gap-2.5">
            <IdentityIcon state={r.identityState} />
            <div className="min-w-0">
              <Link to={`/admin/traffic/visitors/${r.id}`} className="font-semibold text-ink hover:underline">
                {visitorName(r)}
              </Link>
              <p className="truncate text-xs text-ink-soft">
                {[r.identityState === "person" ? r.companyName : orgTypeLabel(r.orgType), [r.city, r.country].filter(Boolean).join(", ") || null, r.device]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
        ),
      },
      { id: "intent", header: "Intent", accessorFn: (r) => r.intent.score, cell: ({ row: { original: r } }) => <IntentBadge intent={r.intent} /> },
      {
        id: "signal",
        header: "Why",
        accessorFn: (r) => r.intent.signals[0]?.label ?? "",
        cell: ({ row: { original: r } }) => <span className="line-clamp-2 text-xs text-ink-soft">{r.intent.signals.filter((s) => s.points > 0).slice(0, 2).map((s) => s.label).join(" · ") || "—"}</span>,
      },
      { id: "source", header: "First came from", accessorFn: (r) => r.sourceLabel, cell: ({ row: { original: r } }) => <span className="text-sm">{r.sourceLabel}</span> },
      { id: "pages", header: "Pages", accessorFn: (r) => r.pageViews, cell: ({ getValue }) => <Num>{fmtNumber(getValue() as number)}</Num> },
      { id: "visits", header: "Visits", accessorFn: (r) => r.sessions, cell: ({ getValue }) => <Num>{fmtNumber(getValue() as number)}</Num> },
      {
        id: "converted",
        header: "Converted",
        accessorFn: (r) => r.conversions,
        cell: ({ row: { original: r } }) =>
          r.conversions > 0 ? (
            <span className="text-xs text-ink">
              {r.conversionKinds.map(kindLabel).join(", ")}
              {r.revenueCents > 0 && <Num className="ml-1.5">{fmtMoney(r.revenueCents)}</Num>}
            </span>
          ) : (
            <span className="text-ink-soft">—</span>
          ),
      },
      { id: "last", header: "Last seen", accessorFn: (r) => r.lastSeenAt, cell: ({ getValue }) => <span className="whitespace-nowrap">{fmtDateTime(getValue() as string)}</span> },
    ],
    [],
  );

  const filter = (key: string, value: string) => set({ [key]: value === "all" ? null : value });

  return (
    <div className="space-y-6">
      {data && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KpiTile label="Visitors" value={fmtNumber(data.stats.visitors)} hint={`${fmtNumber(data.total)} engaged ${data.total === 1 ? "matches" : "match"} these filters`} />
          <KpiTile label="Hot right now" value={fmtNumber(data.stats.hotVisitors)} />
          <KpiTile label="Known people" value={fmtNumber(data.stats.knownPeople)} hint={`${fmtPct(data.stats.personIdRate, 1, false)} of visitors`} />
          <KpiTile label="Organisations" value={fmtNumber(data.stats.identifiedCompanies)} hint={`${fmtPct(data.stats.companyIdRate, 1, false)} of visitors`} />
        </div>
      )}
      <Card className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
        <form
          className="sm:col-span-2 lg:col-span-4"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: q.trim() || null });
          }}
        >
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, organisation, page or campaign — press Enter" aria-label="Search visitors" />
        </form>
        <Select aria-label="Identity" value={identity} onChange={(e) => filter("identity", e.target.value)}>
          <option value="all">Everyone</option>
          <option value="person">Known contacts</option>
          <option value="company">Organisation matches</option>
          <option value="anonymous">Anonymous</option>
        </Select>
        <Select aria-label="Intent" value={band} onChange={(e) => filter("band", e.target.value)}>
          <option value="all">Any intent</option>
          <option value="hot">Hot (70+)</option>
          <option value="warm">Warm (45–69)</option>
          <option value="cool">Cool (20–44)</option>
          <option value="cold">Cold (under 20)</option>
        </Select>
        <Select aria-label="Converted" value={converted} onChange={(e) => filter("converted", e.target.value)}>
          <option value="all">Converted or not</option>
          <option value="yes">Converted</option>
          <option value="no">Not converted</option>
        </Select>
        <Select aria-label="Sort" value={sort} onChange={(e) => set({ sort: e.target.value === "intent" ? null : e.target.value })}>
          <option value="intent">Highest intent</option>
          <option value="recent">Most recent</option>
          <option value="value">Most revenue</option>
          <option value="pageviews">Most pages</option>
          <option value="first_seen">Newest visitors</option>
        </Select>
        <Select aria-label="Channel" value={channel} onChange={(e) => filter("channel", e.target.value)}>
          <option value="all">All channels</option>
          {(data?.facets.channels ?? []).map((f) => (
            <option key={f.label} value={f.label}>
              {channelLabel(f.label)} ({f.count})
            </option>
          ))}
        </Select>
        <Select aria-label="Network type" value={orgType} onChange={(e) => filter("orgType", e.target.value)}>
          <option value="all">All networks</option>
          {(data?.facets.orgTypes ?? []).map((f) => (
            <option key={f.label} value={f.label}>
              {orgTypeLabel(f.label)} ({f.count})
            </option>
          ))}
        </Select>
        <Select aria-label="Country" value={country} onChange={(e) => filter("country", e.target.value)}>
          <option value="all">All countries</option>
          {(data?.facets.countries ?? []).map((f) => (
            <option key={f.label} value={f.label}>
              {f.label} ({f.count})
            </option>
          ))}
        </Select>
      </Card>
      {error && <ErrorNotice message={error} />}
      {!data && loading ? (
        <Loading />
      ) : (
        <DataTable
          columns={columns}
          data={data?.rows ?? null}
          itemNoun={{ one: "visitor", many: "visitors" }}
          minWidth="1040px"
          initialPageSize={25}
          countLabel={data ? `${plural(data.total, "engaged visitor")}${data.total > data.rows.length ? ` · showing the top ${fmtNumber(data.rows.length)}` : ""}` : undefined}
          emptyState={
            <EmptyState
              icon={<Users />}
              title="No visitors match"
              description="Engaged visitors — more than one page, real reading time, a click or a conversion — appear here. Try a wider date range or fewer filters."
            />
          }
        />
      )}
    </div>
  );
}

/* --------------------------------------------------------------- sessions */

function SessionsTab({ days }: { days: number }) {
  const { data, error, loading } = useTrafficApi<{ rows: SessionRow[]; total: number }>(`/visitors/sessions?days=${days}&pageSize=200`, [days]);
  const columns = useMemo<ColumnDef<SessionRow, unknown>[]>(
    () => [
      { id: "when", header: "Started", accessorFn: (r) => r.startedAt, cell: ({ getValue }) => <span className="whitespace-nowrap">{fmtDateTime(getValue() as string)}</span> },
      {
        id: "who",
        header: "Visitor",
        accessorFn: (r) => r.contactName ?? r.email ?? r.orgName ?? "",
        cell: ({ row: { original: r } }) =>
          r.visitorId ? (
            <Link to={`/admin/traffic/visitors/${r.visitorId}`} className="font-semibold text-ink hover:underline">
              {r.contactName || r.email || r.orgName || `Visitor #${r.visitorId}`}
            </Link>
          ) : (
            "—"
          ),
      },
      { id: "landing", header: "Landed on", accessorFn: (r) => r.landingPath ?? "", cell: ({ getValue }) => <span className="text-sm">{(getValue() as string) || "—"}</span> },
      { id: "channel", header: "Channel", accessorFn: (r) => r.channelLabel, cell: ({ row: { original: r } }) => <span>{r.referrerHost ? `${r.channelLabel} · ${r.referrerHost}` : r.channelLabel}</span> },
      { id: "pages", header: "Pages", accessorFn: (r) => r.pageviews, cell: ({ getValue }) => <Num>{fmtNumber(getValue() as number)}</Num> },
      { id: "duration", header: "Length", accessorFn: (r) => r.durationSeconds, cell: ({ getValue }) => <Num>{fmtDuration(getValue() as number)}</Num> },
      { id: "where", header: "Where", accessorFn: (r) => `${r.country ?? ""} ${r.device ?? ""}`, cell: ({ row: { original: r } }) => <span className="text-xs text-ink-soft">{[r.country, r.device, r.browser].filter(Boolean).join(" · ") || "—"}</span> },
      { id: "converted", header: "Converted", accessorFn: (r) => (r.converted ? 1 : 0), cell: ({ row: { original: r } }) => (r.converted ? <Badge tone="green">Yes</Badge> : <span className="text-ink-soft">—</span>) },
    ],
    [],
  );
  if (error) return <ErrorNotice message={error} />;
  if (!data) return loading ? <Loading /> : null;
  return (
    <DataTable
      columns={columns}
      data={data.rows}
      searchPlaceholder="Search these visits…"
      itemNoun={{ one: "visit", many: "visits" }}
      minWidth="980px"
      initialPageSize={25}
      countLabel={`${plural(data.total, "visit")}${data.total > data.rows.length ? ` · showing the latest ${fmtNumber(data.rows.length)}` : ""}`}
      emptyState={<EmptyState icon={<Compass />} title="No visits in this period" description="Visits from people who allowed analytics appear here as they happen." />}
    />
  );
}

/* ---------------------------------------------------------------- journey */

export function VisitorJourneyPage() {
  const { visitorId } = useParams();
  const id = Number(visitorId);
  const valid = Number.isInteger(id) && id > 0;
  const { data, error, loading } = useTrafficApi<VisitorDetail>(valid ? `/visitors/${id}` : null, [id]);

  const bySession = useMemo(() => {
    const map = new Map<number | null, TimelineEvent[]>();
    for (const e of data?.timeline ?? []) {
      const list = map.get(e.sessionId) ?? [];
      list.push(e);
      map.set(e.sessionId, list);
    }
    return map;
  }, [data]);

  const back = (
    <Link to="/admin/traffic/visitors?tab=people" className="inline-flex items-center gap-1.5 text-sm font-semibold text-gold hover:underline">
      <ArrowLeft className="size-4" aria-hidden="true" /> All visitors
    </Link>
  );

  if (!valid) return <div className="space-y-4">{back}<ErrorNotice message="That visitor link is not valid." /></div>;
  if (error) return <div className="space-y-4">{back}<ErrorNotice message={error} /></div>;
  if (!data) return loading ? <Loading /> : null;

  const d = data;
  const unscopedEvents = bySession.get(null) ?? [];
  return (
    <div className="space-y-6">
      {back}
      <PageHeader
        title={visitorName(d)}
        description={[
          d.identityState === "person" ? "Known contact" : d.identityState === "company" ? "Organisation match — verify before outreach" : "Anonymous visitor",
          `first seen ${fmtDateTime(d.firstSeenAt)}`,
          `last seen ${fmtDateTime(d.lastSeenAt)}`,
        ].join(" · ")}
        actions={d.contactId ? (
          <Link to={`/admin/contacts/${d.contactId}`} className="text-sm font-semibold text-gold hover:underline">
            Open contact
          </Link>
        ) : undefined}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <KpiTile label="Intent" value={<IntentBadge intent={d.intent} />} />
        <KpiTile label="Visits" value={fmtNumber(d.sessions)} hint={`${plural(d.activeDays, "different day")}`} />
        <KpiTile label="Pages" value={fmtNumber(d.pageViews)} />
        <KpiTile label="Reading time" value={fmtDuration(d.engagedSeconds)} hint={`max scroll ${fmtNumber(d.maxScrollPct)}%`} />
        <KpiTile
          label="Revenue from tracked visits"
          value={d.revenueCents > 0 ? fmtMoney(d.revenueCents) : "—"}
          hint={d.conversions ? plural(d.conversions, "conversion") : "no conversion yet"}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <SectionCard title="Why this score" subtitle="Every point, so the score can be checked" className="xl:col-span-1">
          <ul className="divide-y divide-hairline/40">
            {d.intent.signals.length === 0 && <li className="px-5 py-3 text-sm text-ink-soft">No signals yet.</li>}
            {d.intent.signals.map((s) => (
              <li key={s.key} className="flex items-start justify-between gap-3 px-5 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="text-ink">{s.label}</p>
                  {s.detail && <p className="truncate text-xs text-ink-soft">{s.detail}</p>}
                </div>
                <Num className={s.points > 0 ? "text-green-bright" : s.points < 0 ? "text-red-300" : "text-ink-soft"}>
                  {s.points > 0 ? `+${s.points}` : s.points}
                </Num>
              </li>
            ))}
            <li className="flex justify-between px-5 py-2.5 text-sm">
              <span className="font-semibold text-ink">Score</span>
              <Num className="text-ink">{d.intent.score}</Num>
            </li>
          </ul>
        </SectionCard>

        <SectionCard title="Who and where" subtitle="Identity is shown, never scored" className="xl:col-span-2">
          <dl className="grid gap-x-6 gap-y-3 px-5 py-4 text-sm sm:grid-cols-2">
            {(
              [
                ["Contact", d.contactName || d.email || "Not identified"],
                ["Organisation", d.companyName ? `${d.companyName}${d.companyDomain ? ` (${d.companyDomain})` : ""}` : "—"],
                ["Network", [orgTypeLabel(d.orgType), d.asn ? `AS${d.asn}` : null, d.asnOrg].filter(Boolean).join(" · ") || "—"],
                ["Match confidence", d.orgConfidence !== null ? `${d.orgConfidence}/100` : "—"],
                ["Location", [d.city, d.region, d.country].filter(Boolean).join(", ") || "—"],
                ["Device", [d.device, d.browser, d.os].filter(Boolean).join(" · ") || "—"],
                ["First came from", d.sourceLabel],
                ["First landing page", d.landingPath ?? "—"],
                ["Campaign", d.utmCampaign ?? "—"],
                ["Converted", d.conversionKinds.length ? d.conversionKinds.map(kindLabel).join(", ") : "Not yet"],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-ink-soft">{k}</dt>
                <dd className="mt-0.5 break-words text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {(d.orgReasons.length > 0 || d.orgPtrHost) && (
            <p className="border-t border-hairline/60 px-5 py-3 text-xs text-ink-soft">
              How the network was matched: {[d.orgPtrHost ? `reverse DNS ${d.orgPtrHost}` : null, ...d.orgReasons].filter(Boolean).join(" · ")}
            </p>
          )}
        </SectionCard>
      </div>

      <SectionCard title="Journey" subtitle="Each visit, newest first, with the pages and actions in order">
        {d.sessionsList.length === 0 ? (
          <Muted>No visits recorded.</Muted>
        ) : (
          <ol className="divide-y divide-hairline/50">
            {d.sessionsList.map((s) => {
              const events = bySession.get(s.id) ?? [];
              return (
                <li key={s.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-semibold text-ink">{fmtDateTime(s.startedAt)}</p>
                    <p className="text-xs text-ink-soft">
                      <Num>{fmtNumber(s.pageviews)}</Num> pages · <Num>{fmtDuration(s.durationSeconds)}</Num> · {s.sourceLabel}
                      {s.utm ? ` · ${s.utm}` : ""}
                      {s.converted ? " · converted" : ""}
                    </p>
                  </div>
                  <p className="text-xs text-ink-soft">{[s.device, s.location, s.orgName ?? (s.orgType ? orgTypeLabel(s.orgType) : null)].filter(Boolean).join(" · ")}</p>
                  {events.length > 0 && <Timeline events={events} />}
                </li>
              );
            })}
          </ol>
        )}
        {unscopedEvents.length > 0 && (
          <div className="border-t border-hairline/60 px-5 py-4">
            <p className="text-sm font-semibold text-ink">Outside a recorded visit</p>
            <Timeline events={unscopedEvents} />
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function Timeline({ events }: { events: TimelineEvent[] }) {
  return (
    <ul className="mt-3 space-y-1.5 border-l border-hairline/70 pl-4">
      {events.map((e, i) => (
        <li key={`${e.ts}-${i}`} className="relative text-sm">
          <span
            className={`absolute -left-[1.3rem] top-1.5 size-2 rounded-full ${
              e.kind === "conversion" ? "bg-green-bright" : e.kind === "event" ? "bg-gold" : "bg-white/40"
            }`}
            aria-hidden="true"
          />
          <span className="mr-2 text-xs tabular-nums text-ink-soft">{fmtDateTime(e.ts)}</span>
          {e.kind === "pageview" && (
            <>
              <span className="text-ink">{e.path}</span>
              {(e.seconds || e.scrollPct) ? (
                <span className="ml-2 text-xs text-ink-soft">
                  {e.seconds ? fmtDuration(e.seconds) : ""}
                  {e.seconds && e.scrollPct ? " · " : ""}
                  {e.scrollPct ? `${e.scrollPct}% scrolled` : ""}
                </span>
              ) : null}
            </>
          )}
          {e.kind === "event" && (
            <span className="text-ink">
              {e.title}
              {e.detail ? <span className="text-ink-soft"> — {e.detail}</span> : null}
              {e.path ? <span className="text-ink-soft"> on {e.path}</span> : null}
            </span>
          )}
          {e.kind === "conversion" && (
            <span className="font-semibold text-ink">
              {kindLabel((e.title ?? "").toLowerCase())}
              {e.valueCents ? <Num className="ml-2">{fmtMoney(e.valueCents)}</Num> : null}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
