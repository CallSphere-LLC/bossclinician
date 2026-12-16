import { parseDocument } from "htmlparser2";

/** The slice of htmlparser2's node shape this module reads. */
interface DomNode {
  type: string;
  startIndex: number | null;
  endIndex: number | null;
}
interface Text extends DomNode { data: string }
interface Element extends DomNode { name: string; attribs: Record<string, string>; children: ChildNode[] }
type ChildNode = DomNode;

/**
 * Website text: the owner's word-level edits laid over the copy the site ships
 * with.
 *
 * Nothing in here knows about React, the network or the database. A page's
 * copy lives in one of two shapes — a plain object in `content/*.ts`, or a
 * block of HTML (a code-bundled section or a page-builder publication) — and
 * each shape has a pair of functions: one lists the words someone can change,
 * the other lays the saved changes back over the original.
 *
 * Every saved change carries the wording it replaced (`base`). A change is only
 * applied while the original still says exactly that, so a later code update to
 * the same sentence, or a list that gained an item above it, can never pour her
 * edit into a different sentence. Those edits show up in the editor as "this
 * wording changed on the site" instead.
 */

export interface SiteTextOverride {
  /** What the visitor should read. */
  value: string;
  /** The original wording this edit was made against. */
  base: string;
}

/** Keyed `source::locator`, e.g. `lounge::hero.title` or `html:boardroom-hero::a1b2c3d4-0`. */
export type SiteTextOverrides = Record<string, SiteTextOverride>;

export type FieldKind = "line" | "paragraph" | "link";

export interface SiteTextField {
  key: string;
  source: string;
  /** The heading this field is grouped under in the editor. */
  section: string;
  label: string;
  kind: FieldKind;
  /** The wording the site ships with. */
  original: string;
}

export const MAX_TEXT_LENGTH = 6000;
export const KEY_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,140}::[A-Za-z0-9_.:-]{1,200}$/;

/* ------------------------------------------------------------- Plain text */

/** Strips control characters (keeps line breaks and tabs) and caps the length. */
export function cleanText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\u2028\u2029\uFEFF]/g, "")
    .slice(0, MAX_TEXT_LENGTH);
}

/**
 * A link a button may point at: a page on this site, a section of the page,
 * a secure web address, an email or a phone number. Anything else
 * (`javascript:`, `data:`, protocol-relative `//`) is refused.
 */
export function isSafeLink(value: string): boolean {
  const href = value.trim();
  if (!href || href.length > 2000 || /\s/.test(href)) return false;
  if (href.startsWith("#")) return true;
  if (href.startsWith("/")) return !href.startsWith("//") && !href.includes("\\");
  return /^(https:\/\/[^/\\]+|mailto:[^\s]+@[^\s]+|tel:\+?[0-9().\- ]+)/i.test(href);
}

/** An original value that is an address rather than words, whatever its key. */
export function looksLikeLink(value: string): boolean {
  return /^(\/|#|https?:\/\/|mailto:|tel:)\S*$/i.test(value.trim());
}

export function isLinkLocator(locator: string): boolean {
  return /(^|[.:-])(href|url|link|to|destination)$/i.test(locator) || /(Href|Url|Link)$/.test(locator);
}

/** FNV-1a, 32 bit, hex. Small and stable on server and browser alike. */
export function textHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function splitKey(key: string): { source: string; locator: string } {
  const at = key.indexOf("::");
  return at < 0 ? { source: "", locator: key } : { source: key.slice(0, at), locator: key.slice(at + 2) };
}

/** Only the overrides that belong to one source, keyed by locator. */
export function overridesFor(source: string, overrides: SiteTextOverrides): Map<string, SiteTextOverride> {
  const prefix = source + "::";
  const found = new Map<string, SiteTextOverride>();
  for (const [key, override] of Object.entries(overrides)) {
    if (key.startsWith(prefix)) found.set(key.slice(prefix.length), override);
  }
  return found;
}

/* -------------------------------------------------------- Object sources */

/** Keys whose strings are wiring, not words: asset paths, ids, colours, form slugs. */
const SKIP_KEYS = new Set([
  "id", "key", "slug", "tone", "src", "image", "img", "imageSrc", "photo", "poster", "video", "videoSrc",
  "icon", "type", "kind", "variant", "className", "class", "color", "colour", "accent", "route", "path",
  "form", "formSlug", "offerSlug", "anchor", "width", "height", "aspect", "ratio", "sizes", "srcSet",
  "srcset", "mime", "embed", "embedUrl", "vimeo", "youtube", "wistia", "posterSrc", "thumbnail", "avatar",
  "logo", "slot", "testId", "hash", "position", "objectPosition", "align", "layout",
]);
/** Key endings that name a setting the code switches on, not words. */
const SKIP_KEY_PATTERN = /(accent|tone|surface|theme|variant|appearance|placement|release|status|mode|style|layout|kind|type|id|slug|key|route|path|src|icon|color|colour)$/i;
const UNSAFE_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);
const PARAGRAPH_HINT = /(body|description|paragraph|paragraphs|lede|intro|outro|text|copy|quote|answer|summary|detail|details|note|closing|story|bio|banner|subtitle|sub)$/i;

