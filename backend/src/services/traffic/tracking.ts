import type { NextFunction, Request, Response } from "express";
import { pool } from "../../db/pool";
import { env } from "../../config/env";
import {
  classifyBot,
  classifyChannel,
  cleanKey,
  clip,
  isPlausibleClickId,
  isPublicIp,
  isTrackablePath,
  parseUserAgent,
  sanitizePath,
  sanitizeReferrer,
  truncateIp,
} from "./classify";
import { resolveIpOrg } from "./ipOrg";
import { isExcludedIp, isExcludedPath, readTrafficSettings, type TrafficSettings } from "./settings";
import { isIdentifiableOrg } from "./visitorTypes";

/**
 * First-party tracking — ingest and conversion linking.
 *
 * The browser (frontend/src/lib/trafficTracker.ts, loaded only with analytics
 * consent) posts small beacons to POST /api/traffic/beacon. `ingestBeacon` is
 * called AFTER the 204 has been sent, so nothing here can slow a page down; it
 * never throws.
 *
 * `recordConversion` is the one function the rest of the codebase calls when a
 * visitor becomes somebody: a lead, a form reply, a quiz, a booking, a sign-up,
 * a paid order. It links the browser to the contact (person-level
 * identification, first-party only) and snapshots first / last touch.
 */

/** Below this confidence a network-derived organisation is never named. */
export const MIN_ORG_CONFIDENCE = 70;

export const VISITOR_HEADER = "x-bc-visitor";

/** The browser's visitor key from the `X-BC-Visitor` header, if it is one of ours. */
export function visitorKeyOf(req: Request): string | null {
  const fromLocals = (req.res?.locals as { trafficVisitorKey?: unknown } | undefined)?.trafficVisitorKey;
  if (typeof fromLocals === "string") return cleanKey(fromLocals);
  const raw = req.headers[VISITOR_HEADER];
  return cleanKey(Array.isArray(raw) ? raw[0] : raw);
}

/**
 * Optional express middleware: copies the header onto `res.locals.trafficVisitorKey`.
 * The hooks read the header directly through `visitorKeyOf`, so mounting this
 * is not required for them to work.
 */
export function attachVisitor(req: Request, res: Response, next: NextFunction): void {
  const raw = req.headers[VISITOR_HEADER];
  const key = cleanKey(Array.isArray(raw) ? raw[0] : raw);
  if (key) res.locals.trafficVisitorKey = key;
  next();
}

// ─────────────────────────────────────────────────────────────────────────────
// Settings (owned by the Traffic Settings page — services/traffic/settings.ts)
// ─────────────────────────────────────────────────────────────────────────────

let settingsCache: { at: number; value: TrafficSettings | null } | null = null;

/** Briefly cached so a busy page does not read the settings row per beacon. */
async function cachedSettings(): Promise<TrafficSettings | null> {
  if (settingsCache && Date.now() - settingsCache.at < 60_000) return settingsCache.value;
  let value: TrafficSettings | null = null;
  try {
    value = await readTrafficSettings();
  } catch {
    value = null;
  }
  settingsCache = { at: Date.now(), value };
  return value;
}

/** Excluded addresses: exact, string prefix (settings.ts), or the same /24 · /48 as a CIDR entry. */
function ipExcluded(ip: string, settings: TrafficSettings): boolean {
  if (isExcludedIp(ip, settings)) return true;
  const prefix = truncateIp(ip);
  return settings.excludedIps.some((entry) => entry.includes("/") && truncateIp(entry.split("/")[0] ?? "") === prefix);
}

