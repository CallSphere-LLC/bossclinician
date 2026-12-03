import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpRight, Info, PackageOpen, Route, Tag } from "lucide-react";
import { DataTable } from "@/pages/admin/ui/DataTable";
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorNotice,
  PageHeader,
  Select,
  Skeleton,
  chipRowStyles,
} from "@/pages/admin/ui/primitives";
import { useSiteTimeZone } from "@/pages/admin/ui/siteTime";
import {
  KpiTile,
  RangePicker,
  SectionCard,
  channelLabel,
  deltaRatio,
  fmtDate,
  fmtMoney,
  fmtNumber,
  fmtPct,
  useTrafficApi,
} from "@/pages/admin/traffic/shared";

/**
 * Website Traffic → Product Funnels.
 *
 * Per offer: sales page visitors → registrations → checkout initiations →
 * abandoned checkouts → purchases and revenue, with conversion rates, and for
 * one offer at a time the revenue by traffic source and campaign. Visitor
 * figures are first-party and consent-gated; checkouts and orders are the
 * site's own records and count everyone. Unknown figures show "—", never 0.
 */

type Model = "first" | "last";

interface Rates {
  visitorToPurchase: number | null;
  initiationToPurchase: number | null;
  abandonRate: number | null;
}

interface Metrics {
  salesPageVisitors: number | null;
  checkoutPageVisitors: number | null;
  registrations: number | null;
  checkoutInitiations: number;
  abandonedCheckouts: number;
  recoveredCheckouts: number;
  purchases: number;
  purchasesTracked: number;
  revenueCents: number;
  rates: Rates;
}

interface OfferRow {
  offerId: number;
  slug: string;
  title: string;
  status: string;
  currency: string;
  salesPath: string | null;
  salesPathSource: "override" | "known_page" | "course_url" | "course_page" | "none";
  checkoutPath: string;
  linkedFormIds: number[];
  current: Metrics;
  previous: Metrics;
  hasActivity: boolean;
}

type Coverage = "none" | "partial" | "full";

interface Totals {
  orders: number;
  revenueCents: number;
  purchasesTracked: number;
  purchases: number;
  checkoutInitiations: number;
  abandonedCheckouts: number;
  /** Paid orders not tied to any offer (legacy or manual), kept out of the tiles. */
  unlinkedOrders: number;
  unlinkedRevenueCents: number;
}

interface OffersResponse {
  range: { days: number; start: string; end: string; previousStart: string; timeZone: string };
  trackingReady: boolean;
  trackingSince: string | null;
  trackingEnabled: boolean;
  visitorCoverage: { current: Coverage; previous: Coverage };
  definitions: Record<string, string>;
  totals: { current: Totals; previous: Totals };
  offerCount: { shown: number; withActivity: number; all: number };
  offers: OfferRow[];
}

interface SourceRow {
  key: string;
  channel: string | null;
  source: string;
  medium: string;
  campaign: string;
  tracked: boolean;
  purchases: number;
  revenueCents: number;
  share: number | null;
}

interface SourcesResponse {
  model: Model;
  offer: { id: number; title: string; slug: string; currency: string };
  totals: { purchases: number; revenueCents: number; tracked: number };
  rows: SourceRow[];
  beforeCheckout: { path: string; visitors: number }[];
}

interface RegistrationRow {
  kind: "form" | "event";
  id: number;
  title: string;
  slug: string;
  published: boolean;
  submissions: number;
  people: number;
  tracked: number;
  topSource: { value: string; count: number } | null;
  topCampaign: { value: string; count: number } | null;
  linkedOffers: { id: number; title: string }[];
}

interface RegistrationsResponse {
  definition: string;
  rows: RegistrationRow[];
}

const RANGES = [7, 30, 90, 365] as const;

/** Numbers: body font, bold, tabular figures — never the display serif. */
function Num({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <span className={muted ? "font-sans font-bold tabular-nums text-ink-soft" : "font-sans font-bold tabular-nums text-ink"}>
      {children}
    </span>
  );
}