function looksLikeAsset(value: string): boolean {
  return /^\/(images|uploads|videos|assets|fonts)\//.test(value) || /\.(webp|png|jpe?g|gif|svg|mp4|webm|pdf|m3u8)(\?|$)/i.test(value);
}

function hasWords(value: string): boolean {
  return /\p{L}/u.test(value);
}

/** "titleAccent" → "Title accent", "lede.1" → "Lede 2". */
export function humanizeLocator(locator: string): string {
  const parts = locator.split(".");
  const words = parts.map((part) => {
    if (/^\d+$/.test(part)) return "#" + (Number(part) + 1);
    return part
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .toLowerCase();
  });
  const text = words.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Plain-English names for the keys the content files use most. */
const FRIENDLY: Record<string, string> = {
  title: "Heading",
  heading: "Heading",
  titleAccent: "Heading (second line)",
  headline: "Heading",
  eyebrow: "Small line above the heading",
  kicker: "Small line above the heading",
  subtitle: "Subheading",
  lede: "Intro paragraph",
  intro: "Intro paragraph",
  body: "Paragraph",
  paragraphs: "Paragraph",
  paragraph: "Paragraph",
  description: "Description",
  cta: "Button text",
  ctaLabel: "Button text",
  label: "Label",
  buttonLabel: "Button text",
  href: "Button links to",
  ctaHref: "Button links to",
  url: "Links to",
  quote: "Quote",
  name: "Name",
  question: "Question",
  q: "Question",
  answer: "Answer",
  a: "Answer",
  closing: "Closing line",
  banner: "Banner line",
  note: "Note",
};

function fieldLabel(path: (string | number)[]): string {
  const last = path[path.length - 1];
  const parent = path[path.length - 2];
  if (typeof last === "number") {
    const base = typeof parent === "string" ? FRIENDLY[parent] ?? humanizeLocator(parent) : "Item";
    return `${base} ${last + 1}`;
  }
  const friendly = FRIENDLY[last];
  const name = friendly ?? humanizeLocator(last);
  // Inside a list of cards ("faqs.2.question") say which card it is.
  const indices = path.filter((part): part is number => typeof part === "number");
  return indices.length && friendly ? `${name} (item ${indices.map((i) => i + 1).join(".")})` : name;
}

/**
 * Every changeable string in a content object, in reading order.
 *
 * `prefix` limits the walk to part of a larger object; sections are the
 * object's top-level keys (or the prefix's), which is how the content files are
 * already organised: `hero`, `taught`, `faq`…
 */
export function listObjectFields(
  source: string,
  root: unknown,
  sectionName: (top: string) => string = humanizeLocator,
): SiteTextField[] {
  const fields: SiteTextField[] = [];
  const walk = (node: unknown, path: (string | number)[], depth: number) => {
    if (depth > 8) return;
    if (typeof node === "string") {
      const last = path[path.length - 1];
      const locator = path.join(".");
      const link = (typeof last === "string" && isLinkLocator(last)) || looksLikeLink(node);
      if (link ? !isSafeLink(node) : !hasWords(node) || looksLikeAsset(node)) return;
      const top = path.length > 1 || Array.isArray(root) ? String(path[0]) : "general";
      const paragraph = node.length > 90 || (typeof last === "string" && PARAGRAPH_HINT.test(last))
        || (typeof last === "number" && typeof path[path.length - 2] === "string"
          && PARAGRAPH_HINT.test(String(path[path.length - 2])));
      fields.push({
        key: `${source}::${locator}`,
        source,
        section: Array.isArray(root) ? sectionName(top) : top === "general" ? "General" : sectionName(top),
        label: fieldLabel(path),
        kind: link ? "link" : paragraph ? "paragraph" : "line",
        original: node,
      });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, [...path, index], depth + 1));
      return;
    }
    if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        if (SKIP_KEYS.has(key) || UNSAFE_SEGMENTS.has(key) || SKIP_KEY_PATTERN.test(key)) continue;
        walk(value, [...path, key], depth + 1);
      }
    }
  };
  walk(root, [], 0);
  return fields;
}

