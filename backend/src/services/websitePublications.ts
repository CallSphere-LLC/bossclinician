import { pool } from "../db/pool";

const builtin = new Set([
  "home", "about", "contact", "courses", "resources", "resource-hub", "store",
  "blog", "club", "retreats", "boardroom", "lounge", "business-essentials",
  "freedom-masterclass", "practice-reset-planner", "upcoming-retreats", "retreat-interest",
]);
const custom = /^custom:[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isWebsitePageKey(page: string): boolean {
  return builtin.has(page) || (page.length <= 67 && custom.test(page));
}

export async function loadWebsitePublication(page: string): Promise<unknown | null> {
  const result = await pool.query(
    "SELECT published_document FROM website_drafts WHERE draft_key = $1",
    [page + "/sales"],
  );
  return result.rows[0]?.published_document ?? null;
}