/** Hosts that are this site, from env (never hard-coded). */
export function ownHosts(): string[] {
  const hosts = new Set<string>();
  for (const origin of [env.publicSiteUrl, env.frontendOrigin, env.adminOrigin]) {
    try {
      if (origin && origin !== "*") hosts.add(new URL(origin).hostname.toLowerCase().replace(/^www\./, ""));
    } catch {
      /* not a URL */
    }
  }
  return [...hosts];
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin exclusion
// ─────────────────────────────────────────────────────────────────────────────

const adminIpCache = new Map<string, { at: number; admin: boolean }>();

/**
 * True when this public address has an active admin session in the last day.
 * Only ever asked for a PUBLIC address: if the proxy collapsed every visitor
 * onto one internal address, matching on it would drop the whole site.
 */
async function isAdminAddress(ip: string): Promise<boolean> {
  if (!isPublicIp(ip)) return false;
  const hit = adminIpCache.get(ip);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.admin;
  let admin = false;
  try {
    const { rows } = await pool.query(
      `SELECT 1 FROM admin_sessions
        WHERE ip = $1 AND revoked_at IS NULL
          AND COALESCE(last_used_at, created_at) > now() - interval '24 hours'
        LIMIT 1`,
      [ip],
    );
    admin = rows.length > 0;
  } catch {
    admin = false;
  }
  if (adminIpCache.size > 2000) adminIpCache.clear();
  adminIpCache.set(ip, { at: Date.now(), admin });
  return admin;
}

// ─────────────────────────────────────────────────────────────────────────────
// Beacon ingest
// ─────────────────────────────────────────────────────────────────────────────

export type BeaconType = "pageview" | "leave" | "event";

/** Events the tracker may send; anything else is dropped. */
const ALLOWED_EVENTS = new Set([
  "cta_click",
  "outbound_click",
  "form_submit",
  "checkout_start",
  "video_play",
  "file_download",
  "scroll_depth",
]);

export interface BeaconInput {
  type: BeaconType;
  visitorKey: string;
  sessionKey: string;
  path: string;
  title: string | null;
  referrer: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null };
  clickIds: { gclid: string | null; gbraid: string | null; wbraid: string | null; fbclid: string | null; msclkid: string | null };
  seconds: number | null;
  scrollPct: number | null;
  eventName: string | null;
  props: Record<string, string | number | boolean>;
  automated: boolean;
}

function num(value: unknown, max: number): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(max, Math.round(n)));
}

/** Validate one untrusted beacon body (already JSON-parsed). Null when unusable. */
export function parseBeacon(body: unknown): BeaconInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const visitorKey = cleanKey(b.v);
  const sessionKey = cleanKey(b.s);
  if (!visitorKey || !sessionKey) return null;
  const type = b.t === "pageview" || b.t === "leave" || b.t === "event" ? b.t : null;
  if (!type) return null;
  const path = sanitizePath(b.p);
  const u = (b.u && typeof b.u === "object" ? b.u : {}) as Record<string, unknown>;
  const c = (b.c && typeof b.c === "object" ? b.c : {}) as Record<string, unknown>;
  const eventName = type === "event" ? clip(b.e, 40) : null;
  if (type === "event" && (!eventName || !ALLOWED_EVENTS.has(eventName))) return null;
  const props: Record<string, string | number | boolean> = {};
  if (b.pr && typeof b.pr === "object" && !Array.isArray(b.pr)) {
    for (const [k, v] of Object.entries(b.pr as Record<string, unknown>).slice(0, 10)) {
      if (!/^[A-Za-z0-9_]{1,40}$/.test(k)) continue;
      if (typeof v === "string") props[k] = v.slice(0, 200);
      else if (typeof v === "number" && Number.isFinite(v)) props[k] = v;
      else if (typeof v === "boolean") props[k] = v;
    }
  }
  return {
    type,
    visitorKey,
    sessionKey,
    path,
    title: clip(b.ti, 200),
    referrer: clip(b.r, 2048),
    utm: {
      source: clip(u.source, 120),
      medium: clip(u.medium, 120),
      campaign: clip(u.campaign, 200),
      term: clip(u.term, 200),
      content: clip(u.content, 200),
    },
    clickIds: {
      gclid: clip(c.gclid, 512),
      gbraid: clip(c.gbraid, 512),
      wbraid: clip(c.wbraid, 512),
      fbclid: clip(c.fbclid, 512),
      msclkid: clip(c.msclkid, 512),
    },
    seconds: num(b.sec, 6 * 60 * 60),
    scrollPct: num(b.sc, 100),
    eventName,
    props,
    automated: b.wd === true,
  };
}