function parsePath(locator: string): (string | number)[] | null {
  const parts = locator.split(".");
  if (parts.some((part) => !part || UNSAFE_SEGMENTS.has(part))) return null;
  return parts.map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

function readPath(root: unknown, path: (string | number)[]): unknown {
  let node = root;
  for (const part of path) {
    if (node === null || typeof node !== "object") return undefined;
    if (!Object.prototype.hasOwnProperty.call(node, part)) return undefined;
    node = (node as Record<string | number, unknown>)[part];
  }
  return node;
}

function writePath(root: unknown, path: (string | number)[], value: string): boolean {
  const parent = readPath(root, path.slice(0, -1));
  const last = path[path.length - 1];
  if (parent === null || typeof parent !== "object" || Object.isFrozen(parent)) return false;
  if (typeof (parent as Record<string | number, unknown>)[last] !== "string") return false;
  (parent as Record<string | number, unknown>)[last] = value;
  return true;
}

/** The original strings of an object, by locator, captured before any edit. */
export function snapshotStrings(root: unknown): Map<string, string> {
  const strings = new Map<string, string>();
  const walk = (node: unknown, path: (string | number)[], depth: number) => {
    if (depth > 10) return;
    if (typeof node === "string") strings.set(path.join("."), node);
    else if (Array.isArray(node)) node.forEach((item, i) => walk(item, [...path, i], depth + 1));
    else if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) walk(value, [...path, key], depth + 1);
    }
  };
  walk(root, [], 0);
  return strings;
}

/**
 * Puts a content object back to its original wording, then lays the
 * overrides over it. Mutates `root` in place — the content objects are module
 * singletons that dozens of components read directly — and only ever writes a
 * string over a string that is already there, so the shape never changes.
 *
 * Returns the keys that were skipped because the original changed.
 */
export function applyObjectOverrides(
  source: string,
  root: unknown,
  pristine: Map<string, string>,
  overrides: SiteTextOverrides,
): string[] {
  for (const [locator, original] of pristine) {
    const path = parsePath(locator);
    if (path && readPath(root, path) !== original) writePath(root, path, original);
  }
  const stale: string[] = [];
  for (const [locator, override] of overridesFor(source, overrides)) {
    const original = pristine.get(locator);
    const path = parsePath(locator);
    if (original === undefined || !path) continue;
    if (original !== override.base) {
      stale.push(`${source}::${locator}`);
      continue;
    }
    const link = isLinkLocator(String(path[path.length - 1])) || looksLikeLink(original);
    const value = cleanText(override.value);
    if (link && !isSafeLink(value)) continue;
    writePath(root, path, value);
  }
  return stale;
}

/* ---------------------------------------------------------- HTML sources */

const SKIP_TAGS = new Set(["script", "style", "noscript", "template", "svg", "code", "pre", "textarea", "select", "option"]);
const BLOCK_LABELS: Record<string, string> = {
  h1: "Heading", h2: "Heading", h3: "Heading", h4: "Small heading", h5: "Small heading", h6: "Small heading",
  p: "Paragraph", li: "List item", a: "Button or link text", button: "Button text", blockquote: "Quote",
  figcaption: "Caption", summary: "Question", dt: "Term", dd: "Description", th: "Table heading", td: "Table cell",
  label: "Label", small: "Small print", strong: "Bold text", em: "Emphasis", span: "Text", div: "Text",
};

interface HtmlTextNode {
  locator: string;
  text: string;
  start: number;
  end: number;
  kind: "text" | "href";
  label: string;
  section: string;
}

function decodeEntities(raw: string): string {
  return (parseDocument(`<p>${raw}</p>`, { decodeEntities: true }).children as unknown as ChildNode[])
    .flatMap((node) => ("children" in node ? (node as Element).children : []))
    .map((node) => (node.type === "text" ? (node as Text).data : ""))
    .join("");
}

