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

export interface LinkInBioPage {
  headline: string;
  published: boolean;
  updatedAt: string | null;
  updatedBy: string;
}

export interface PublicLinkInBio {
  published: boolean;
  /** Null while unpublished and not previewing: the page renders its old design. */
  v2: { headline: string; buttons: Omit<LinkInBioButton, "sort" | "visible">[] } | null;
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
});
export const orderSchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) });

const COLUMNS = `id, key, label, description, url, sort, visible, featured`;

export async function listButtons(db: Queryable = pool): Promise<LinkInBioButton[]> {
  const result = await db.query<LinkInBioButton>(`SELECT ${COLUMNS} FROM link_in_bio_buttons ORDER BY sort, id`);
  return result.rows;
}

export async function getPage(db: Queryable = pool): Promise<LinkInBioPage> {
  const result = await db.query<LinkInBioPage>(
    `SELECT headline, published, updated_at AS "updatedAt", updated_by AS "updatedBy" FROM link_in_bio_page WHERE id = 1`,
  );
  return result.rows[0] ?? { headline: "", published: false, updatedAt: null, updatedBy: "" };
}

/** What the public page may show: visible buttons only, in display order. */
export function toPublic(page: LinkInBioPage, buttons: LinkInBioButton[], preview: boolean): PublicLinkInBio {
  if (!page.published && !preview) return { published: false, v2: null };
  return {
    published: page.published,
    v2: {
      headline: page.headline,
      buttons: [...buttons]
        .filter((b) => b.visible)
        .sort((a, b) => a.sort - b.sort || a.id - b.id)
        .map(({ id, key, label, description, url, featured }) => ({ id, key, label, description, url, featured })),
    },
  };
}

export async function loadPublicLinkInBio(preview: boolean, db: Queryable = pool): Promise<PublicLinkInBio> {
  const page = await getPage(db);
  if (!page.published && !preview) return { published: false, v2: null };
  return toPublic(page, await listButtons(db), preview);
}

export async function createButton(input: z.infer<typeof buttonInputSchema>, db: Queryable = pool): Promise<LinkInBioButton> {
  const result = await db.query<LinkInBioButton>(
    `INSERT INTO link_in_bio_buttons (key, label, description, url, visible, featured, sort)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE((SELECT max(sort) FROM link_in_bio_buttons), 0) + 10)
     RETURNING ${COLUMNS}`,
    [input.key, input.label, input.description, input.url, input.visible, input.featured],
  );
  return result.rows[0];
}

export async function updateButton(id: number, patch: z.infer<typeof buttonUpdateSchema>, db: Queryable = pool): Promise<LinkInBioButton | null> {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const field of ["label", "description", "url", "visible", "featured"] as const) {
    if (patch[field] === undefined) continue;
    values.push(patch[field]);
    sets.push(`${field} = $${values.length}`);
  }
  if (!sets.length) {
    const current = await db.query<LinkInBioButton>(`SELECT ${COLUMNS} FROM link_in_bio_buttons WHERE id = $1`, [id]);
    return current.rows[0] ?? null;
  }
  values.push(id);
  const result = await db.query<LinkInBioButton>(
    `UPDATE link_in_bio_buttons SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length} RETURNING ${COLUMNS}`,
    values,
  );
  return result.rows[0] ?? null;
}

export async function deleteButton(id: number, db: Queryable = pool): Promise<boolean> {
  const result = await db.query(`DELETE FROM link_in_bio_buttons WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

/** Sets display order from a full or partial id list; ids not named keep their place after. */
export async function reorderButtons(ids: number[], db: Queryable = pool): Promise<LinkInBioButton[]> {
  await db.query(
    `UPDATE link_in_bio_buttons b SET sort = o.ord * 10, updated_at = now()
       FROM unnest($1::int[]) WITH ORDINALITY AS o(id, ord)
      WHERE b.id = o.id`,
    [ids],
  );
  return listButtons(db);
}

export async function updatePage(patch: z.infer<typeof pageUpdateSchema>, by: string, db: Queryable = pool): Promise<LinkInBioPage> {
  await db.query(
    `UPDATE link_in_bio_page
        SET headline = COALESCE($1, headline), published = COALESCE($2, published),
            updated_at = now(), updated_by = $3
      WHERE id = 1`,
    [patch.headline ?? null, patch.published ?? null, by.slice(0, 320)],
  );
  return getPage(db);
}
