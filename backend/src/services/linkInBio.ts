import { z } from "zod";
import { pool } from "../db/pool";

/**
 * /link-in-bio v2 (migration 291): the buttons and headline the admin edits,
 * and the publish switch that decides whether the live page shows them.
 *
 * `loadPublicLinkInBio` is the one shape both the SSR loader (render.ts) and
 * GET /api/link-in-bio return, because the browser hydrates against the server
 * render without refetching. It is embedded in a public document, so it holds
 * visible buttons only, and no v2 content at all until the page is published
 * or the request is the ?preview=v2 staging view.
 */

type Queryable = Pick<typeof pool, "query">;

export interface LinkInBioButton {
  id: number;
  key: string;
  label: string;
  description: string;
  url: string;
  sort: number;
  visible: boolean;
  featured: boolean;
}

export type LinkInBioDesign = "v2" | "v3";
export const LINK_IN_BIO_DESIGNS: readonly LinkInBioDesign[] = ["v2", "v3"];

/** Unpublished changes (migration 292): what ?preview=v2 shows until Publish. */
export interface LinkInBioDraft {
  design: LinkInBioDesign;
  headline: string;
  buttons: LinkInBioButton[];
}

export interface LinkInBioPage {
  headline: string;
  published: boolean;
  design: LinkInBioDesign;
  draft: LinkInBioDraft | null;
  updatedAt: string | null;
  updatedBy: string;
}

export interface PublicLinkInBio {
  published: boolean;
  /** Null while unpublished and not previewing: the page renders its old design. */
  v2: { headline: string; design: LinkInBioDesign; buttons: Omit<LinkInBioButton, "sort" | "visible">[] } | null;
}

/**
 * The headline may mark one or more phrases with *stars*; the page shows them
 * in gold italics. Unclosed stars stay as typed.
 */
export function splitHeadline(headline: string): { text: string; emphasis: boolean }[] {
  const parts: { text: string; emphasis: boolean }[] = [];
  const re = /\*([^*]+)\*/g;
  let last = 0;
  for (let m = re.exec(headline); m; m = re.exec(headline)) {
    if (m.index > last) parts.push({ text: headline.slice(last, m.index), emphasis: false });
    parts.push({ text: m[1], emphasis: true });
    last = m.index + m[0].length;
  }
  if (last < headline.length) parts.push({ text: headline.slice(last), emphasis: false });
  return parts;
}

/** The headline without its emphasis stars (SEO description, audit log). */
export function plainHeadline(headline: string): string {
  return splitHeadline(headline).map((p) => p.text).join("");
}

export const LINK_IN_BIO_PREVIEW = "v2";

/** A site path (one leading slash, never `//host`) or an https address. */
export function isAllowedLinkUrl(url: string): boolean {
  if (url.length > 500) return false;
  if (/^\/(?!\/)/.test(url) || url === "/") return !/[\s\\]/.test(url);
  if (!/^https:\/\//i.test(url)) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

const urlSchema = z.string().trim().min(1, "Add a link").max(500).refine(isAllowedLinkUrl, "Use a site path like /lounge or a full https:// address");

export const buttonInputSchema = z.object({
  key: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,60}$/, "Lowercase letters, numbers and dashes"),
  label: z.string().trim().min(1, "Add a label").max(120),
  description: z.string().trim().max(240).default(""),
  url: urlSchema,
  visible: z.boolean().default(true),
  featured: z.boolean().default(false),
});
export const buttonUpdateSchema = buttonInputSchema.omit({ key: true }).partial();
export const pageUpdateSchema = z.object({
  headline: z.string().trim().min(1, "Add a headline").max(300).optional(),
  published: z.boolean().optional(),
  design: z.enum(["v2", "v3"]).optional(),
});
export const orderSchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) });

const COLUMNS = `id, key, label, description, url, sort, visible, featured`;

export async function listButtons(db: Queryable = pool): Promise<LinkInBioButton[]> {
  const result = await db.query<LinkInBioButton>(`SELECT ${COLUMNS} FROM link_in_bio_buttons ORDER BY sort, id`);
  return result.rows;
}

export async function getPage(db: Queryable = pool): Promise<LinkInBioPage> {
  const result = await db.query<LinkInBioPage>(
    `SELECT headline, published, design, draft, updated_at AS "updatedAt", updated_by AS "updatedBy" FROM link_in_bio_page WHERE id = 1`,
  );
  const row = result.rows[0];
  if (!row) return { headline: "", published: false, design: "v2", draft: null, updatedAt: null, updatedBy: "" };
  return { ...row, design: normaliseDesign(row.design), draft: row.draft ? normaliseDraft(row.draft) : null };
}

