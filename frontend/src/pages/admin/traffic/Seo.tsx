import { useMemo, useState, type ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router";
import { ExternalLink, FileSearch, Lightbulb, MousePointerClick, RefreshCw, Search, Send, TrendingUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, Button, Chip, ErrorNotice, Input, PageHeader, Select, Skeleton, chipRowStyles } from "@/pages/admin/ui/primitives";
import { TrendAreaChart, CHART_COLORS } from "@/pages/admin/ui/Charts";
import {
  KpiTile,
  NotConnected,
  RangePicker,
  SectionCard,
  deltaRatio,
  fmtDate,
  fmtDateTime,
  fmtNumber,
  fmtPct,
  trafficPost,
  useTrafficApi,
  GoogleError,
  TechnicalDetails,
  friendlyGoogleError,
} from "./shared";
import { AiCitationsTab, BacklinksTab } from "./SeoManage";

/**
 * Website Traffic → Organic search (SEO).
 *
 * Search Console performance (stored daily by the Search Console import, with a
 * 16-month backfill on first run), queries / pages / countries / devices, CTR
 * opportunities, index coverage from the URL Inspection API, sitemaps with
 * resubmit, the backlink tracker and AI citations. Tabs are addressed with
 * `?tab=` (and `/admin/traffic/seo/<tab>` also works), so links can point at one.
 *
 * Google panels never show estimated numbers: when the property or service
 * account is missing, or the account has not been granted access, the page
 * says exactly that.
 */

export type SeoTab =
  | "performance"
  | "queries"
  | "pages"
  | "opportunities"
  | "coverage"
  | "sitemaps"
  | "backlinks"
  | "citations";

const TABS: { id: SeoTab; label: string }[] = [
  { id: "performance", label: "Performance" },
  { id: "queries", label: "Queries" },
  { id: "pages", label: "Pages" },
  { id: "opportunities", label: "Opportunities" },
  { id: "coverage", label: "Index coverage" },
  { id: "sitemaps", label: "Sitemaps" },
  { id: "backlinks", label: "Backlinks" },
  { id: "citations", label: "AI citations" },
];

/* ---------------------------------------------------------------- types */

interface SiteAccess {
  ok: boolean;
  permissionLevel: string | null;
  error: string | null;
  needsGrant: boolean;
}

export interface SeoStatus {
  searchConsole: {
    configured: boolean;
    connected: boolean;
    siteUrl: string | null;
    serviceAccountEmail: string | null;
    missing: string[];
    access: SiteAccess | null;
  };
  aiCitations: { configured: boolean; missing: string[] };
  siteVerification: { configured: boolean; env: string };
}

interface NotConnectedPayload {
  connected: false;
  missing: string[];
  serviceAccountEmail: string | null;
}

interface MetricRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

interface Totals {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

interface SummaryPayload {
  connected: true;
  siteUrl: string;
  hasData: boolean;
  range: { start: string; end: string; prevStart: string; prevEnd: string } | null;
  totals: Totals | null;
  previous: Totals | null;
  series: { date: string; clicks: number; impressions: number; ctr: number; position: number }[];
  lastRun: {
    kind: string;
    status: string;
    startedAt: string;
    completedAt: string | null;
    rowsWritten: number;
    errorMessage: string | null;
  } | null;
  backfill: { target: string | null; cursor: string | null; completedAt: string | null } | null;
  sitemapCount: number;
}

interface BreakdownPayload {
  connected: true;
  range: { start: string; end: string } | null;
  rows: MetricRow[];
}

interface Opportunity extends MetricRow {
  expectedCtr: number;
  missedClicks: number;
}

interface OpportunitiesPayload {
  connected: true;
  range: { start: string; end: string } | null;
  criteria: { minImpressions: number; minPosition: number; maxPosition: number; ctrRatio: number };
  queries: Opportunity[];
  pages: Opportunity[];
}

interface CoverageRecord {
  url: string;
  verdict: string;
  coverageState: string;
  indexingState: string;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  error: string | null;
  inspectedAt: string;
}

interface CoveragePayload {
  connected: boolean;
  missing?: string[];
  serviceAccountEmail?: string | null;
  records: CoverageRecord[];
  total: number;
  page: number;
  pages: number;
  byVerdict: { verdict: string; count: number }[];
  byState: { state: string; count: number }[];
  crawls: {
    id: number;
    startedAt: string;
    completedAt: string | null;
    status: string;
    sitemapUrls: number;
    budget: number;
    inspectedUrls: number;
    errorUrls: number;
    quotaExhausted: boolean;
    triggeredBy: string;
    stopReason: string | null;
    errorMessage: string | null;
  }[];
  droppedFromSitemap: number;
}

interface SitemapRow {
  path: string;
  type: string | null;
  isPending: boolean | null;
  isSitemapsIndex: boolean | null;
  lastSubmitted: string | null;
  lastDownloaded: string | null;
  warnings: number | null;
  errors: number | null;
  contents: { type?: string; submitted?: string; indexed?: string }[];
  syncedAt: string;
}

type SitemapsPayload =
  | (NotConnectedPayload & { defaultSitemap: string })
  | { connected: true; siteUrl: string; defaultSitemap: string; sitemaps: SitemapRow[] };

/* -------------------------------------------------------------- helpers */

export const numCls = "font-sans font-bold tabular-nums";

function Num({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn(numCls, className)}>{children}</span>;
}

function fmtPos(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return "—";
  return v.toFixed(1);
}

function pathOnly(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || "/";
  } catch {
    return url;
  }
}

function errorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.";
}

