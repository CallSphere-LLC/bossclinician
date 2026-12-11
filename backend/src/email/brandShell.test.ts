import { describe, expect, it } from "vitest";
import {
  BRAND_LOGO_URL,
  SIGNATURE_NAME,
  brandEmailHtml,
  brandedEmailHtml,
  isFullDocument,
  preheaderFrom,
  promoteLoneLinks,
  stripTrailingSignOff,
} from "./brandShell";

const SITE = "https://www.bossclinician.com";
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

const plain = [
  "<p>Hi Sample,</p>",
  "<p>Please confirm this is your email address so I know where to reach you:</p>",
  '<p><a href="https://www.bossclinician.com/verify-email?token=abc">Confirm my email address</a></p>',
  "<p>The link works for 24 hours.</p>",
  "<p>— Yvette</p>",
].join("\n");

describe("brandedEmailHtml", () => {
  it("frames plain paragraphs with the logo, every word, the link and a preheader", () => {
    const html = brandedEmailHtml({ bodyHtml: plain, subject: "Confirm your email address", heading: "Confirm your email address", preheader: "Confirm your email.", siteUrl: SITE });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain('data-bc-shell="1"');
    expect(html).toContain(BRAND_LOGO_URL);
    expect(html).toContain("max-width:600px");
    expect(html).toContain("Hi Sample,");
    expect(html).toContain('href="https://www.bossclinician.com/verify-email?token=abc"');
    expect(html).toContain("<title>Confirm your email address</title>");
    expect(html).toContain(">Confirm your email.</div>");
    expect(html).toContain("Confirm your email address</h1>");
  });

  it("ends with the standard signature exactly once and drops the body's own sign-off", () => {
    const html = brandedEmailHtml({ bodyHtml: plain, siteUrl: SITE });
    expect(count(html, SIGNATURE_NAME)).toBe(1);
    expect(count(html, "Yvette Howard, LCSW")).toBe(1);
    expect(html).not.toContain("— Yvette");
    const already = brandedEmailHtml({ bodyHtml: "<p>Hello.</p><p>Boss Clinician AI Assistant, on behalf of Yvette Howard, LCSW</p>", siteUrl: SITE });
    expect(count(already, SIGNATURE_NAME)).toBe(1);
  });

  it("only strips a trailing sign-off, never a dash sentence mid-body", () => {
    const mid = "<p>— Yvette</p><p>Still here.</p>";
    expect(stripTrailingSignOff(mid)).toBe(mid);
    expect(stripTrailingSignOff("<p>A</p>\n<p>— Boss Clinician</p>\n")).toBe("<p>A</p>");
  });

  it("never wraps twice", () => {
    const once = brandedEmailHtml({ bodyHtml: "<p>Hi</p>", siteUrl: SITE });
    expect(brandedEmailHtml({ bodyHtml: once })).toBe(once);
    expect(brandEmailHtml({ html: once, subject: "S" })).toBe(once);
    expect(count(once, "<html")).toBe(1);
  });

  it("leaves composer/full documents alone but frames a receipt table fragment", () => {
    const composed = "<html><body><p>Newsletter</p></body></html>";
    expect(isFullDocument(composed)).toBe(true);
    expect(brandedEmailHtml({ bodyHtml: composed })).toBe(composed);
    const receipt = '<p>Thanks.</p><table role="presentation" style="border-collapse:collapse"><tr><td style="padding:4px 12px 4px 0">Starter</td><td style="padding:4px 0;text-align:right">$47.00</td></tr></table>';
    const html = brandedEmailHtml({ bodyHtml: receipt, siteUrl: SITE });
    expect(html).toContain('data-bc-shell="1"');
    expect(html).toMatch(/font-weight:700;[^"]*font-variant-numeric:tabular-nums[^>]*>\$47\.00/);
  });

  it("renders a cta button and an unsubscribe link when given", () => {
    const html = brandedEmailHtml({ bodyHtml: "<p>Hi</p>", cta: { label: "Open my library", url: "https://x.test/l" }, unsubscribeUrl: "https://x.test/u" });
    expect(html).toContain('href="https://x.test/l"');
    expect(html).toContain(">Unsubscribe</a>");
  });

  it("turns a lone-link paragraph into a button and leaves inline links", () => {
    const promoted = promoteLoneLinks('<p><a href="https://x.test/a">Open my account</a></p><p>See <a href="https://x.test/b">this</a> too.</p>');
    expect(promoted).toContain("data-bc-btn");
    expect(promoted).toContain('<p>See <a href="https://x.test/b">this</a> too.</p>');
  });

  it("escapes the subject and the preview line", () => {
    const html = brandEmailHtml({ html: "<p>Hi</p>", subject: "<script>x</script>", text: "A <b>bold</b> claim" });
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain("A &lt;b&gt;bold&lt;/b&gt; claim");
  });
});

describe("preheaderFrom", () => {
  it("skips the greeting and bare links", () => {
    expect(preheaderFrom("Hi Sample,\n\nhttps://x.test/verify\n\nYou're all set.")).toBe("You're all set.");
    expect(preheaderFrom("")).toBe("");
  });
});

describe("headingFromSubject", () => {
  it("keeps words, drops amounts, order numbers and review prefixes", async () => {
    const { headingFromSubject } = await import("./brandShell");
    expect(headingFromSubject("Your receipt (order #1) — $5.00")).toBe("Your receipt");
    expect(headingFromSubject("[Review sample] Welcome to The Lounge")).toBe("Welcome to The Lounge");
    expect(headingFromSubject("Payment plan defaulted: $40 outstanding")).toBe("");
  });
});
