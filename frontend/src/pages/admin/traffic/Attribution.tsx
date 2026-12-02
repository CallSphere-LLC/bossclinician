import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpRight, Compass, Info } from "lucide-react";
import { DataTable } from "@/pages/admin/ui/DataTable";
import { MiniBarChart, TrendAreaChart, CHART_COLORS } from "@/pages/admin/ui/Charts";
import { Button, Card, Chip, EmptyState, ErrorNotice, PageHeader, Skeleton, chipRowStyles } from "@/pages/admin/ui/primitives";
import {
  KpiTile,
  RangePicker,
  SectionCard,
  channelLabel,
  deltaRatio,
  fmtMoney,
  fmtNumber,
  fmtPct,
  plural,
  useTrafficApi,
} from "@/pages/admin/traffic/shared";

/**
 * Website Traffic → Lead conversion (attribution).
 *
 * Ported from the CallSphere admin's lead attribution view: where leads and
 * paying customers came from, with first-touch / last-touch credit. Leads,
 * customers and revenue are Boss's own records (leads, forms, quizzes, event
 * sign-ups, booked calls, paid orders); "where from" is first-party visitor
 * tracking. Anything without a recorded visit is shown as "Not tracked" rather
 * than spread across channels, so every table adds up to the funnel.
 */

type Model = "first" | "last";
type Dimension = "channel" | "source" | "medium" | "campaign" | "landing" | "referrer" | "company";

const DIMENSIONS: { key: Dimension; label: string }[] = [
  { key: "channel", label: "Channel" },
  { key: "source", label: "Source" },
  { key: "medium", label: "Medium" },
  { key: "campaign", label: "Campaign" },
  { key: "landing", label: "Landing page" },
  { key: "referrer", label: "Referrer" },
  { key: "company", label: "Organisation" },
];

interface RangeJson {
  days: number;
  start: string;
  end: string;
  previousStart: string;
  timeZone: string;
}

interface Funnel {
  visitors: number;
  sessions: number;
  engagedSessions: number;
  leads: number;
  customers: number;
  orders: number;
  revenueCents: number;
  offlineRevenueCents: number;
  rates: {
    engagedRate: number | null;
    visitorToLead: number | null;
    leadToCustomer: number | null;
    visitorToCustomer: number | null;
    revenuePerLeadCents: number | null;
    revenuePerVisitorCents: number | null;
  };
  tracking: { leadsTracked: number; customersTracked: number; revenueTrackedCents: number };
}

interface SummaryResponse {
  range: RangeJson;
  trackingReady: boolean;
  engagedSessionDefinition: string;
  funnel: Funnel;
  previous: Funnel;
  series: { date: string; sessions: number; leads: number; customers: number; revenueCents: number }[];
  leadsByKind: Record<string, number>;
}

interface BreakdownRow {
  key: string;
  sessions: number;
  visitors: number;
  engagedSessions: number;
  leads: number;
  customers: number;
  orders: number;
  revenueCents: number;
  conversionRate: number | null;
  revenuePerLeadCents: number | null;
}

interface BreakdownResponse {
  trackingReady: boolean;
  rows: BreakdownRow[];
}

interface QualityRow {
  key: string;
  leads: number;
  customers: number;
  leadToCustomer: number | null;
  revenueCents: number;
  revenuePerLeadCents: number | null;
  medianDaysToPurchase: number | null;
}

interface QualityResponse {
  definition: string;
  rows: QualityRow[];
}

interface LandingRow {
  path: string;
  sessions: number;
  visitors: number;
  engagedSessions: number;
  bounces: number;
  convertingSessions: number;
  conversionRate: number | null;
  bounceRate: number | null;
  leads: number;
  customers: number;
  revenueCents: number;
}

interface LandingResponse {
  definition: string;
  rows: LandingRow[];
}

interface Distribution {
  count: number;
  medianDays: number | null;
  buckets: { key: string; label: string; count: number }[];
}

interface TimeResponse {
  firstVisitToLead: Distribution;
  firstVisitToPurchase: Distribution;
  firstLeadToPurchase: Distribution;
}

const KIND_LABEL: Record<string, string> = {
  lead: "Enquiries",
  form: "Form replies",
  quiz: "Quizzes",
  signup: "Event sign-ups",
  booking: "Booked calls",
};

