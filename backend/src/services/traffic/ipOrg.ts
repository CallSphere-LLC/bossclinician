import { Resolver } from "node:dns/promises";
import { pool } from "../../db/pool";
import { isReservedIp, parseIp, truncateIp } from "./classify";
import { classifyOrg } from "./orgClassify";
import { CYMRU_AS_NAME, cymruOriginQuery, parseAsName, parseOrigin, pickPtrHost } from "./ipOrgParse";
import type { OrgResolution, OrgSignals, OrgType } from "./visitorTypes";

/**
 * IP → organisation, resolved for $0 from public routing data.
 *
 *   1. Reverse DNS (PTR) of the address — a corporate netblock often names
 *      itself after the company.
 *   2. Team Cymru's free IP-to-ASN mapping over DNS (origin + AS name).
 *
 * PRIVACY: the raw address is used only here, in memory, during the lookup.
 * Results are cached under the TRUNCATED prefix (/24 or /48) in
 * `traffic_org_cache`; nothing downstream ever sees the full address.
 *
 * FAIR USE: Team Cymru's service is a free courtesy. Two-tier cache (process
 * map → table), negative caching, one in-flight lookup per prefix, and a hard
 * cap of new lookups per minute — over the cap we degrade, never queue.
 *
 * FAILURE: nothing here throws. It sits behind a fire-and-forget beacon.
 */

const DNS_TIMEOUT_MS = 1200;
const RESOLVE_BUDGET_MS = 2600;
const MAX_LOOKUPS_PER_MINUTE = 120;
const MEM_CACHE_MAX = 5000;
const MEM_TTL_MS = 30 * 60 * 1000;
const POSITIVE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 24 * 60 * 60 * 1000;

const resolver = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, ms);
    if (typeof timer.unref === "function") timer.unref();
    work.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

async function reverseDns(ip: string): Promise<string | null> {
  const hosts = await withTimeout(resolver.reverse(ip), DNS_TIMEOUT_MS);
  if (!hosts || hosts.length === 0) return null;
  return pickPtrHost(hosts);
}

async function txtRecords(name: string): Promise<string[]> {
  const records = await withTimeout(resolver.resolveTxt(name), DNS_TIMEOUT_MS);
  if (!records) return [];
  return records.map((chunks) => chunks.join("").trim()).filter((s) => s.length > 0);
}

async function collectSignals(ip: string): Promise<OrgSignals> {
  const parsed = parseIp(ip);
  if (!parsed) return {};
  const [ptrHost, originRecords] = await Promise.all([reverseDns(ip), txtRecords(cymruOriginQuery(parsed))]);
  const origin = parseOrigin(originRecords);
  if (!origin) return { ptrHost, asn: null, asnOrg: null, country: null };
  const asName = parseAsName(await txtRecords(`AS${origin.asn}.${CYMRU_AS_NAME}`));
  return { ptrHost, asn: origin.asn, asnOrg: asName.name, country: origin.country ?? asName.country };
}

// ── caches ──────────────────────────────────────────────────────────────────

type MemEntry = { value: OrgResolution; expiresAt: number };
const memCache = new Map<string, MemEntry>();

function memGet(key: string): OrgResolution | null {
  const hit = memCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    memCache.delete(key);
    return null;
  }
  memCache.delete(key);
  memCache.set(key, hit);
  return hit.value;
}

function memSet(key: string, value: OrgResolution): void {
  memCache.delete(key);
  memCache.set(key, { value, expiresAt: Date.now() + MEM_TTL_MS });
  while (memCache.size > MEM_CACHE_MAX) {
    const oldest = memCache.keys().next();
    if (oldest.done) break;
    memCache.delete(oldest.value);
  }
}

const KNOWN_ORG_TYPES: readonly OrgType[] = [
  "business",
  "education",
  "government",
  "consumer_isp",
  "mobile_carrier",
  "hosting",
  "vpn_proxy",
  "unknown",
];

interface CacheRow {
  org_name: string | null;
  org_domain: string | null;
  org_type: string | null;
  asn: string | null;
  asn_org: string | null;
  ptr_host: string | null;
  country: string | null;
  confidence: number | null;
  reasons: unknown;
  resolved_at: Date | string | null;
}

function rowToResolution(row: CacheRow): OrgResolution {
  const orgType = (KNOWN_ORG_TYPES as readonly string[]).includes(row.org_type ?? "")
    ? (row.org_type as OrgType)
    : "unknown";
  return {
    orgType,
    companyName: row.org_name,
    companyDomain: row.org_domain,
    asn: row.asn,
    asnOrg: row.asn_org,
    ptrHost: row.ptr_host,
    country: row.country,
    confidence: typeof row.confidence === "number" ? row.confidence : 0,
    reasons: Array.isArray(row.reasons) ? row.reasons.filter((r): r is string => typeof r === "string") : [],
  };
}

