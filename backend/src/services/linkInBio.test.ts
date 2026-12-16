import { describe, expect, it, vi } from "vitest";
vi.mock("../db/pool", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
import {
  buttonInputSchema,
  discardDraft,
  isAllowedLinkUrl,
  loadPublicLinkInBio,
  plainHeadline,
  publishDraft,
  splitHeadline,
  toPublic,
  updateButton,
  validateDraft,
  type LinkInBioButton,
  type LinkInBioDraft,
  type LinkInBioPage,
} from "./linkInBio";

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
    const page = { headline: "H", published: false, design: "v2" as const, draft: null, updatedAt: null, updatedBy: "" };
    expect(toPublic(page, [button({})], false)).toEqual({ published: false, v2: null });
    expect(toPublic(page, [button({})], true).v2?.headline).toBe("H");
  });

  it("returns visible buttons only, in sort order, without admin fields", () => {
    const page = { headline: "H", published: true, design: "v2" as const, draft: null, updatedAt: null, updatedBy: "" };
    const out = toPublic(page, [button({ id: 2, sort: 20 }), button({ id: 3, sort: 5, visible: false }), button({ id: 1, sort: 10 })], false);
    expect(out.v2?.buttons.map((b) => b.id)).toEqual([1, 2]);
    expect(out.v2?.buttons[0]).not.toHaveProperty("visible");
  });
});

/**
 * A tiny in-memory stand-in for the two tables, enough for the draft flow:
 * it answers the exact statements linkInBio.ts sends.
 */
function fakeDb(page: { headline: string; published: boolean; design: "v2" | "v3"; draft: LinkInBioDraft | null }, rows: LinkInBioButton[]) {
  const state = { page: { ...page }, rows: rows.map((r) => ({ ...r })), log: [] as string[] };
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    const q = sql.replace(/\s+/g, " ").trim();
    state.log.push(q.split(" ")[0]);
    if (q.startsWith("SELECT headline")) return { rows: [{ ...state.page, draft: state.page.draft && JSON.parse(JSON.stringify(state.page.draft)), updatedAt: null, updatedBy: "" }] };
    if (q.startsWith("SELECT draft")) return { rows: [{ draft: state.page.draft }] };
    if (q.startsWith("SELECT id, key")) return { rows: [...state.rows].sort((a, b) => a.sort - b.sort) };
    if (q.startsWith("UPDATE link_in_bio_page SET draft = $1")) { state.page.draft = JSON.parse(params[0] as string); return { rowCount: 1, rows: [] }; }
    if (q.startsWith("UPDATE link_in_bio_page SET draft = NULL")) { const had = state.page.draft !== null; state.page.draft = null; return { rowCount: had ? 1 : 0, rows: [] }; }
    if (q.startsWith("UPDATE link_in_bio_page SET headline")) { state.page = { ...state.page, headline: params[0] as string, design: params[1] as "v2" | "v3", draft: null }; return { rowCount: 1, rows: [] }; }
    if (q.startsWith("DELETE FROM link_in_bio_buttons WHERE NOT")) { state.rows = state.rows.filter((r) => (params[0] as string[]).includes(r.key)); return { rowCount: 0, rows: [] }; }
    if (q.startsWith("INSERT INTO link_in_bio_buttons")) {
      const [key, label, description, url, sort, visible, featured] = params as [string, string, string, string, number, boolean, boolean];
      const existing = state.rows.find((r) => r.key === key);
      if (existing) Object.assign(existing, { label, description, url, sort, visible, featured });
      else state.rows.push({ id: 100 + state.rows.length, key, label, description, url, sort, visible, featured });
      return { rowCount: 1, rows: [] };
    }
    return { rows: [], rowCount: 0 };
  });
  const db = { query } as unknown as Parameters<typeof updateButton>[3] & { release(): void };
  (db as { release: () => void }).release = () => undefined;
  return { state, db };
}

const live = [
  button({ id: 1, key: "lounge", label: "The Boss Clinician Lounge", url: "/lounge", sort: 10, featured: true }),
  button({ id: 2, key: "scorecard", label: "Scorecard", url: "/practice-freedom-audit", sort: 20, visible: false }),
];