function tabFromLocation(pathname: string, tabParam: string | null): SeoTab {
  if (tabParam && TABS.some((t) => t.id === tabParam)) return tabParam as SeoTab;
  const seg = pathname.split("/seo/")[1]?.split("/")[0];
  if (seg && TABS.some((t) => t.id === seg)) return seg as SeoTab;
  return "performance";
}

/** Plain metric table used by every breakdown. */
function MetricTable({
  rows,
  keyLabel,
  renderKey,
  empty,
}: {
  rows: MetricRow[];
  keyLabel: string;
  renderKey?: (key: string) => ReactNode;
  empty: string;
}) {
  if (rows.length === 0) return <p className="px-5 py-8 text-center text-sm text-ink-soft">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
            <th className="px-5 py-2.5 font-semibold">{keyLabel}</th>
            <th className="px-3 py-2.5 text-right font-semibold">Clicks</th>
            <th className="px-3 py-2.5 text-right font-semibold">Impressions</th>
            <th className="px-3 py-2.5 text-right font-semibold">CTR</th>
            <th className="px-5 py-2.5 text-right font-semibold">Avg. position</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-hairline/40 last:border-0">
              <td className="max-w-[28rem] truncate px-5 py-2.5 text-ink" title={r.key}>
                {renderKey ? renderKey(r.key) : r.key}
              </td>
              <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(r.clicks)}</Num></td>
              <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(r.impressions)}</Num></td>
              <td className="px-3 py-2.5 text-right"><Num>{fmtPct(r.ctr)}</Num></td>
              <td className="px-5 py-2.5 text-right"><Num>{fmtPos(r.position)}</Num></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PageLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-gold">
      {pathOnly(url)}
      <ExternalLink className="size-3 shrink-0 opacity-60" aria-hidden="true" />
    </a>
  );
}

function Loading() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-24" />
      <Skeleton className="h-64" />
    </div>
  );
}

