import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { SsrProvider } from "@/ssr/context";
import { MemberAuthProvider } from "@/hooks/useMember";
import { applySiteText } from "./runtime";
import { SITE_TEXT_PAGES, loadPageFields } from "./pages";
import type { SiteTextOverrides } from "./core";

/**
 * Proof that an edit reaches the rendered page. Every field a page lists gets
 * a unique marker, the page is server-rendered once, and the markers that never
 * appear are fields that would not change anything (copied at module load, or
 * shown only after an interaction). The share that do appear is the page's
 * real coverage, pinned so it can only go up.
 */
const MIN_SHARE: Record<string, number> = {
  club: 0.5, lounge: 0.5, boardroom: 0.5, retreats: 0.5, "upcoming-retreats": 0.2, "retreat-interest": 0.3,
  "resource-hub": 0.3, "practice-prep": 0.3, "freedom-masterclass": 0.3, contact: 0.3,
  home: 0.9, about: 0.8, "site-chrome": 0.3, "business-essentials": 0.7, "practice-reset-planner": 0.6, resources: 0.6,
  blog: 0.5, store: 0.8, courses: 0.7, "privacy-policy": 0.9, disclaimer: 0.6, "financial-disclaimer": 0.8,
  "cookie-policy": 0.9, accessibility: 0.9, terms: 0.9,
};

function render(path: string, Page: () => ReactElement | null): string {
  return renderToString(
    <SsrProvider runtime={{ payload: { origin: "https://www.bossclinician.com", indexable: true, data: {} }, headSink: [] }}>
      <StaticRouter location={path}><MemberAuthProvider><Page /></MemberAuthProvider></StaticRouter>
    </SsrProvider>,
  );
}

describe("Website text reaches the page", () => {
  for (const page of SITE_TEXT_PAGES) {
    it(page.key, async () => {
      const { fields } = await loadPageFields({ ...page, builderPage: undefined });
      const { default: Page } = await page.component();
      const before = render(page.path, Page as () => ReactElement);
      await applySiteText({});
      expect(render(page.path, Page as () => ReactElement)).toBe(before);

      const words = fields.filter((field) => field.kind !== "link");
      const overrides: SiteTextOverrides = {};
      words.forEach((field, index) => { overrides[field.key] = { value: `ZQ${index}QZ`, base: field.original }; });
      await applySiteText(overrides);
      const html = render(page.path, Page as () => ReactElement);
      await applySiteText({});
      const shown = words.filter((_, index) => html.includes(`ZQ${index}QZ`)).length;
      process.stdout.write(`[coverage] ${page.key}: ${shown}/${words.length} text fields render\n`);
      expect(shown / Math.max(1, words.length)).toBeGreaterThanOrEqual(MIN_SHARE[page.key] ?? 0.3);
    });
  }
});
