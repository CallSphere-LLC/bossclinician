import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import ProfileToProfitGroupEdition, {
  GPE_CHECKOUT_PATH,
  GPE_OFFER_SLUG,
  GPE_PATH,
  GPE_PUBLISHED,
  gpePageHtml,
  gpePurchaseAfterError,
  gpePurchaseFor,
} from "./ProfileToProfitGroupEdition";
import { OfferClosedError } from "@/lib/commerceApi";
import { MemberApiError } from "@/lib/memberApi";
import { SsrProvider } from "@/ssr/context";
import type { HeadDescriptor } from "@/seo/types";

/**
 * From Profile to Profit: Group Practice Edition, published on the owner's
 * approval of 1 Dec 2026 (sheet row 266). Rendered in Node, as the server
 * renders it: what is asserted here is in the HTML before any script runs.
 */
function render(location: string): { html: string; head: HeadDescriptor[] } {
  const head: HeadDescriptor[] = [];
  const html = renderToString(
    <SsrProvider runtime={{ payload: { origin: "https://www.bossclinician.com", indexable: true, data: {} }, headSink: head }}>
      <StaticRouter location={location}>
        <ProfileToProfitGroupEdition />
      </StaticRouter>
    </SsrProvider>,
  );
  return { html, head };
}

/** The license as a reader sees it: the section's paragraphs, tags removed. */
function licenseParagraphs(html: string): string[] {
  const section = /<section[^>]*id="license"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
  return [...section.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g)]
    .filter((match) => !match[0].includes('class="eyebrow"'))
    .map((match) => match[1].replace(/<[^>]+>/g, ""));
}

// Version 1, the text the owner approved. A change to the wording is a new
// version: bump the acknowledgment's version with it, never edit in place.
const LICENSE_V1_SHA256 = "d365c6a20804cc135c6b4723bdd1f966efade97880828988426af8340f78df0d";

describe("the Group Practice Edition sales page", () => {
  const { html, head } = render(GPE_PATH);

  it("is public: no preview parameter, no draft banner, indexable", () => {
    expect(GPE_PUBLISHED).toBe(true);
    expect(html).toContain("You hired a team.");
    expect(html).not.toContain("Draft");
    expect(html).not.toContain("Checkout is closed");
    expect(head.at(-1)?.noindex).toBeFalsy();
    expect(head.at(-1)?.canonicalPath).toBe(GPE_PATH);
  });

  it("sells it at $97 through the live checkout", () => {
    expect(GPE_CHECKOUT_PATH).toBe(`/checkout/${GPE_OFFER_SLUG}`);
    expect(html).toContain(`<a class="btn goldbtn" href="${GPE_CHECKOUT_PATH}">Get the Group Practice Edition</a>`);
    expect(html).toContain('<p class="price">$97</p>');
    expect(html).toContain("One-time purchase, before applicable taxes.");
    expect(html).not.toContain("checkout-preview");
    expect(html).not.toContain("not a live payment form");
  });

  it("carries no launch date, deadline or countdown", () => {
    expect(html).not.toMatch(/countdown|deadline|ends (on|at)|limited time|launch/i);
  });

  it("shows the complete license before purchase, linked from the offer box", () => {
    expect(html).toContain('id="license"');
    expect(html).toContain("<h2>Internal Group Practice Team-Use License</h2>");
    expect(html).toContain('<p class="eyebrow">Version 1</p>');
    expect(html).toMatch(/id="offer"[\s\S]*href="#license"[\s\S]*id="license"/);
    expect(html).not.toContain("Developer:");
    expect(html).not.toContain("legal review");
  });

  it("keeps the approved license wording exactly (version 1)", () => {
    const paragraphs = licenseParagraphs(gpePageHtml({ kind: "checkout" }));
    expect(paragraphs).toHaveLength(6);
    expect(paragraphs[0]).toBe("Copyright © 2026 Boss Clinician, LLC. All rights reserved.");
    expect(createHash("sha256").update(paragraphs.join("\n\n"), "utf8").digest("hex")).toBe(LICENSE_V1_SHA256);
  });

  it("sends Boardroom members to their included resources", () => {
    expect(html).toContain('href="/library/the-board-room/lessons/executive-resources"');
    expect(html).toContain("rather than purchasing again");
  });

  it("still opens from the old owner-preview link", () => {
    expect(render(`${GPE_PATH}?preview=gpe`).html).toContain(GPE_CHECKOUT_PATH);
  });
});