/** The honest state for Search Console panels: not configured, or configured but not granted. */
function GscGate({ status, children }: { status: SeoStatus | null; children: ReactNode }) {
  if (!status) return <Loading />;
  const sc = status.searchConsole;
  if (!sc.configured) {
    return (
      <NotConnected
        service="Search Console"
        missing={sc.missing}
        serviceAccountEmail={sc.serviceAccountEmail}
        help={
          <TechnicalDetails>
            <p>
              Set the property (for example sc-domain:yourdomain.com) and the service-account JSON in the backend Secret, then
              add the service account as a user of the property in Search Console.
            </p>
          </TechnicalDetails>
        }
      />
    );
  }
  if (!sc.connected) {
    return (
      <NotConnected
        service="Search Console"
        title="Search Console needs access"
        message="Google hasn't granted Boss Clinician access to Search Console yet, so nothing can be imported."
        missing={[]}
        serviceAccountEmail={sc.serviceAccountEmail}
        help={
          <div className="space-y-1">
            <p className="font-semibold text-ink">
              Add {sc.serviceAccountEmail ?? "the Boss Clinician service account"} as a Full user in Search Console.
            </p>
            <p>
              In Search Console open <strong>{sc.siteUrl}</strong> → Settings → Users and permissions → Add user. Choose{" "}
              <strong>Full</strong> so sitemaps can be resubmitted from here.
            </p>
            {sc.access?.error && (
              <TechnicalDetails>
                <p>{sc.access.error}</p>
              </TechnicalDetails>
            )}
          </div>
        }
      />
    );
  }
  return <>{children}</>;
}

/* ------------------------------------------------------------- page */

export default function Seo() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tab = tabFromLocation(location.pathname, params.get("tab"));
  const [days, setDays] = useState(28);
  const status = useTrafficApi<SeoStatus>("/seo/status");

  const selectTab = (id: SeoTab) => {
    const next = new URLSearchParams(params);
    next.set("tab", id);
    setParams(next, { replace: true });
  };

  const showRange = tab === "performance" || tab === "queries" || tab === "pages" || tab === "opportunities";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Website Traffic"
        title="Organic search"
        description="How the site shows up in Google search, what is indexed, who links here and whether AI answer engines cite it."
        actions={showRange ? <RangePicker value={days} onChange={setDays} options={[7, 28, 90, 365]} /> : undefined}
      />

      <div className={cn(chipRowStyles, "border-b border-hairline/60 pb-4")} role="group" aria-label="Organic search sections">
        {TABS.map((t) => (
          <Chip key={t.id} selected={tab === t.id} onClick={() => selectTab(t.id)}>
            {t.label}
          </Chip>
        ))}
      </div>

      {status.error && <ErrorNotice message={status.error} />}

      {tab === "performance" && (
        <GscGate status={status.data}>
          <PerformanceTab days={days} />
        </GscGate>
      )}
      {tab === "queries" && (
        <GscGate status={status.data}>
          <BreakdownTab days={days} dim="queries" keyLabel="Query" />
        </GscGate>
      )}
      {tab === "pages" && (
        <GscGate status={status.data}>
          <BreakdownTab days={days} dim="pages" keyLabel="Page" renderKey={(k) => <PageLink url={k} />} />
        </GscGate>
      )}
      {tab === "opportunities" && (
        <GscGate status={status.data}>
          <OpportunitiesTab days={days} />
        </GscGate>
      )}
      {tab === "coverage" && (
        <GscGate status={status.data}>
          <CoverageTab />
        </GscGate>
      )}
      {tab === "sitemaps" && (
        <GscGate status={status.data}>
          <SitemapsTab />
        </GscGate>
      )}
      {tab === "backlinks" && <BacklinksTab />}
      {tab === "citations" && <AiCitationsTab status={status.data} />}
    </div>
  );
}

/* ------------------------------------------------------- performance */

