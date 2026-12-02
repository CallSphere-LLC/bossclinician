import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, Footprints, Inbox } from "lucide-react";
import { DataTable } from "@/pages/admin/ui/DataTable";
import { Badge, Button, Card, Chip, EmptyState, ErrorNotice, PageHeader, chipRowStyles, type BadgeProps } from "@/pages/admin/ui/primitives";
import { useSiteTimeZone } from "@/pages/admin/ui/siteTime";
import { RangePicker, channelLabel, fmtDateTime, fmtMoney, fmtNumber, useTrafficApi } from "@/pages/admin/traffic/shared";

/**
 * Website Traffic → Conversions.
 *
 * Every lead, quiz, event sign-up, booked call and paid order in the period,
 * one row each, with the visit that first brought the person in and the last
 * one before they converted, the Google click id (and whether it was sent back
 * to Google Ads), a 0–100 readiness score, and links to the person and to their
 * visitor journey.
 */

interface TouchJson {
  at: string;
  sessionId: number;
  visitorId: number;
  channel: string | null;
  source: string;
  medium: string;
  campaign: string | null;
  landingPath: string;
  referrerHost: string | null;
  company: string | null;
}

interface ConversionItem {
  kind: string;
  sourceTable: string;
  sourceId: string;
  occurredAt: string;
  detail: string;
  valueCents: number;
  currency: string;
  offline: boolean;
  contact: { id: number | null; name: string | null; email: string | null };
  visitorId: number | null;
  firstTouch: TouchJson | null;
  lastTouch: TouchJson | null;
  gclid: string | null;
  adsUploadStatus: string | null;
  adsUploadedAt: string | null;
  score: { score: number; tier: "customer" | "hot" | "warm" | "cold" } | null;
}

interface ConversionsResponse {
  trackingReady: boolean;
  total: number;
  limit: number;
  byKind: Record<string, number>;
  items: ConversionItem[];
}

const KINDS: { key: string; label: string; tone: NonNullable<BadgeProps["tone"]> }[] = [
  { key: "lead", label: "Enquiry", tone: "blue" },
  { key: "form", label: "Form", tone: "slate" },
  { key: "quiz", label: "Quiz", tone: "plum" },
  { key: "signup", label: "Event sign-up", tone: "neutral" },
  { key: "booking", label: "Booked call", tone: "gold" },
  { key: "purchase", label: "Purchase", tone: "green" },
];

const TIER_TONE: Record<string, NonNullable<BadgeProps["tone"]>> = {
  customer: "green",
  hot: "red",
  warm: "gold",
  cold: "slate",
};

const PAGE_LIMIT = 500;

function Num({ children }: { children: ReactNode }) {
  return <span className="font-sans font-bold tabular-nums text-ink">{children}</span>;
}

function TouchCell({ touch }: { touch: TouchJson | null }) {
  if (!touch) return <span className="text-xs text-ink-soft">Not tracked</span>;
  return (
    <span className="block min-w-0 text-xs">
      <span className="block truncate font-semibold text-ink">
        {channelLabel(touch.channel)} · {touch.source}
      </span>
      <span className="block truncate text-ink-soft" title={touch.landingPath}>
        {touch.landingPath}
        {touch.campaign ? ` · ${touch.campaign}` : ""}
      </span>
      {touch.company && <span className="block truncate text-ink-soft">{touch.company}</span>}
    </span>
  );
}

function uploadLabel(status: string | null): string {
  if (!status) return "Not sent";
  return status.replace(/_/g, " ");
}

