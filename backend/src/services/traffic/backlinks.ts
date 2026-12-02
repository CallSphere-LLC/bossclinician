import { z } from "zod";
import { pool } from "../../db/pool";

/**
 * Backlinks.
 *
 * The CallSphere admin this is ported from keeps backlinks as a manual outreach
 * tracker (queued → submitted → live), with no paid link index behind it, and
 * Search Console's "Links" report has no API. So this is the same tracker, plus
 * one free, first-party signal: the sites that actually sent visitors here,
 * from the visitor tracking tables (when they exist).
 */

export const BACKLINK_STATUSES = ["queued", "in_progress", "submitted", "live", "rejected", "dead"] as const;
export const BACKLINK_TYPES = [
  "directory",
  "editorial",
  "podcast",
  "guest_post",
  "review_site",
  "partner",
  "social",
  "forum",
  "listing",
  "association",
  "other",
] as const;

const optionalUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), "Must start with http:// or https://");

export const backlinkCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  domain: z.string().trim().min(1).max(200),
  targetUrl: optionalUrl,
  type: z.enum(BACKLINK_TYPES).default("directory"),
  domainRating: z.number().int().min(0).max(100).nullable().optional(),
  priority: z.number().int().min(0).max(100).default(50),
  contactUrl: optionalUrl.nullable().optional(),
  costCents: z.number().int().min(0).max(100_000_000).default(0),
  notes: z.string().trim().max(4000).nullable().optional(),
});

export const backlinkUpdateSchema = z.object({
  status: z.enum(BACKLINK_STATUSES).optional(),
  liveUrl: optionalUrl.nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  priority: z.number().int().min(0).max(100).optional(),
  domainRating: z.number().int().min(0).max(100).nullable().optional(),
});

/** Bare host, lower case, no www — what a domain field should hold. */
export function normaliseDomain(input: string): string {
  const raw = input.trim().toLowerCase();
  try {
    const host = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`).hostname;
    return host.replace(/^www\./, "");
  } catch {
    return raw.replace(/^www\./, "").replace(/\/.*$/, "");
  }
}

const SELECT = `SELECT id, name, domain, target_url AS "targetUrl", live_url AS "liveUrl",
                       domain_rating AS "domainRating", type, priority, status, contact_url AS "contactUrl",
                       cost_cents AS "costCents", submitted_at AS "submittedAt", live_at AS "liveAt",
                       last_checked_at AS "lastCheckedAt", notes, created_at AS "createdAt",
                       updated_at AS "updatedAt"
                  FROM seo_backlinks`;

export async function listBacklinks() {
  const [rows, summary] = await Promise.all([
    pool.query(
      `${SELECT}
        ORDER BY CASE status WHEN 'live' THEN 0 WHEN 'submitted' THEN 1 WHEN 'in_progress' THEN 2
                             WHEN 'queued' THEN 3 WHEN 'rejected' THEN 4 ELSE 5 END,
                 priority DESC, domain_rating DESC NULLS LAST, name`,
    ),
    pool.query<{ status: string; n: string; avg_dr: string | null }>(
      `SELECT status, count(*) AS n, round(avg(domain_rating)::numeric, 1)::text AS avg_dr
         FROM seo_backlinks GROUP BY status`,
    ),
  ]);
  const byStatus: Record<string, { count: number; avgDr: number | null }> = {};
  for (const r of summary.rows) byStatus[r.status] = { count: Number(r.n), avgDr: r.avg_dr != null ? Number(r.avg_dr) : null };
  return { rows: rows.rows, summary: byStatus };
}

export async function getBacklink(id: number) {
  const r = await pool.query(`${SELECT} WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

export async function createBacklink(input: z.infer<typeof backlinkCreateSchema>) {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO seo_backlinks (name, domain, target_url, type, domain_rating, priority, contact_url, cost_cents, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      input.name,
      normaliseDomain(input.domain),
      input.targetUrl,
      input.type,
      input.domainRating ?? null,
      input.priority,
      input.contactUrl ?? null,
      input.costCents,
      input.notes ?? null,
    ],
  );
  return getBacklink(Number(r.rows[0]!.id));
}

export async function updateBacklink(id: number, patch: z.infer<typeof backlinkUpdateSchema>) {
  const sets: string[] = ["updated_at = now()", "last_checked_at = now()"];
  const params: unknown[] = [id];
  const push = (sql: string, v: unknown) => {
    params.push(v);
    sets.push(sql.replace("?", `$${params.length}`));
  };
  if (patch.status !== undefined) {
    push("status = ?", patch.status);
    // First time only, like the source tracker.
    if (patch.status === "submitted") sets.push("submitted_at = COALESCE(submitted_at, now())");
    if (patch.status === "live") sets.push("live_at = COALESCE(live_at, now())");
  }
  if (patch.liveUrl !== undefined) push("live_url = ?", patch.liveUrl);
  if (patch.notes !== undefined) push("notes = ?", patch.notes);
  if (patch.priority !== undefined) push("priority = ?", patch.priority);
  if (patch.domainRating !== undefined) push("domain_rating = ?", patch.domainRating);
  await pool.query(`UPDATE seo_backlinks SET ${sets.join(", ")} WHERE id = $1`, params);
  return getBacklink(id);
}

export async function deleteBacklink(id: number): Promise<boolean> {
  const r = await pool.query(`DELETE FROM seo_backlinks WHERE id = $1`, [id]);
  return (r.rowCount ?? 0) > 0;
}

/**
 * Referring sites seen by first-party tracking: hosts that sent sessions here.
 * Returns `available: false` when the tracking tables are not there yet.
 */
export async function referringSites(days: number) {
  const exists = await pool.query<{ t: string | null }>(`SELECT to_regclass('public.traffic_sessions')::text AS t`);
  if (!exists.rows[0]?.t) return { available: false, rows: [] as unknown[] };
  const r = await pool.query(
    `SELECT s.referrer_host AS host,
            count(*)::int AS sessions,
            count(DISTINCT s.visitor_id)::int AS visitors,
            count(*) FILTER (WHERE s.converted)::int AS conversions,
            min(s.started_at) AS "firstSeen",
            max(s.started_at) AS "lastSeen",
            mode() WITHIN GROUP (ORDER BY s.channel) AS channel,
            mode() WITHIN GROUP (ORDER BY s.landing_path) AS "topLanding",
            EXISTS (SELECT 1 FROM seo_backlinks b
                     WHERE b.domain = regexp_replace(lower(s.referrer_host), '^www\\.', '')) AS tracked
       FROM traffic_sessions s
      WHERE s.started_at >= now() - make_interval(days => $1)
        AND s.referrer_host IS NOT NULL AND s.referrer_host <> ''
        AND NOT s.is_bot
        AND s.channel IN ('referral', 'social', 'ai_assistant', 'email', 'other')
      GROUP BY s.referrer_host
      ORDER BY sessions DESC
      LIMIT 200`,
    [days],
  );
  return { available: true, rows: r.rows };
}
