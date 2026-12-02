import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Types + small table pieces for the Google Ads screen. Shapes mirror
 * backend/src/services/traffic/googleAdsOutcome.ts and googleAdsAgent.ts.
 * Every money figure is integer CENTS.
 */

export interface ImpressionShare {
  search: number;
  lostBudget: number;
  lostRank: number;
  top: number;
  absTop: number;
}

export interface AdsOutcome {
  generatedAt: string;
  timeZone: string;
  range: { startDate: string; endDate: string; days: number };
  previousRange: { startDate: string; endDate: string };
  connection: {
    configured: boolean;
    missing: string[];
    conversionUploadsOn: boolean;
    customerIdMasked: string | null;
    lastSync: { status: string; completedAt: string | null; startedAt: string; errorMessage: string | null } | null;
    hasSyncedData: boolean;
  };
  spendCents: number;
  clicks: number;
  impressions: number;
  ctr: number;
  avgCpcCents: number;
  adsConversions: number;
  adsConversionsValue: number;
  allConversions: number;
  cpaCents: number | null;
  impressionShare: ImpressionShare | null;
  firstParty: {
    available: boolean;
    note: string | null;
    paidSessions: number;
    paidVisitors: number;
    clickIds: number;
    leads: number;
    purchases: number;
    revenueCents: number;
  };
  costPerLeadCents: number | null;
  costPerPurchaseCents: number | null;
  roas: number | null;
  previous: { spendCents: number; clicks: number; impressions: number; adsConversions: number; leads: number; revenueCents: number };
  trackingHealth: { status: "ok" | "broken" | "unknown"; note: string; clickCaptureRate: number | null };
  funnel: { label: string; value: number; costPerCents: number | null }[];
  daily: {
    date: string;
    costCents: number;
    clicks: number;
    impressions: number;
    conversions: number;
    paidSessions: number;
    leads: number;
    revenueCents: number;
  }[];
  campaigns: {
    id: string;
    name: string;
    status: string | null;
    channel: string | null;
    costCents: number;
    clicks: number;
    impressions: number;
    ctr: number;
    avgCpcCents: number;
    conversions: number;
    conversionsValue: number;
    cpaCents: number | null;
    impressionShare: number | null;
  }[];
  keywords: {
    adGroupId: string;
    criterionId: string;
    campaignId: string;
    campaignName: string;
    adGroupName: string;
    text: string;
    matchType: string | null;
    qualityScore: number | null;
    costCents: number;
    clicks: number;
    impressions: number;
    conversions: number;
  }[];
  searchTerms: SearchTerm[];
  wastedSpendCents: number;
  junkSpendCents: number;
  clickKeywords: { keyword: string; matchType: string | null; campaignName: string | null; clicks: number; leads: number; revenueCents: number }[];
  live: {
    error: string | null;
    serving: {
      status: string;
      primaryStatus: string | null;
      reasons: string[];
      dailyBudgetCents: number | null;
      recommendedBudgetCents: number | null;
      eligibleAdGroups: number;
      totalAdGroups: number;
    } | null;
    conversionActions: { name: string; status: string; category: string; counted: boolean; primaryForGoal: boolean; conversions: number }[];
    invalidClicks: { clicks: number; invalid: number; rate: number } | null;
    phone: { calls: number; impressions: number; throughRate: number } | null;
    clickTypes: { type: string; costCents: number; clicks: number }[];
    landingPages: { url: string; costCents: number; clicks: number; impressions: number; ctr: number }[];
    devices: { device: string; costCents: number; clicks: number; conversions: number }[];
    hourly: { hour: number; costCents: number; clicks: number }[];
    dayOfWeek: { day: string; costCents: number; clicks: number }[];
    adGroups: { name: string; costCents: number; clicks: number; conversions: number }[];
    bids: {
      text: string;
      matchType: string;
      bidCents: number | null;
      topOfPageCpcCents: number | null;
      landingPageExperience: string | null;
      adRelevance: string | null;
      expectedCtr: string | null;
    }[];
  };
  cannibalization: {
    available: boolean;
    overlapSpendCents: number;
    overlapTerms: { term: string; costCents: number; organicPosition: number }[];
    note: string;
  };
}