export default function Conversions() {
  const [range, setRange] = useState(28);
  const [kind, setKind] = useState<string>("");
  // Re-render once the site's own zone arrives, so every time is in it.
  const timeZone = useSiteTimeZone();

  const path = `/attribution/conversions?days=${range}&limit=${PAGE_LIMIT}${kind ? `&kind=${kind}` : ""}`;
  const { data, error } = useTrafficApi<ConversionsResponse>(path);

  const columns = useMemo<ColumnDef<ConversionItem, unknown>[]>(
    () => [
      {
        id: "when",
        accessorFn: (r) => r.occurredAt,
        header: "When",
        cell: ({ row }) => <span className="whitespace-nowrap text-sm text-ink-soft">{fmtDateTime(row.original.occurredAt)}</span>,
      },
      {
        id: "kind",
        accessorFn: (r) => KINDS.find((k) => k.key === r.kind)?.label ?? r.kind,
        header: "What",
        cell: ({ row }) => {
          const k = KINDS.find((x) => x.key === row.original.kind);
          return (
            <span className="block min-w-0">
              <Badge tone={k?.tone ?? "neutral"} className="whitespace-nowrap">
                {k?.label ?? row.original.kind}
              </Badge>
              <span className="mt-1 block max-w-[14rem] truncate text-xs text-ink-soft" title={row.original.detail}>
                {row.original.detail}
              </span>
            </span>
          );
        },
      },
      {
        id: "who",
        accessorFn: (r) => `${r.contact.name ?? ""} ${r.contact.email ?? ""}`,
        header: "Who",
        cell: ({ row }) => {
          const c = row.original.contact;
          const label = c.name || c.email || "Unknown";
          return (
            <span className="block min-w-0 max-w-[16rem]">
              {c.id !== null ? (
                <Link to={`/admin/contacts/${c.id}`} className="block truncate font-semibold text-ink hover:text-gold" title={label}>
                  {label}
                </Link>
              ) : (
                <span className="block truncate font-semibold text-ink" title={label}>
                  {label}
                </span>
              )}
              {c.name && c.email && (
                <span className="block truncate text-xs text-ink-soft" title={c.email}>
                  {c.email}
                </span>
              )}
            </span>
          );
        },
      },
      {
        id: "value",
        accessorFn: (r) => r.valueCents,
        header: "Value",
        cell: ({ row }) =>
          row.original.kind === "purchase" ? (
            <span className="block">
              <Num>{fmtMoney(row.original.valueCents, row.original.currency)}</Num>
              {row.original.offline && <span className="block text-xs text-ink-soft">manual / imported</span>}
            </span>
          ) : (
            <span className="text-ink-soft">—</span>
          ),
      },
      {
        id: "firstTouch",
        accessorFn: (r) => (r.firstTouch ? `${r.firstTouch.channel ?? ""} ${r.firstTouch.source} ${r.firstTouch.landingPath}` : ""),
        header: "First touch",
        cell: ({ row }) => <TouchCell touch={row.original.firstTouch} />,
      },
      {
        id: "lastTouch",
        accessorFn: (r) => (r.lastTouch ? `${r.lastTouch.channel ?? ""} ${r.lastTouch.source} ${r.lastTouch.landingPath}` : ""),
        header: "Last touch",
        cell: ({ row }) => <TouchCell touch={row.original.lastTouch} />,
      },
      {
        id: "gclid",
        accessorFn: (r) => (r.gclid ? uploadLabel(r.adsUploadStatus) : ""),
        header: "Google Ads click",
        cell: ({ row }) =>
          row.original.gclid ? (
            <span className="block text-xs">
              <code className="block max-w-[9rem] truncate font-semibold text-ink" title={row.original.gclid}>
                {row.original.gclid.length > 14 ? `${row.original.gclid.slice(0, 14)}…` : row.original.gclid}
              </code>
              <span className="block whitespace-nowrap capitalize text-ink-soft" title={row.original.adsUploadedAt ? fmtDateTime(row.original.adsUploadedAt) : undefined}>
                {uploadLabel(row.original.adsUploadStatus)}
              </span>
            </span>
          ) : (
            <span className="text-xs text-ink-soft">—</span>
          ),
      },
      {
        id: "score",
        accessorFn: (r) => r.score?.score ?? -1,
        header: "Score",
        cell: ({ row }) =>
          row.original.score ? (
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Num>{row.original.score.tier === "customer" ? "—" : row.original.score.score}</Num>
              <Badge tone={TIER_TONE[row.original.score.tier]} className="shrink-0 whitespace-nowrap">
                {row.original.score.tier}
              </Badge>
            </span>
          ) : (
            <span className="text-ink-soft">—</span>
          ),
      },
      {
        id: "journey",
        header: "",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.visitorId !== null ? (
            <Button asChild variant="ghost" size="sm">
              <Link to={`/admin/traffic/visitors/${row.original.visitorId}`}>
                <Footprints /> Journey
              </Link>
            </Button>
          ) : null,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeZone],
  );

  const totalAll = data ? Object.values(data.byKind).reduce((s, n) => s + n, 0) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Website Traffic"
        title="Conversions"
        description="Every lead, quiz, event sign-up, booked call and purchase, with the visits that led to it. Team and test accounts are left out."
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link to="/admin/traffic/attribution">
              <ArrowLeft /> Lead conversion
            </Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker value={range} onChange={setRange} />
      </div>

      <div className={chipRowStyles} role="group" aria-label="Kind">
        <Chip selected={kind === ""} onClick={() => setKind("")}>
          All{totalAll !== null && <span className="font-sans font-bold tabular-nums"> {fmtNumber(totalAll)}</span>}
        </Chip>
        {KINDS.map((k) => (
          <Chip key={k.key} selected={kind === k.key} onClick={() => setKind(k.key)}>
            {k.label}
            {data && <span className="font-sans font-bold tabular-nums"> {fmtNumber(data.byKind[k.key] ?? 0)}</span>}
          </Chip>
        ))}
      </div>

      {error && <ErrorNotice message={error} />}

      {data && !data.trackingReady && (
        <Card className="px-5 py-4 text-sm text-ink-soft">
          Visitor tracking isn't recording yet, so first and last touch show as “Not tracked”. The conversions themselves are
          read from your records.
        </Card>
      )}

      {data && data.total > data.items.length && (
        <p className="text-xs text-ink-soft">
          Showing the latest <Num>{fmtNumber(data.items.length)}</Num> of <Num>{fmtNumber(data.total)}</Num> — choose a shorter
          range or one kind to see the rest.
        </p>
      )}

      <DataTable
        columns={columns}
        data={data?.items ?? null}
        searchPlaceholder="Search by name, email or what they did…"
        itemNoun={{ one: "conversion", many: "conversions" }}
        initialPageSize={25}
        minWidth="1180px"
        emptyState={
          <EmptyState
            icon={<Inbox />}
            title="No conversions in this period"
            description="Leads, quizzes, sign-ups, booked calls and purchases appear here as they happen."
          />
        }
      />
    </div>
  );
}
