import { pool } from "../../db/pool";
import { REPORTABLE_ORDER } from "../reports/orderExclusion";
import { sanitizePath } from "./classify";
import { readTrafficSettings, type TrafficSettings } from "./settings";
import {
  NOT_TRACKED,
  rate,
  resolveRange,
  touchDimensionValue,
  trafficTablesReady,
  type Range,
  type Touch,
} from "./attribution";

/**
 * Website Traffic → Product Funnels.
 *
 * Per offer, for a trailing range of days (site timezone, today included) and
 * the same number of days before it:
 *
 *   sales page visitors     distinct tracked visitors with a pageview on the
 *                           offer's sales page path (consent-gated)
 *   checkout page visitors  the same for /checkout/<offer slug> (consent-gated)
 *   registrations           form submissions to forms linked to the offer by a
 *                           funnel (funnels.offer_id + funnels.form_id)
 *   checkout initiations    abandoned_checkouts rows created in the range: one
 *                           per person who typed an email at checkout (server
 *                           side, NOT consent-gated)
 *   abandoned               of those, not recovered and idle for over an hour
 *   purchases / revenue     paid orders, cart orders split per offer through
 *                           order_offer_totals, net of refunds; test orders
 *                           (excluded_from_reports) and team contacts left out
 *
 * Where a purchase came from is the touch stored on its traffic_conversions
 * row (kind 'purchase'); orders without one are counted in an explicit
 * "not tracked" bucket so the source table always adds back up.
 *
 * Visitor-based figures are null (shown as "—") when the tracking tables are
 * missing or, for the previous period, when that period starts before the
 * first tracked visit — comparing against a half-tracked period would fake a
 * change.
 */

/* ------------------------------------------------------------------ types */

export type FunnelTouchModel = "first" | "last";

export interface OfferInfo {
  id: number;
  slug: string;
  title: string;
  status: string;
  currency: string;
  courseSlug: string | null;
  courseUrl: string | null;
}

export interface OrderLine {
  orderId: number;
  offerId: number | null;
  occurredAt: Date;
  netCents: number;
  currency: string;
  /** The purchase conversion carries a recorded visit (first or last touch). */
  tracked: boolean;
  firstTouch: Touch | null;
  lastTouch: Touch | null;
}

export interface CartRow {
  offerId: number;
  createdAt: Date;
  recovered: boolean;
  abandoned: boolean;
}

export interface RegistrationRow {
  kind: "form" | "event";
  itemId: number;
  title: string;
  slug: string;
  published: boolean;
  occurredAt: Date;
  personKey: string;
  tracked: boolean;
  firstTouch: Touch | null;
  lastTouch: Touch | null;
}

export interface Window {
  start: Date;
  end: Date;
}

export interface FunnelMetrics {
  /** Null when visitor tracking cannot answer for this period. */
  salesPageVisitors: number | null;
  checkoutPageVisitors: number | null;
  /** Null when no form is linked to the offer by a funnel. */
  registrations: number | null;
  checkoutInitiations: number;
  abandonedCheckouts: number;
  recoveredCheckouts: number;
  purchases: number;
  purchasesTracked: number;
  revenueCents: number;
  rates: FunnelRates;
}

export interface FunnelRates {
  /** Tracked purchases ÷ sales page visitors. */
  visitorToPurchase: number | null;
  /** Purchases ÷ checkout initiations. */
  initiationToPurchase: number | null;
  /** Abandoned ÷ checkout initiations. */
  abandonRate: number | null;
}

export type SalesPathSource = "override" | "known_page" | "course_url" | "course_page" | "none";

export interface OfferFunnelRow {
  offerId: number;
  slug: string;
  title: string;
  status: string;
  currency: string;
  salesPath: string | null;
  salesPathSource: SalesPathSource;
  checkoutPath: string;
  linkedFormIds: number[];
  current: FunnelMetrics;
  previous: FunnelMetrics;
  hasActivity: boolean;
}

/* ------------------------------------------------------- param parsing */

export function parseFunnelModel(raw: unknown): FunnelTouchModel {
  return raw === "first" ? "first" : "last";
}

export function parseBool(raw: unknown): boolean {
  return raw === "1" || raw === "true" || raw === true;
}

/* -------------------------------------------------------------- paths */

/**
 * A site path as the tracker stores it (`sanitizePath`: no origin, query, hash
 * or trailing slash). Null for anything that is not a usable page on this site:
 * blank, "#", the home page, or a relative/external link.
 */
export function normalizeFunnelPath(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  const path = sanitizePath(trimmed);
  return path === "/" ? null : path;
}

