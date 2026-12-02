/**
 * Pure parsing for the IP → organisation resolver (ipOrg.ts). No I/O here, so
 * it is unit-testable without DNS or a database.
 *
 * Team Cymru's free IP-to-ASN mapping over DNS:
 *   origin:  TXT '<reversed-octets>.origin.asn.cymru.com'
 *            → "64496 | 192.0.2.0/24 | US | arin | 2010-11-25"
 *               ASN  | prefix        | CC | registry | allocated
 *   AS name: TXT 'AS<asn>.asn.cymru.com'
 *            → "64496 | US | arin | 2000-03-30 | EXAMPLE-NET - Example Networks LLC, US"
 *   IPv6 uses origin6.asn.cymru.com with the nibble-reversed address.
 */

import type { ParsedIp } from "./classify";

export const CYMRU_ORIGIN_V4 = "origin.asn.cymru.com";
export const CYMRU_ORIGIN_V6 = "origin6.asn.cymru.com";
export const CYMRU_AS_NAME = "asn.cymru.com";

/** The origin TXT name for an address: reversed octets, or reversed nibbles for v6. */
export function cymruOriginQuery(parsed: ParsedIp): string {
  if (parsed.family === 4) return `${[...parsed.octets].reverse().join(".")}.${CYMRU_ORIGIN_V4}`;
  return `${parsed.nibbles.split("").reverse().join(".")}.${CYMRU_ORIGIN_V6}`;
}

export type OriginAnswer = { asn: string; prefix: string; country: string | null };

/**
 * Pick the most specific announced prefix (longest prefix length) among the
 * TXT answers; a multi-origin ASN field ("64496 64497") reports the first.
 */
export function parseOrigin(records: string[]): OriginAnswer | null {
  let best: OriginAnswer | null = null;
  let bestLen = -1;
  for (const record of records) {
    const fields = record.split("|").map((f) => f.trim());
    if (fields.length < 3) continue;
    const asn = (fields[0] ?? "").split(/\s+/)[0] ?? "";
    if (!/^\d{1,10}$/.test(asn)) continue;
    const prefix = fields[1] ?? "";
    const country = /^[A-Za-z]{2}$/.test(fields[2] ?? "") ? (fields[2] ?? "").toUpperCase() : null;
    const len = Number(prefix.split("/")[1]);
    const score = Number.isFinite(len) ? len : 0;
    if (score > bestLen) {
      bestLen = score;
      best = { asn, prefix, country };
    }
  }
  return best;
}

/** The AS-name is the LAST pipe field; it legitimately contains commas and hyphens. */
export function parseAsName(records: string[]): { name: string | null; country: string | null } {
  for (const record of records) {
    const fields = record.split("|").map((f) => f.trim());
    if (fields.length < 5) continue;
    const name = fields[4] || null;
    const country = /^[A-Za-z]{2}$/.test(fields[1] ?? "") ? (fields[1] ?? "").toUpperCase() : null;
    if (name) return { name, country };
  }
  return { name: null, country: null };
}

/**
 * One representative hostname from a PTR answer set: the group (by last two
 * labels) with the most members, then its shortest host — the apex.
 */
export function pickPtrHost(hosts: string[]): string | null {
  const cleaned = hosts
    .map((h) => h.trim().toLowerCase().replace(/\.$/, ""))
    .filter((h) => h.length > 0 && h.length <= 253 && h.includes("."));
  if (cleaned.length === 0) return null;
  if (cleaned.length === 1) return cleaned[0] ?? null;
  const groups = new Map<string, string[]>();
  for (const host of cleaned) {
    const key = host.split(".").slice(-2).join(".");
    const bucket = groups.get(key);
    if (bucket) bucket.push(host);
    else groups.set(key, [host]);
  }
  let best: string[] = [];
  for (const bucket of groups.values()) if (bucket.length > best.length) best = bucket;
  return best.slice().sort((a, b) => a.split(".").length - b.split(".").length || a.length - b.length)[0] ?? null;
}
