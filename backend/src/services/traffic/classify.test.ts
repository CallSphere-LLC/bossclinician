import { describe, expect, it } from "vitest";
import {
  classifyBot,
  classifyChannel,
  cleanKey,
  isPublicIp,
  isTrackablePath,
  parseUserAgent,
  sanitizePath,
  sanitizeReferrer,
  truncateIp,
} from "./classify";

// Documentation address ranges only (RFC 5737 / RFC 3849).
const CLICK = "Cj0KCQiAx9q6BhCDARIsACwUxu7Hk2pQ4mZ";

describe("truncateIp", () => {
  it("keeps only the /24 of an IPv4 address", () => {
    expect(truncateIp("203.0.113.77")).toBe("203.0.113.0/24");
    expect(truncateIp("198.51.100.1")).toBe("198.51.100.0/24");
  });
  it("keeps only the /48 of an IPv6 address", () => {
    expect(truncateIp("2001:db8:abcd:12::1")).toBe("2001:db8:abcd::/48");
    expect(truncateIp("2001:0db8:0000:0001::5")).toBe("2001:db8:0::/48");
  });
  it("rejects garbage", () => {
    expect(truncateIp("not-an-ip")).toBeNull();
    expect(truncateIp("")).toBeNull();
    expect(truncateIp(null)).toBeNull();
    expect(truncateIp("300.1.1.1")).toBeNull();
  });
  it("never treats private or documentation space as public", () => {
    expect(isPublicIp("10.0.0.5")).toBe(false);
    expect(isPublicIp("127.0.0.1")).toBe(false);
    expect(isPublicIp("2001:db8::1")).toBe(false);
  });
});

describe("classifyBot", () => {
  it("flags crawlers, AI fetchers, headless browsers and missing agents", () => {
    expect(classifyBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)").isBot).toBe(true);
    expect(classifyBot("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.1)").botCategory).toBe("ai_crawler");
    expect(classifyBot("Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0 Safari/537.36").isBot).toBe(true);
    expect(classifyBot("curl/8.4.0").isBot).toBe(true);
    expect(classifyBot("").isBot).toBe(true);
    expect(classifyBot(undefined).isBot).toBe(true);
  });
  it("lets real browsers through", () => {
    expect(
      classifyBot(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15",
      ).isBot,
    ).toBe(false);
    expect(
      classifyBot(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1",
      ).isBot,
    ).toBe(false);
  });
});

describe("parseUserAgent", () => {
  it("reads device, browser and OS", () => {
    expect(
      parseUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 Version/17.1 Mobile/15E148 Safari/604.1",
      ),
    ).toEqual({ device: "mobile", browser: "Safari", os: "iOS" });
    expect(
      parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0"),
    ).toEqual({ device: "desktop", browser: "Edge", os: "Windows" });
  });
});

describe("paths", () => {
  it("drops query strings, fragments and trailing slashes", () => {
    expect(sanitizePath("/book-a-call/?email=x@example.com#top")).toBe("/book-a-call");
    expect(sanitizePath("https://example.com//blog//post/")).toBe("/blog/post");
    expect(sanitizePath(42)).toBe("/");
  });
  it("never tracks private areas", () => {
    expect(isTrackablePath("/admin/contacts")).toBe(false);
    expect(isTrackablePath("/account")).toBe(false);
    expect(isTrackablePath("/library/course/1")).toBe(false);
    expect(isTrackablePath("/checkout/success")).toBe(false);
    expect(isTrackablePath("/reset-password")).toBe(false);
    expect(isTrackablePath("/podcasts")).toBe(false);
  });
  it("tracks public pages", () => {
    expect(isTrackablePath("/")).toBe(true);
    expect(isTrackablePath("/checkout/practice-reset")).toBe(true);
    expect(isTrackablePath("/podcasts/episode-1")).toBe(true);
    expect(isTrackablePath("/retreats/spring")).toBe(true);
  });
  it("keeps only origin and path of a referrer", () => {
    const r = sanitizeReferrer("https://www.example.org/some/page?token=secret");
    expect(r.referrer).toBe("https://www.example.org/some/page");
    expect(r.host).toBe("www.example.org");
  });
});

describe("classifyChannel", () => {
  it("credits a real Google click-id to Google Ads", () => {
    expect(classifyChannel({ gclid: CLICK })).toMatchObject({ channel: "paid_search", source: "google_ads" });
  });
  it("does not credit a hand-typed click-id", () => {
    expect(classifyChannel({ gclid: "test" }).channel).toBe("direct");
  });
  it("reads paid and email UTM tags", () => {
    expect(classifyChannel({ utmSource: "google", utmMedium: "cpc" }).source).toBe("google_ads");
    expect(classifyChannel({ utmSource: "facebook", utmMedium: "paid_social" }).source).toBe("meta_ads");
    expect(classifyChannel({ utmSource: "newsletter", utmMedium: "email" }).channel).toBe("email");
  });
  it("recognises AI assistants, search, social and referrals by host", () => {
    expect(classifyChannel({ referrerHost: "chatgpt.com" }).channel).toBe("ai_assistant");
    expect(classifyChannel({ referrerHost: "www.google.com" }).source).toBe("organic_google");
    expect(classifyChannel({ referrerHost: "duckduckgo.com" }).channel).toBe("organic_search");
    expect(classifyChannel({ referrerHost: "l.instagram.com" }).source).toBe("instagram");
    expect(classifyChannel({ referrerHost: "blog.example.org" }).channel).toBe("referral");
  });
  it("treats an internal hop as direct", () => {
    expect(classifyChannel({ referrerHost: "www.example.com", ownHosts: ["example.com"] }).channel).toBe("direct");
  });
  it("does not count fbclid as paid", () => {
    expect(classifyChannel({ fbclid: CLICK }).channel).toBe("social");
  });
  it("falls back to direct", () => {
    expect(classifyChannel({}).channel).toBe("direct");
  });
});

describe("cleanKey", () => {
  it("accepts only browser-generated keys", () => {
    expect(cleanKey("a1b2c3d4e5f6a7b8c9d0")).toBe("a1b2c3d4e5f6a7b8c9d0");
    expect(cleanKey("short")).toBeNull();
    expect(cleanKey("has spaces in it here!!")).toBeNull();
    expect(cleanKey(123)).toBeNull();
  });
});