export interface SearchTerm {
  term: string;
  campaignId: string;
  campaignName: string;
  status: string | null;
  costCents: number;
  clicks: number;
  impressions: number;
  conversions: number;
  junk: boolean;
  junkReasons: string[];
  junkLabels: string[];
}

export type AdsActionType = "add_negative_keyword" | "pause_campaign" | "enable_campaign" | "set_campaign_budget";

export interface StoredAction {
  id: number;
  recommendationId: number | null;
  createdAt: string;
  createdBy: string | null;
  source: "agent" | "manual";
  type: AdsActionType;
  campaignId: string;
  campaignName: string;
  params: Record<string, string | number>;
  rationale: string;
  estimatedImpact: string;
  risk: "low" | "medium" | "high";
  status: "proposed" | "applying" | "applied" | "failed" | "dismissed";
  decidedBy: string | null;
  decidedAt: string | null;
  result: string | null;
}

export interface StoredRecommendation {
  id: number;
  createdAt: string;
  createdBy: string | null;
  rangeDays: number;
  question: string | null;
  verdict: "scaling" | "holding" | "wasting" | "insufficient_data";
  summary: string;
  answer: string | null;
  keyFindings: string[];
  recommendations: {
    title: string;
    rationale: string;
    impact: "high" | "medium" | "low";
    effort: "low" | "medium" | "high";
    expectedOutcome: string;
    metricToWatch: string;
  }[];
  model: string;
  actions: StoredAction[];
}

export interface ConversionImportStatus {
  configured: boolean;
  missing: string[];
  actionConfigured: boolean;
  uploaded: number;
  pending: number;
  failed: number;
  skipped: number;
  lastUploadedAt: string | null;
  lastError: { at: string; message: string } | null;
  firstPartyAvailable: boolean;
}

export const ACTION_LABEL: Record<AdsActionType, string> = {
  add_negative_keyword: "Add negative keyword",
  pause_campaign: "Pause campaign",
  enable_campaign: "Turn campaign back on",
  set_campaign_budget: "Change daily budget",
};

/** Conversions are fractional in Google Ads (data-driven attribution): one decimal when needed. */
export function fmtConv(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? r.toLocaleString("en-US") : r.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** "SEARCH_PARTNERS" → "Search partners". */
export function enumLabel(v: string | null | undefined): string {
  if (!v) return "—";
  const s = v.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* ------------------------------------------------------------- plain table */

export function Table({ children, minWidth = "640px" }: { children: ReactNode; minWidth?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export function Th({ children, right, className }: { children?: ReactNode; right?: boolean; className?: string }) {
  return (
    <th
      scope="col"
      className={cn(
        "border-b border-hairline/60 px-4 py-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink-soft",
        right ? "text-right" : "text-left",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  right,
  num,
  className,
}: {
  children?: ReactNode;
  right?: boolean;
  /** Figures: bold body font with tabular digits, right-aligned. */
  num?: boolean;
  className?: string;
}) {
  return (
    <td
      className={cn(
        "border-b border-hairline/40 px-4 py-2.5 align-top text-ink",
        (right || num) && "text-right",
        num && "font-sans font-semibold tabular-nums",
        className,
      )}
    >
      {children}
    </td>
  );
}

/** A labelled figure inside a card (not a tile). */
export function Figure({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div>
      <p className="text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-ink-soft">{label}</p>
      <p
        className={cn(
          "mt-1 font-sans text-xl font-bold tabular-nums text-ink",
          tone === "good" && "text-green-bright",
          tone === "bad" && "text-red-300",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-ink-soft">{hint}</p>}
    </div>
  );
}

/** Horizontal share bars (device / ad group / weekday splits). */
export function ShareBars({ rows, format }: { rows: { label: string; value: number; sub?: string }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="px-5 py-6 text-sm text-ink-soft">Nothing in this range.</p>;
  return (
    <ul className="space-y-3 px-5 py-4">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-ink">{r.label}</span>
            <span className="shrink-0 font-sans font-semibold tabular-nums text-ink">
              {format(r.value)}
              {r.sub && <span className="ml-2 text-xs font-normal text-ink-soft">{r.sub}</span>}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.06]">
            <div className="h-1.5 rounded-full bg-gold/80" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