export interface BeaconContext {
  /** Raw client address — used in memory for the org lookup, never stored. */
  ip: string;
  userAgent: string;
  hasAdminCookie: boolean;
  /** Edge geo headers when a CDN supplies them; otherwise null. */
  geo: { country: string | null; region: string | null; city: string | null };
}

/** Never throws. Called after the 204 has been sent. */
export async function ingestBeacon(input: BeaconInput, ctx: BeaconContext): Promise<void> {
  try {
    if (ctx.hasAdminCookie) return;
    if (!isTrackablePath(input.path)) return;
    const bot = classifyBot(ctx.userAgent);
    if (bot.isBot) return;
    const settings = await cachedSettings();
    if (settings && !settings.trackingEnabled) return;
    if (settings && isExcludedPath(input.path, settings)) return;
    if (settings && ipExcluded(ctx.ip, settings)) return;
    if (await isAdminAddress(ctx.ip)) return;

    const visitor = await pool.query<{ id: string }>(
      `INSERT INTO traffic_visitors (visitor_key) VALUES ($1)
       ON CONFLICT (visitor_key) DO UPDATE SET last_seen_at = now()
       RETURNING id`,
      [input.visitorKey],
    );
    const visitorId = Number(visitor.rows[0]?.id);
    if (!Number.isFinite(visitorId)) return;

    const sessionId = await ensureSession(visitorId, input, ctx);
    if (sessionId === null) return;

    if (input.type === "pageview") {
      await pool.query(
        `INSERT INTO traffic_pageviews (session_id, visitor_id, path, title) VALUES ($1, $2, $3, $4)`,
        [sessionId, visitorId, input.path, input.title],
      );
      await pool.query(
        `UPDATE traffic_sessions
            SET pageviews = pageviews + 1, last_seen_at = now(),
                duration_seconds = GREATEST(duration_seconds, EXTRACT(EPOCH FROM now() - started_at)::int)
          WHERE id = $1`,
        [sessionId],
      );
      await pool.query(
        `UPDATE traffic_visitors SET pageviews_count = pageviews_count + 1, last_seen_at = now() WHERE id = $1`,
        [visitorId],
      );
    } else if (input.type === "leave") {
      await pool.query(
        `UPDATE traffic_pageviews
            SET seconds_on_page = GREATEST(COALESCE(seconds_on_page, 0), $3),
                scroll_pct = GREATEST(COALESCE(scroll_pct, 0), $4)
          WHERE id = (SELECT id FROM traffic_pageviews WHERE session_id = $1 AND path = $2
                       ORDER BY occurred_at DESC LIMIT 1)`,
        [sessionId, input.path, input.seconds ?? 0, input.scrollPct ?? 0],
      );
      await pool.query(
        `UPDATE traffic_sessions
            SET last_seen_at = now(),
                duration_seconds = GREATEST(duration_seconds, EXTRACT(EPOCH FROM now() - started_at)::int)
          WHERE id = $1`,
        [sessionId],
      );
    } else if (input.eventName) {
      await pool.query(
        `INSERT INTO traffic_events (session_id, visitor_id, name, path, props) VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [sessionId, visitorId, input.eventName, input.path, JSON.stringify(input.props)],
      );
      await pool.query(`UPDATE traffic_sessions SET last_seen_at = now() WHERE id = $1`, [sessionId]);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[traffic] beacon ingest failed:", err instanceof Error ? err.message : err);
  }
}

async function ensureSession(visitorId: number, input: BeaconInput, ctx: BeaconContext): Promise<number | null> {
  const existing = await pool.query<{ id: string; visitor_id: string | null }>(
    `SELECT id, visitor_id FROM traffic_sessions WHERE session_key = $1`,
    [input.sessionKey],
  );
  if (existing.rows[0]) {
    // A session key belongs to the browser that minted it; never re-home it.
    return Number(existing.rows[0].visitor_id) === visitorId ? Number(existing.rows[0].id) : null;
  }

  const ua = parseUserAgent(ctx.userAgent);
  const ref = sanitizeReferrer(input.referrer);
  const channel = classifyChannel({
    referrerHost: ref.host,
    utmSource: input.utm.source,
    utmMedium: input.utm.medium,
    ...input.clickIds,
    ownHosts: ownHosts(),
  });
  const own = ref.host !== null && ownHosts().some((h) => ref.host === h || ref.host?.endsWith(`.${h}`));
  const clickId = (v: string | null) => (isPlausibleClickId(v) ? v : null);

  const inserted = await pool.query<{ id: string; inserted: boolean }>(
    `INSERT INTO traffic_sessions
       (session_key, visitor_id, landing_path, referrer, referrer_host, channel,
        utm_source, utm_medium, utm_campaign, utm_term, utm_content,
        gclid, gbraid, wbraid, fbclid, msclkid, device, browser, os,
        country, region, city, ip_prefix, is_bot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
     ON CONFLICT (session_key) DO UPDATE SET last_seen_at = now()
     RETURNING id, (xmax = 0) AS inserted`,
    [
      input.sessionKey,
      visitorId,
      input.path,
      own ? null : ref.referrer,
      own ? null : ref.host,
      channel.channel,
      input.utm.source,
      input.utm.medium,
      input.utm.campaign,
      input.utm.term,
      input.utm.content,
      clickId(input.clickIds.gclid),
      clickId(input.clickIds.gbraid),
      clickId(input.clickIds.wbraid),
      clickId(input.clickIds.fbclid),
      clickId(input.clickIds.msclkid),
      ua.device,
      ua.browser,
      ua.os,
      ctx.geo.country,
      ctx.geo.region,
      ctx.geo.city,
      truncateIp(ctx.ip),
      input.automated,
    ],
  );
  const row = inserted.rows[0];
  if (!row) return null;
  const sessionId = Number(row.id);
  if (!row.inserted) return sessionId;

  await pool.query(
    `UPDATE traffic_visitors
        SET sessions_count = sessions_count + 1,
            first_session_id = COALESCE(first_session_id, $2),
            last_seen_at = now()
      WHERE id = $1`,
    [visitorId, sessionId],
  );

  // Detached: the DNS lookup (up to a few seconds) must not hold up this
  // pageview's insert, or a quick leave beacon would land before it.
  void enrichSession(sessionId, ctx.ip);
  return sessionId;
}

/**
 * Organisation enrichment, while the raw address is still in memory. Only the
 * derived fields are written; a name only when the classifier is confident.
 * Never throws.
 */
async function enrichSession(sessionId: number, ip: string): Promise<void> {
  try {
    const resolved = await resolveIpOrg(ip);
    if (!resolved) return;
    const { org } = resolved;
    const nameable = isIdentifiableOrg(org.orgType) && org.confidence >= MIN_ORG_CONFIDENCE;
    await pool.query(
      `UPDATE traffic_sessions
          SET org_type = $2, org_name = $3, org_domain = $4,
              country = COALESCE(country, $5)
        WHERE id = $1`,
      [sessionId, org.orgType, nameable ? org.companyName : null, nameable ? org.companyDomain : null, org.country],
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[traffic] org enrichment failed:", err instanceof Error ? err.message : err);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Conversions
// ─────────────────────────────────────────────────────────────────────────────

export type ConversionKind = "lead" | "form" | "quiz" | "booking" | "signup" | "purchase";

export interface RecordConversionInput {
  visitorKey?: string | null;
  contactId?: number | null;
  kind: ConversionKind | string;
  sourceTable: string;
  sourceId: string | number;
  valueCents?: number | null;
  currency?: string | null;
  occurredAt?: Date;
}

interface TouchRow {
  id: string;
  started_at: Date;
  channel: string | null;
  landing_path: string | null;
  referrer_host: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  msclkid: string | null;
  fbclid: string | null;
  org_name: string | null;
}

function touchJson(row: TouchRow | undefined): Record<string, unknown> | null {
  if (!row) return null;
  const channel = classifyChannel({
    referrerHost: row.referrer_host,
    utmSource: row.utm_source,
    utmMedium: row.utm_medium,
    gclid: row.gclid,
    gbraid: row.gbraid,
    wbraid: row.wbraid,
    msclkid: row.msclkid,
    fbclid: row.fbclid,
    ownHosts: ownHosts(),
  });
  return {
    sessionId: Number(row.id),
    at: row.started_at instanceof Date ? row.started_at.toISOString() : String(row.started_at),
    channel: row.channel ?? channel.channel,
    source: channel.source,
    landingPath: row.landing_path,
    referrerHost: row.referrer_host,
    utmSource: row.utm_source,
    utmMedium: row.utm_medium,
    utmCampaign: row.utm_campaign,
    utmTerm: row.utm_term,
    gclid: row.gclid,
    gbraid: row.gbraid,
    wbraid: row.wbraid,
    org: row.org_name,
  };
}

const TOUCH_COLUMNS = `id, started_at, channel, landing_path, referrer_host, utm_source, utm_medium,
  utm_campaign, utm_term, gclid, gbraid, wbraid, msclkid, fbclid, org_name`;

/** Which browser does this conversion belong to? Explicit key → checkout event → contact. */
async function resolveVisitor(input: RecordConversionInput): Promise<{ visitorId: number | null; sessionId: number | null }> {
  const key = cleanKey(input.visitorKey ?? null);
  if (key) {
    const { rows } = await pool.query<{ id: string }>(`SELECT id FROM traffic_visitors WHERE visitor_key = $1`, [key]);
    if (rows[0]) return { visitorId: Number(rows[0].id), sessionId: null };
  }
  if (input.sourceTable === "orders") {
    const { rows } = await pool.query<{ visitor_id: string | null; session_id: string | null }>(
      `SELECT visitor_id, session_id FROM traffic_events
        WHERE name = 'checkout_start' AND props->>'orderId' = $1
        ORDER BY occurred_at DESC LIMIT 1`,
      [String(input.sourceId)],
    );
    if (rows[0]?.visitor_id) {
      return { visitorId: Number(rows[0].visitor_id), sessionId: rows[0].session_id ? Number(rows[0].session_id) : null };
    }
  }
  if (input.contactId) {
    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM traffic_visitors WHERE contact_id = $1 ORDER BY last_seen_at DESC LIMIT 1`,
      [input.contactId],
    );
    if (rows[0]) return { visitorId: Number(rows[0].id), sessionId: null };
  }
  return { visitorId: null, sessionId: null };
}

/**
 * Record that a visitor converted, and link their browser to the contact.
 * Idempotent per (kind, source_table, source_id). Never throws.
 */
export async function recordConversion(input: RecordConversionInput): Promise<void> {
  try {
    const occurredAt = input.occurredAt ?? new Date();
    const contactId = input.contactId && Number.isInteger(input.contactId) ? input.contactId : null;
    const { visitorId, sessionId: knownSession } = await resolveVisitor(input);

    let first: TouchRow | undefined;
    let last: TouchRow | undefined;
    let gclid: string | null = null;
    if (visitorId !== null) {
      const sessions = await pool.query<TouchRow>(
        `SELECT ${TOUCH_COLUMNS} FROM traffic_sessions
          WHERE visitor_id = $1 AND started_at <= $2::timestamptz + interval '5 minutes'
          ORDER BY started_at ASC`,
        [visitorId, occurredAt],
      );
      first = sessions.rows[0];
      last = knownSession !== null ? sessions.rows.find((s) => Number(s.id) === knownSession) : undefined;
      last = last ?? sessions.rows[sessions.rows.length - 1];
      // The newest real Google click inside Google's 90-day window.
      const cutoff = occurredAt.getTime() - 90 * 86_400_000;
      for (let i = sessions.rows.length - 1; i >= 0; i -= 1) {
        const s = sessions.rows[i];
        if (s && s.gclid && new Date(s.started_at).getTime() >= cutoff) {
          gclid = s.gclid;
          break;
        }
      }
    }

    const sessionId = last ? Number(last.id) : knownSession;
    await pool.query(
      `INSERT INTO traffic_conversions
         (visitor_id, session_id, contact_id, kind, source_table, source_id, value_cents, currency,
          occurred_at, first_touch, last_touch, gclid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12)
       ON CONFLICT (kind, source_table, source_id) DO UPDATE SET
         visitor_id = COALESCE(traffic_conversions.visitor_id, EXCLUDED.visitor_id),
         session_id = COALESCE(traffic_conversions.session_id, EXCLUDED.session_id),
         contact_id = COALESCE(traffic_conversions.contact_id, EXCLUDED.contact_id),
         first_touch = COALESCE(traffic_conversions.first_touch, EXCLUDED.first_touch),
         last_touch = COALESCE(traffic_conversions.last_touch, EXCLUDED.last_touch),
         gclid = COALESCE(traffic_conversions.gclid, EXCLUDED.gclid)`,
      [
        visitorId,
        sessionId,
        contactId,
        String(input.kind).slice(0, 40),
        String(input.sourceTable).slice(0, 60),
        String(input.sourceId).slice(0, 120),
        input.valueCents != null && Number.isFinite(input.valueCents) ? Math.round(input.valueCents) : null,
        input.currency ? String(input.currency).toLowerCase().slice(0, 8) : null,
        occurredAt,
        JSON.stringify(touchJson(first)),
        JSON.stringify(touchJson(last)),
        gclid,
      ],
    );

    if (visitorId !== null) {
      if (contactId !== null) {
        await pool.query(
          `UPDATE traffic_visitors
              SET contact_id = COALESCE(contact_id, $2), identified_at = COALESCE(identified_at, now())
            WHERE id = $1`,
          [visitorId, contactId],
        );
      }
      if (sessionId !== null) {
        await pool.query(`UPDATE traffic_sessions SET converted = true WHERE id = $1`, [sessionId]);
      }
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[traffic] recordConversion failed:", err instanceof Error ? err.message : err);
  }
}

/**
 * Remember which browser started checkout for an order, so the paid webhook
 * (which has no browser) can attribute the purchase. Never throws.
 */
export async function recordCheckoutStart(visitorKey: string | null, orderId: number, path = "/checkout"): Promise<void> {
  try {
    const key = cleanKey(visitorKey);
    if (!key) return;
    const { rows } = await pool.query<{ visitor_id: string; session_id: string | null }>(
      `SELECT v.id AS visitor_id,
              (SELECT s.id FROM traffic_sessions s WHERE s.visitor_id = v.id ORDER BY s.last_seen_at DESC LIMIT 1) AS session_id
         FROM traffic_visitors v WHERE v.visitor_key = $1`,
      [key],
    );
    const row = rows[0];
    if (!row) return;
    await pool.query(
      `INSERT INTO traffic_events (session_id, visitor_id, name, path, props)
       VALUES ($1, $2, 'checkout_start', $3, $4::jsonb)`,
      [row.session_id, row.visitor_id, sanitizePath(path), JSON.stringify({ orderId: String(orderId) })],
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[traffic] recordCheckoutStart failed:", err instanceof Error ? err.message : err);
  }
}
