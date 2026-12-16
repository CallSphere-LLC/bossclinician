/**
 * website-text.ts — the assistant's hands on Admin › Website › Website text.
 *
 * The browser owns which words exist on a page (the content files, read by
 * `loadPageFields`); the server (backend/src/routes/admin/siteText.ts +
 * services/siteText.ts) owns the rules: plain text only, safe links, and never a
 * changed $ amount. So the model only ever names a page, a field (or the words it
 * can see) and the new wording. The `base` every edit is checked against is
 * always the field's shipped original from `loadPageFields`, never something the
 * model typed — a model-supplied base would walk straight past the price guard.
 *
 * Saving a draft never touches the live site, so it is a normal card. Publishing,
 * restoring a version, putting back the original and throwing a draft away all
 * change (or lose) what the public sees, so they need a tap on the card.
 */

import type { ConciergeTool, ToolFn, VoiceApiClient, VoiceContext } from "../contract";
import type { AdminAction, AdminActionParams } from "./admin-actions";

type Override = { value: string; base: string };
type Field = { key: string; section: string; label: string; kind: string; original: string };
type PageState = {
  page: string;
  draft: { overrides: Record<string, Override>; revision: number; updatedAt: string | null };
  live: { id: number; overrides: Record<string, Override>; publishedAt: string } | null;
  history: { id: number; changeCount: number; publishedAt: string; publishedBy: string; restoredFrom: number | null }[];
};
type PageInfo = { key: string; label: string; path: string; blurb: string };

/** The editor's own page list and field loader, pulled in only when used. */
export type SiteTextSource = {
  pages: () => Promise<PageInfo[]>;
  fields: (pageKey: string) => Promise<Field[]>;
};

export const defaultSiteTextSource: SiteTextSource = {
  pages: async () => (await import("@/siteText/pages")).SITE_TEXT_PAGES.map(({ key, label, path, blurb }) => ({ key, label, path, blurb })),
  fields: async (pageKey) => {
    const mod = await import("@/siteText/pages");
    const page = mod.siteTextPage(pageKey);
    if (!page) throw new Error(`"${pageKey}" is not a page the Website text editor can change.`);
    return (await mod.loadPageFields(page)).fields;
  },
};

let source: SiteTextSource = defaultSiteTextSource;
/** Tests swap the loader; the app never does. */
export function setSiteTextSource(next: SiteTextSource | null): void {
  source = next ?? defaultSiteTextSource;
}

const str = (params: AdminActionParams, key: string): string => {
  const value = params[key];
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
};
const norm = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** Same rule as services/siteText.ts `dollarAmounts`: prices are not words. */
export function dollarAmounts(text: string): string[] {
  return [...text.matchAll(/\$\s*(\d[\d,]*(?:\.\d{1,2})?)/g)].map((m) => String(Number(m[1].replace(/,/g, "")))).sort();
}

async function resolvePage(said: string): Promise<PageInfo> {
  const pages = await source.pages();
  const want = norm(said).replace(/\s+page$/, "");
  if (!want) throw new Error("Which page? Ask her, or list the pages with website_text.");
  const hit = pages.find((p) => p.key === said.trim())
    ?? pages.find((p) => norm(p.label) === want || norm(p.key) === want || p.path === said.trim())
    ?? (() => {
      const loose = pages.filter((p) => norm(p.label).includes(want));
      if (loose.length > 1) throw new Error(`More than one page matches "${said}": ${loose.map((p) => p.label).join(", ")}. Ask which.`);
      return loose[0];
    })();
  if (!hit) throw new Error(`There is no editable page called "${said}". Pages: ${pages.map((p) => p.label).join(", ")}.`);
  return hit;
}

const statePath = (page: string) => `/admin/site-text/${encodeURIComponent(page)}`;

/** What the field says in the working copy right now. */
function currentValue(field: Field, state: PageState): string {
  const override = state.draft.overrides[field.key];
  return override && override.base === field.original ? override.value : field.original;
}

function matchFields(fields: Field[], state: PageState, query: string): Field[] {
  const q = norm(query);
  if (!q) return fields;
  return fields.filter((f) =>
    norm(currentValue(f, state)).includes(q) || norm(f.original).includes(q) || norm(f.label).includes(q) || norm(f.section).includes(q) || f.key === query.trim());
}

/* ------------------------------------------------------------------ */
/*  Read tool                                                          */
/* ------------------------------------------------------------------ */

