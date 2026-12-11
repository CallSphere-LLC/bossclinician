import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import BusinessEssentials, { QUICK_START_DESCRIPTION } from "./BusinessEssentials";
import { SsrProvider } from "@/ssr/context";
import type { HeadDescriptor } from "@/seo/types";
import { resourcesMenu } from "@/content/site";

function render() {
  const head: HeadDescriptor[] = [];
  const html = renderToString(
    <SsrProvider runtime={{ payload: { origin: "https://example.com", indexable: true, data: {} }, headSink: head }}>
      <StaticRouter location="/business-essentials">
        <BusinessEssentials />
      </StaticRouter>
    </SsrProvider>,
  );
  return { html, head };
}

describe("Business Essentials collection page", () => {
  const { html, head } = render();
  const text = html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

  it("links all three real checkouts, bundle featured", () => {
    expect(html).toContain('href="/checkout/business-planner-2027"');
    expect(html).toContain('href="/checkout/business-tracker"');
    expect(html).toContain('href="/checkout/ceo-business-bundle-2027"');
    expect(html).toContain("be-featured");
  });

  it("shows the approved prices and edition naming", () => {
    for (const price of ["$37", "$97", "$117"]) expect(text).toContain(price);
    expect(text).toContain("Boss Clinician Business Essentials");
    expect(text).toContain("2027 Edition");
  });

  it("names the Quick-Start Guide with Yvette's description", () => {
    expect(text).toContain("Business Tracker Quick-Start Guide");
    expect(text).toContain(QUICK_START_DESCRIPTION);
  });

  it("never exposes the master Tracker sheet or protected files", () => {
    expect(html).not.toMatch(/docs\.google\.com|1r8ufbbj|protected:/);
  });

  it("gives every image alt text and uses WebP", () => {
    const imgs = html.match(/<img [^>]*>/g) ?? [];
    expect(imgs.length).toBeGreaterThan(8);
    for (const img of imgs) {
      expect(img).toMatch(/alt="[^"]{8,}"/);
      expect(img).toMatch(/\.webp"/);
    }
  });

  it("describes itself for search: title, canonical, OG image, Product/Offer + FAQ JSON-LD", () => {
    const seo = head[0];
    expect(seo.title).toBe("Private Practice Business Planner & Tracker | Boss Clinician");
    expect(seo.canonicalPath).toBe("/business-essentials");
    expect(seo.image).toBe("/images/business-essentials/business-essentials-og.jpg");
    const products = (seo.jsonLd ?? []).filter((n) => n["@type"] === "Product");
    expect(products.map((p) => (p.offers as { price: string }).price)).toEqual(["37.00", "97.00", "117.00"]);
    expect((seo.jsonLd ?? []).some((n) => n["@type"] === "FAQPage")).toBe(true);
  });

  it("is in the Resources dropdown", () => {
    expect(resourcesMenu.items.some((i) => i.to === "/business-essentials")).toBe(true);
  });
});
