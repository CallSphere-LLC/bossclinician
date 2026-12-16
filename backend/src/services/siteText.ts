import { pool } from "../db/pool";

/**
 * Website text: validation and the published read the public site renders from.
 *
 * The browser decides which words exist on a page (it owns the content files);
 * the server's job is to refuse anything that is not a plain-text edit of a
 * well-formed key, so nothing saved here can add markup, a script URL or a new
 * structure to a page. See frontend/src/siteText/core.ts for how the edits are
 * laid back over the copy — always as escaped text, never as HTML.
 */

export interface SiteTextOverride {
  value: string;
  base: string;
}
export type SiteTextOverrides = Record<string, SiteTextOverride>;

/** The pages the editor offers. Page-builder pages are `custom:<slug>`. */
export const SITE_TEXT_PAGES = new Set([
  "home",
  "about",
  "club",
  "lounge",
  "boardroom",
  "retreats",
  "resource-hub",
  "practice-prep",
  "retreat-interest",
  "upcoming-retreats",
  "freedom-masterclass",
  "contact",
  "store",
  "courses",
  "resources",
  "blog",
  "business-essentials",
  "practice-reset-planner",
  "site-chrome",
  "privacy-policy",
  "disclaimer",
  "financial-disclaimer",
  "cookie-policy",
  "accessibility",
  "terms",
]);

export function isSiteTextPage(page: string): boolean {
  return SITE_TEXT_PAGES.has(page) || /^custom:[a-z0-9][a-z0-9-]{0,60}$/.test(page);
}

export const MAX_TEXT_LENGTH = 6000;
export const MAX_FIELDS_PER_PAGE = 3000;
const KEY_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,140}::[A-Za-z0-9_.:-]{1,200}$/;
const UNSAFE_SEGMENT = /(^|[.:])(__proto__|prototype|constructor)([.:]|$)/;

/** Control characters out (line breaks and tabs stay), length capped. */
export function cleanText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\u2028\u2029\uFEFF]/g, "")
    .slice(0, MAX_TEXT_LENGTH);
}

/** Same rule as the browser: a site path, #anchor, https, mailto or tel. */
export function isSafeLink(value: string): boolean {
  const href = value.trim();
  if (!href || href.length > 2000 || /\s/.test(href)) return false;
  if (href.startsWith("#")) return true;
  if (href.startsWith("/")) return !href.startsWith("//") && !href.includes("\\");
  return /^(https:\/\/[^/\\]+|mailto:[^\s]+@[^\s]+|tel:\+?[0-9().\- ]+)/i.test(href);
}

export function isLinkKey(key: string): boolean {
  const locator = key.slice(key.indexOf("::") + 2);
  return /(^|[.:-])(href|url|link|to|destination)$/i.test(locator) || /(Href|Url|Link)$/.test(locator)
    || /^href[0-9a-f]{8}-\d+$/.test(locator);
}

/** An original value that is an address rather than words. */
export function looksLikeLink(value: string): boolean {
  return /^(\/|#|https?:\/\/|mailto:|tel:)\S*$/i.test(value.trim());
}

/**
 * The dollar amounts in a piece of text, sorted. Prices shown on the site must
 * match what checkout charges, so Website text may reword around a price but
 * never change one: that stays with the offer and the page builder, which
 * check it against checkout.
 */
export function dollarAmounts(text: string): string[] {
  return [...text.matchAll(/\$\s*(\d[\d,]*(?:\.\d{1,2})?)/g)]
    .map((match) => String(Number(match[1].replace(/,/g, ""))))
    .sort();
}

export type ValidationResult =
  | { ok: true; overrides: SiteTextOverrides }
  | { ok: false; error: string };

/**
 * A draft as the editor sends it, cleaned, or the plain-English reason it was
 * refused. An edit whose value equals its original is dropped: it is not a
 * change, and keeping it would pin the page to wording a later code update may
 * want to improve.
 */
export function validateOverrides(input: unknown): ValidationResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "The changes could not be read. Reload the page and try again." };
  }
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > MAX_FIELDS_PER_PAGE) {
    return { ok: false, error: "That is more changes than one page can hold." };
  }
  const overrides: SiteTextOverrides = {};
  for (const [key, raw] of entries) {
    if (!KEY_PATTERN.test(key) || UNSAFE_SEGMENT.test(key)) {
      return { ok: false, error: "One of the changes points at a part of the page that does not exist." };
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, error: "One of the changes could not be read." };
    }
    const { value, base } = raw as { value?: unknown; base?: unknown };
    if (typeof value !== "string" || typeof base !== "string") {
      return { ok: false, error: "One of the changes could not be read." };
    }
    if (value.length > MAX_TEXT_LENGTH || base.length > MAX_TEXT_LENGTH) {
      return { ok: false, error: `Each piece of text can be at most ${MAX_TEXT_LENGTH} characters.` };
    }
    const cleaned = cleanText(value);
    const link = isLinkKey(key) || looksLikeLink(base);
    if (link && !isSafeLink(cleaned)) {
      return {
        ok: false,
        error: "A button link must be a page on your site (like /apply), a full https:// address, an email (mailto:) or a phone number (tel:).",
      };
    }
    if (!cleaned.trim() && !link) {
      return { ok: false, error: "A piece of text can't be left empty. Use “Put back the original” instead." };
    }
    if (dollarAmounts(cleaned).join("|") !== dollarAmounts(base).join("|")) {
      return {
        ok: false,
        error: "Prices can't be changed here, because they must match what checkout charges. Keep the same $ amounts, or change the price on the offer.",
      };
    }
    if (cleaned === base) continue;
    overrides[key] = { value: cleaned, base: cleanText(base) };
  }
  return { ok: true, overrides };
}

export function countChanges(overrides: unknown): number {
  return overrides && typeof overrides === "object" ? Object.keys(overrides).length : 0;
}

/* ------------------------------------------------------- Published read */

let cache: { value: SiteTextOverrides; at: number } | null = null;
const CACHE_MS = 10_000;

/** Called after a publish so this process serves the new words at once. */
export function invalidateSiteTextCache(): void {
  cache = null;
}

/**
 * Every page's live edits, merged. The newest version of each page wins, and
 * pages are merged oldest-published first, so where two pages ever carry the
 * same key the most recent publish is the one the site shows.
 */
export async function loadPublishedSiteText(): Promise<SiteTextOverrides> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const result = await pool.query<{ overrides: SiteTextOverrides }>(
    `SELECT overrides FROM (
       SELECT DISTINCT ON (page_key) page_key, overrides, id
         FROM site_text_versions ORDER BY page_key, id DESC
     ) latest ORDER BY id`,
  );
  const merged: SiteTextOverrides = {};
  for (const row of result.rows) {
    const checked = validateOverrides(row.overrides);
    if (checked.ok) Object.assign(merged, checked.overrides);
  }
  cache = { value: merged, at: Date.now() };
  return merged;
}

/** For the SSR loader: a missing table or a database hiccup means "no edits". */
export async function loadPublishedSiteTextSafe(): Promise<SiteTextOverrides> {
  try {
    return await loadPublishedSiteText();
  } catch (err) {
    console.error("[site-text] published edits unavailable:", (err as Error).message);
    return {};
  }
}