/** Column header with its definition as a tooltip. */
function Head({ label, tip }: { label: string; tip?: string }) {
  if (!tip) return <>{label}</>;
  return (
    <span className="inline-flex cursor-help items-center gap-1" title={tip}>
      {label}
      <Info className="size-3" aria-hidden="true" />
      <span className="sr-only">{tip}</span>
    </span>
  );
}

/** A count that may be unknown (consent-gated or not linked): null → "—". */
function Count({ value, title }: { value: number | null; title?: string }) {
  if (value === null) {
    return (
      <span className="cursor-help font-sans font-bold tabular-nums text-ink-soft" title={title}>
        —
      </span>
    );
  }
  return <Num>{fmtNumber(value)}</Num>;
}

function Prev({ children }: { children: ReactNode }) {
  return <span className="block text-xs text-ink-soft">prev {children}</span>;
}

function sourceLabel(row: SourceRow, trackingSince: string | null): string {
  if (!row.tracked) {
    return trackingSince
      ? `Not tracked (no analytics consent, or before ${fmtDate(trackingSince)})`
      : "Not tracked (no analytics consent, or before tracking started)";
  }
  return row.source;
}

export default function ProductFunnels() {
  const [range, setRange] = useState<number>(30);
  const [all, setAll] = useState(false);
  const [model, setModel] = useState<Model>("last");
  const [selected, setSelected] = useState<number | null>(null);
  // Re-render once the site's own zone arrives, so every date is in it.
  const timeZone = useSiteTimeZone();

  const offers = useTrafficApi<OffersResponse>(`/funnels/offers?days=${range}${all ? "&all=1" : ""}`);
  const registrations = useTrafficApi<RegistrationsResponse>(`/funnels/registrations?days=${range}&model=${model}`);
  const sources = useTrafficApi<SourcesResponse>(
    selected === null ? null : `/funnels/offers/${selected}/sources?days=${range}&model=${model}`,
  );

  const data = offers.data;
  const defs = data?.definitions ?? {};
  const visitorsUnknown =
    data && data.visitorCoverage.current === "none"
      ? data.trackingReady
        ? "No tracked visits yet in this period."
        : "Visitor tracking isn't recording yet."
      : "Not known: only visitors who accept analytics cookies are recorded.";

  // Keep the drill-down on an offer that is listed; default to the top one.
  useEffect(() => {
    if (!data) return;
    if (selected !== null && data.offers.some((o) => o.offerId === selected)) return;
    setSelected(data.offers[0]?.offerId ?? null);
  }, [data, selected]);

  const offerColumns = useMemo<ColumnDef<OfferRow, unknown>[]>(
    () => [
      {
        id: "Offer",
        accessorFn: (r) => r.title,
        header: "Offer",
        cell: ({ row }) => {
          const r = row.original;
          return (
            <span className="block min-w-0">
              <span className="flex items-center gap-2">
                <span className="truncate font-semibold text-ink" title={r.title}>
                  {r.title}
                </span>
                {r.status !== "published" && (
                  <Badge tone="slate" className="shrink-0 capitalize">
                    {r.status}
                  </Badge>
                )}
              </span>
              <span
                className="block truncate text-xs text-ink-soft"
                title={
                  r.salesPath
                    ? r.salesPathSource === "override"
                      ? "Sales page you set"
                      : r.salesPathSource === "known_page"
                        ? "The offer's own sales page"
                        : "Sales page worked out from the offer's course. If the real sales page is a different page, its visitors aren't counted here."
                    : "No sales page could be worked out for this offer (it has no course page)."
                }
              >
                {r.salesPath ?? "No sales page found"} → {r.checkoutPath}
              </span>
            </span>
          );
        },
      },
      {
        id: "Sales page visitors",
        accessorFn: (r) => r.current.salesPageVisitors ?? -1,
        header: () => <Head label="Sales page visitors" tip={defs.salesPageVisitors} />,
        cell: ({ row }) => (
          <Count
            value={row.original.current.salesPageVisitors}
            title={row.original.salesPath === null ? "No sales page found for this offer." : visitorsUnknown}
          />
        ),
      },
      {
        id: "Registrations",
        accessorFn: (r) => r.current.registrations ?? -1,
        header: () => <Head label="Registrations" tip={defs.registrations} />,
        cell: ({ row }) => <Count value={row.original.current.registrations} title="No form is linked to this offer by a funnel." />,
      },
      {
        id: "Checkout page visitors",
        accessorFn: (r) => r.current.checkoutPageVisitors ?? -1,
        header: () => <Head label="Checkout visitors" tip={defs.checkoutPageVisitors} />,
        cell: ({ row }) => <Count value={row.original.current.checkoutPageVisitors} title={visitorsUnknown} />,
      },
      {
        id: "Checkout initiations",
        accessorFn: (r) => r.current.checkoutInitiations,
        header: () => <Head label="Started checkout" tip={defs.checkoutInitiations} />,
        cell: ({ row }) => <Num>{fmtNumber(row.original.current.checkoutInitiations)}</Num>,
      },
      {
        id: "Abandoned checkouts",
        accessorFn: (r) => r.current.abandonedCheckouts,
        header: () => <Head label="Abandoned" tip={defs.abandonedCheckouts} />,
        cell: ({ row }) => (
          <span className="block">
            <Num>{fmtNumber(row.original.current.abandonedCheckouts)}</Num>
            <span className="block text-xs text-ink-soft">
              <Num muted>{fmtPct(row.original.current.rates.abandonRate, 0)}</Num>
            </span>
          </span>
        ),
      },
      {
        id: "Purchases",
        accessorFn: (r) => r.current.purchases,
        header: () => <Head label="Purchases" tip={defs.purchases} />,
        cell: ({ row }) => (
          <span className="block">
            <Num>{fmtNumber(row.original.current.purchases)}</Num>
            <Prev>
              <Num muted>{fmtNumber(row.original.previous.purchases)}</Num>
            </Prev>
          </span>
        ),
      },
      {
        id: "Revenue",
        accessorFn: (r) => r.current.revenueCents,
        header: () => <Head label="Revenue" tip={defs.revenue} />,
        cell: ({ row }) => (
          <span className="block whitespace-nowrap">
            <Num>{fmtMoney(row.original.current.revenueCents, row.original.currency)}</Num>
            <Prev>
              <Num muted>{fmtMoney(row.original.previous.revenueCents, row.original.currency)}</Num>
            </Prev>
          </span>
        ),
      },
      {
        id: "Visit to purchase",
        accessorFn: (r) => r.current.rates.visitorToPurchase ?? -1,
        header: () => <Head label="Visit → buy" tip={defs.visitorToPurchase} />,
        cell: ({ row }) => (
          <span title={row.original.current.rates.visitorToPurchase === null ? "No sales page visitors to divide by." : undefined}>
            <Num muted={row.original.current.rates.visitorToPurchase === null}>
              {fmtPct(row.original.current.rates.visitorToPurchase)}
            </Num>
          </span>
        ),
      },
      {
        id: "Checkout to purchase",
        accessorFn: (r) => r.current.rates.initiationToPurchase ?? -1,
        header: () => <Head label="Checkout → buy" tip={defs.initiationToPurchase} />,
        cell: ({ row }) => (
          <Num muted={row.original.current.rates.initiationToPurchase === null}>
            {fmtPct(row.original.current.rates.initiationToPurchase)}
          </Num>
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            variant={selected === row.original.offerId ? "secondary" : "ghost"}
            size="sm"
            onClick={() => {
              setSelected(row.original.offerId);
              document.getElementById("funnel-sources")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <Route /> Sources
          </Button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeZone, defs, selected, visitorsUnknown],
  );

  const sourceColumns = useMemo<ColumnDef<SourceRow, unknown>[]>(
    () => [
      {
        id: "Source",
        accessorFn: (r) => sourceLabel(r, data?.trackingSince ?? null),
        header: "Source",
        cell: ({ row }) => (
          <span className={row.original.tracked ? "font-semibold text-ink" : "text-ink-soft"}>
            {sourceLabel(row.original, data?.trackingSince ?? null)}
          </span>
        ),
      },
      {
        id: "Channel",
        accessorFn: (r) => (r.tracked ? channelLabel(r.channel) : ""),
        header: "Channel",
        cell: ({ row }) => <span className="text-ink-soft">{row.original.tracked ? channelLabel(row.original.channel) : "—"}</span>,
      },
      {
        id: "Medium",
        accessorFn: (r) => (r.tracked ? r.medium : ""),
        header: "Medium",
        cell: ({ row }) => <span className="text-ink-soft">{row.original.tracked ? row.original.medium : "—"}</span>,
      },
      {
        id: "Campaign",
        accessorFn: (r) => (r.tracked ? r.campaign : ""),
        header: "Campaign",
        cell: ({ row }) => (
          <span className="block max-w-[16rem] truncate text-ink" title={row.original.campaign}>
            {row.original.tracked ? row.original.campaign : "—"}
          </span>
        ),
      },
      {
        id: "Purchases",
        accessorFn: (r) => r.purchases,
        header: "Purchases",
        cell: ({ row }) => <Num>{fmtNumber(row.original.purchases)}</Num>,
      },
      {
        id: "Revenue",
        accessorFn: (r) => r.revenueCents,
        header: "Revenue",
        cell: ({ row }) => <Num>{fmtMoney(row.original.revenueCents, sources.data?.offer.currency ?? "usd")}</Num>,
      },
      {
        id: "Share of revenue",
        accessorFn: (r) => r.share ?? -1,
        header: "Share",
        cell: ({ row }) => <Num muted>{fmtPct(row.original.share, 0)}</Num>,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeZone, data?.trackingSince, sources.data?.offer.currency],
  );

  const registrationColumns = useMemo<ColumnDef<RegistrationRow, unknown>[]>(
    () => [
      {
        id: "Lead magnet",
        accessorFn: (r) => r.title,
        header: "Lead magnet",
        cell: ({ row }) => {
          const r = row.original;
          return (
            <span className="block min-w-0">
              <span className="flex items-center gap-2">
                <Badge tone={r.kind === "event" ? "plum" : "blue"} className="shrink-0">
                  {r.kind === "event" ? "Event" : "Form"}
                </Badge>
                <span className="truncate font-semibold text-ink" title={r.title}>
                  {r.title}
                </span>
                {!r.published && (
                  <Badge tone="slate" className="shrink-0">
                    Unpublished
                  </Badge>
                )}
              </span>
              {r.linkedOffers.length > 0 && (
                <span className="block truncate text-xs text-ink-soft">
                  Funnel for {r.linkedOffers.map((o) => o.title).join(", ")}
                </span>
              )}
            </span>
          );
        },
      },
      {
        id: "Submissions",
        accessorFn: (r) => r.submissions,
        header: "Submissions",
        cell: ({ row }) => <Num>{fmtNumber(row.original.submissions)}</Num>,
      },
      {
        id: "People",
        accessorFn: (r) => r.people,
        header: "People",
        cell: ({ row }) => <Num>{fmtNumber(row.original.people)}</Num>,
      },
      {
        id: "Tracked",
        accessorFn: (r) => r.tracked,
        header: () => <Head label="Traced to a visit" tip="Submissions from visitors who accepted analytics cookies, so we know where they came from." />,
        cell: ({ row }) => <Num muted>{fmtNumber(row.original.tracked)}</Num>,
      },
      {
        id: "Top source",
        accessorFn: (r) => r.topSource?.value ?? "",
        header: "Top source",
        cell: ({ row }) =>
          row.original.topSource ? (
            <span className="text-ink">
              {row.original.topSource.value} <Num muted>({fmtNumber(row.original.topSource.count)})</Num>
            </span>
          ) : (
            <span className="text-ink-soft" title="None of these submissions could be traced to a visit.">
              —
            </span>
          ),
      },
      {
        id: "Top campaign",
        accessorFn: (r) => r.topCampaign?.value ?? "",
        header: "Top campaign",
        cell: ({ row }) =>
          row.original.topCampaign ? (
            <span className="block max-w-[14rem] truncate text-ink" title={row.original.topCampaign.value}>
              {row.original.topCampaign.value} <Num muted>({fmtNumber(row.original.topCampaign.count)})</Num>
            </span>
          ) : (
            <span className="text-ink-soft">—</span>
          ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeZone],
  );

  const cur = data?.totals.current;
  const prev = data?.totals.previous;
  const selectedRow = data?.offers.find((o) => o.offerId === selected) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Website Traffic"
        title="Product Funnels"
        description="For each offer: who saw the sales page, who signed up, who started checkout, who left and who bought — and which sources and campaigns brought the sales. Team and test orders are left out."
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link to="/admin/traffic/attribution">
              Lead conversion <ArrowUpRight />
            </Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker value={range} onChange={setRange} options={RANGES} />
        <div className="flex flex-wrap items-center gap-3">
          <div className={chipRowStyles} role="group" aria-label="Which offers">
            <Chip selected={!all} onClick={() => setAll(false)}>
              Offers with activity
            </Chip>
            <Chip selected={all} onClick={() => setAll(true)}>
              All published offers
            </Chip>
          </div>
          <div className={chipRowStyles} role="group" aria-label="Credit model">
            <Chip selected={model === "last"} onClick={() => setModel("last")}>
              Last touch
            </Chip>
            <Chip selected={model === "first"} onClick={() => setModel("first")}>
              First touch
            </Chip>
          </div>
        </div>
      </div>

      <Card className="px-5 py-4 text-sm text-ink-soft">
        <p className="flex items-start gap-2">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Page visitors and traffic sources only include people who accepted analytics cookies
            {data?.trackingSince ? (
              <>
                , and visitor tracking started on <span className="font-semibold text-ink">{fmtDate(data.trackingSince)}</span>
              </>
            ) : (
              ", and visitor tracking has not recorded any visits yet"
            )}
            . Checkouts started, abandoned checkouts, purchases and revenue come from your own records and count everyone.
            {data?.visitorCoverage.current === "partial" && " This period starts before tracking did, so its visitor figures are incomplete."}
            {data && data.visitorCoverage.previous !== "full" && " The previous period's visitor figures aren't shown because it wasn't fully tracked."}
            {data && !data.trackingEnabled && " Visit tracking is switched off in Traffic Settings."}
          </span>
        </p>
      </Card>

      {offers.error && <ErrorNotice message={offers.error} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {!cur || !prev ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)
        ) : (
          <>
            <KpiTile
              label="Revenue"
              value={fmtMoney(cur.revenueCents)}
              delta={deltaRatio(cur.revenueCents, prev.revenueCents)}
              hint={`${fmtNumber(cur.orders)} ${cur.orders === 1 ? "order" : "orders"}`}
            />
            <KpiTile
              label="Purchases"
              value={fmtNumber(cur.purchases)}
              delta={deltaRatio(cur.purchases, prev.purchases)}
              hint={`${fmtNumber(cur.purchasesTracked)} traced to a visit`}
            />
            <KpiTile
              label="Started checkout"
              value={fmtNumber(cur.checkoutInitiations)}
              delta={deltaRatio(cur.checkoutInitiations, prev.checkoutInitiations)}
              hint={defs.checkoutInitiations ? <span title={defs.checkoutInitiations} className="cursor-help underline decoration-dotted">how it's counted</span> : undefined}
            />
            <KpiTile
              label="Abandoned checkouts"
              value={fmtNumber(cur.abandonedCheckouts)}
              delta={deltaRatio(cur.abandonedCheckouts, prev.abandonedCheckouts)}
              invertDelta
              hint={
                cur.checkoutInitiations > 0
                  ? `${fmtPct(cur.abandonedCheckouts / cur.checkoutInitiations, 0)} of checkouts started`
                  : "Abandon rate: —"
              }
            />
          </>
        )}
      </div>

      {cur && cur.unlinkedOrders > 0 && (
        <p className="text-xs text-ink-soft">
          Not in the figures above: <Num muted>{fmtNumber(cur.unlinkedOrders)}</Num>{" "}
          {cur.unlinkedOrders === 1 ? "paid order" : "paid orders"} (<Num muted>{fmtMoney(cur.unlinkedRevenueCents)}</Num>) that
          aren't tied to an offer, such as older course orders or orders added by hand.
        </p>
      )}

      <SectionCard
        title="Offers"
        subtitle={
          data
            ? all
              ? `Every published offer, plus any other offer with activity in this period (${fmtNumber(data.offerCount.withActivity)} had activity).`
              : `Offers with any visitors, sign-ups, checkouts or sales in this period. “—” means not known, never zero.`
            : undefined
        }
      >
        <div className="px-5 py-4">
          <DataTable
            columns={offerColumns}
            data={data?.offers ?? null}
            searchPlaceholder="Search offers…"
            itemNoun={{ one: "offer", many: "offers" }}
            minWidth="1240px"
            initialPageSize={25}
            emptyState={
              <EmptyState
                icon={<PackageOpen />}
                title="No offer activity in this period"
                description="Offers appear here once someone visits a sales page, starts checkout or buys. Try a longer range, or show all published offers."
              />
            }
          />
        </div>
      </SectionCard>

      <div id="funnel-sources" className="scroll-mt-6">
        <SectionCard
          title={sources.data ? `Revenue by source and campaign: ${sources.data.offer.title}` : "Revenue by source and campaign"}
          subtitle={
            model === "last"
              ? "Each purchase is credited to the most recent tracked visit before it."
              : "Each purchase is credited to the visit that first brought the buyer to the site."
          }
          action={
            data && data.offers.length > 0 ? (
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <span className="sr-only">Offer</span>
                <Select
                  value={selected ?? ""}
                  onChange={(e) => setSelected(e.target.value ? Number(e.target.value) : null)}
                  className="h-10 min-w-[16rem]"
                >
                  {data.offers.map((o) => (
                    <option key={o.offerId} value={o.offerId}>
                      {o.title}
                    </option>
                  ))}
                </Select>
              </label>
            ) : undefined
          }
        >
          <div className="space-y-4 px-5 py-4">
            {selected === null ? (
              <EmptyState
                icon={<Route />}
                title="No offer to break down"
                description="Pick an offer once there is offer activity in this period."
              />
            ) : sources.error ? (
              <ErrorNotice message={sources.error} />
            ) : (
              <>
                {sources.data && (
                  <p className="text-sm text-ink-soft">
                    <Num>{fmtNumber(sources.data.totals.purchases)}</Num>{" "}
                    {sources.data.totals.purchases === 1 ? "purchase" : "purchases"},{" "}
                    <Num>{fmtMoney(sources.data.totals.revenueCents, sources.data.offer.currency)}</Num> —{" "}
                    <Num>{fmtNumber(sources.data.totals.tracked)}</Num> traced to a visit. Rows add up to these totals.
                  </p>
                )}
                <DataTable
                  columns={sourceColumns}
                  data={sources.data?.rows ?? null}
                  itemNoun={{ one: "source", many: "sources" }}
                  minWidth="860px"
                  emptyState={
                    <EmptyState icon={<Tag />} title="No purchases of this offer in this period" description="Sales appear here, by source, as they come in." />
                  }
                />
                {sources.data && sources.data.beforeCheckout.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">Pages viewed before this checkout</h3>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      In the same visit, before opening {selectedRow?.checkoutPath ?? "the checkout"}. Useful to spot the real sales page.
                    </p>
                    <ul className="mt-2 divide-y divide-hairline/60 text-sm">
                      {sources.data.beforeCheckout.map((p) => (
                        <li key={p.path} className="flex items-center justify-between gap-3 py-1.5">
                          <span className="truncate text-ink" title={p.path}>
                            {p.path}
                          </span>
                          <span className="shrink-0 text-xs text-ink-soft">
                            <Num>{fmtNumber(p.visitors)}</Num> {p.visitors === 1 ? "visitor" : "visitors"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </SectionCard>
      </div>

      <SectionCard title="Lead magnets and registrations" subtitle={registrations.data?.definition}>
        <div className="px-5 py-4">
          {registrations.error ? (
            <ErrorNotice message={registrations.error} />
          ) : (
            <DataTable
              columns={registrationColumns}
              data={registrations.data?.rows ?? null}
              searchPlaceholder="Search forms and events…"
              itemNoun={{ one: "lead magnet", many: "lead magnets" }}
              minWidth="900px"
              emptyState={
                <EmptyState
                  icon={<PackageOpen />}
                  title="No sign-ups in this period"
                  description="Form replies and event or masterclass registrations appear here as they come in."
                />
              }
            />
          )}
        </div>
      </SectionCard>
    </div>
  );
}
