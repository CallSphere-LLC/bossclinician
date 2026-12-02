import { afterEach, describe, expect, it } from "vitest";
import { GscApiError, isQuotaError, parseInspection, siteVerificationMetaTag, sitePath } from "./searchConsole";

describe("searchConsole helpers", () => {
  afterEach(() => {
    delete process.env.TRAFFIC_GOOGLE_SITE_VERIFICATION;
  });

  it("encodes domain and URL-prefix properties into the path", () => {
    expect(sitePath("sc-domain:example.com")).toBe("/webmasters/v3/sites/sc-domain%3Aexample.com");
    expect(sitePath("https://www.example.com/")).toBe("/webmasters/v3/sites/https%3A%2F%2Fwww.example.com%2F");
  });

  it("recognises quota rejections", () => {
    expect(isQuotaError(new GscApiError("Search Console 429: Quota exceeded", 429, "RESOURCE_EXHAUSTED"))).toBe(true);
    expect(isQuotaError(new Error("Quota exceeded for sc-domain:example.com"))).toBe(true);
    expect(isQuotaError(new GscApiError("Search Console 403: forbidden", 403, "PERMISSION_DENIED"))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });

  it("parses an inspection result and defaults missing fields", () => {
    expect(
      parseInspection({
        inspectionResult: {
          indexStatusResult: {
            verdict: "PASS",
            coverageState: "Submitted and indexed",
            indexingState: "INDEXING_ALLOWED",
            lastCrawlTime: "2026-11-30T10:00:00Z",
            referringUrls: ["https://a.test/", 5],
          },
        },
      }),
    ).toMatchObject({
      verdict: "PASS",
      coverageState: "Submitted and indexed",
      robotsTxtState: null,
      lastCrawlTime: "2026-11-30T10:00:00Z",
      referringUrls: ["https://a.test/"],
    });
    expect(parseInspection({}).verdict).toBe("UNKNOWN");
  });

  it("emits the verification tag only for a plausible token", () => {
    expect(siteVerificationMetaTag()).toBe("");
    process.env.TRAFFIC_GOOGLE_SITE_VERIFICATION = "abcDEF123_-xyz456";
    expect(siteVerificationMetaTag()).toContain('<meta name="google-site-verification" content="abcDEF123_-xyz456" />');
    process.env.TRAFFIC_GOOGLE_SITE_VERIFICATION = '<meta name="google-site-verification" content="tokenFromTag_123" />';
    expect(siteVerificationMetaTag()).toContain('content="tokenFromTag_123"');
    process.env.TRAFFIC_GOOGLE_SITE_VERIFICATION = 'bad"><script>alert(1)</script>';
    expect(siteVerificationMetaTag()).toBe("");
  });
});