function normaliseDesign(value: unknown): LinkInBioDesign {
  return value === "v3" ? "v3" : "v2";
}

function normaliseDraft(raw: Partial<LinkInBioDraft>): LinkInBioDraft {
  return {
    design: normaliseDesign(raw.design),
    headline: typeof raw.headline === "string" ? raw.headline : "",
    buttons: Array.isArray(raw.buttons) ? [...raw.buttons].sort((a, b) => a.sort - b.sort || a.id - b.id) : [],
  };
}

/**
 * What the public page may show: visible buttons only, in display order. The
 * preview shows the draft when there is one; the live page never does.
 */
export function toPublic(page: LinkInBioPage, buttons: LinkInBioButton[], preview: boolean): PublicLinkInBio {
  if (!page.published && !preview) return { published: false, v2: null };
  const source = preview && page.draft ? page.draft : { headline: page.headline, design: page.design, buttons };
  return {
    published: page.published,
    v2: {
      headline: source.headline,
      design: source.design,
      buttons: [...source.buttons]
        .filter((b) => b.visible)
        .sort((a, b) => a.sort - b.sort || a.id - b.id)
        .map(({ id, key, label, description, url, featured }) => ({ id, key, label, description, url, featured })),
    },
  };
}

export async function loadPublicLinkInBio(preview: boolean, db: Queryable = pool): Promise<PublicLinkInBio> {
  const page = await getPage(db);
  if (!page.published && !preview) return { published: false, v2: null };
  return toPublic(page, preview && page.draft ? [] : await listButtons(db), preview);
}

// ---------------------------------------------------------------------------
// Draft editing (migration 292). Every admin edit lands in the draft, created
// from the live page on first edit. Buttons are matched to the live rows by
// `key` at publish; draft ids only address buttons in the admin.

/** The draft, or a fresh copy of the live page when there is none. */
export async function getDraft(db: Queryable = pool): Promise<LinkInBioDraft> {
  const page = await getPage(db);
  if (page.draft) return page.draft;
  return { design: page.design, headline: page.headline, buttons: await listButtons(db) };
}

export async function saveDraft(draft: LinkInBioDraft, by: string, db: Queryable = pool): Promise<LinkInBioDraft> {
  const buttons = draft.buttons.map((b, i) => ({ ...b, sort: (i + 1) * 10 }));
  const next = { design: draft.design, headline: draft.headline, buttons };
  await db.query(`UPDATE link_in_bio_page SET draft = $1::jsonb, updated_at = now(), updated_by = $2 WHERE id = 1`, [
    JSON.stringify(next),
    by.slice(0, 320),
  ]);
  return next;
}

export class DraftConflict extends Error {}
export class DraftInvalid extends Error {}

async function editDraft(by: string, db: Queryable, change: (draft: LinkInBioDraft) => void): Promise<LinkInBioDraft> {
  const draft = await getDraft(db);
  change(draft);
  return saveDraft(draft, by, db);
}

export async function createButton(input: z.infer<typeof buttonInputSchema>, by = "", db: Queryable = pool): Promise<LinkInBioButton> {
  const draft = await getDraft(db);
  if (draft.buttons.some((b) => b.key === input.key)) throw new DraftConflict("Another button already uses that key.");
  const id = draft.buttons.reduce((max, b) => Math.max(max, b.id), 0) + 1;
  const created: LinkInBioButton = { id, sort: 0, key: input.key, label: input.label, description: input.description, url: input.url, visible: input.visible, featured: input.featured };
  draft.buttons.push(created);
  const saved = await saveDraft(draft, by, db);
  return saved.buttons.find((b) => b.id === id) ?? created;
}

export async function updateButton(id: number, patch: z.infer<typeof buttonUpdateSchema>, by = "", db: Queryable = pool): Promise<LinkInBioButton | null> {
  const draft = await getDraft(db);
  const index = draft.buttons.findIndex((b) => b.id === id);
  if (index < 0) return null;
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const updated: LinkInBioButton = { ...draft.buttons[index], ...clean };
  draft.buttons[index] = updated;
  await saveDraft(draft, by, db);
  return updated;
}

export async function deleteButton(id: number, by = "", db: Queryable = pool): Promise<boolean> {
  const draft = await getDraft(db);
  const next = draft.buttons.filter((b) => b.id !== id);
  if (next.length === draft.buttons.length) return false;
  await saveDraft({ ...draft, buttons: next }, by, db);
  return true;
}