function SyncButton({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {note && <span className="text-xs text-ink-soft">{note}</span>}
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setNote(null);
          try {
            const r = await trafficPost<{ queued: boolean; alreadyQueued: boolean }>("/seo/sync");
            setNote(r.alreadyQueued ? "An import is already queued." : "Import queued — figures refresh in a few minutes.");
            onDone?.();
          } catch (err) {
            setNote(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <RefreshCw className={cn(busy && "animate-spin")} /> Import now
      </Button>
    </div>
  );
}

function PerformanceTab({ days }: { days: number }) {
  const summary = useTrafficApi<SummaryPayload | NotConnectedPayload>(`/seo/summary?days=${days}`, [days]);
  const countries = useTrafficApi<BreakdownPayload | NotConnectedPayload>(`/seo/countries?days=${days}&limit=15`, [days]);
  const devices = useTrafficApi<BreakdownPayload | NotConnectedPayload>(`/seo/devices?days=${days}`, [days]);

  if (summary.error) return <ErrorNotice message={summary.error} />;
  const s = summary.data;
  if (!s) return <Loading />;
  if (!s.connected) return <NotConnected service="Search Console" missing={s.missing} serviceAccountEmail={s.serviceAccountEmail} />;

  const runLabel: Record<string, string> = { success: "Done", partial: "Partly done", failed: "Failed", running: "Running" };
  const syncLine = s.lastRun ? (
    <div className="space-y-1">
      <span>
        Last import {fmtDateTime(s.lastRun.completedAt ?? s.lastRun.startedAt)} ·{" "}
        <Badge
          tone={s.lastRun.status === "success" ? "green" : s.lastRun.status === "running" ? "blue" : "red"}
          className="whitespace-nowrap"
        >
          {runLabel[s.lastRun.status] ?? s.lastRun.status}
        </Badge>
      </span>
      {s.lastRun.errorMessage && <GoogleError raw={s.lastRun.errorMessage} className="text-red-300" />}
    </div>
  ) : (
    <span>No import has run yet. It runs automatically every morning; you can also import now.</span>
  );

  const backfill = s.backfill;
  const backfillLine = backfill
    ? backfill.completedAt
      ? `History loaded back to ${fmtDate(backfill.target)}.`
      : `Loading 16 months of history — reached ${fmtDate(backfill.cursor)} so far.`
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-soft">
        <div className="space-y-0.5">
          <div>{syncLine}</div>
          {backfillLine && <div>{backfillLine}</div>}
          {s.range && (
            <div>
              Showing {fmtDate(s.range.start)} – {fmtDate(s.range.end)} (Search Console data lags about two days).
            </div>
          )}
        </div>
        <SyncButton onDone={summary.reload} />
      </div>

      {!s.hasData || !s.totals ? (
        <SectionCard title="No Search Console data yet">
          <p className="px-5 py-6 text-sm text-ink-soft">
            The property is connected, but nothing has been stored yet. The first import also loads up to 16 months of
            history; figures appear here as soon as it writes its first day.
          </p>
        </SectionCard>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiTile
              label="Clicks"
              icon={<MousePointerClick />}
              value={fmtNumber(s.totals.clicks)}
              delta={deltaRatio(s.totals.clicks, s.previous?.clicks)}
            />
            <KpiTile
              label="Impressions"
              icon={<Search />}
              value={fmtNumber(s.totals.impressions)}
              delta={deltaRatio(s.totals.impressions, s.previous?.impressions)}
            />
            <KpiTile
              label="CTR"
              value={fmtPct(s.totals.ctr)}
              delta={deltaRatio(s.totals.ctr, s.previous?.ctr)}
            />
            <KpiTile
              label="Avg. position"
              icon={<TrendingUp />}
              value={fmtPos(s.totals.position)}
              delta={s.previous?.position ? deltaRatio(s.totals.position, s.previous.position) : null}
              invertDelta
              hint="lower is better"
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <SectionCard title="Clicks per day">
              <div className="px-3 py-4">
                <TrendAreaChart data={s.series} series={[{ key: "clicks", label: "Clicks", color: CHART_COLORS.plum }]} />
              </div>
            </SectionCard>
            <SectionCard title="Impressions per day">
              <div className="px-3 py-4">
                <TrendAreaChart
                  data={s.series}
                  series={[{ key: "impressions", label: "Impressions", color: CHART_COLORS.lilac }]}
                />
              </div>
            </SectionCard>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <SectionCard title="Countries" subtitle="Top 15 by clicks">
              {countries.data && countries.data.connected ? (
                <MetricTable
                  rows={countries.data.rows}
                  keyLabel="Country"
                  renderKey={(k) => k.toUpperCase()}
                  empty="No country data in this range."
                />
              ) : (
                <div className="p-5">{countries.error ? <ErrorNotice message={countries.error} /> : <Skeleton className="h-32" />}</div>
              )}
            </SectionCard>
            <SectionCard title="Devices">
              {devices.data && devices.data.connected ? (
                <MetricTable
                  rows={devices.data.rows}
                  keyLabel="Device"
                  renderKey={(k) => k.charAt(0) + k.slice(1).toLowerCase()}
                  empty="No device data in this range."
                />
              ) : (
                <div className="p-5">{devices.error ? <ErrorNotice message={devices.error} /> : <Skeleton className="h-32" />}</div>
              )}
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------- breakdowns */

function BreakdownTab({
  days,
  dim,
  keyLabel,
  renderKey,
}: {
  days: number;
  dim: "queries" | "pages";
  keyLabel: string;
  renderKey?: (k: string) => ReactNode;
}) {
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [sort, setSort] = useState("clicks");
  const path = `/seo/${dim}?days=${days}&limit=250&sort=${sort}${applied ? `&q=${encodeURIComponent(applied)}` : ""}`;
  const data = useTrafficApi<BreakdownPayload | NotConnectedPayload>(path, [path]);
  const d = data.data;

  return (
    <SectionCard
      title={dim === "queries" ? "Search queries" : "Pages"}
      subtitle={d && d.connected && d.range ? `${fmtDate(d.range.start)} – ${fmtDate(d.range.end)} · up to 250 rows` : undefined}
      action={
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(q.trim());
          }}
        >
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={dim === "queries" ? "Filter queries…" : "Filter pages…"}
            aria-label="Filter"
            className="h-10 w-56"
          />
          <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by" className="h-10 w-44">
            <option value="clicks">Most clicks</option>
            <option value="impressions">Most impressions</option>
            <option value="ctr">Highest CTR</option>
            <option value="position">Best position</option>
          </Select>
          <Button type="submit" size="sm" variant="secondary">
            Apply
          </Button>
        </form>
      }
    >
      {data.error ? (
        <div className="p-5">
          <ErrorNotice message={data.error} />
        </div>
      ) : !d ? (
        <div className="p-5">
          <Skeleton className="h-64" />
        </div>
      ) : !d.connected ? (
        <div className="p-5">
          <NotConnected service="Search Console" missing={d.missing} serviceAccountEmail={d.serviceAccountEmail} />
        </div>
      ) : (
        <MetricTable
          rows={d.rows}
          keyLabel={keyLabel}
          renderKey={renderKey}
          empty={applied ? "Nothing matches that filter in this range." : "No data stored for this range yet."}
        />
      )}
    </SectionCard>
  );
}

/* ---------------------------------------------------- opportunities */

function OpportunityTable({ rows, keyLabel, renderKey }: { rows: Opportunity[]; keyLabel: string; renderKey?: (k: string) => ReactNode }) {
  if (rows.length === 0) {
    return <p className="px-5 py-8 text-center text-sm text-ink-soft">Nothing qualifies in this range — a good sign, or too little data yet.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
            <th className="px-5 py-2.5 font-semibold">{keyLabel}</th>
            <th className="px-3 py-2.5 text-right font-semibold">Impressions</th>
            <th className="px-3 py-2.5 text-right font-semibold">Clicks</th>
            <th className="px-3 py-2.5 text-right font-semibold">CTR</th>
            <th className="px-3 py-2.5 text-right font-semibold">Typical CTR</th>
            <th className="px-3 py-2.5 text-right font-semibold">Position</th>
            <th className="px-5 py-2.5 text-right font-semibold">Clicks missed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-hairline/40 last:border-0">
              <td className="max-w-[24rem] truncate px-5 py-2.5 text-ink" title={r.key}>
                {renderKey ? renderKey(r.key) : r.key}
              </td>
              <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(r.impressions)}</Num></td>
              <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(r.clicks)}</Num></td>
              <td className="px-3 py-2.5 text-right"><Num className="text-red-300">{fmtPct(r.ctr)}</Num></td>
              <td className="px-3 py-2.5 text-right"><Num className="text-ink-soft">{fmtPct(r.expectedCtr)}</Num></td>
              <td className="px-3 py-2.5 text-right"><Num>{fmtPos(r.position)}</Num></td>
              <td className="px-5 py-2.5 text-right"><Num className="text-gold">~{fmtNumber(r.missedClicks)}</Num></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OpportunitiesTab({ days }: { days: number }) {
  const [minImpressions, setMinImpressions] = useState(50);
  const path = `/seo/opportunities?days=${days}&minImpressions=${minImpressions}`;
  const data = useTrafficApi<OpportunitiesPayload | NotConnectedPayload>(path, [path]);
  const d = data.data;
  if (data.error) return <ErrorNotice message={data.error} />;
  if (!d) return <Loading />;
  if (!d.connected) return <NotConnected service="Search Console" missing={d.missing} serviceAccountEmail={d.serviceAccountEmail} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-ink-soft">
          <Lightbulb className="mr-1 inline size-4 text-gold" aria-hidden="true" />
          Queries and pages that already rank on page one or two (average position {d.criteria.minPosition}–
          {d.criteria.maxPosition}) and are seen often, but are clicked well below the usual rate for that position. A
          sharper title and description is usually the fix. "Typical CTR" is an industry curve used only to rank
          these; every other number is measured.
        </p>
        <div className={chipRowStyles} role="group" aria-label="Minimum impressions">
          {[20, 50, 200, 1000].map((n) => (
            <Chip key={n} selected={minImpressions === n} onClick={() => setMinImpressions(n)}>
              {fmtNumber(n)}+ impressions
            </Chip>
          ))}
        </div>
      </div>
      <SectionCard title="Pages" subtitle="Rewrite the title tag and meta description first">
        <OpportunityTable rows={d.pages} keyLabel="Page" renderKey={(k) => <PageLink url={k} />} />
      </SectionCard>
      <SectionCard title="Queries" subtitle="Make sure the ranking page answers these in its title">
        <OpportunityTable rows={d.queries} keyLabel="Query" />
      </SectionCard>
    </div>
  );
}

/* --------------------------------------------------------- coverage */

function verdictTone(v: string): "green" | "red" | "gold" | "slate" {
  if (v === "PASS") return "green";
  if (v === "FAIL" || v === "ERROR") return "red";
  if (v === "NEUTRAL" || v === "PARTIAL") return "gold";
  return "slate";
}

function CoverageTab() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [verdict, setVerdict] = useState("");
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const path = `/seo/coverage?page=${page}${applied ? `&q=${encodeURIComponent(applied)}` : ""}${
    verdict ? `&verdict=${verdict}` : ""
  }${state ? `&state=${encodeURIComponent(state)}` : ""}`;
  const data = useTrafficApi<CoveragePayload>(path, [path]);
  const d = data.data;

  const indexed = useMemo(() => d?.byVerdict.find((v) => v.verdict === "PASS")?.count ?? 0, [d]);
  const total = useMemo(() => (d ? d.byVerdict.reduce((a, v) => a + v.count, 0) : 0), [d]);
  const lastCrawl = d?.crawls[0];

  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await trafficPost<{ alreadyQueued: boolean }>("/seo/coverage/run", { budget: 200 });
      setNote(r.alreadyQueued ? "A check is already queued." : "Check queued — up to 200 URLs, results appear as they come in.");
    } catch (err) {
      setNote(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (data.error) return <ErrorNotice message={data.error} />;
  if (!d) return <Loading />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-ink-soft">
          Every URL in the public sitemap is checked with Google's URL Inspection API — about 2,000 checks a day are
          allowed, so the daily job spends up to 400 and refreshes each result every two weeks.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {note && <span className="text-xs text-ink-soft">{note}</span>}
          <Button variant="secondary" size="sm" disabled={busy} onClick={run}>
            <FileSearch /> Check now
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="URLs checked" value={fmtNumber(total)} hint={lastCrawl ? `of ${fmtNumber(lastCrawl.sitemapUrls)} in sitemap` : undefined} />
        <KpiTile label="Indexed" value={fmtNumber(indexed)} hint={total ? fmtPct(indexed / total) : undefined} />
        <KpiTile label="Not indexed" value={fmtNumber(total - indexed)} />
        <KpiTile
          label="Last check"
          value={lastCrawl ? fmtDate(lastCrawl.startedAt) : "—"}
          hint={lastCrawl ? `${fmtNumber(lastCrawl.inspectedUrls)} inspected${lastCrawl.quotaExhausted ? " · quota reached" : ""}` : "not run yet"}
        />
      </div>

      {lastCrawl?.stopReason && (
        <div className="space-y-1 text-xs text-ink-soft">
          <p>
            Last check: {lastCrawl.errorMessage ? friendlyGoogleError(lastCrawl.errorMessage) : "finished."}
          </p>
          <TechnicalDetails>
            <p>
              Status {lastCrawl.status}: {lastCrawl.stopReason}
            </p>
            {lastCrawl.errorMessage && lastCrawl.errorMessage !== lastCrawl.stopReason && <p>{lastCrawl.errorMessage}</p>}
          </TechnicalDetails>
        </div>
      )}

      {d.byState.length > 0 && (
        <SectionCard title="Why pages are (not) indexed" subtitle="Google's coverage state, as last inspected">
          <ul className="divide-y divide-hairline/40">
            {d.byState.map((s) => (
              <li key={s.state} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                <button
                  type="button"
                  className={cn("text-left text-ink hover:text-gold", state === s.state && "text-gold")}
                  onClick={() => {
                    setState(state === s.state ? "" : s.state);
                    setPage(1);
                  }}
                >
                  {s.state}
                </button>
                <Num>{fmtNumber(s.count)}</Num>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <SectionCard
        title="Inspected URLs"
        subtitle={`${fmtNumber(d.total)} matching · not-indexed first${d.droppedFromSitemap ? ` · ${fmtNumber(d.droppedFromSitemap)} older results no longer in the sitemap are hidden` : ""}`}
        action={
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setApplied(q.trim());
              setPage(1);
            }}
          >
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter URLs…" aria-label="Filter URLs" className="h-10 w-52" />
            <Select
              value={verdict}
              onChange={(e) => {
                setVerdict(e.target.value);
                setPage(1);
              }}
              aria-label="Verdict"
              className="h-10 w-40"
            >
              <option value="">All verdicts</option>
              <option value="PASS">Indexed (pass)</option>
              <option value="NEUTRAL">Excluded (neutral)</option>
              <option value="FAIL">Error (fail)</option>
              <option value="ERROR">Check failed</option>
            </Select>
            <Button type="submit" size="sm" variant="secondary">
              Apply
            </Button>
          </form>
        }
      >
        {d.records.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">
            {total === 0 ? "No URL has been inspected yet. The daily check fills this in, or press Check now." : "Nothing matches these filters."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
                  <th className="px-5 py-2.5 font-semibold">URL</th>
                  <th className="px-3 py-2.5 font-semibold">Verdict</th>
                  <th className="px-3 py-2.5 font-semibold">Coverage</th>
                  <th className="px-3 py-2.5 font-semibold">Last crawled</th>
                  <th className="px-5 py-2.5 font-semibold">Checked</th>
                </tr>
              </thead>
              <tbody>
                {d.records.map((r) => (
                  <tr key={r.url} className="border-b border-hairline/40 align-top last:border-0">
                    <td className="max-w-[22rem] px-5 py-2.5 text-ink">
                      <div className="truncate" title={r.url}>
                        <PageLink url={r.url} />
                      </div>
                      {r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical && (
                        <p className="mt-0.5 truncate text-xs text-gold" title={r.googleCanonical}>
                          Google chose another canonical: {pathOnly(r.googleCanonical)}
                        </p>
                      )}
                      {r.error && <p className="mt-0.5 truncate text-xs text-red-300" title={r.error}>{friendlyGoogleError(r.error)}</p>}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={verdictTone(r.verdict)}>{r.verdict}</Badge>
                    </td>
                    <td className="px-3 py-2.5 text-ink-soft">
                      {r.coverageState}
                      {r.indexingState && r.indexingState !== "INDEXING_ALLOWED" && r.indexingState !== "ERROR" && (
                        <span className="block text-xs">{r.indexingState.replace(/_/g, " ").toLowerCase()}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-ink-soft">{r.lastCrawlTime ? fmtDate(r.lastCrawlTime) : "never"}</td>
                    <td className="px-5 py-2.5 text-ink-soft">{fmtDate(r.inspectedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d.pages > 1 && (
          <div className="flex items-center justify-between border-t border-hairline/60 px-5 py-3 text-xs text-ink-soft">
            <span>
              Page <Num>{d.page}</Num> of <Num>{d.pages}</Num>
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={page >= d.pages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/* --------------------------------------------------------- sitemaps */

function SitemapsTab() {
  const data = useTrafficApi<SitemapsPayload>("/seo/sitemaps");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const d = data.data;

  const act = async (kind: "refresh" | "resubmit", path?: string) => {
    setBusy(kind === "refresh" ? "refresh" : (path ?? "default"));
    setNote(null);
    try {
      if (kind === "refresh") {
        const r = await trafficPost<{ count: number }>("/seo/sitemaps/refresh");
        setNote(`Search Console lists ${fmtNumber(r.count)} sitemap${r.count === 1 ? "" : "s"}.`);
      } else {
        const r = await trafficPost<{ path: string }>("/seo/sitemaps/resubmit", path ? { path } : {});
        setNote(`Submitted ${r.path}. Google usually re-reads it within a day.`);
      }
      data.reload();
    } catch (err) {
      setNote(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (data.error) return <ErrorNotice message={data.error} />;
  if (!d) return <Loading />;
  if (!d.connected) return <NotConnected service="Search Console" missing={d.missing} serviceAccountEmail={d.serviceAccountEmail} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-ink-soft">
          The site's sitemap is generated from what is published: <code className="text-xs text-ink">{d.defaultSitemap}</code>.
          Resubmitting asks Google to read it again — useful after publishing several pages at once. Resubmitting needs
          Boss Clinician to be a Full user on the property in Search Console.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => act("refresh")}>
            <RefreshCw className={cn(busy === "refresh" && "animate-spin")} /> Refresh list
          </Button>
          <Button size="sm" disabled={busy !== null} onClick={() => act("resubmit")}>
            <Send /> Resubmit sitemap
          </Button>
        </div>
      </div>
      {note && <p className="text-sm text-ink-soft">{note}</p>}
      <SectionCard title="Sitemaps in Search Console">
        {d.sitemaps.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">
            Search Console has no sitemap on record for this property yet. Resubmit to add it.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
                  <th className="px-5 py-2.5 font-semibold">Sitemap</th>
                  <th className="px-3 py-2.5 font-semibold">Submitted</th>
                  <th className="px-3 py-2.5 font-semibold">Last read</th>
                  <th className="px-3 py-2.5 text-right font-semibold">URLs</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Issues</th>
                  <th className="px-5 py-2.5 text-right font-semibold" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {d.sitemaps.map((m) => {
                  const submitted = m.contents.reduce((a, c) => a + Number(c.submitted ?? 0), 0);
                  return (
                    <tr key={m.path} className="border-b border-hairline/40 last:border-0">
                      <td className="max-w-[22rem] truncate px-5 py-2.5 text-ink" title={m.path}>
                        {m.path}
                        <span className="ml-2 inline-flex gap-1 align-middle">
                          {m.isPending && <Badge tone="blue">pending</Badge>}
                          {m.isSitemapsIndex && <Badge tone="slate">index</Badge>}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-ink-soft">{fmtDateTime(m.lastSubmitted)}</td>
                      <td className="px-3 py-2.5 text-ink-soft">{fmtDateTime(m.lastDownloaded)}</td>
                      <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(submitted)}</Num></td>
                      <td className="px-3 py-2.5 text-right">
                        <Num className={cn((m.errors ?? 0) > 0 ? "text-red-300" : (m.warnings ?? 0) > 0 ? "text-gold" : "text-ink-soft")}>
                          {fmtNumber(m.errors ?? 0)} err · {fmtNumber(m.warnings ?? 0)} warn
                        </Num>
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => act("resubmit", m.path)}>
                          Resubmit
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
      <p className="text-xs text-ink-soft">
        IndexNow (Bing/Yandex instant pings) is not enabled: it needs a key file served from the site root, and the key
        cannot live in the public code repository.
      </p>
    </div>
  );
}