function isNegative(res: OrgResolution): boolean {
  return res.orgType === "unknown" && !res.companyName && !res.asn;
}

async function dbGet(prefix: string): Promise<{ res: OrgResolution; ageMs: number } | null> {
  try {
    const { rows } = await pool.query<CacheRow>(
      `SELECT org_name, org_domain, org_type, asn, asn_org, ptr_host, country, confidence, reasons, resolved_at
         FROM traffic_org_cache WHERE ip_prefix = $1`,
      [prefix],
    );
    const row = rows[0];
    if (!row) return null;
    const ts = row.resolved_at ? new Date(row.resolved_at).getTime() : NaN;
    return { res: rowToResolution(row), ageMs: Number.isFinite(ts) ? Date.now() - ts : Number.POSITIVE_INFINITY };
  } catch {
    return null;
  }
}

async function dbPut(prefix: string, res: OrgResolution): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO traffic_org_cache
         (ip_prefix, org_name, org_domain, org_type, asn, asn_org, ptr_host, country, confidence, reasons, resolved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, now())
       ON CONFLICT (ip_prefix) DO UPDATE SET
         org_name = EXCLUDED.org_name, org_domain = EXCLUDED.org_domain, org_type = EXCLUDED.org_type,
         asn = EXCLUDED.asn, asn_org = EXCLUDED.asn_org, ptr_host = EXCLUDED.ptr_host,
         country = EXCLUDED.country, confidence = EXCLUDED.confidence, reasons = EXCLUDED.reasons,
         resolved_at = now()`,
      [
        prefix,
        res.companyName,
        res.companyDomain,
        res.orgType,
        res.asn,
        res.asnOrg,
        res.ptrHost,
        res.country,
        Math.max(0, Math.min(100, Math.round(res.confidence))),
        JSON.stringify((res.reasons ?? []).slice(0, 20)),
      ],
    );
  } catch {
    /* best effort */
  }
}

let windowStartedAt = 0;
let windowCount = 0;
function takeLookupSlot(): boolean {
  const now = Date.now();
  if (now - windowStartedAt >= 60_000) {
    windowStartedAt = now;
    windowCount = 0;
  }
  if (windowCount >= MAX_LOOKUPS_PER_MINUTE) return false;
  windowCount += 1;
  return true;
}

const inFlight = new Map<string, Promise<OrgResolution | null>>();

/**
 * Resolve the organisation behind `ip`, cached under its truncated prefix.
 * Returns null for private/reserved/unparseable addresses or when the fair-use
 * governor is saturated with nothing cached. Never throws.
 */
export async function resolveIpOrg(ip: string): Promise<{ prefix: string; org: OrgResolution } | null> {
  try {
    const parsed = parseIp(ip);
    if (!parsed || isReservedIp(parsed)) return null;
    const prefix = truncateIp(ip);
    if (!prefix) return null;

    const mem = memGet(prefix);
    if (mem) return { prefix, org: mem };

    let work = inFlight.get(prefix);
    if (!work) {
      work = (async (): Promise<OrgResolution | null> => {
        const cached = await dbGet(prefix);
        if (cached && cached.ageMs < (isNegative(cached.res) ? NEGATIVE_TTL_MS : POSITIVE_TTL_MS)) {
          memSet(prefix, cached.res);
          return cached.res;
        }
        if (!takeLookupSlot()) {
          if (cached) {
            memSet(prefix, cached.res);
            return cached.res;
          }
          return null;
        }
        const signals = await withTimeout(collectSignals(ip), RESOLVE_BUDGET_MS);
        const resolved = classifyOrg(signals ?? {});
        const res: OrgResolution = signals === null ? { ...resolved, reasons: [...resolved.reasons, "dns:timeout"] } : resolved;
        memSet(prefix, res);
        await dbPut(prefix, res);
        return res;
      })();
      inFlight.set(prefix, work);
      void work.finally(() => inFlight.delete(prefix)).catch(() => undefined);
    }
    const org = await work;
    return org ? { prefix, org } : null;
  } catch {
    return null;
  }
}

/** Cache-only read by prefix (no DNS). For report paths. */
export async function cachedOrgForPrefix(prefix: string): Promise<OrgResolution | null> {
  const mem = memGet(prefix);
  if (mem) return mem;
  const hit = await dbGet(prefix);
  return hit ? hit.res : null;
}