export function checkoutPathFor(offerSlug: string): string {
  return sanitizePath(`/checkout/${offerSlug}`);
}

/**
 * Default sales page for an offer: the course page of its (first) course
 * product — the course's own `url` when it is a path on this site, otherwise
 * /courses/<course slug>. An override, when given, wins. Bespoke sales pages
 * (a page that is not the course page) cannot be derived and need an override.
 */
/**
 * Sales pages that are not the offer's course page (memberships, retreats,
 * standalone product pages). Keyed by offer slug; used after an admin override
 * and before the course-page guess.
 */
export const KNOWN_SALES_PATHS: Readonly<Record<string, string>> = {
  "the-club": "/club",
  "the-lounge": "/lounge",
  "the-lounge-vip": "/lounge",
  "the-boss-boardroom": "/boardroom",
  "business-planner-2027": "/business-essentials",
  "business-tracker": "/business-essentials",
  "ceo-business-bundle-2027": "/business-essentials",
  "bali-shared-room": "/retreats/bali-2027",
  "bali-private-room": "/retreats/bali-2027",
  "therapist-niche-clarity-accelerator": "/not-everyones-therapist",
  "from-profile-to-profit-group-practice-edition": "/profile-to-profit-group-practice-edition",
  "credential-for-you-commercial": "/credential-for-you",
  "credential-for-you-medicare": "/credential-for-you",
  "credential-for-you-package": "/credential-for-you",
};

export function deriveSalesPath(
  offer: Pick<OfferInfo, "courseSlug" | "courseUrl"> & { slug?: string },
  override?: string | null,
): { path: string | null; source: SalesPathSource } {
  const o = normalizeFunnelPath(override ?? null);
  if (o) return { path: o, source: "override" };
  const known = offer.slug ? normalizeFunnelPath(KNOWN_SALES_PATHS[offer.slug] ?? null) : null;
  if (known) return { path: known, source: "known_page" };
  const fromUrl = normalizeFunnelPath(offer.courseUrl);
  if (fromUrl) return { path: fromUrl, source: "course_url" };
  if (offer.courseSlug) {
    const p = normalizeFunnelPath(`/courses/${offer.courseSlug}`);
    if (p) return { path: p, source: "course_page" };
  }
  return { path: null, source: "none" };
}

/* ------------------------------------------------------------- touches */

function str(v: unknown): string | null {
  return v === null || v === undefined || v === "" ? null : String(v);
}

/**
 * A touch object as recordConversion stores it in traffic_conversions
 * (first_touch / last_touch), as attribution's Touch so its labelling helpers
 * apply. Null for SQL NULL, jsonb 'null' and anything that is not an object.
 */
export function touchFromJson(raw: unknown): Touch | null {
  if (raw === null || raw === undefined || typeof raw !== "object" || Array.isArray(raw)) return null;
  const j = raw as Record<string, unknown>;
  const at = j.at ? new Date(String(j.at)) : null;
  const sessionId = Number(j.sessionId);
  return {
    sessionId: Number.isFinite(sessionId) ? sessionId : 0,
    visitorId: 0,
    at: at && !Number.isNaN(at.getTime()) ? at : new Date(0),
    channel: str(j.channel),
    utmSource: str(j.utmSource),
    utmMedium: str(j.utmMedium),
    utmCampaign: str(j.utmCampaign),
    landingPath: str(j.landingPath),
    referrerHost: str(j.referrerHost),
    orgName: str(j.org),
    gclid: str(j.gclid),
  };
}

export interface SourceBucket {
  key: string;
  channel: string | null;
  source: string;
  medium: string;
  campaign: string;
  tracked: boolean;
}

export function sourceBucket(touch: Touch | null): SourceBucket {
  if (!touch) {
    return { key: NOT_TRACKED, channel: null, source: NOT_TRACKED, medium: NOT_TRACKED, campaign: NOT_TRACKED, tracked: false };
  }
  const channel = touchDimensionValue(touch, "channel");
  const source = touchDimensionValue(touch, "source");
  const medium = touchDimensionValue(touch, "medium");
  const campaign = touchDimensionValue(touch, "campaign");
  return { key: `${channel}|${source}|${medium}|${campaign}`, channel, source, medium, campaign, tracked: true };
}

export interface SourceRow extends SourceBucket {
  purchases: number;
  revenueCents: number;
  share: number | null;
}

/**
 * Purchases and revenue per channel/source/medium/campaign for one offer's
 * order lines. Lines with no touch for the chosen model land in the
 * "(not tracked)" row, so rows always sum to the totals.
 */
