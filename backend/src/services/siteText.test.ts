import { describe, expect, it } from "vitest";
import { isSafeLink, isSiteTextPage, validateOverrides } from "./siteText";

describe("validateOverrides", () => {
  it("accepts a plain edit and cleans it", () => {
    const result = validateOverrides({ "club::hero.title": { value: "New\u0000 title", base: "Old" } });
    expect(result).toEqual({ ok: true, overrides: { "club::hero.title": { value: "New title", base: "Old" } } });
  });

  it("drops edits that equal the original", () => {
    expect(validateOverrides({ "club::hero.title": { value: "Same", base: "Same" } })).toEqual({ ok: true, overrides: {} });
  });

  it("refuses malformed and prototype keys", () => {
    expect(validateOverrides({ "no-separator": { value: "x", base: "y" } }).ok).toBe(false);
    expect(validateOverrides({ "club::__proto__.x": { value: "x", base: "y" } }).ok).toBe(false);
    expect(validateOverrides({ "club::hero.title": "x" }).ok).toBe(false);
    expect(validateOverrides([]).ok).toBe(false);
  });

  it("refuses unsafe button links and empty text", () => {
    expect(validateOverrides({ "club::hero.ctaHref": { value: "javascript:alert(1)", base: "/x" } }).ok).toBe(false);
    expect(validateOverrides({ "html:b::href1a2b3c4d-0": { value: "data:text/html,x", base: "/x" } }).ok).toBe(false);
    expect(validateOverrides({ "club::hero.ctaHref": { value: "/apply", base: "/x" } }).ok).toBe(true);
    expect(validateOverrides({ "club::hero.title": { value: "   ", base: "Old" } }).ok).toBe(false);
  });

  it("never lets a price change", () => {
    expect(validateOverrides({ "club::pricing.0": { value: "Now $97 only", base: "Enroll for $997" } }).ok).toBe(false);
    expect(validateOverrides({ "club::pricing.0": { value: "Join for $997 today", base: "Enroll for $997" } }).ok).toBe(true);
    expect(validateOverrides({ "club::x.y": { value: "Free!", base: "$1,000 value" } }).ok).toBe(false);
  });

  it("treats an address as a link even under a plain key", () => {
    expect(validateOverrides({ "club::hero.join": { value: "javascript:x", base: "/club/checkout" } }).ok).toBe(false);
  });

  it("caps text length", () => {
    expect(validateOverrides({ "club::hero.title": { value: "x".repeat(6001), base: "Old" } }).ok).toBe(false);
  });
});

describe("pages and links", () => {
  it("knows its pages", () => {
    expect(isSiteTextPage("club")).toBe(true);
    expect(isSiteTextPage("custom:my-page")).toBe(true);
    expect(isSiteTextPage("../etc")).toBe(false);
  });
  it("matches the browser's link rule", () => {
    expect(isSafeLink("#faq")).toBe(true);
    expect(isSafeLink("tel:+15551234567")).toBe(true);
    expect(isSafeLink("//evil.example")).toBe(false);
  });
});