describe("link-in-bio draft, preview and publish (migration 292)", () => {
  it("saves edits to the draft (created from live) and leaves live alone", async () => {
    const { state, db } = fakeDb({ headline: "Live", published: true, design: "v2", draft: null }, live);
    await updateButton(1, { label: "The Lounge" }, "y@x", db);
    expect(state.page.draft?.buttons.map((b) => b.label)).toEqual(["The Lounge", "Scorecard"]);
    expect(state.page.draft?.headline).toBe("Live");
    expect(state.rows[0].label).toBe("The Boss Clinician Lounge");
  });

  it("preview reads the draft; the live page ignores it", async () => {
    const draft: LinkInBioDraft = { design: "v3", headline: "Draft *gold*", buttons: [{ ...live[0], label: "The Lounge" }, { ...live[1], visible: true }] };
    const { db } = fakeDb({ headline: "Live", published: true, design: "v2", draft }, live);
    const preview = await loadPublicLinkInBio(true, db);
    expect(preview.v2?.headline).toBe("Draft *gold*");
    expect(preview.v2?.design).toBe("v3");
    expect(preview.v2?.buttons.map((b) => b.label)).toEqual(["The Lounge", "Scorecard"]);
    const livePage = await loadPublicLinkInBio(false, db);
    expect(livePage.v2?.headline).toBe("Live");
    expect(livePage.v2?.design).toBe("v2");
    expect(livePage.v2?.buttons.map((b) => b.label)).toEqual(["The Boss Clinician Lounge"]);
  });

  it("publish copies headline, design and buttons in one transaction, then clears the draft", async () => {
    const draft: LinkInBioDraft = {
      design: "v3",
      headline: "Draft *gold*",
      buttons: [{ ...live[1], visible: true, sort: 10 }, { ...live[0], label: "The Lounge", sort: 20 }, button({ id: 3, key: "new-one", label: "New", url: "/new", sort: 30 })],
    };
    const { state, db } = fakeDb({ headline: "Live", published: true, design: "v2", draft }, live);
    const result = await publishDraft("y@x", async () => db);
    expect(result?.after.headline).toBe("Draft *gold*");
    expect(state.log[0]).toBe("BEGIN");
    expect(state.log.at(-1)).toBe("COMMIT");
    expect(state.page).toMatchObject({ headline: "Draft *gold*", design: "v3", draft: null });
    const sorted = [...state.rows].sort((a, b) => a.sort - b.sort);
    expect(sorted.map((r) => r.key)).toEqual(["scorecard", "lounge", "new-one"]);
    expect(sorted[1]).toMatchObject({ id: 1, label: "The Lounge" });
    expect(sorted[0].visible).toBe(true);
  });

  it("publish refuses an invalid draft and rolls back", async () => {
    const draft: LinkInBioDraft = { design: "v3", headline: "H", buttons: [button({ key: "bad", url: "//evil.com" })] };
    expect(validateDraft(draft)).toMatch(/https/);
    const { state, db } = fakeDb({ headline: "Live", published: true, design: "v2", draft }, live);
    await expect(publishDraft("y@x", async () => db)).rejects.toThrow();
    expect(state.log).toContain("ROLLBACK");
    expect(state.page.headline).toBe("Live");
  });

  it("publish with no draft is a no-op; discard clears it", async () => {
    const { db } = fakeDb({ headline: "Live", published: true, design: "v2", draft: null }, live);
    expect(await publishDraft("y@x", async () => db)).toBeNull();
    const withDraft = fakeDb({ headline: "Live", published: true, design: "v2", draft: { design: "v3", headline: "D", buttons: [] } }, live);
    expect(await discardDraft("y@x", withDraft.db)).toBe(true);
    expect(withDraft.state.page.draft).toBeNull();
  });

  it("parses *starred* headline phrases", () => {
    const h = "Build a private practice that gives you the power to decide *how much you earn, when you work, and how you live.*";
    expect(splitHeadline(h)).toEqual([
      { text: "Build a private practice that gives you the power to decide ", emphasis: false },
      { text: "how much you earn, when you work, and how you live.", emphasis: true },
    ]);
    expect(plainHeadline(h)).not.toContain("*");
    expect(splitHeadline("no stars")).toEqual([{ text: "no stars", emphasis: false }]);
    expect(splitHeadline("a *b")).toEqual([{ text: "a *b", emphasis: false }]);
  });

  it("toPublic carries the live design", () => {
    const page: LinkInBioPage = { headline: "H", published: true, design: "v3", draft: null, updatedAt: null, updatedBy: "" };
    expect(toPublic(page, [], false).v2?.design).toBe("v3");
  });
});