export function buildSourceRows(lines: OrderLine[], model: FunnelTouchModel): SourceRow[] {
  const map = new Map<string, SourceRow>();
  for (const line of lines) {
    const touch = model === "first" ? line.firstTouch : line.lastTouch ?? line.firstTouch;
    const b = sourceBucket(touch);
    const row = map.get(b.key) ?? { ...b, purchases: 0, revenueCents: 0, share: null };
    row.purchases += 1;
    row.revenueCents += line.netCents;
    map.set(b.key, row);
  }
  const totalRevenue = lines.reduce((s, l) => s + l.netCents, 0);
  return [...map.values()]
    .map((r) => ({ ...r, share: totalRevenue > 0 ? r.revenueCents / totalRevenue : null }))
    .sort((a, b) => {
      // The untracked bucket always goes last, whatever its size.
      if (a.tracked !== b.tracked) return a.tracked ? -1 : 1;
      return b.revenueCents - a.revenueCents || b.purchases - a.purchases || a.key.localeCompare(b.key);
    });
}

/** The most frequent tracked bucket among rows, for "top source / campaign". */
export function topBucket(touches: (Touch | null)[], dim: "source" | "campaign"): { value: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const t of touches) {
    if (!t) continue;
    const v = touchDimensionValue(t, dim);
    if (dim === "campaign" && v === "(not set)") continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best: { value: string; count: number } | null = null;
  for (const [value, count] of counts) {
    if (!best || count > best.count || (count === best.count && value < best.value)) best = { value, count };
  }
  return best;
}

/* ------------------------------------------------------- metric builders */

export function inRange(at: Date, w: Window): boolean {
  const t = at.getTime();
  return t >= w.start.getTime() && t < w.end.getTime();
}

export function funnelRates(m: Omit<FunnelMetrics, "rates">): FunnelRates {
  return {
    visitorToPurchase: m.salesPageVisitors === null ? null : rate(m.purchasesTracked, m.salesPageVisitors),
    // A buyer who reached checkout signed in, or bought again, may leave no
    // new initiation row, so this is capped at 100% by rate().
    initiationToPurchase: rate(m.purchases, m.checkoutInitiations),
    abandonRate: rate(m.abandonedCheckouts, m.checkoutInitiations),
  };
}

export function hasActivity(m: FunnelMetrics): boolean {
  return (
    (m.salesPageVisitors ?? 0) > 0 ||
    (m.checkoutPageVisitors ?? 0) > 0 ||
    (m.registrations ?? 0) > 0 ||
    m.checkoutInitiations > 0 ||
    m.purchases > 0
  );
}

export interface BuildInput {
  offers: OfferInfo[];
  lines: OrderLine[];
  carts: CartRow[];
  registrations: RegistrationRow[];
  /** offerId → linked form ids (funnels.offer_id + funnels.form_id). */
  formLinks: Map<number, number[]>;
  /** Distinct visitors per path, per window; null when tracking cannot answer. */
  visitors: { current: Map<string, number> | null; previous: Map<string, number> | null };
  current: Window;
  previous: Window;
  overrides?: Record<string, string>;
}

function metricsFor(
  offer: OfferInfo,
  salesPath: string | null,
  checkoutPath: string,
  formIds: number[],
  input: BuildInput,
  w: Window,
  visitors: Map<string, number> | null,
): FunnelMetrics {
  const lines = input.lines.filter((l) => l.offerId === offer.id && inRange(l.occurredAt, w));
  const carts = input.carts.filter((c) => c.offerId === offer.id && inRange(c.createdAt, w));
  let registrations: number | null = null;
  if (formIds.length > 0) {
    const people = new Set<string>();
    for (const r of input.registrations) {
      if (r.kind === "form" && formIds.includes(r.itemId) && inRange(r.occurredAt, w)) people.add(r.personKey);
    }
    registrations = people.size;
  }
  const base = {
    salesPageVisitors: visitors === null || salesPath === null ? null : visitors.get(salesPath) ?? 0,
    checkoutPageVisitors: visitors === null ? null : visitors.get(checkoutPath) ?? 0,
    registrations,
    checkoutInitiations: carts.length,
    abandonedCheckouts: carts.filter((c) => c.abandoned).length,
    recoveredCheckouts: carts.filter((c) => c.recovered).length,
    purchases: lines.length,
    purchasesTracked: lines.filter((l) => l.tracked).length,
    revenueCents: lines.reduce((s, l) => s + l.netCents, 0),
  };
  return { ...base, rates: funnelRates(base) };
}

