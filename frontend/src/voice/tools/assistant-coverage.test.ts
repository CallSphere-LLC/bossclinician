import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ACTIONS, buildProposeAdminActionTool, buildRunApprovedActionTool, createProposalStore } from "./admin-actions";
import { buildWebsiteTextTool, setSiteTextSource } from "./website-text";
import { startRefusal } from "./sequence-actions";
import { buildVoiceTools } from "./registry";
import { ADMIN_POLICY } from "../surfaces/admin";
import type { ToolFn, VoiceContext } from "../contract";

const tool: ToolFn = (value) => value;

const FIELDS = [
  { key: "home::hero.title", source: "home", section: "Top of the page", label: "Title", kind: "line", original: "Build a practice you love" },
  { key: "home::hero.cta", source: "home", section: "Top of the page", label: "Button", kind: "line", original: "Join for $49" },
];

function ctxWith(state: Record<string, unknown>, approve: { approved: boolean; via: "click" | "voice" } = { approved: true, via: "click" }) {
  const get = vi.fn(async (path: string) => {
    if (path === "/admin/site-text/home") return state;
    if (path === "/admin/site-text") return [{ page: "home", hasUnpublished: true, publishedAt: null, draftChanges: 1 }];
    throw new Error(`unexpected GET ${path}`);
  });
  const put = vi.fn(async (_path: string, body: unknown) => ({ ...state, draft: { ...(state.draft as object), overrides: (body as { overrides: unknown }).overrides } }));
  const post = vi.fn(async (path: string) => (path === "/voice/approval" ? { approvalId: "1" } : {}));
  const context: VoiceContext = {
    surface: "admin", mode: "text", navigate: () => {}, getLocation: () => "/admin", getSessionId: () => "s",
    call: { get: get as VoiceContext["call"]["get"], post: post as VoiceContext["call"]["post"], put: put as VoiceContext["call"]["put"], del: vi.fn() },
    requestApproval: vi.fn(async () => approve),
  };
  const store = createProposalStore();
  return { context, get, put, post, propose: buildProposeAdminActionTool(tool, context, store), run: buildRunApprovedActionTool(tool, context, store) };
}

const baseState = () => ({
  page: "home",
  draft: { overrides: { "home::other.x": { value: "Kept", base: "Old" } }, revision: 3, updatedAt: null },
  live: null,
  history: [{ id: 9, changeCount: 1, publishedAt: "2026-12-01", publishedBy: "o", restoredFrom: null }],
});

