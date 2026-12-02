import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Ban,
  CircleDollarSign,
  Loader2,
  MousePointerClick,
  PauseCircle,
  RefreshCw,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, Chip, ErrorNotice, PageHeader, Skeleton, chipRowStyles } from "@/pages/admin/ui/primitives";
import { CHART_COLORS, MiniBarChart, TrendAreaChart } from "@/pages/admin/ui/Charts";
import {
  KpiTile,
  NotConnected,
  RangePicker,
  SectionCard,
  deltaRatio,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  fmtNumber,
  fmtPct,
  trafficPost,
  useTrafficApi,
  plural,
  GoogleError,
  TechnicalDetails,
  friendlyGoogleError,
} from "@/pages/admin/traffic/shared";
import {
  Figure,
  ShareBars,
  Table,
  Td,
  Th,
  enumLabel,
  fmtConv,
  type AdsOutcome,
  type ConversionImportStatus,
  type SearchTerm,
} from "@/pages/admin/traffic/GoogleAdsShared";
import { GoogleAdsAgentPanel } from "@/pages/admin/traffic/GoogleAdsAgentPanel";

/**
 * Website Traffic → Google Ads.
 *
 * Outcome first: what the ad spend produced in real leads and revenue on this
 * site, beside Google's own numbers. Spend comes from the nightly sync of the
 * Google Ads account; leads and revenue come from first-party tracking (visits
 * that arrived by paid search or carried a Google click id). Nothing is
 * estimated — when Google Ads is not connected the page says exactly which
 * server settings are missing. Every figure uses the body font in bold with
 * tabular digits; money arrives from the server in cents.
 */

type Tab = "campaigns" | "keywords" | "terms" | "diagnostics" | "agent";

const TABS: { id: Tab; label: string }[] = [
  { id: "campaigns", label: "Campaigns" },
  { id: "keywords", label: "Keywords" },
  { id: "terms", label: "Search terms" },
  { id: "diagnostics", label: "Account health" },
  { id: "agent", label: "AI review & approvals" },
];

const ratio = (v: number | null) => (v == null ? "—" : `${v.toFixed(2)}×`);

const IMPORT_STATUS: Record<string, string> = { success: "done", partial: "partly done", failed: "failed", running: "running" };

export default function GoogleAds() {
  const [days, setDays] = useState(28);
  const [tab, setTab] = useState<Tab>("campaigns");
  const [syncing, setSyncing] = useState(false);
  const outcome = useTrafficApi<AdsOutcome>(`/google-ads?days=${days}`, [days]);
  const conv = useTrafficApi<ConversionImportStatus>("/google-ads/conversions");
  const data = outcome.data;

  async function syncNow() {
    setSyncing(true);
    try {
      const r = await trafficPost<{ status: string; rowsWritten: number; errors: string[] }>("/google-ads/sync", { lookbackDays: 30 });
      if (r.status === "success") toast.success(`Imported ${plural(r.rowsWritten, "row")} from Google Ads.`);
      else toast.warning(`The import didn't fully finish. ${friendlyGoogleError(r.errors[0]) ?? ""}`.trim());
      outcome.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The import failed.");
    } finally {
      setSyncing(false);
    }
  }

  const configured = data?.connection.configured ?? false;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Website Traffic"
        title="Google Ads"
        description="What the ad spend actually produced — spend, clicks and Google's conversions beside the leads and revenue this site recorded from paid visits."
        actions={
          <>
            <RangePicker value={days} onChange={setDays} />
            {configured && (
              <Button variant="secondary" size="sm" onClick={syncNow} disabled={syncing}>
                {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Import now
              </Button>
            )}
          </>
        }
      />

      {outcome.error && <ErrorNotice message={outcome.error} />}

      {!data && outcome.loading && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-[104px]" />
          ))}
        </div>
      )}

      {data && !configured && <NotConnectedView data={data} />}
      {data && configured && <ConnectedView data={data} tab={tab} setTab={setTab} onReload={outcome.reload} />}

      {data && <ConversionCard status={conv.data} onDone={conv.reload} />}
    </div>
  );
}

/* ================================================================ not connected */