/** One row per offer, sorted by revenue, then purchases, then visitors. */
export function buildOfferRows(input: BuildInput): OfferFunnelRow[] {
  const rows = input.offers.map((offer) => {
    const sales = deriveSalesPath(offer, input.overrides?.[String(offer.id)] ?? null);
    const checkoutPath = checkoutPathFor(offer.slug);
    const formIds = input.formLinks.get(offer.id) ?? [];
    const current = metricsFor(offer, sales.path, checkoutPath, formIds, input, input.current, input.visitors.current);
    const previous = metricsFor(offer, sales.path, checkoutPath, formIds, input, input.previous, input.visitors.previous);
    return {
      offerId: offer.id,
      slug: offer.slug,
      title: offer.title,
      status: offer.status,
      currency: offer.currency,
      salesPath: sales.path,
      salesPathSource: sales.source,
      checkoutPath,
      linkedFormIds: formIds,
      current,
      previous,
      hasActivity: hasActivity(current),
    };
  });
  return rows.sort(
    (a, b) =>
      b.current.revenueCents - a.current.revenueCents ||
      b.current.purchases - a.current.purchases ||
      b.current.checkoutInitiations - a.current.checkoutInitiations ||
      (b.current.salesPageVisitors ?? 0) - (a.current.salesPageVisitors ?? 0) ||
      a.title.localeCompare(b.title),
  );
}

export interface RegistrationSummaryRow {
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
  linkedOfferIds: number[];
}