/** Sets display order from a full or partial id list; ids not named keep their place after. */
export async function reorderButtons(ids: number[], by = "", db: Queryable = pool): Promise<LinkInBioButton[]> {
  const draft = await editDraft(by, db, (d) => {
    const rank = new Map(ids.map((id, i) => [id, i]));
    d.buttons = d.buttons
      .map((b, i) => ({ b, r: rank.has(b.id) ? rank.get(b.id)! : ids.length + i }))
      .sort((x, y) => x.r - y.r)
      .map((x) => x.b);
  });
  return draft.buttons;
}

/** Headline and/or design go to the draft; the publish switch stays site-wide and immediate. */
export async function updatePage(patch: z.infer<typeof pageUpdateSchema>, by: string, db: Queryable = pool): Promise<LinkInBioPage> {
  if (patch.headline !== undefined || patch.design !== undefined) {
    await editDraft(by, db, (d) => {
      if (patch.headline !== undefined) d.headline = patch.headline;
      if (patch.design !== undefined) d.design = patch.design;
    });
  }
  if (patch.published !== undefined) {
    await db.query(`UPDATE link_in_bio_page SET published = $1, updated_at = now(), updated_by = $2 WHERE id = 1`, [patch.published, by.slice(0, 320)]);
  }
  return getPage(db);
}

/** Checks a draft before it goes live; returns the first problem in plain English. */
export function validateDraft(draft: LinkInBioDraft): string | null {
  if (!pageUpdateSchema.shape.headline.safeParse(draft.headline).success || !draft.headline.trim()) return "Add a headline (up to 300 characters).";
  const keys = new Set<string>();
  for (const b of draft.buttons) {
    const parsed = buttonInputSchema.safeParse(b);
    if (!parsed.success) return `“${b.label || b.key}”: ${parsed.error.issues[0]?.message ?? "check this button"}.`;
    if (keys.has(b.key)) return `Two buttons use the key “${b.key}”.`;
    keys.add(b.key);
  }
  return null;
}

type TxClient = Queryable & { release(): void };

/**
 * Copies the draft into the live page in one transaction and clears it.
 * Buttons are matched by key: existing rows are updated (their ids and click
 * history stay), new keys inserted, keys no longer in the draft deleted.
 * Returns null when there is nothing to publish.
 */
export async function publishDraft(
  by: string,
  connect: () => Promise<TxClient> = () => pool.connect(),
): Promise<{ before: LinkInBioDraft; after: LinkInBioDraft } | null> {
  const client = await connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query<{ draft: LinkInBioDraft | null }>(`SELECT draft FROM link_in_bio_page WHERE id = 1 FOR UPDATE`);
    const raw = locked.rows[0]?.draft;
    if (!raw) {
      await client.query("ROLLBACK");
      return null;
    }
    const draft = normaliseDraft(raw);
    const problem = validateDraft(draft);
    if (problem) throw new DraftInvalid(problem);
    const page = await getPage(client);
    const before = { design: page.design, headline: page.headline, buttons: await listButtons(client) };
    const keys = draft.buttons.map((b) => b.key);
    await client.query(`DELETE FROM link_in_bio_buttons WHERE NOT (key = ANY($1::text[]))`, [keys]);
    for (const [i, b] of draft.buttons.entries()) {
      await client.query(
        `INSERT INTO link_in_bio_buttons (key, label, description, url, sort, visible, featured)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, description = EXCLUDED.description, url = EXCLUDED.url,
           sort = EXCLUDED.sort, visible = EXCLUDED.visible, featured = EXCLUDED.featured, updated_at = now()`,
        [b.key, b.label.trim(), b.description.trim(), b.url.trim(), (i + 1) * 10, b.visible, b.featured],
      );
    }
    await client.query(
      `UPDATE link_in_bio_page SET headline = $1, design = $2, draft = NULL, updated_at = now(), updated_by = $3 WHERE id = 1`,
      [draft.headline.trim(), draft.design, by.slice(0, 320)],
    );
    await client.query("COMMIT");
    return { before, after: draft };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Throws away unpublished changes. Returns false when there were none. */
export async function discardDraft(by: string, db: Queryable = pool): Promise<boolean> {
  const result = await db.query(`UPDATE link_in_bio_page SET draft = NULL, updated_at = now(), updated_by = $1 WHERE id = 1 AND draft IS NOT NULL`, [by.slice(0, 320)]);
  return (result.rowCount ?? 0) > 0;
}
