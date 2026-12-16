import { describe, expect, it } from "vitest";
import { buttonInputSchema, isAllowedLinkUrl, toPublic, type LinkInBioButton } from "./linkInBio";

const button = (over: Partial<LinkInBioButton>): LinkInBioButton => ({
  id: 1, key: "k", label: "L", description: "", url: "/x", sort: 10, visible: true, featured: false, ...over,
});

describe("link-in-bio service", () => {
  it("accepts site paths and https only", () => {
    for (const ok of ["/lounge", "/", "/resource-hub?x=1", "https://instagram.com/bossclinician"]) expect(isAllowedLinkUrl(ok)).toBe(true);
    for (const bad of ["//evil.com", "http://x.com", "javascript:alert(1)", "lounge", "/a b", "/\\evil"]) expect(isAllowedLinkUrl(bad)).toBe(false);
    expect(buttonInputSchema.safeParse({ key: "a", label: "A", url: "//evil.com" }).success).toBe(false);
  });

  it("publishes nothing of v2 while unpublished, unless previewing", () => {
    const page = { headline: "H", published: false, updatedAt: null, updatedBy: "" };
    expect(toPublic(page, [button({})], false)).toEqual({ published: false, v2: null });
    expect(toPublic(page, [button({})], true).v2?.headline).toBe("H");
  });

  it("returns visible buttons only, in sort order, without admin fields", () => {
    const page = { headline: "H", published: true, updatedAt: null, updatedBy: "" };
    const out = toPublic(page, [button({ id: 2, sort: 20 }), button({ id: 3, sort: 5, visible: false }), button({ id: 1, sort: 10 })], false);
    expect(out.v2?.buttons.map((b) => b.id)).toEqual([1, 2]);
    expect(out.v2?.buttons[0]).not.toHaveProperty("visible");
  });
});