export function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(text: string): string {
  return escapeHtmlText(text).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function sectionTitle(element: Element): string {
  const clip = (text: string) => (text.length > 60 ? text.slice(0, 57) + "…" : text);
  const label = element.attribs?.["aria-label"] || element.attribs?.["data-section"] || "";
  if (label) return clip(decodeEntities(label));
  // Her headings name a section better than a developer's id ("s3") does.
  const heading = findFirst(element, (node) => /^h[1-6]$/.test(node.name));
  const text = heading ? decodeEntities(textOf(heading)).replace(/\s+/g, " ").trim() : "";
  if (text) return clip(text);
  const id = element.attribs?.id ?? "";
  return id.length > 3 ? humanizeLocator(id.replace(/[-_]+/g, " ")) : "";
}

function findFirst(element: Element, test: (node: Element) => boolean): Element | null {
  for (const child of element.children) {
    if (child.type !== "tag") continue;
    const tag = child as Element;
    if (test(tag)) return tag;
    const found = findFirst(tag, test);
    if (found) return found;
  }
  return null;
}

function textOf(node: ChildNode): string {
  if (node.type === "text") return (node as Text).data;
  if ("children" in node) return (node as Element).children.map(textOf).join("");
  return "";
}

/**
 * Every visible run of words in an HTML block, plus every link address, with
 * the exact character range it occupies in the source string.
 *
 * Locators are `<hash of the words>-<how many times those words came earlier>`,
 * so an edit sticks to its sentence when the block above it grows, and simply
 * stops matching (rather than landing somewhere else) when the sentence is
 * rewritten in code.
 */
function scanHtml(html: string, defaultSection: string): HtmlTextNode[] {
  const document = parseDocument(html, { withStartIndices: true, withEndIndices: true, decodeEntities: false }) as unknown as { children: ChildNode[] };
  const nodes: HtmlTextNode[] = [];
  const seen = new Map<string, number>();
  const occurrence = (id: string) => {
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    return count;
  };

  const walk = (children: ChildNode[], block: string, section: string) => {
    for (const node of children) {
      if (node.type === "text") {
        const raw = (node as Text).data;
        const text = decodeEntities(raw).replace(/\s+/g, " ").trim();
        if (!text || !hasWords(text) || node.startIndex == null || node.endIndex == null) continue;
        const hash = textHash(text);
        nodes.push({
          locator: `${hash}-${occurrence(hash)}`,
          text,
          start: node.startIndex,
          end: node.endIndex + 1,
          kind: "text",
          label: block,
          section,
        });
        continue;
      }
      if (node.type !== "tag" && node.type !== "script" && node.type !== "style") continue;
      const element = node as Element;
      const name = element.name.toLowerCase();
      if (SKIP_TAGS.has(name) || element.attribs?.["aria-hidden"] === "true") continue;
      const nextSection = name === "section" || name === "article" || name === "header" || name === "footer"
        ? sectionTitle(element) || section
        : section;
      const nextBlock = BLOCK_LABELS[name] && !(name in { span: 1, div: 1, strong: 1, em: 1, small: 1 } && block !== "Text")
        ? BLOCK_LABELS[name]
        : block;
      if (name === "a" && typeof element.attribs?.href === "string" && element.startIndex != null) {
        const href = element.attribs.href;
        const open = html.slice(element.startIndex, html.indexOf(">", element.startIndex) + 1);
        const match = /\shref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(open);
        if (match && isSafeLink(decodeEntities(href))) {
          const valueStart = element.startIndex + match.index + match[0].indexOf(match[1]);
          const quoted = match[1].startsWith('"') || match[1].startsWith("'");
          const id = "href" + textHash(textOf(element).replace(/\s+/g, " ").trim() + "|" + href);
          nodes.push({
            locator: `${id}-${occurrence(id)}`,
            text: decodeEntities(href),
            start: valueStart + (quoted ? 1 : 0),
            end: valueStart + match[1].length - (quoted ? 1 : 0),
            kind: "href",
            label: "Button links to",
            section: nextSection,
          });
        }
      }
      walk(element.children, name === "a" ? "Button or link text" : nextBlock, nextSection);
    }
  };
  walk(document.children, "Text", defaultSection);
  return nodes;
}

export function listHtmlFields(source: string, html: string, defaultSection: string): SiteTextField[] {
  return scanHtml(html, defaultSection).map((node) => ({
    key: `${source}::${node.locator}`,
    source,
    section: node.section || defaultSection,
    label: node.label,
    kind: node.kind === "href" ? "link" : node.text.length > 90 ? "paragraph" : "line",
    original: node.text,
  }));
}

/**
 * The HTML with the saved edits spliced into exactly the character ranges
 * they came from. Everything else — markup, attributes, whitespace — is the
 * original string byte for byte, and with no edits for this source the very
 * same string comes back.
 */
export function applyHtmlOverrides(source: string, html: string, overrides: SiteTextOverrides): string {
  const mine = overridesFor(source, overrides);
  if (mine.size === 0) return html;
  const edits = scanHtml(html, "")
    .filter((node) => {
      const override = mine.get(node.locator);
      return override !== undefined && override.base === node.text;
    })
    .sort((a, b) => b.start - a.start);
  let result = html;
  for (const node of edits) {
    const override = mine.get(node.locator)!;
    const value = cleanText(override.value);
    if (node.kind === "href") {
      if (!isSafeLink(value)) continue;
      result = result.slice(0, node.start) + escapeAttribute(value.trim()) + result.slice(node.end);
      continue;
    }
    const raw = result.slice(node.start, node.end);
    const lead = /^\s*/.exec(raw)?.[0] ?? "";
    const trail = /\s*$/.exec(raw)?.[0] ?? "";
    const body = escapeHtmlText(value.trim()).replace(/\n/g, "<br>");
    result = result.slice(0, node.start) + lead + body + trail + result.slice(node.end);
  }
  return result;
}
