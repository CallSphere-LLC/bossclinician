import { describe, expect, it, vi } from "vitest";

vi.mock("../../db/pool", () => ({ pool: { query: vi.fn() } }));

import { extractLocs, isSitemapIndex, pickNextChunk } from "./coverage";

const ORIGIN = "https://www.example.com";

describe("extractLocs", () => {
  it("keeps URLs on the site's host, apex or www, and unescapes &amp;", () => {
    const xml = `<urlset>
      <url><loc>https://www.example.com/</loc></url>
      <url><loc> https://example.com/blog/a?x=1&amp;y=2 </loc></url>
      <url><loc>https://other.test/page</loc></url>
      <url><loc>not-a-url</loc></url>
    </urlset>`;
    expect(extractLocs(xml, ORIGIN)).toEqual(["https://www.example.com/", "https://example.com/blog/a?x=1&y=2"]);
  });

  it("detects a sitemap index", () => {
    expect(isSitemapIndex(`<?xml version="1.0"?><sitemapindex xmlns="x">`)).toBe(true);
    expect(isSitemapIndex(`<urlset>`)).toBe(false);
  });
});

describe("pickNextChunk", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  const day = 86_400_000;
  const urls = ["/new", "/err", "/old", "/fresh", "/older"].map((p) => `${ORIGIN}${p}`);
  const stored = [
    { url: `${ORIGIN}/err`, inspectedAt: new Date(now - 1 * day), coverageState: "ERROR" },
    { url: `${ORIGIN}/old`, inspectedAt: new Date(now - 20 * day), coverageState: "Submitted and indexed" },
    { url: `${ORIGIN}/fresh`, inspectedAt: new Date(now - 2 * day), coverageState: "Submitted and indexed" },
    { url: `${ORIGIN}/older`, inspectedAt: new Date(now - 30 * day), coverageState: "Crawled - currently not indexed" },
  ];

  it("orders never-seen, then errors, then stale oldest-first, skipping fresh rows", () => {
    expect(pickNextChunk(urls, stored, 10, 14 * day, now)).toEqual([
      `${ORIGIN}/new`,
      `${ORIGIN}/err`,
      `${ORIGIN}/older`,
      `${ORIGIN}/old`,
    ]);
  });

  it("respects the chunk size and a zero refresh floor", () => {
    expect(pickNextChunk(urls, stored, 2, 0, now)).toEqual([`${ORIGIN}/new`, `${ORIGIN}/err`]);
    expect(pickNextChunk(urls, stored, 10, 0, now)).toContain(`${ORIGIN}/fresh`);
    expect(pickNextChunk([], stored, 10, 0, now)).toEqual([]);
  });
});