function NotConnectedView({ data }: { data: AdsOutcome }) {
  const fp = data.firstParty;
  return (
    <>
      <NotConnected
        service="Google Ads"
        message="There is no Google Ads account linked to Boss Clinician yet. When you start running ads, ask your developer to connect it."
        missing={[]}
        help={
          <TechnicalDetails>
            {data.connection.missing.length > 0 && <p>Missing server settings: {data.connection.missing.join(", ")}</p>}
            <p>
              Needs an OAuth client and refresh token for the Google account that owns the ad account, a developer token from the
              Ads API Center, and the customer id (digits only), all in the backend's server secret. Optional:
              TRAFFIC_GOOGLE_ADS_LOGIN_CUSTOMER_ID (manager account) and TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID (offline
              conversion upload).
            </p>
          </TechnicalDetails>
        }
      />
      <SectionCard title="Paid visits this site recorded" subtitle="First-party tracking works without any Google access">
        {fp.available ? (
          <div className="grid grid-cols-2 gap-5 px-5 py-5 md:grid-cols-4">
            <Figure label="Paid visits" value={fmtNumber(fp.paidSessions)} />
            <Figure label="Paid visitors" value={fmtNumber(fp.paidVisitors)} />
            <Figure label="Leads from paid" value={fmtNumber(fp.leads)} />
            <Figure label="Revenue from paid" value={fmtMoney(fp.revenueCents)} />
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-ink-soft">{fp.note ?? "First-party tracking is not available yet."}</p>
        )}
      </SectionCard>
    </>
  );
}

/* =================================================================== connected */