/** Per form / event: submissions, unique people and the top tracked source. */
export function buildRegistrationRows(
  rows: RegistrationRow[],
  w: Window,
  model: FunnelTouchModel,
  formLinks: Map<number, number[]>,
): RegistrationSummaryRow[] {
  const offersByForm = new Map<number, number[]>();
  for (const [offerId, forms] of formLinks) {
    for (const f of forms) offersByForm.set(f, [...(offersByForm.get(f) ?? []), offerId]);
  }
  const groups = new Map<string, RegistrationRow[]>();
  for (const r of rows) {
    if (!inRange(r.occurredAt, w)) continue;
    const key = `${r.kind}:${r.itemId}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()]
    .map((list) => {
      const first = list[0];
      const touches = list.map((r) => (model === "first" ? r.firstTouch : r.lastTouch ?? r.firstTouch));
      return {
        kind: first.kind,
        id: first.itemId,
        title: first.title,
        slug: first.slug,
        published: first.published,
        submissions: list.length,
        people: new Set(list.map((r) => r.personKey)).size,
        tracked: list.filter((r) => r.tracked).length,
        topSource: topBucket(touches, "source"),
        topCampaign: topBucket(touches, "campaign"),
        linkedOfferIds: first.kind === "form" ? offersByForm.get(first.itemId) ?? [] : [],
      };
    })
    .sort((a, b) => b.people - a.people || b.submissions - a.submissions || a.title.localeCompare(b.title));
}

/* ------------------------------------------------------------- database */

/**
 * Keeps a session row (alias `s`) in the figures given the traffic switches —
 * the same rule the traffic overview applies.
 */
export function sessionKeepSql(settings: Pick<TrafficSettings, "botFiltering" | "excludeInternalContacts">): string {
  const parts: string[] = [];
  if (settings.botFiltering) parts.push("s.is_bot = false");
  if (settings.excludeInternalContacts) {
    parts.push(
      `NOT EXISTS (SELECT 1 FROM traffic_visitors v JOIN contacts c ON c.id = v.contact_id
                    WHERE v.id = s.visitor_id AND COALESCE(c.is_internal, false) = true)`,
    );
  }
  return parts.length ? parts.join(" AND ") : "true";
}

/** Order (alias `o`) not placed by a team/test contact, by contact id or, without one, by email. */
const ORDER_NOT_INTERNAL = `NOT EXISTS (
    SELECT 1 FROM contacts ci
     WHERE COALESCE(ci.is_internal, false)
       AND (ci.id = o.contact_id
            OR (o.contact_id IS NULL AND COALESCE(o.email, '') <> '' AND ci.email = o.email::citext)))`;

type DbRow = Record<string, unknown>;

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function d(v: unknown): Date {
  const x = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(x.getTime()) ? new Date(0) : x;
}

export async function fetchOffers(): Promise<OfferInfo[]> {
  const res = await pool.query<DbRow>(
    `SELECT o.id, o.slug, o.title, o.status, lower(COALESCE(NULLIF(o.currency, ''), 'usd')) AS currency,
            cp.course_slug, cp.course_url
       FROM offers o
       LEFT JOIN LATERAL (
         SELECT c.slug AS course_slug, c.url AS course_url
           FROM offer_products op
           JOIN products p ON p.id = op.product_id
           JOIN courses c ON c.id = COALESCE(p.course_id, p.legacy_course_id)
          WHERE op.offer_id = o.id
          ORDER BY op.sort, p.id
          LIMIT 1
       ) cp ON true
      ORDER BY o.id`,
  );
  return res.rows.map((r) => ({
    id: n(r.id),
    slug: String(r.slug),
    title: String(r.title),
    status: String(r.status),
    currency: String(r.currency ?? "usd"),
    courseSlug: r.course_slug == null ? null : String(r.course_slug),
    courseUrl: r.course_url == null ? null : String(r.course_url),
  }));
}

/**
 * Paid order lines from `from` to `to`, one per (order, offer): a cart order is
 * split by order_offer_totals with its refunds shared out pro rata.
 * $3 = offer id filter (null = all).
 */
export function orderLinesSql(withTraffic: boolean): string {
  const touch = withTraffic
    ? `tc.first_touch, tc.last_touch`
    : `NULL::jsonb AS first_touch, NULL::jsonb AS last_touch`;
  const join = withTraffic
    ? `LEFT JOIN traffic_conversions tc
         ON tc.kind = 'purchase' AND tc.source_table = 'orders' AND tc.source_id = o.id::text`
    : "";
  return `
    SELECT o.id AS order_id, COALESCE(ot.offer_id, o.offer_id) AS offer_id, o.created_at,
           lower(COALESCE(NULLIF(o.currency, ''), 'usd')) AS currency,
           CASE WHEN ot.order_id IS NOT NULL
                THEN ot.total_cents - ROUND(o.refunded_cents::numeric * ot.total_cents
                                            / NULLIF(GREATEST(o.total_cents, o.amount_cents), 0))
                ELSE GREATEST(o.total_cents, o.amount_cents) - o.refunded_cents
           END::bigint AS net_cents,
           ${touch}
      FROM orders o
      LEFT JOIN order_offer_totals ot ON o.is_cart AND ot.order_id = o.id
      ${join}
     WHERE o.status = 'paid'
       AND ${REPORTABLE_ORDER("o")}
       AND ${ORDER_NOT_INTERNAL}
       AND o.created_at >= $1 AND o.created_at < $2
       AND ($3::int IS NULL OR COALESCE(ot.offer_id, o.offer_id) = $3::int)`;
}

export async function fetchOrderLines(from: Date, to: Date, offerId: number | null, withTraffic: boolean): Promise<OrderLine[]> {
  const res = await pool.query<DbRow>(orderLinesSql(withTraffic), [from, to, offerId]);
  return res.rows.map((r) => {
    const firstTouch = touchFromJson(r.first_touch);
    const lastTouch = touchFromJson(r.last_touch);
    return {
      orderId: n(r.order_id),
      offerId: r.offer_id == null ? null : n(r.offer_id),
      occurredAt: d(r.created_at),
      netCents: Math.max(0, n(r.net_cents)),
      currency: String(r.currency ?? "usd"),
      tracked: firstTouch !== null || lastTouch !== null,
      firstTouch,
      lastTouch,
    };
  });
}

/**
 * Checkout initiations: abandoned_checkouts rows first created in the window.
 * Rows from team contacts, or recovered by a test order, are left out so the
 * initiations match the purchases they are compared with.
 */
export async function fetchCarts(from: Date, to: Date): Promise<CartRow[]> {
  const res = await pool.query<DbRow>(
    `SELECT ac.offer_id, ac.created_at,
            (ac.recovered_at IS NOT NULL) AS recovered,
            (ac.recovered_at IS NULL AND COALESCE(ac.updated_at, ac.created_at) < now() - interval '1 hour') AS abandoned
       FROM abandoned_checkouts ac
       LEFT JOIN orders o ON o.id = ac.recovered_order_id
      WHERE ac.offer_id IS NOT NULL
        AND ac.created_at >= $1 AND ac.created_at < $2
        AND (o.id IS NULL OR ${REPORTABLE_ORDER("o")})
        AND NOT EXISTS (SELECT 1 FROM contacts ci WHERE ci.email = ac.email AND COALESCE(ci.is_internal, false))`,
    [from, to],
  );
  return res.rows.map((r) => ({
    offerId: n(r.offer_id),
    createdAt: d(r.created_at),
    recovered: r.recovered === true,
    abandoned: r.abandoned === true,
  }));
}

export async function fetchFormLinks(): Promise<Map<number, number[]>> {
  const res = await pool.query<{ offer_id: number; form_id: number }>(
    `SELECT DISTINCT offer_id, form_id FROM funnels WHERE offer_id IS NOT NULL AND form_id IS NOT NULL ORDER BY 1, 2`,
  );
  const map = new Map<number, number[]>();
  for (const r of res.rows) map.set(n(r.offer_id), [...(map.get(n(r.offer_id)) ?? []), n(r.form_id)]);
  return map;
}

/** Native form submissions and event registrations (Kajabi imports and team contacts left out). */
export function registrationsSql(withTraffic: boolean): string {
  const tc = (kind: string, table: string, idExpr: string) =>
    withTraffic
      ? `LEFT JOIN traffic_conversions tc ON tc.kind = '${kind}' AND tc.source_table = '${table}' AND tc.source_id = ${idExpr}`
      : "";
  const touch = withTraffic
    ? `tc.first_touch, tc.last_touch`
    : `NULL::jsonb AS first_touch, NULL::jsonb AS last_touch`;
  const notInternal = (contactCol: string, emailCol: string) => `NOT EXISTS (
      SELECT 1 FROM contacts ci
       WHERE COALESCE(ci.is_internal, false)
         AND (ci.id = ${contactCol}
              OR (${contactCol} IS NULL AND COALESCE(${emailCol}::text, '') <> '' AND ci.email = ${emailCol}::citext)))`;
  return `
    SELECT 'form'::text AS kind, f.id AS item_id, f.name AS title, f.slug::text AS slug, f.published,
           fs.created_at AS occurred_at,
           COALESCE('c:' || fs.contact_id::text, 'e:' || lower(NULLIF(fs.email, '')), 'r:fs:' || fs.id::text) AS person_key,
           ${touch}
      FROM form_submissions fs
      JOIN forms f ON f.id = fs.form_id
      ${tc("form", "form_submissions", "fs.id::text")}
     WHERE fs.created_at >= $1 AND fs.created_at < $2
       AND COALESCE(fs.source, '') <> 'kajabi' AND fs.kajabi_id IS NULL
       AND ${notInternal("fs.contact_id", "fs.email")}
    UNION ALL
    SELECT 'event', e.id, e.title, e.slug::text, e.published,
           r.created_at,
           COALESCE('c:' || r.contact_id::text, 'e:' || lower(NULLIF(r.email::text, '')), 'r:er:' || r.id::text),
           ${touch}
      FROM event_registrations r
      JOIN events e ON e.id = r.event_id
      ${tc("signup", "event_registrations", "r.id::text")}
     WHERE r.created_at >= $1 AND r.created_at < $2
       AND COALESCE(r.source, '') <> 'kajabi' AND r.kajabi_id IS NULL
       AND ${notInternal("r.contact_id", "r.email")}`;
}

export async function fetchRegistrations(from: Date, to: Date, withTraffic: boolean): Promise<RegistrationRow[]> {
  const res = await pool.query<DbRow>(registrationsSql(withTraffic), [from, to]);
  return res.rows.map((r) => {
    const firstTouch = touchFromJson(r.first_touch);
    const lastTouch = touchFromJson(r.last_touch);
    return {
      kind: r.kind === "event" ? ("event" as const) : ("form" as const),
      itemId: n(r.item_id),
      title: String(r.title ?? ""),
      slug: String(r.slug ?? ""),
      published: r.published === true,
      occurredAt: d(r.occurred_at),
      personKey: String(r.person_key),
      tracked: firstTouch !== null || lastTouch !== null,
      firstTouch,
      lastTouch,
    };
  });
}

/** Distinct tracked visitors per path in the current and previous windows. */
export async function fetchPathVisitors(
  paths: string[],
  range: Range,
  keep: string,
): Promise<{ current: Map<string, number>; previous: Map<string, number> }> {
  const current = new Map<string, number>();
  const previous = new Map<string, number>();
  if (paths.length === 0) return { current, previous };
  const res = await pool.query<{ path: string; cur: number; prev: number }>(
    `SELECT p.path,
            count(DISTINCT p.visitor_id) FILTER (WHERE p.occurred_at >= $2)::int AS cur,
            count(DISTINCT p.visitor_id) FILTER (WHERE p.occurred_at < $2)::int AS prev
       FROM traffic_pageviews p
       JOIN traffic_sessions s ON s.id = p.session_id
      WHERE p.path = ANY ($1::text[])
        AND p.occurred_at >= $3 AND p.occurred_at < $4
        AND ${keep}
      GROUP BY p.path`,
    [paths, range.start, range.prevStart, range.end],
  );
  for (const r of res.rows) {
    current.set(r.path, n(r.cur));
    previous.set(r.path, n(r.prev));
  }
  return { current, previous };
}

/** The first tracked visit ever, or null when nothing has been recorded. */
export async function trackingSince(): Promise<Date | null> {
  const res = await pool.query<{ first: Date | null }>(`SELECT min(started_at) AS first FROM traffic_sessions`);
  return res.rows[0]?.first ?? null;
}

/**
 * Whether visitor figures can be shown for a window: tracking tables exist,
 * something has been recorded, and (for a comparison period) the whole window
 * is after the first tracked visit.
 */
export function visitorCoverage(
  ready: boolean,
  since: Date | null,
  w: Window,
): "none" | "partial" | "full" {
  if (!ready || since === null || since.getTime() >= w.end.getTime()) return "none";
  return since.getTime() > w.start.getTime() ? "partial" : "full";
}

/* -------------------------------------------------------------- reports */

function rangeJson(range: Range) {
  return {
    days: range.days,
    start: range.start.toISOString(),
    end: range.end.toISOString(),
    previousStart: range.prevStart.toISOString(),
    timeZone: range.timeZone,
  };
}

export const FUNNEL_DEFINITIONS = {
  salesPageVisitors:
    "Different people who viewed the offer's sales page in the period. Only visitors who accepted analytics cookies are recorded.",
  checkoutPageVisitors:
    "Different people who opened the offer's checkout page (/checkout/<offer>). Only visitors who accepted analytics cookies are recorded.",
  registrations:
    "People who filled in a form linked to this offer by a funnel. “—” means no form is linked to the offer.",
  checkoutInitiations:
    "People who typed their email on the checkout page in the period (saved the moment the email field is left, before payment). Counted once per person per offer: a person who comes back later is not counted again, and someone who already bought it is not counted again. Recorded for everyone, with or without cookies.",
  abandonedCheckouts:
    "Checkout initiations that did not turn into a purchase and have had no activity for over an hour.",
  purchases:
    "Paid orders for the offer in the period, free claims included (a multi-offer cart counts once for each offer in it). Fully refunded orders and test orders are left out. Lead Conversion leaves free claims out, so its counts can be lower.",
  revenue: "What those orders took, net of partial refunds. Multi-offer carts are split by each offer's own total.",
  visitorToPurchase:
    "Purchases from visitors we could track ÷ sales page visitors. Purchases from people who declined cookies are not in either figure.",
  initiationToPurchase:
    "Purchases ÷ checkout initiations. Can't go above 100%: signed-in or repeat buyers don't always leave a new initiation.",
  abandonRate: "Abandoned checkouts ÷ checkout initiations.",
};

export async function getOfferFunnels(opts: { days: number; all: boolean; overrides?: Record<string, string> }) {
  const range = await resolveRange(opts.days);
  const ready = await trafficTablesReady();
  const settings = await readTrafficSettings();
  const current: Window = { start: range.start, end: range.end };
  const previous: Window = { start: range.prevStart, end: range.start };

  const [offers, lines, carts, registrations, formLinks, since] = await Promise.all([
    fetchOffers(),
    fetchOrderLines(range.prevStart, range.end, null, ready),
    fetchCarts(range.prevStart, range.end),
    fetchRegistrations(range.prevStart, range.end, ready),
    fetchFormLinks(),
    ready ? trackingSince() : Promise.resolve(null),
  ]);

  const coverage = {
    current: visitorCoverage(ready, since, current),
    previous: visitorCoverage(ready, since, previous),
  };
  const paths = new Set<string>();
  for (const o of offers) {
    const s = deriveSalesPath(o, opts.overrides?.[String(o.id)] ?? null).path;
    if (s) paths.add(s);
    paths.add(checkoutPathFor(o.slug));
  }
  const visitors =
    coverage.current === "none"
      ? { current: null, previous: null }
      : await fetchPathVisitors([...paths], range, sessionKeepSql(settings));

  const rows = buildOfferRows({
    offers,
    lines,
    carts,
    registrations,
    formLinks,
    visitors: {
      current: coverage.current === "none" ? null : visitors.current,
      // A comparison against a period that was only partly tracked is fake.
      previous: coverage.previous === "full" ? visitors.previous : null,
    },
    current,
    previous,
    overrides: opts.overrides,
  });
  const shown = rows.filter((r) => r.hasActivity || (opts.all && r.status === "published"));

  // Tiles add up to the offer rows: only order lines tied to an offer. Paid
  // orders with no offer (legacy course orders, manual ones) are reported
  // separately so nothing silently disappears.
  const totalsFor = (w: Window) => {
    const inWindow = lines.filter((l) => inRange(l.occurredAt, w));
    const ls = inWindow.filter((l) => l.offerId !== null);
    const unlinked = inWindow.filter((l) => l.offerId === null);
    const cs = carts.filter((c) => inRange(c.createdAt, w));
    return {
      orders: new Set(ls.map((l) => l.orderId)).size,
      revenueCents: ls.reduce((s, l) => s + l.netCents, 0),
      purchasesTracked: ls.filter((l) => l.tracked).length,
      purchases: ls.length,
      checkoutInitiations: cs.length,
      abandonedCheckouts: cs.filter((c) => c.abandoned).length,
      unlinkedOrders: new Set(unlinked.map((l) => l.orderId)).size,
      unlinkedRevenueCents: unlinked.reduce((s, l) => s + l.netCents, 0),
    };
  };

  return {
    range: rangeJson(range),
    trackingReady: ready,
    trackingSince: since ? since.toISOString() : null,
    trackingEnabled: settings.trackingEnabled,
    visitorCoverage: coverage,
    definitions: FUNNEL_DEFINITIONS,
    totals: { current: totalsFor(current), previous: totalsFor(previous) },
    offerCount: { shown: shown.length, withActivity: rows.filter((r) => r.hasActivity).length, all: rows.length },
    offers: shown,
  };
}

export async function getRegistrations(opts: { days: number; model: FunnelTouchModel }) {
  const range = await resolveRange(opts.days);
  const ready = await trafficTablesReady();
  const [rows, formLinks, offers] = await Promise.all([
    fetchRegistrations(range.start, range.end, ready),
    fetchFormLinks(),
    fetchOffers(),
  ]);
  const titles = new Map(offers.map((o) => [o.id, o.title]));
  return {
    range: rangeJson(range),
    trackingReady: ready,
    model: opts.model,
    definition:
      "Form replies and event sign-ups made on this site in the period (imports from Kajabi and your own team left out). “People” counts each person once per form or event. Top source and campaign come from the visits we could track.",
    rows: buildRegistrationRows(rows, { start: range.start, end: range.end }, opts.model, formLinks).map((r) => ({
      ...r,
      linkedOffers: r.linkedOfferIds.map((id) => ({ id, title: titles.get(id) ?? `Offer ${id}` })),
    })),
  };
}

export async function getOfferSources(opts: { offerId: number; days: number; model: FunnelTouchModel }) {
  const offers = await fetchOffers();
  const offer = offers.find((o) => o.id === opts.offerId);
  if (!offer) return null;
  const range = await resolveRange(opts.days);
  const ready = await trafficTablesReady();
  const settings = await readTrafficSettings();
  const lines = await fetchOrderLines(range.start, range.end, offer.id, ready);
  const rows = buildSourceRows(lines, opts.model);

  // Pages the same visit viewed before reaching this offer's checkout — the
  // real sales pages, which helps when the derived one is wrong or missing.
  let beforeCheckout: { path: string; visitors: number }[] = [];
  if (ready) {
    const res = await pool.query<{ path: string; visitors: number }>(
      `SELECT p2.path, count(DISTINCT p2.visitor_id)::int AS visitors
         FROM traffic_pageviews p1
         JOIN traffic_sessions s ON s.id = p1.session_id
         JOIN traffic_pageviews p2 ON p2.session_id = p1.session_id
                                  AND p2.occurred_at <= p1.occurred_at
                                  AND p2.path <> p1.path
        WHERE p1.path = $1 AND p1.occurred_at >= $2 AND p1.occurred_at < $3
          AND p2.path NOT LIKE '/checkout/%'
          AND ${sessionKeepSql(settings)}
        GROUP BY p2.path
        ORDER BY 2 DESC, 1
        LIMIT 8`,
      [checkoutPathFor(offer.slug), range.start, range.end],
    );
    beforeCheckout = res.rows.map((r) => ({ path: r.path, visitors: n(r.visitors) }));
  }

  return {
    range: rangeJson(range),
    trackingReady: ready,
    model: opts.model,
    offer: { id: offer.id, title: offer.title, slug: offer.slug, currency: offer.currency },
    totals: {
      purchases: lines.length,
      revenueCents: lines.reduce((s, l) => s + l.netCents, 0),
      tracked: lines.filter((l) => l.tracked).length,
    },
    rows,
    beforeCheckout,
  };
}