describe("who is offered the checkout", () => {
  const base = { slug: GPE_OFFER_SLUG, alreadyOwned: false, purchaseBlock: null };

  it("offers it to a visitor who does not have it", () => {
    expect(gpePurchaseFor(base)).toEqual({ kind: "checkout" });
  });

  it("offers a Boardroom member their resources, not a second purchase", () => {
    const purchase = gpePurchaseFor({
      ...base,
      purchaseBlock: {
        reason: "included",
        message: "From Profile to Profit: Group Practice Edition is included with The Boardroom. You do not need to buy it.",
        href: "/library/the-board-room/lessons/executive-resources",
        linkLabel: "Open your member resources",
      },
    });
    const page = gpePageHtml(purchase);
    expect(page).toContain('<a class="btn goldbtn" href="/library/the-board-room/lessons/executive-resources">Open your member resources</a>');
    expect(page).not.toContain(GPE_CHECKOUT_PATH);
  });

  it("offers an earlier buyer their files, not a second purchase", () => {
    const page = gpePageHtml(gpePurchaseFor({ ...base, alreadyOwned: true }));
    expect(page).toContain(`href="/library/${GPE_OFFER_SLUG}"`);
    expect(page).not.toContain(GPE_CHECKOUT_PATH);
  });

  it("says so, with no checkout link, when the checkout is shut", () => {
    const page = gpePageHtml({ kind: "unavailable" });
    expect(page).toContain("Checkout is currently unavailable.");
    expect(page).not.toContain(GPE_CHECKOUT_PATH);
    for (const status of [404, 410, 503]) {
      expect(gpePurchaseAfterError(new MemberApiError("closed", status)), String(status)).toEqual({ kind: "unavailable" });
    }
    expect(gpePurchaseAfterError(new OfferClosedError("This offer has ended.", "/courses"))).toEqual({ kind: "unavailable" });
  });

  it("keeps the buy button through a passing network or server error", () => {
    expect(gpePurchaseAfterError(new TypeError("Failed to fetch"))).toEqual({ kind: "checkout" });
    expect(gpePurchaseAfterError(new MemberApiError("Something went wrong", 500))).toEqual({ kind: "checkout" });
    expect(gpePurchaseAfterError(new MemberApiError("Too many requests", 429))).toEqual({ kind: "checkout" });
  });
});

/**
 * The same text is delivered with the files: migration 243 writes it onto the
 * product, which the member library shows above the downloads. The frontend
 * image carries no backend folder; this runs from a repo checkout.
 */
const MIGRATION_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../backend/src/db/migrations/243_group_practice_edition_approval.sql",
);
const HAS_MIGRATION = existsSync(MIGRATION_PATH);

describe("the license delivered with the files", () => {
  it.skipIf(!HAS_MIGRATION)("is the license on the page, word for word", () => {
    const migration = readFileSync(MIGRATION_PATH, "utf8").replace(/\r\n/g, "\n");
    const delivered = /\$gpe\$([\s\S]*?)\$gpe\$/.exec(migration)?.[1] ?? "";
    expect(delivered).toContain("Internal Group Practice Team-Use License, version 1");
    expect(delivered).toContain(`https://www.bossclinician.com${GPE_PATH}#license`);
    expect(delivered.endsWith(licenseParagraphs(gpePageHtml({ kind: "checkout" })).join("\n\n"))).toBe(true);
  });

  it.skipIf(!HAS_MIGRATION)("links the checkout box and the Boardroom lesson to the same public license", () => {
    const migration = readFileSync(MIGRATION_PATH, "utf8");
    expect(migration).toContain(`v_license  CONSTANT text := '${GPE_PATH}#license';`);
    expect(migration).not.toContain("preview=gpe");
  });
});