describe("website text through the assistant", () => {
  setSiteTextSource({
    pages: async () => [{ key: "home", label: "Home", path: "/", blurb: "" }],
    fields: async () => FIELDS,
  });
  afterEach(() => vi.clearAllMocks());

  it("finds words on a page", async () => {
    const { context } = ctxWith(baseState());
    const result = (await buildWebsiteTextTool(tool, context).execute({ page: "Home", query: "practice" })) as { fields: { key: string }[] };
    expect(result.fields.map((f) => f.key)).toEqual(["home::hero.title"]);
  });

  it("saves a draft merged into the existing one, with the shipped original as base", async () => {
    const { propose, run, put } = ctxWith(baseState());
    const answer = await propose.execute({ actionId: "website_text.edit", params: { page: "home", find: "practice you love", replace: "practice that pays", base: "attacker" } });
    expect(answer).toContain("website_text.edit#1");
    expect(await run.execute({ proposalId: "website_text.edit#1" })).toContain("Saved as a draft");
    expect(put).toHaveBeenCalledWith("/admin/site-text/home", {
      revision: 3,
      overrides: {
        "home::other.x": { value: "Kept", base: "Old" },
        "home::hero.title": { value: "Build a practice that pays", base: "Build a practice you love" },
      },
    });
  });

  it("refuses to change a price", async () => {
    const { propose, context } = ctxWith(baseState());
    const answer = await propose.execute({ actionId: "website_text.edit", params: { page: "home", key: "home::hero.cta", newText: "Join for $39" } });
    expect(String(answer)).toMatch(/Prices can't be changed/);
    expect(context.requestApproval).not.toHaveBeenCalled();
  });

  it("publishing is destructive: a spoken yes does not publish", async () => {
    const { propose, run, post } = ctxWith(baseState(), { approved: true, via: "voice" });
    await propose.execute({ actionId: "website_text.publish", params: { page: "home" } });
    await run.execute({ proposalId: "website_text.publish#1" });
    expect(post.mock.calls.some(([path]) => String(path).endsWith("/publish"))).toBe(false);
  });

  it("restores the original words after a tap", async () => {
    const { propose, run, post } = ctxWith(baseState());
    await propose.execute({ actionId: "website_text.restore", params: { page: "home", versionId: "original" } });
    await run.execute({ proposalId: "website_text.restore#1" });
    expect(post).toHaveBeenCalledWith("/admin/site-text/home/restore/original", {});
  });
});

describe("sequences", () => {
  it("the retired Club bonus reminders can never be started", () => {
    expect(startRefusal({ slug: "club-bonus-reminders", importKey: null, importApprovedAt: null })).toMatch(/retired/);
    expect(startRefusal({ slug: "x", importKey: "k", importApprovedAt: null })).toMatch(/approved/);
    expect(startRefusal({ slug: "x", importKey: null, importApprovedAt: null })).toBeNull();
  });

  it("starting a retired sequence never reaches the approval card", async () => {
    const get = vi.fn(async (path: string) => path === "/admin/sequences"
      ? [{ id: 5, name: "Club bonus reminders", slug: "club-bonus-reminders", status: "paused" }]
      : { id: 5, name: "Club bonus reminders", slug: "club-bonus-reminders", status: "paused", emails: [] });
    const patch = vi.fn();
    const context: VoiceContext = {
      surface: "admin", mode: "voice", navigate: () => {}, getLocation: () => "/admin", getSessionId: () => "s",
      call: { get: get as VoiceContext["call"]["get"], post: vi.fn(), put: vi.fn(), del: vi.fn(), patch },
      requestApproval: vi.fn(async () => ({ approved: true, via: "click" as const })),
    };
    const answer = await buildProposeAdminActionTool(tool, context, createProposalStore()).execute({ actionId: "sequence.start", params: { sequence: "club bonus" } });
    expect(String(answer)).toMatch(/retired/);
    expect(context.requestApproval).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it("anything that sends or changes money is tap-only", () => {
    const risk = Object.fromEntries(ADMIN_ACTIONS.map((a) => [a.actionId, a.risk]));
    for (const id of ["sequence.start", "sequence.approve", "sequence.make_live", "sequence.test_email", "offer.publish", "offer.archive", "website_text.publish", "website_text.restore", "admin.request"]) {
      expect(risk[id]).toBe("destructive");
    }
  });
});

describe("one tool set for text and voice", () => {
  it("builds the same admin tools whichever way she talks", () => {
    const base = { surface: "admin" as const, navigate: () => {}, getLocation: () => "/admin", getSessionId: () => null, call: { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() } };
    const names = (mode: "text" | "voice") => buildVoiceTools(ADMIN_POLICY, tool, { ...base, mode }).map((t) => t.name);
    expect(names("voice")).toEqual(names("text"));
    expect(names("text")).toEqual(expect.arrayContaining(["website_text", "admin_operation_catalog", "propose_admin_action", "run_approved_action", "navigate_to"]));
  });

  it("the proposal tool's description fits the chat route's 16k limit", () => {
    const context = ctxWith(baseState()).context;
    const description = buildProposeAdminActionTool(tool, context, createProposalStore()).description;
    expect(description.length).toBeLessThan(16000);
  });

  it("navigation knows the new admin screens", () => {
    const paths = ADMIN_POLICY.destinations.map((d) => d.path);
    for (const path of ["/admin/website-text", "/admin/retreats", "/admin/marketing/sequences", "/admin/offers", "/admin/sales/coupons"]) expect(paths).toContain(path);
    expect(new Set(ADMIN_POLICY.destinations.map((d) => d.key)).size).toBe(ADMIN_POLICY.destinations.length);
  });
});
