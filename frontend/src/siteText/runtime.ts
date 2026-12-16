import {
  applyHtmlOverrides,
  cleanText,
  isSafeLink,
  looksLikeLink,
  applyObjectOverrides,
  overridesFor,
  snapshotStrings,
  type SiteTextOverrides,
} from "./core";
import { OBJECT_SOURCES } from "./sources";

/**
 * The published edits the current render is using.
 *
 * Set once before the first render — on the server before `renderToString`
 * (which is synchronous, so a render can never see another request's set), in
 * the browser before hydration — and again by the admin preview as she types.
 */
let current: SiteTextOverrides = {};
const pristine = new Map<string, Map<string, string>>();
const touched = new Set<string>();

/** The key the SSR payload carries the published edits under. */
export const SITE_TEXT_SSR_KEY = "site-text";

export function siteTextOverrides(): SiteTextOverrides {
  return current;
}

/** Only well-formed entries survive: anything else in the payload is ignored. */
export function normalizeOverrides(input: unknown): SiteTextOverrides {
  const result: SiteTextOverrides = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return result;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const { value: text, base } = value as { value?: unknown; base?: unknown };
    if (typeof text === "string" && typeof base === "string") result[key] = { value: text, base };
  }
  return result;
}

/**
 * Lays `overrides` over every content object they touch, and puts back the
 * original wording on any object an earlier set had changed.
 *
 * Never throws: a content module that fails to load leaves that page with its
 * shipped wording, which is exactly what it showed before this feature.
 */
export async function applySiteText(input: unknown): Promise<void> {
  const overrides = normalizeOverrides(input);
  current = overrides;
  await Promise.all(Object.values(OBJECT_SOURCES).map(async (source) => {
    const mine = overridesFor(source.id, overrides);
    if (mine.size === 0 && !touched.has(source.id)) return;
    try {
      const root = await source.load();
      if (!pristine.has(source.id)) pristine.set(source.id, snapshotStrings(root));
      const allowed: SiteTextOverrides = {};
      for (const [locator, override] of mine) {
        if (source.skip?.includes(locator.split(".")[0])) continue;
        allowed[`${source.id}::${locator}`] = override;
      }
      applyObjectOverrides(source.id, root, pristine.get(source.id)!, allowed);
      if (mine.size) touched.add(source.id);
      else touched.delete(source.id);
    } catch {
      /* the page keeps its shipped wording */
    }
  }));
}

/** An HTML block with the current edits for `source` spliced in. */
export function siteHtml(source: string, html: string): string {
  return applyHtmlOverrides(source, html, current);
}

/**
 * The original wording of a content object, as shipped — what the editor
 * lists as each field's default even while a preview has overrides applied.
 */
export async function originalObject(sourceId: string): Promise<Map<string, string> | null> {
  const source = OBJECT_SOURCES[sourceId];
  if (!source) return null;
  const root = await source.load();
  if (!pristine.has(sourceId)) pristine.set(sourceId, snapshotStrings(root));
  return pristine.get(sourceId)!;
}

/* ------------------------------------------------ Page-builder publications */

interface BuilderSection {
  id: string;
  kind: string;
  heading: string;
  body: string;
  label: string;
  destination: string;
}

/** The source ids a page-builder section's words are filed under. */
export function builderSourceIds(page: string, sectionId: string): { html: string; text: string } {
  const safe = (value: string) => value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
  return { html: `webhtml:${safe(page)}:${safe(sectionId)}`, text: `webtext:${safe(page)}:${safe(sectionId)}` };
}

const BUILDER_TEXT_FIELDS = ["heading", "body", "label", "destination"] as const;

/**
 * A page-builder publication with the owner's word edits laid over it. The
 * same document object comes back when nothing applies, so a page without
 * edits renders exactly as before.
 */
export function siteTextDocument<T extends { sections: BuilderSection[] }>(
  page: string,
  document: T,
  overrides: SiteTextOverrides = current,
): T {
  if (Object.keys(overrides).length === 0) return document;
  let changed = false;
  const sections = document.sections.map((section) => {
    const ids = builderSourceIds(page, section.id);
    let next = section;
    if (section.kind === "html") {
      const body = applyHtmlOverrides(ids.html, section.body, overrides);
      if (body !== section.body) next = { ...next, body };
    }
    const mine = overridesFor(ids.text, overrides);
    for (const field of BUILDER_TEXT_FIELDS) {
      if (field === "body" && section.kind === "html") continue;
      const override = mine.get(field);
      if (!override || override.base !== section[field]) continue;
      const value = cleanText(override.value);
      if ((field === "destination" || looksLikeLink(section[field])) && !isSafeLink(value)) continue;
      next = { ...next, [field]: value };
    }
    if (next !== section) changed = true;
    return next;
  });
  return changed ? { ...document, sections } : document;
}