/** Numbers: body font, bold, tabular figures. */
function Num({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return <span className={muted ? "font-sans font-bold tabular-nums text-ink-soft" : "font-sans font-bold tabular-nums text-ink"}>{children}</span>;
}

function bucketLabel(key: string, dimension: Dimension): string {
  if (key === "(not tracked)") return "Not tracked";
  if (key === "(offline)") return "Offline / manual";
  if (dimension === "channel") return channelLabel(key);
  return key;
}

function days(value: number | null): string {
  if (value === null) return "—";
  if (value < 1) return `${Math.max(1, Math.round(value * 24))}h`;
  return `${value.toFixed(value < 10 ? 1 : 0)} days`;
}

export default function Attribution() {
  const [range, setRange] = useState(28);
  const [model, setModel] = useState<Model>("first");
  const [dimension, setDimension] = useState<Dimension>("channel");

  const summary = useTrafficApi<SummaryResponse>(`/attribution/summary?days=${range}`);
  const breakdown = useTrafficApi<BreakdownResponse>(
    `/attribution/breakdown?days=${range}&model=${model}&dimension=${dimension}`,
  );
  const quality = useTrafficApi<QualityResponse>(
    `/attribution/quality?days=${range}&model=${model}&dimension=${dimension}`,
  );
  const landing = useTrafficApi<LandingResponse>(`/attribution/landing-pages?days=${range}&model=${model}`);
  const timing = useTrafficApi<TimeResponse>(`/attribution/time-to-convert?days=${range}`);

  const f = summary.data?.funnel;
  const p = summary.data?.previous;
  const dimLabel = DIMENSIONS.find((d) => d.key === dimension)?.label ?? "Channel";

  const breakdownColumns = useMemo<ColumnDef<BreakdownRow, unknown>[]>(
    () => [
      {
        id: "key",
        accessorFn: (r) => bucketLabel(r.key, dimension),
        header: dimLabel,
        cell: ({ row }) => (
          <span className="block max-w-[22rem] truncate font-semibold text-ink" title={row.original.key}>
            {bucketLabel(row.original.key, dimension)}
          </span>
        ),
      },
      { accessorKey: "sessions", header: "Sessions", cell: ({ row }) => <Num>{fmtNumber(row.original.sessions)}</Num> },
      { accessorKey: "visitors", header: "Visitors", cell: ({ row }) => <Num>{fmtNumber(row.original.visitors)}</Num> },
      { accessorKey: "leads", header: "Leads", cell: ({ row }) => <Num>{fmtNumber(row.original.leads)}</Num> },
      {
        id: "conversionRate",
        accessorFn: (r) => r.conversionRate ?? -1,
        header: "Visitor → lead (tracked)",
        cell: ({ row }) => <Num muted>{fmtPct(row.original.conversionRate)}</Num>,
      },
      { accessorKey: "customers", header: "Customers", cell: ({ row }) => <Num>{fmtNumber(row.original.customers)}</Num> },
      { accessorKey: "revenueCents", header: "Revenue", cell: ({ row }) => <Num>{fmtMoney(row.original.revenueCents)}</Num> },
      {
        id: "revenuePerLead",
        accessorFn: (r) => r.revenuePerLeadCents ?? -1,
        header: "Revenue / lead",
        cell: ({ row }) => <Num muted>{fmtMoney(row.original.revenuePerLeadCents)}</Num>,
      },
    ],
    [dimension, dimLabel],
  );

  const qualityColumns = useMemo<ColumnDef<QualityRow, unknown>[]>(
    () => [
      {
        id: "key",
        accessorFn: (r) => bucketLabel(r.key, dimension),
        header: dimLabel,
        cell: ({ row }) => (
          <span className="block max-w-[22rem] truncate font-semibold text-ink" title={row.original.key}>
            {bucketLabel(row.original.key, dimension)}
          </span>
        ),
      },
      { accessorKey: "leads", header: "Leads", cell: ({ row }) => <Num>{fmtNumber(row.original.leads)}</Num> },
      { accessorKey: "customers", header: "Bought since", cell: ({ row }) => <Num>{fmtNumber(row.original.customers)}</Num> },
      {
        id: "leadToCustomer",
        accessorFn: (r) => r.leadToCustomer ?? -1,
        header: "Lead → purchase",
        cell: ({ row }) => <Num>{fmtPct(row.original.leadToCustomer)}</Num>,
      },
      { accessorKey: "revenueCents", header: "Revenue", cell: ({ row }) => <Num>{fmtMoney(row.original.revenueCents)}</Num> },
      {
        id: "revenuePerLead",
        accessorFn: (r) => r.revenuePerLeadCents ?? -1,
        header: "Revenue / lead",
        cell: ({ row }) => <Num muted>{fmtMoney(row.original.revenuePerLeadCents)}</Num>,
      },
      {
        id: "median",
        accessorFn: (r) => r.medianDaysToPurchase ?? -1,
        header: "Typical time to buy",
        cell: ({ row }) => <Num muted>{days(row.original.medianDaysToPurchase)}</Num>,
      },
    ],
    [dimension, dimLabel],
  );

  const landingColumns = useMemo<ColumnDef<LandingRow, unknown>[]>(
    () => [
      {
        accessorKey: "path",
        header: "Landing page",
        cell: ({ row }) => (
          <span className="block max-w-[22rem] truncate font-semibold text-ink" title={row.original.path}>
            {row.original.path}
          </span>
        ),
      },
      { accessorKey: "sessions", header: "Sessions", cell: ({ row }) => <Num>{fmtNumber(row.original.sessions)}</Num> },
      {
        id: "conversionRate",
        accessorFn: (r) => r.conversionRate ?? -1,
        header: "Conversion rate",
        cell: ({ row }) => <Num>{fmtPct(row.original.conversionRate)}</Num>,
      },
      {
        id: "bounceRate",
        accessorFn: (r) => r.bounceRate ?? -1,
        header: "Bounce rate",
        cell: ({ row }) => <Num muted>{fmtPct(row.original.bounceRate)}</Num>,
      },
      { accessorKey: "leads", header: "Leads", cell: ({ row }) => <Num>{fmtNumber(row.original.leads)}</Num> },
      { accessorKey: "customers", header: "Customers", cell: ({ row }) => <Num>{fmtNumber(row.original.customers)}</Num> },
      { accessorKey: "revenueCents", header: "Revenue", cell: ({ row }) => <Num>{fmtMoney(row.original.revenueCents)}</Num> },
    ],
    [],
  );

  const chartData = useMemo(
    () => (summary.data?.series ?? []).map((d) => ({ date: d.date, sessions: d.sessions, leads: d.leads, customers: d.customers })),
    [summary.data],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Website Traffic"
        title="Lead conversion"
        description="Where your leads and paying customers came from — from first visit to purchase. Revenue is paid orders, less refunds, without team or test accounts."
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link to="/admin/traffic/conversions">
              Every conversion <ArrowUpRight />
            </Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker value={range} onChange={setRange} />
        <div className={chipRowStyles} role="group" aria-label="Credit model">
          <Chip selected={model === "first"} onClick={() => setModel("first")}>
            First touch
          </Chip>
          <Chip selected={model === "last"} onClick={() => setModel("last")}>
            Last touch
          </Chip>
        </div>
      </div>

      <p className="flex items-start gap-2 text-xs text-ink-soft">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {model === "first"
          ? "First touch credits each lead and sale to the visit that first brought the person to the site."
          : "Last touch credits each lead and sale to the most recent visit before it, skipping direct visits when there was a better one (last non-direct)."}
      </p>

      {summary.error && <ErrorNotice message={summary.error} />}

      {summary.data && !summary.data.trackingReady && (
        <Card className="px-5 py-4 text-sm text-ink-soft">
          <p className="font-semibold text-ink">Visitor tracking isn't recording yet.</p>
          <p className="mt-1">
            Leads, customers and revenue below come straight from your records. Visitors, sessions and where people came
            from fill in once first-party tracking is switched on in Traffic Settings — until then every conversion shows as
            “Not tracked”.
          </p>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {!f || !p ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-28" />)
        ) : (
          <>
            <KpiTile label="Visitors" value={fmtNumber(f.visitors)} delta={deltaRatio(f.visitors, p.visitors)} hint={plural(f.sessions, "session")} />
            <KpiTile
              label="Engaged sessions"
              value={fmtNumber(f.engagedSessions)}
              delta={deltaRatio(f.engagedSessions, p.engagedSessions)}
              hint={`${fmtPct(f.rates.engagedRate)} of sessions`}
            />
            <KpiTile
              label="All leads (incl. not tracked)"
              value={fmtNumber(f.leads)}
              delta={deltaRatio(f.leads, p.leads)}
              hint={
                f.visitors > 0
                  ? `${fmtPct(f.rates.visitorToLead)} of tracked visitors became a lead`
                  : "Visitor to lead rate: — (no tracked visitors)"
              }
            />
            <KpiTile
              label="All customers (incl. not tracked)"
              value={fmtNumber(f.customers)}
              delta={deltaRatio(f.customers, p.customers)}
              hint={plural(f.orders, "order")}
            />
            <KpiTile
              label="All revenue (incl. not tracked)"
              value={fmtMoney(f.revenueCents)}
              delta={deltaRatio(f.revenueCents, p.revenueCents)}
              hint={`${fmtMoney(f.rates.revenuePerLeadCents)} per lead`}
            />
          </>
        )}
      </div>

      {f && summary.data && (
        <Card className="px-5 py-4 text-sm text-ink-soft">
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <span>
              <Num>{fmtNumber(f.tracking.leadsTracked)}</Num> of <Num>{fmtNumber(f.leads)}</Num> leads traced to a visit
            </span>
            <span>
              <Num>{fmtNumber(f.tracking.customersTracked)}</Num> of <Num>{fmtNumber(f.customers)}</Num> customers traced
            </span>
            <span>
              <Num>{fmtMoney(f.tracking.revenueTrackedCents)}</Num> of <Num>{fmtMoney(f.revenueCents)}</Num> revenue traced
            </span>
            {f.offlineRevenueCents > 0 && (
              <span>
                <Num>{fmtMoney(f.offlineRevenueCents)}</Num> recorded by hand or imported — no visit to credit
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {Object.entries(summary.data.leadsByKind).map(([kind, n]) => (
              <span key={kind}>
                {KIND_LABEL[kind] ?? kind}: <Num muted>{fmtNumber(n)}</Num>
              </span>
            ))}
            <span>Engaged session: {summary.data.engagedSessionDefinition}</span>
          </div>
        </Card>
      )}

      <SectionCard title="Sessions, leads and customers by day" subtitle="Leads and customers count people, on the day they first converted in this period.">
        <div className="px-3 py-4">
          {!summary.data ? (
            <Skeleton className="h-64" />
          ) : (
            <TrendAreaChart
              data={chartData}
              series={[
                { key: "sessions", label: "Sessions", color: CHART_COLORS.lilac },
                { key: "leads", label: "Leads", color: CHART_COLORS.plum },
                { key: "customers", label: "Customers", color: CHART_COLORS.green },
              ]}
              emptyMessage="No visits or conversions in this period yet."
            />
          )}
        </div>
      </SectionCard>

      <SectionCard
        title={`Leads and revenue by ${dimLabel.toLowerCase()}`}
        subtitle="This period: sessions by where each visit came from; leads, customers and revenue by the credited visit."
      >
        <div className="space-y-4 px-5 py-4">
          <div className={chipRowStyles} role="group" aria-label="Group by">
            {DIMENSIONS.map((d) => (
              <Chip key={d.key} selected={dimension === d.key} onClick={() => setDimension(d.key)}>
                {d.label}
              </Chip>
            ))}
          </div>
          {breakdown.error ? (
            <ErrorNotice message={breakdown.error} />
          ) : (
            <DataTable
              columns={breakdownColumns}
              data={breakdown.data?.rows ?? null}
              itemNoun={{ one: "row", many: "rows" }}
              minWidth="860px"
              emptyState={
                <EmptyState icon={<Compass />} title="Nothing in this period" description="Visits and conversions appear here as they happen." />
              }
            />
          )}
        </div>
      </SectionCard>

      <SectionCard
        title="Lead-source quality"
        subtitle={quality.data?.definition ?? "People who became a lead in this period, and what they bought afterwards."}
      >
        <div className="px-5 py-4">
          {quality.error ? (
            <ErrorNotice message={quality.error} />
          ) : (
            <DataTable
              columns={qualityColumns}
              data={quality.data?.rows ?? null}
              itemNoun={{ one: "source", many: "sources" }}
              minWidth="820px"
              emptyState={<EmptyState icon={<Compass />} title="No leads in this period" description="Try a longer range." />}
            />
          )}
        </div>
      </SectionCard>

      <SectionCard title="Conversion rate by landing page" subtitle={landing.data?.definition}>
        <div className="px-5 py-4">
          {landing.error ? (
            <ErrorNotice message={landing.error} />
          ) : (
            <DataTable
              columns={landingColumns}
              data={landing.data?.rows ?? null}
              searchPlaceholder="Search landing pages…"
              itemNoun={{ one: "page", many: "pages" }}
              minWidth="820px"
              emptyState={
                <EmptyState icon={<Compass />} title="No landing pages yet" description="Pages appear here once visits are being recorded." />
              }
            />
          )}
        </div>
      </SectionCard>

      <SectionCard title="Time to convert" subtitle="How long people take, measured from their first recorded visit or first lead.">
        {timing.error ? (
          <div className="px-5 py-4">
            <ErrorNotice message={timing.error} />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 px-5 py-4 lg:grid-cols-3">
            {(
              [
                ["First visit → lead", timing.data?.firstVisitToLead],
                ["First visit → purchase", timing.data?.firstVisitToPurchase],
                ["First lead → purchase", timing.data?.firstLeadToPurchase],
              ] as const
            ).map(([title, dist]) => (
              <div key={title}>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">{title}</h3>
                  {dist && (
                    <span className="text-xs text-ink-soft">
                      <Num muted>{plural(dist.count, "person", "people")}</Num> · typical <Num muted>{days(dist.medianDays)}</Num>
                    </span>
                  )}
                </div>
                {!dist ? (
                  <Skeleton className="h-44" />
                ) : (
                  <MiniBarChart
                    data={dist.count === 0 ? [] : dist.buckets.map((b) => ({ name: b.label, people: b.count }))}
                    dataKey="people"
                    height={180}
                    emptyMessage="Nothing to measure yet."
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
