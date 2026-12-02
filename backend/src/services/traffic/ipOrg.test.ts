import { describe, expect, it } from "vitest";
import { parseIp } from "./classify";
import { cymruOriginQuery, parseAsName, parseOrigin, pickPtrHost } from "./ipOrgParse";
import { classifyOrg } from "./orgClassify";

// Documentation address ranges and documentation ASNs only (RFC 5737, RFC 3849, RFC 5398).

describe("cymruOriginQuery", () => {
  it("reverses IPv4 octets", () => {
    const parsed = parseIp("203.0.113.9");
    expect(parsed).not.toBeNull();
    if (parsed) expect(cymruOriginQuery(parsed)).toBe("9.113.0.203.origin.asn.cymru.com");
  });
  it("reverses IPv6 nibbles", () => {
    const parsed = parseIp("2001:db8::1");
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    const q = cymruOriginQuery(parsed);
    expect(q.startsWith("1.0.0.0.")).toBe(true);
    expect(q.endsWith(".8.b.d.0.1.0.0.2.origin6.asn.cymru.com")).toBe(true);
  });
});

describe("parseOrigin", () => {
  it("reads ASN, prefix and country", () => {
    expect(parseOrigin(["64496 | 203.0.113.0/24 | US | arin | 2010-11-25"])).toEqual({
      asn: "64496",
      prefix: "203.0.113.0/24",
      country: "US",
    });
  });
  it("prefers the most specific prefix and the first of a multi-origin ASN", () => {
    expect(parseOrigin(["64496 | 203.0.0.0/16 | US | arin |", "64497 64498 | 203.0.113.0/24 | GB | ripencc |"])).toEqual({
      asn: "64497",
      prefix: "203.0.113.0/24",
      country: "GB",
    });
  });
  it("ignores malformed answers", () => {
    expect(parseOrigin([])).toBeNull();
    expect(parseOrigin(["garbage"])).toBeNull();
    expect(parseOrigin(["NA | 203.0.113.0/24 | US"])).toBeNull();
  });
});

describe("parseAsName", () => {
  it("takes the last field, commas and all", () => {
    expect(parseAsName(["64496 | US | arin | 2000-03-30 | EXAMPLE-NET - Example Networks, LLC, US"])).toEqual({
      name: "EXAMPLE-NET - Example Networks, LLC, US",
      country: "US",
    });
  });
  it("returns nulls when there is no answer", () => {
    expect(parseAsName([])).toEqual({ name: null, country: null });
  });
});

describe("pickPtrHost", () => {
  it("picks the apex of the largest group", () => {
    expect(pickPtrHost(["gw1.corp.example.com.", "corp.example.com", "other.example.net"])).toBe("corp.example.com");
  });
  it("drops empty and dotless names", () => {
    expect(pickPtrHost(["", "localhost"])).toBeNull();
  });
});

describe("classifyOrg", () => {
  it("returns unknown for no signals", () => {
    const r = classifyOrg({});
    expect(r.orgType).toBe("unknown");
    expect(r.companyName).toBeNull();
  });
  it("does not name a residential network", () => {
    const r = classifyOrg({
      asn: "64496",
      asnOrg: "COMCAST-7922 - Comcast Cable Communications, LLC, US",
      ptrHost: "c-203-0-113-9.hsd1.ca.comcast.net",
      country: "US",
    });
    expect(["consumer_isp", "mobile_carrier"]).toContain(r.orgType);
  });
});