function ConnectedView({
  data,
  tab,
  setTab,
  onReload,
}: {
  data: AdsOutcome;
  tab: Tab;
  setTab: (t: Tab) => void;
  onReload: () => void;
}) {
  const p = data.previous;
  const fp = data.firstParty;
  const serving = data.live.serving;
  const last = data.connection.lastSync;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
        {data.connection.customerIdMasked && <Badge tone="neutral">Account {data.connection.customerIdMasked}</Badge>}
        <span>
          {fmtDate(data.range.startDate)} – {fmtDate(data.range.endDate)}
        </span>
        <span aria-hidden>·</span>
        <span>
          {last
            ? `Last import ${IMPORT_STATUS[last.status] ?? "finished"} ${fmtDateTime(last.completedAt ?? last.startedAt)}`
            : "Not imported yet"}
        </span>
      </div>

      {!data.connection.hasSyncedData && (
        <Banner tone="info" icon={<RefreshCw />}>
          <b>No Google Ads data imported yet.</b> The nightly import pulls the last 30 days; press <b>Import now</b> to pull it
          immediately.
          {last?.errorMessage && <GoogleError raw={last.errorMessage} className="mt-1" />}
        </Banner>
      )}
      {last?.status === "failed" && data.connection.hasSyncedData && (
        <Banner tone="bad" icon={<AlertTriangle />}>
          <b>The last import failed</b> — figures below may be out of date.
          <GoogleError raw={last.errorMessage} className="mt-1" />
        </Banner>
      )}
      {data.live.error && (
        <Banner tone="warn" icon={<AlertTriangle />}>
          <b>Some live account details could not be read</b> (spend figures above are unaffected).
          <GoogleError raw={data.live.error} className="mt-1" />
        </Banner>
      )}
      {serving && serving.status !== "ENABLED" && (
        <Banner tone="bad" icon={<PauseCircle />}>
          <b>No campaign is running right now ({enumLabel(serving.status)}).</b> Everything below describes past delivery.
          {serving.reasons.length > 0 && <> Google reports: {serving.reasons.map(enumLabel).join(", ")}.</>}
        </Banner>
      )}
      {data.trackingHealth.status === "broken" && (
        <Banner tone="warn" icon={<AlertTriangle />}>
          <b>Conversion tracking gap.</b> {data.trackingHealth.note} Leads and revenue below come from this site's own records.
        </Banner>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Spend" value={fmtMoney(data.spendCents)} delta={deltaRatio(data.spendCents, p.spendCents)} hint={`vs ${fmtMoney(p.spendCents)}`} icon={<CircleDollarSign />} />
        <KpiTile label="Clicks" value={fmtNumber(data.clicks)} delta={deltaRatio(data.clicks, p.clicks)} hint={`${fmtMoney(data.avgCpcCents)} avg CPC`} icon={<MousePointerClick />} />
        <KpiTile label="Impressions" value={fmtNumber(data.impressions)} delta={deltaRatio(data.impressions, p.impressions)} hint={`${fmtPct(data.ctr, 2)} CTR`} />
        <KpiTile
          label="Search impression share"
          value={data.impressionShare ? fmtPct(data.impressionShare.search, 0) : "—"}
          hint={data.impressionShare ? `${fmtPct(data.impressionShare.lostBudget, 0)} lost to budget · ${fmtPct(data.impressionShare.lostRank, 0)} to rank` : "Search campaigns only"}
        />
        <KpiTile
          label="Google conversions"
          value={fmtConv(data.adsConversions)}
          delta={deltaRatio(data.adsConversions, p.adsConversions)}
          hint={data.allConversions > data.adsConversions ? `${fmtConv(data.allConversions)} recorded, not all counted` : `${fmtMoney(data.cpaCents)} per conversion`}
        />
        <KpiTile
          label="Leads from paid visits"
          value={fp.available ? fmtNumber(fp.leads) : "—"}
          delta={fp.available ? deltaRatio(fp.leads, p.leads) : null}
          hint={fp.available ? `${fmtMoney(data.costPerLeadCents)} per lead` : fp.note}
        />
        <KpiTile
          label="Revenue from paid visits"
          value={fp.available ? fmtMoney(fp.revenueCents) : "—"}
          delta={fp.available ? deltaRatio(fp.revenueCents, p.revenueCents) : null}
          hint={fp.available ? `${plural(fp.purchases, "purchase")} · ${fmtMoney(data.costPerPurchaseCents)} each` : undefined}
        />
        <KpiTile label="Return on ad spend" value={ratio(data.roas)} hint="Paid-visit revenue ÷ spend" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Spend and revenue by day" subtitle="Google Ads spend vs revenue from paid visits">
          <div className="px-3 py-4">
            <TrendAreaChart
              data={data.daily}
              currency
              series={[
                { key: "costCents", label: "Spend", color: CHART_COLORS.gold },
                { key: "revenueCents", label: "Revenue", color: CHART_COLORS.green },
              ]}
              emptyMessage="No spend in this range yet."
            />
          </div>
        </SectionCard>
        <SectionCard title="Clicks, paid visits and leads" subtitle="Ad clicks vs what this site tracked">
          <div className="px-3 py-4">
            <TrendAreaChart
              data={data.daily}
              series={[
                { key: "clicks", label: "Ad clicks", color: CHART_COLORS.gold },
                { key: "paidSessions", label: "Paid visits", color: CHART_COLORS.lilac },
                { key: "leads", label: "Leads", color: CHART_COLORS.green },
              ]}
              emptyMessage="No clicks in this range yet."
            />
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Paid funnel" subtitle="Clicks to purchases, with the cost of each step" className="lg:col-span-2">
          <FunnelBars funnel={data.funnel} />
        </SectionCard>
        <SectionCard title="Where impressions are lost">
          {data.impressionShare ? (
            <div className="space-y-4 px-5 py-5">
              <StackedShare
                parts={[
                  { label: "Won", value: data.impressionShare.search, className: "bg-gold" },
                  { label: "Lost to budget", value: data.impressionShare.lostBudget, className: "bg-red-400/80" },
                  { label: "Lost to rank", value: data.impressionShare.lostRank, className: "bg-white/25" },
                ]}
              />
              <div className="grid grid-cols-2 gap-4">
                <Figure label="Top of page" value={fmtPct(data.impressionShare.top, 0)} />
                <Figure label="Absolute top" value={fmtPct(data.impressionShare.absTop, 0)} />
              </div>
              <p className="text-xs text-ink-soft">
                {data.impressionShare.lostRank > data.impressionShare.lostBudget
                  ? "More is lost to ad rank than to budget — bids and quality are the constraint, not spend."
                  : "More is lost to budget than to rank — a higher cap would buy more volume (cut waste first)."}
              </p>
            </div>
          ) : (
            <p className="px-5 py-6 text-sm text-ink-soft">No impression-share data in this range (Search campaigns only).</p>
          )}
        </SectionCard>
      </div>

      <div className={chipRowStyles} role="group" aria-label="Google Ads detail">
        {TABS.map((t) => (
          <Chip key={t.id} selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </Chip>
        ))}
      </div>

      {tab === "campaigns" && <CampaignsTable data={data} />}
      {tab === "keywords" && (
        <div className="space-y-4">
          <KeywordsTable data={data} />
          <ClickKeywordsTable data={data} />
        </div>
      )}
      {tab === "terms" && <SearchTermsTable data={data} onProposed={onReload} />}
      {tab === "diagnostics" && <Diagnostics data={data} />}
      {tab === "agent" && <GoogleAdsAgentPanel days={data.range.days} aiAvailable={data.spendCents > 0 || data.campaigns.length > 0 || fp.available} />}
    </>
  );
}

/* ====================================================================== pieces */

function Banner({ tone, icon, children }: { tone: "info" | "warn" | "bad"; icon: ReactNode; children: ReactNode }) {
  const cls =
    tone === "bad"
      ? "border-red-400/30 bg-red-500/10 text-red-200"
      : tone === "warn"
        ? "border-gold/35 bg-gold/[0.08] text-ink"
        : "border-hairline bg-white/[0.03] text-ink";
  return (
    <div role="status" className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${cls}`}>
      <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>
      <div>{children}</div>
    </div>
  );
}

function StackedShare({ parts }: { parts: { label: string; value: number; className: string }[] }) {
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-white/[0.06]">
        {parts.map((p) => (
          <div key={p.label} className={p.className} style={{ width: `${Math.max(0, Math.min(1, p.value)) * 100}%` }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span className={`size-2 rounded-full ${p.className}`} />
            {p.label} <b className="font-sans font-semibold tabular-nums text-ink">{fmtPct(p.value, 0)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FunnelBars({ funnel }: { funnel: AdsOutcome["funnel"] }) {
  const max = Math.max(1, ...funnel.map((f) => f.value));
  return (
    <ul className="space-y-3 px-5 py-5">
      {funnel.map((f) => (
        <li key={f.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-ink-soft">{f.label}</span>
            <span className="font-sans font-semibold tabular-nums text-ink">
              {fmtNumber(f.value)}
              {f.costPerCents != null && <span className="ml-2 text-xs font-normal text-ink-soft">{fmtMoney(f.costPerCents)} each</span>}
            </span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-white/[0.06]">
            <div className="h-2 rounded-full bg-gold/80" style={{ width: `${(f.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function CampaignsTable({ data }: { data: AdsOutcome }) {
  return (
    <SectionCard title="Campaigns" subtitle="By spend in this range">
      {data.campaigns.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-soft">No campaign delivered in this range.</p>
      ) : (
        <Table minWidth="860px">
          <thead>
            <tr>
              <Th>Campaign</Th>
              <Th>Status</Th>
              <Th right>Spend</Th>
              <Th right>Clicks</Th>
              <Th right>Impr.</Th>
              <Th right>CTR</Th>
              <Th right>Avg CPC</Th>
              <Th right>Conv.</Th>
              <Th right>Cost / conv.</Th>
              <Th right>Impr. share</Th>
            </tr>
          </thead>
          <tbody>
            {data.campaigns.map((c) => (
              <tr key={c.id}>
                <Td>
                  <span className="font-medium">{c.name || c.id}</span>
                  <span className="block text-xs text-ink-soft">{enumLabel(c.channel)}</span>
                </Td>
                <Td>
                  <Badge tone={c.status === "ENABLED" ? "green" : c.status === "PAUSED" ? "gold" : "slate"}>{enumLabel(c.status)}</Badge>
                </Td>
                <Td num>{fmtMoney(c.costCents)}</Td>
                <Td num>{fmtNumber(c.clicks)}</Td>
                <Td num>{fmtNumber(c.impressions)}</Td>
                <Td num>{fmtPct(c.ctr, 2)}</Td>
                <Td num>{fmtMoney(c.avgCpcCents)}</Td>
                <Td num>{fmtConv(c.conversions)}</Td>
                <Td num>{fmtMoney(c.cpaCents)}</Td>
                <Td num>{c.impressionShare == null ? "—" : fmtPct(c.impressionShare, 0)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </SectionCard>
  );
}

function KeywordsTable({ data }: { data: AdsOutcome }) {
  const bids = new Map(data.live.bids.map((b) => [`${b.text}|${b.matchType}`, b]));
  return (
    <SectionCard title="Keywords" subtitle="By spend; bid vs Google's top-of-page estimate where available">
      {data.keywords.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-soft">No keyword data in this range.</p>
      ) : (
        <Table minWidth="900px">
          <thead>
            <tr>
              <Th>Keyword</Th>
              <Th>Match</Th>
              <Th right>Quality</Th>
              <Th right>Spend</Th>
              <Th right>Clicks</Th>
              <Th right>Conv.</Th>
              <Th right>Bid</Th>
              <Th right>Top of page</Th>
              <Th>Weakest lever</Th>
            </tr>
          </thead>
          <tbody>
            {data.keywords.map((k) => {
              const b = bids.get(`${k.text}|${k.matchType ?? ""}`);
              const short = b?.bidCents != null && b.topOfPageCpcCents != null && b.bidCents < b.topOfPageCpcCents;
              const weakest = b
                ? ([
                    ["Landing page", b.landingPageExperience],
                    ["Ad relevance", b.adRelevance],
                    ["Expected CTR", b.expectedCtr],
                  ] as const).find(([, g]) => g === "BELOW_AVERAGE")
                : undefined;
              const qs = k.qualityScore;
              return (
                <tr key={`${k.adGroupId}-${k.criterionId}`}>
                  <Td>
                    <span className="font-medium">{k.text}</span>
                    <span className="block text-xs text-ink-soft">
                      {k.campaignName} · {k.adGroupName}
                    </span>
                  </Td>
                  <Td>{enumLabel(k.matchType)}</Td>
                  <Td num>
                    {qs == null ? "—" : <Badge tone={qs >= 7 ? "green" : qs >= 4 ? "gold" : "red"}>{qs}/10</Badge>}
                  </Td>
                  <Td num>{fmtMoney(k.costCents)}</Td>
                  <Td num>{fmtNumber(k.clicks)}</Td>
                  <Td num>{fmtConv(k.conversions)}</Td>
                  <Td num className={short ? "text-red-300" : undefined}>{fmtMoney(b?.bidCents)}</Td>
                  <Td num>{fmtMoney(b?.topOfPageCpcCents)}</Td>
                  <Td>{weakest ? <Badge tone="gold">{weakest[0]}</Badge> : <span className="text-ink-soft">—</span>}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </SectionCard>
  );
}

function ClickKeywordsTable({ data }: { data: AdsOutcome }) {
  return (
    <SectionCard
      title="Keywords behind tracked paid visits"
      subtitle="Each paid visit's Google click matched to the keyword that triggered it (resolved daily), with what those visitors went on to do"
    >
      {data.clickKeywords.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-soft">
          No paid visits matched to keywords in this range yet. Matching runs daily and needs a day of reporting lag.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Keyword</Th>
              <Th>Campaign</Th>
              <Th right>Tracked clicks</Th>
              <Th right>Leads</Th>
              <Th right>Revenue</Th>
            </tr>
          </thead>
          <tbody>
            {data.clickKeywords.map((k) => (
              <tr key={`${k.keyword}|${k.matchType}|${k.campaignName}`}>
                <Td>
                  <span className="font-medium">{k.keyword}</span>
                  <span className="block text-xs text-ink-soft">{enumLabel(k.matchType)}</span>
                </Td>
                <Td>{k.campaignName ?? "—"}</Td>
                <Td num>{fmtNumber(k.clicks)}</Td>
                <Td num>{fmtNumber(k.leads)}</Td>
                <Td num>{fmtMoney(k.revenueCents)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </SectionCard>
  );
}

function SearchTermsTable({ data, onProposed }: { data: AdsOutcome; onProposed: () => void }) {
  const [junkOnly, setJunkOnly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [proposed, setProposed] = useState<Set<string>>(new Set());
  const rows = junkOnly ? data.searchTerms.filter((t) => t.junk) : data.searchTerms;
  const keyOf = (t: SearchTerm) => `${t.campaignId}|${t.term}`;

  async function propose(t: SearchTerm) {
    setBusy(keyOf(t));
    try {
      await trafficPost("/google-ads/actions", {
        type: "add_negative_keyword",
        campaignId: t.campaignId,
        params: { text: t.term, matchType: "EXACT" },
        rationale: t.junk
          ? `Flagged as ${t.junkLabels.join(", ").toLowerCase()}: ${fmtMoney(t.costCents)} spent, ${plural(t.conversions, "conversion")}.`
          : `${fmtMoney(t.costCents)} spent, ${plural(t.conversions, "conversion")}.`,
      });
      setProposed((s) => new Set(s).add(keyOf(t)));
      toast.success("Proposed. An owner or admin approves it under AI review & approvals.");
      onProposed();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not propose that.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <Card className="px-5 py-4">
          <Figure label="Spent on terms with no conversion" value={fmtMoney(data.wastedSpendCents)} tone={data.wastedSpendCents > 0 ? "bad" : undefined} />
        </Card>
        <Card className="px-5 py-4">
          <Figure label="Spent on flagged junk terms" value={fmtMoney(data.junkSpendCents)} tone={data.junkSpendCents > 0 ? "bad" : undefined} />
        </Card>
        <Card className="px-5 py-4">
          <Figure
            label="Paid on terms you rank top-3 for"
            value={data.cannibalization.available ? fmtMoney(data.cannibalization.overlapSpendCents) : "—"}
            hint={data.cannibalization.note}
          />
        </Card>
      </div>
      <SectionCard
        title="Search terms"
        subtitle="What people actually typed. Junk flags are simple rules — a flagged term that converts is not junk."
        action={
          <div className={chipRowStyles}>
            <Chip selected={!junkOnly} onClick={() => setJunkOnly(false)}>
              All ({fmtNumber(data.searchTerms.length)})
            </Chip>
            <Chip selected={junkOnly} onClick={() => setJunkOnly(true)}>
              Flagged ({fmtNumber(data.searchTerms.filter((t) => t.junk).length)})
            </Chip>
          </div>
        }
      >
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">{junkOnly ? "No flagged terms in this range." : "No search-term data in this range."}</p>
        ) : (
          <Table minWidth="860px">
            <thead>
              <tr>
                <Th>Search term</Th>
                <Th>Flag</Th>
                <Th right>Spend</Th>
                <Th right>Clicks</Th>
                <Th right>Impr.</Th>
                <Th right>Conv.</Th>
                <Th right> </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const k = keyOf(t);
                const excluded = t.status === "EXCLUDED" || t.status === "ADDED_EXCLUDED";
                return (
                  <tr key={k}>
                    <Td>
                      <span className="font-medium">{t.term}</span>
                      <span className="block text-xs text-ink-soft">{t.campaignName}</span>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        {t.junkLabels.map((l) => (
                          <Badge key={l} tone="red">
                            {l}
                          </Badge>
                        ))}
                        {excluded && <Badge tone="slate">Already excluded</Badge>}
                      </div>
                    </Td>
                    <Td num>{fmtMoney(t.costCents)}</Td>
                    <Td num>{fmtNumber(t.clicks)}</Td>
                    <Td num>{fmtNumber(t.impressions)}</Td>
                    <Td num>{fmtConv(t.conversions)}</Td>
                    <Td right>
                      {!excluded && t.conversions === 0 && (
                        <Button size="sm" variant="ghost" onClick={() => propose(t)} disabled={busy !== null || proposed.has(k)}>
                          {busy === k ? <Loader2 className="animate-spin" /> : <Ban />} {proposed.has(k) ? "Proposed" : "Block"}
                        </Button>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </SectionCard>
    </div>
  );
}

function Diagnostics({ data }: { data: AdsOutcome }) {
  const l = data.live;
  const counted = l.conversionActions.filter((a) => a.counted);
  const orphans = l.conversionActions.filter((a) => a.conversions > 0 && !a.counted);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Serving">
          <div className="space-y-4 px-5 py-5">
            {l.serving ? (
              <>
                <Figure
                  label="Status"
                  value={enumLabel(l.serving.status)}
                  tone={l.serving.status === "ENABLED" ? "good" : "bad"}
                  hint={`${l.serving.eligibleAdGroups} of ${l.serving.totalAdGroups} ad groups eligible`}
                />
                <Figure
                  label="Daily budget (running campaigns)"
                  value={fmtMoney(l.serving.dailyBudgetCents)}
                  hint={
                    l.serving.recommendedBudgetCents != null && l.serving.recommendedBudgetCents > (l.serving.dailyBudgetCents ?? 0)
                      ? `Google suggests ${fmtMoney(l.serving.recommendedBudgetCents)}`
                      : undefined
                  }
                />
              </>
            ) : (
              <p className="text-sm text-ink-soft">No live campaign state was returned.</p>
            )}
          </div>
        </SectionCard>
        <SectionCard title="Click quality">
          <div className="space-y-4 px-5 py-5">
            <Figure
              label="Invalid clicks (Google filtered)"
              value={l.invalidClicks ? fmtPct(l.invalidClicks.rate, 1) : "—"}
              tone={l.invalidClicks && l.invalidClicks.rate > 0.1 ? "bad" : undefined}
              hint={l.invalidClicks ? `${fmtNumber(l.invalidClicks.invalid)} filtered` : undefined}
            />
            <Figure
              label="Phone calls from ads"
              value={l.phone ? fmtNumber(l.phone.calls) : "—"}
              hint={l.phone ? "Calls only count as conversions if a call action is set up" : undefined}
            />
          </div>
        </SectionCard>
        <SectionCard title="Spend by click type">
          <ShareBars rows={l.clickTypes.slice(0, 6).map((c) => ({ label: enumLabel(c.type), value: c.costCents, sub: plural(c.clicks, "click") }))} format={(v) => fmtMoney(v)} />
        </SectionCard>
      </div>

      <SectionCard
        title="Conversion actions — what bidding is told to chase"
        subtitle={`${counted.length} of ${l.conversionActions.length} counted in the Conversions column`}
      >
        {l.conversionActions.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">No conversion actions were returned.</p>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Action</Th>
                  <Th>Category</Th>
                  <Th>Status</Th>
                  <Th>Counted</Th>
                  <Th right>Recorded</Th>
                </tr>
              </thead>
              <tbody>
                {l.conversionActions.slice(0, 15).map((a) => (
                  <tr key={a.name}>
                    <Td className="font-medium">{a.name}</Td>
                    <Td>{enumLabel(a.category)}</Td>
                    <Td>
                      <Badge tone={a.status === "ENABLED" ? "green" : a.status === "REMOVED" ? "red" : "slate"}>{enumLabel(a.status)}</Badge>
                    </Td>
                    <Td>
                      <Badge tone={a.counted ? "green" : "slate"}>{a.counted ? "Yes" : "No"}</Badge>
                    </Td>
                    <Td num>{a.conversions > 0 ? fmtConv(a.conversions) : "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {orphans.length > 0 && (
              <p className="border-t border-hairline/60 px-5 py-3 text-sm text-ink">
                <b>{orphans.map((a) => a.name).join(", ")}</b> recorded conversions but {orphans.length === 1 ? "is" : "are"} not counted,
                so Google bids as if they never happened.
              </p>
            )}
          </>
        )}
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Spend by device">
          <ShareBars rows={l.devices.map((d) => ({ label: enumLabel(d.device), value: d.costCents, sub: plural(d.clicks, "click") }))} format={(v) => fmtMoney(v)} />
        </SectionCard>
        <SectionCard title="Spend by weekday">
          <ShareBars rows={l.dayOfWeek.map((d) => ({ label: enumLabel(d.day), value: d.costCents, sub: plural(d.clicks, "click") }))} format={(v) => fmtMoney(v)} />
        </SectionCard>
        <SectionCard title="Spend by ad group">
          <ShareBars rows={l.adGroups.slice(0, 8).map((g) => ({ label: g.name, value: g.costCents, sub: plural(g.clicks, "click") }))} format={(v) => fmtMoney(v)} />
        </SectionCard>
      </div>

      <SectionCard title="Clicks by hour of day" subtitle="Hours in the ad account's time zone">
        <div className="px-3 py-4">
          <MiniBarChart
            data={l.hourly.map((h) => ({ name: String(h.hour), clicks: h.clicks }))}
            dataKey="clicks"
            color={CHART_COLORS.gold}
            emptyMessage="No clicks in this range."
          />
        </div>
      </SectionCard>

      <SectionCard title="Where the spend lands" subtitle="Paid landing pages by spend">
        {l.landingPages.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">No landing-page data in this range.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Landing page</Th>
                <Th right>Spend</Th>
                <Th right>Clicks</Th>
                <Th right>Impr.</Th>
                <Th right>CTR</Th>
              </tr>
            </thead>
            <tbody>
              {l.landingPages.map((p) => (
                <tr key={p.url}>
                  <Td className="font-mono text-xs">{p.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</Td>
                  <Td num>{fmtMoney(p.costCents)}</Td>
                  <Td num>{fmtNumber(p.clicks)}</Td>
                  <Td num>{fmtNumber(p.impressions)}</Td>
                  {/* A rate on a handful of impressions is noise. */}
                  <Td num>{p.impressions >= 100 ? fmtPct(p.ctr, 1) : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </SectionCard>
    </div>
  );
}

/* ============================================================ conversion upload */

function ConversionCard({ status, onDone }: { status: ConversionImportStatus | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!status) return null;

  async function uploadNow() {
    setBusy(true);
    try {
      const r = await trafficPost<{ status: string; uploaded: number; failed: number; skipped: number; reason?: string }>(
        "/google-ads/conversions/upload",
      );
      if (r.status === "ok") toast.success(`Uploaded ${r.uploaded}, failed ${r.failed}, skipped ${r.skipped}.`);
      else toast.warning(r.reason ?? `Upload ${r.status}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      onDone();
    }
  }

  return (
    <SectionCard
      title="Offline conversion upload"
      subtitle="Sends leads and purchases from paid clicks back to Google Ads, so bidding optimises for real outcomes"
      action={
        status.configured && status.actionConfigured ? (
          <Button size="sm" variant="secondary" onClick={uploadNow} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Upload />} Upload now
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4 px-5 py-5">
        {!status.configured ? (
          <p className="text-sm text-ink-soft">Off — Google Ads is not connected.</p>
        ) : !status.actionConfigured ? (
          <div className="space-y-1 text-sm text-ink-soft">
            <p>Off — Google Ads hasn't been told where to record these sales yet. Ask your developer to finish this step.</p>
            <TechnicalDetails>
              <p>
                Set TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID to an "Import → clicks" conversion action created in Google Ads.
                Uploads run hourly once it is set.
              </p>
            </TechnicalDetails>
          </div>
        ) : null}
        {!status.firstPartyAvailable && <p className="text-sm text-ink-soft">First-party conversion tracking is not installed yet.</p>}
        {status.lastError && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            <p>Google rejected the last upload ({fmtDateTime(status.lastError.at)}). Rows stay pending and are retried.</p>
            <GoogleError raw={status.lastError.message} className="mt-1" />
          </div>
        )}
        <div className="grid grid-cols-2 gap-5 md:grid-cols-5">
          <Figure label="Uploaded" value={fmtNumber(status.uploaded)} tone={status.uploaded > 0 ? "good" : undefined} />
          <Figure label="Waiting (has click id)" value={fmtNumber(status.pending)} />
          <Figure label="Gave up" value={fmtNumber(status.failed)} tone={status.failed > 0 ? "bad" : undefined} />
          <Figure label="Not uploadable" value={fmtNumber(status.skipped)} />
          <Figure label="Last upload" value={<span className="text-sm">{status.lastUploadedAt ? fmtDateTime(status.lastUploadedAt) : "—"}</span>} />
        </div>
      </div>
    </SectionCard>
  );
}
