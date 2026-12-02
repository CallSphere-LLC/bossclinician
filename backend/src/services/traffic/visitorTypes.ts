/**
 * Visitor Intelligence — shared contracts (backend side).
 *
 * Two kinds of identification, and the console never blurs them:
 *
 *   - COMPANY level: the visitor's network resolved to an organisation from
 *     public routing data (reverse DNS + Team Cymru IP-to-ASN over DNS), cached
 *     per truncated prefix. Consumer ISPs, mobile carriers, hosting and VPNs are
 *     deliberately NOT reported as companies.
 *   - PERSON level, first-party only: a browser that later submitted a form,
 *     booked, subscribed or bought is linked to that contact by
 *     `recordConversion`. Strangers are never "identified" from a data broker.
 */

export type OrgType =
  | "business"
  | "education"
  | "government"
  | "consumer_isp"
  | "mobile_carrier"
  | "hosting"
  | "vpn_proxy"
  | "unknown";

export const IDENTIFIABLE_ORG_TYPES: readonly OrgType[] = ["business", "education", "government"] as const;

export function isIdentifiableOrg(t: OrgType | string | null | undefined): boolean {
  return t != null && (IDENTIFIABLE_ORG_TYPES as readonly string[]).includes(t);
}

export type OrgResolution = {
  orgType: OrgType;
  /** Cleaned, presentable organisation name — null unless identifiable. */
  companyName: string | null;
  companyDomain: string | null;
  asn: string | null;
  asnOrg: string | null;
  ptrHost: string | null;
  /** ISO country from the routing registry (not a geo-IP lookup). */
  country: string | null;
  /** 0-100: confidence this is a real, identifiable organisation. */
  confidence: number;
  reasons: string[];
};

export type OrgSignals = {
  asn?: string | null;
  asnOrg?: string | null;
  ptrHost?: string | null;
  isp?: string | null;
  country?: string | null;
};

export type IntentBand = "hot" | "warm" | "cool" | "cold";

export type IntentSignal = { key: string; label: string; points: number; detail?: string };

export type IntentScore = { score: number; band: IntentBand; signals: IntentSignal[] };

export type IntentInput = {
  paths: string[];
  pageViews: number;
  activeDays: number;
  sessions: number;
  daysSinceLastSeen: number;
  daysSinceFirstSeen: number;
  /** Summed seconds on page across the window. */
  engagedSeconds: number;
  /** Max scroll depth reached on any page, 0-100. */
  maxScrollPct: number;
  /** Pages scrolled to (near) the end. */
  articlesCompleted: number;
  /** Tracked CTA clicks. */
  ctaClicks: number;
  /** Started checkout (traffic_events checkout_start). */
  checkoutStarts: number;
  /** Stored channel of the first session. */
  channel?: string | null;
  paidClick: boolean;
  orgType?: OrgType | string | null;
  /** Converted with us at some point — reported, never scored. */
  isKnownPerson: boolean;
  isBot: boolean;
};

export type IdentityState = "person" | "company" | "anonymous";