export function buildWebsiteTextTool(toolFn: ToolFn, ctx: VoiceContext): ConciergeTool {
  return toolFn({
    name: "website_text",
    description:
      "Read the website's editable words (Admin › Website text). With no page: every editable page, whether it has unpublished changes, and when it was last published. With a page: its fields (headings, paragraphs, buttons, button links) — each with its key, section, the words now in the working copy and the original — plus the draft revision and the published version history. Use `query` to find a section or the words she mentions. Read-only; to change words use propose_admin_action with website_text.edit, then website_text.publish.",
    strict: false,
    parameters: {
      type: "object",
      properties: {
        page: { type: "string", description: "Page key or name, e.g. home, about, club, \"The Lounge\"." },
        query: { type: "string", description: "Words, a heading or a section name to look for on that page." },
      },
      additionalProperties: false,
    },
    execute: async (args: { page?: string; query?: string }) => {
      if (ctx.surface !== "admin") return { error: "Administrator access is required." };
      try {
        if (!args?.page) {
          const [pages, summary] = await Promise.all([
            source.pages(),
            ctx.call.get<{ page: string; hasUnpublished: boolean; publishedAt: string | null; draftChanges: number }[]>("/admin/site-text"),
          ]);
          const byKey = new Map(summary.map((row) => [row.page, row]));
          return {
            pages: pages.map((p) => ({ key: p.key, label: p.label, path: p.path, about: p.blurb, editorPath: `/admin/pages/${p.key}?tab=text`,
              unpublishedChanges: byKey.get(p.key)?.hasUnpublished ?? false, lastPublished: byKey.get(p.key)?.publishedAt ?? null })),
          };
        }
        const page = await resolvePage(args.page);
        const [fields, state] = await Promise.all([source.fields(page.key), ctx.call.get<PageState>(statePath(page.key))]);
        const hits = matchFields(fields, state, args.query ?? "");
        return {
          page: page.key, label: page.label, path: page.path, editorPath: `/admin/pages/${page.key}?tab=text`,
          draftRevision: state.draft.revision,
          liveVersion: state.live ? { id: state.live.id, publishedAt: state.live.publishedAt } : null,
          history: state.history.slice(0, 10),
          totalFields: fields.length,
          matches: hits.length,
          fields: hits.slice(0, 25).map((f) => ({ key: f.key, section: f.section, label: f.label, kind: f.kind, now: currentValue(f, state), original: f.original })),
          ...(hits.length > 25 ? { note: "Only the first 25 matches are shown; narrow the query." } : {}),
        };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    },
  }) as ConciergeTool;
}

/* ------------------------------------------------------------------ */
/*  Approved actions                                                   */
/* ------------------------------------------------------------------ */

async function pickField(params: AdminActionParams, call: VoiceApiClient) {
  const page = await resolvePage(str(params, "page"));
  const [fields, state] = await Promise.all([source.fields(page.key), call.get<PageState>(statePath(page.key))]);
  const key = str(params, "key");
  let field = key ? fields.find((f) => f.key === key) : undefined;
  if (!field) {
    const find = str(params, "find");
    if (!find) throw new Error("Which words? Read the page with website_text and give the field key or the words to change.");
    const hits = fields.filter((f) => currentValue(f, state).includes(find));
    if (hits.length > 1) throw new Error(`Those words appear in ${hits.length} places (${hits.slice(0, 5).map((f) => `${f.section} › ${f.label}`).join("; ")}). Ask which one, then use its key.`);
    field = hits[0];
    if (!field) throw new Error(`"${find}" is not on ${page.label}. Read the page with website_text first.`);
  }
  return { page, field, state };
}

export const WEBSITE_TEXT_ACTIONS: readonly AdminAction[] = [
  {
    actionId: "website_text.edit",
    title: "Change words on the website (saved as a draft)",
    risk: "normal",
    properties: {
      page: { type: "string", description: "Page key or name from website_text." },
      key: { type: "string", description: "The field key from website_text (preferred)." },
      find: { type: "string", description: "Exact words now on the page: picks the field when no key is given; with `replace`, the part to swap." },
      replace: { type: "string", description: "What `find` becomes (only that part of the field changes)." },
      newText: { type: "string", description: "The field's complete new wording (instead of find/replace)." },
    },
    prepare: async (params, call) => {
      const { page, field, state } = await pickField(params, call);
      const before = currentValue(field, state);
      const find = str(params, "find");
      let after: string;
      if (typeof params.newText === "string") after = params.newText;
      else if (find && typeof params.replace === "string") {
        const count = before.split(find).length - 1;
        if (count !== 1) throw new Error(count ? `"${find}" appears ${count} times in that field; give the full new wording instead.` : `"${find}" is not in that field.`);
        after = before.replace(find, params.replace);
      } else throw new Error("What should it say instead? Give newText, or find + replace.");
      if (dollarAmounts(after).join("|") !== dollarAmounts(field.original).join("|")) {
        throw new Error("Prices can't be changed in Website text, because they must match what checkout charges. Keep the same $ amounts, or change the price on the offer.");
      }
      if (after === before) throw new Error("That is already what it says; nothing to change.");
      // The approval card (and its audit row, 2000 chars a value) must show every word she approves.
      if (before.length > 1800 || after.length > 1800) throw new Error("That piece of text is too long to review on the approval card. Open it in the Website Editing Studio (navigate to /admin/pages/" + page.key + "?tab=text) and change it there.");
      return { page: page.key, pageLabel: page.label, key: field.key, where: `${field.section} › ${field.label}`, base: field.original, before, after, revision: state.draft.revision };
    },
    describe: (p) => ({
      summary: `Change "${str(p, "where")}" on ${str(p, "pageLabel")}. Saved as a draft only — the live site does not change until you publish.`,
      details: [
        { label: "Page", value: str(p, "pageLabel") },
        { label: "Where", value: str(p, "where") },
        { label: "Now", value: String(p.before ?? "") },
        { label: "New", value: String(p.after ?? "") },
      ],
    }),
    run: async (p, call) => {
      const page = str(p, "page");
      const state = await call.get<PageState>(statePath(page));
      if (state.draft.revision !== Number(p.revision)) throw new Error("These words were changed in another window since she approved, so nothing was saved. Read the page again and propose the change afresh.");
      const overrides = { ...state.draft.overrides };
      const key = str(p, "key");
      const after = String(p.after ?? "");
      if (after === str(p, "base")) delete overrides[key];
      else overrides[key] = { value: after, base: String(p.base ?? "") };
      const saved = await call.put<PageState>(statePath(page), { revision: state.draft.revision, overrides });
      const waiting = Object.keys(saved?.draft?.overrides ?? overrides).length;
      return `Saved as a draft on ${str(p, "pageLabel")} (${waiting} change${waiting === 1 ? "" : "s"} waiting). The live site is unchanged until she publishes (website_text.publish). If she has this page open in the Website text editor, she should reload it before saving there.`;
    },
  },
  {
    actionId: "website_text.publish",
    title: "Publish website text changes",
    risk: "destructive",
    properties: { page: { type: "string", description: "Page key or name." } },
    prepare: async (params, call) => {
      const page = await resolvePage(str(params, "page"));
      const state = await call.get<PageState>(statePath(page.key));
      const draft = JSON.stringify(Object.entries(state.draft.overrides).sort());
      const live = JSON.stringify(Object.entries(state.live?.overrides ?? {}).sort());
      if (state.draft.revision < 1 || draft === live) throw new Error(`${page.label} has no saved changes waiting to publish.`);
      return { page: page.key, pageLabel: page.label, revision: state.draft.revision, changes: Object.keys(state.draft.overrides).length };
    },
    describe: (p) => ({
      summary: `Put the saved wording for ${str(p, "pageLabel")} live on the website. Visitors see it straight away.`,
      details: [{ label: "Page", value: str(p, "pageLabel") }, { label: "Edited pieces of text", value: str(p, "changes") }],
    }),
    run: async (p, call) => {
      await call.post(`${statePath(str(p, "page"))}/publish`, { revision: Number(p.revision) });
      return `${str(p, "pageLabel")} is live with the new words.`;
    },
  },
  {
    actionId: "website_text.restore",
    title: "Put an earlier version (or the original words) back on the website",
    risk: "destructive",
    properties: {
      page: { type: "string", description: "Page key or name." },
      versionId: { type: "string", description: "A version id from website_text history, or \"original\" for the words the site shipped with." },
    },
    prepare: async (params, call) => {
      const page = await resolvePage(str(params, "page"));
      const version = str(params, "versionId") || "original";
      const state = await call.get<PageState>(statePath(page.key));
      if (version !== "original") {
        const hit = state.history.find((v) => String(v.id) === version);
        if (!hit) throw new Error(`Version ${version} is not in ${page.label}'s history. Read it with website_text.`);
        return { page: page.key, pageLabel: page.label, versionId: version, label: `version ${hit.id}, published ${hit.publishedAt}` };
      }
      return { page: page.key, pageLabel: page.label, versionId: "original", label: "the original words the site shipped with" };
    },
    describe: (p) => ({
      summary: `Put ${str(p, "label")} live on ${str(p, "pageLabel")}. The working copy is replaced too, so unpublished edits on this page are lost.`,
      details: [{ label: "Page", value: str(p, "pageLabel") }, { label: "Goes live", value: str(p, "label") }],
    }),
    run: async (p, call) => {
      const version = str(p, "versionId");
      if (version !== "original" && !/^[1-9][0-9]*$/.test(version)) throw new Error("Unknown version.");
      await call.post(`${statePath(str(p, "page"))}/restore/${version}`, {});
      return `${str(p, "pageLabel")} now shows ${str(p, "label")}.`;
    },
  },
  {
    actionId: "website_text.discard",
    title: "Throw away unpublished website text edits",
    risk: "destructive",
    properties: { page: { type: "string", description: "Page key or name." } },
    prepare: async (params) => {
      const page = await resolvePage(str(params, "page"));
      return { page: page.key, pageLabel: page.label };
    },
    describe: (p) => ({
      summary: `Throw away the unpublished edits on ${str(p, "pageLabel")}. The live site is not changed.`,
      details: [{ label: "Page", value: str(p, "pageLabel") }],
    }),
    run: async (p, call) => {
      await call.del(statePath(str(p, "page")));
      return `The unpublished edits on ${str(p, "pageLabel")} are gone; the working copy matches the live site again.`;
    },
  },
];
