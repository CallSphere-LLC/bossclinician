import { Parser } from "htmlparser2";
import postcss, { type Container } from "postcss";
import sanitizeHtml from "sanitize-html";

const properties = (
  "color background background-color background-image font font-family font-weight font-size font-style " +
  "line-height letter-spacing text-align text-decoration text-transform white-space overflow-wrap " +
  "display flex flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self align-content " +
  "justify-items justify-content justify-self place-items gap row-gap column-gap grid-template-columns " +
  "grid-template-rows grid-column grid-row grid-auto-flow grid-auto-columns grid-auto-rows " +
  "width min-width max-width height min-height max-height aspect-ratio box-sizing object-fit object-position " +
  "margin margin-top margin-bottom margin-left margin-right margin-inline margin-block margin-inline-start " +
  "margin-inline-end margin-block-start margin-block-end padding padding-top padding-bottom padding-left " +
  "padding-right padding-block padding-inline padding-block-start padding-block-end padding-inline-start " +
  "padding-inline-end border border-top border-bottom border-left border-right border-width border-style " +
  "border-color border-radius box-shadow text-shadow overflow overflow-x overflow-y opacity list-style-type position inset top right bottom left z-index background-size background-position background-repeat"
).split(" ");
const allowedProperties = new Set(properties);
// Only known formatting functions may appear in ordinary values.
function allowedValue(value: string) {
  if (!/^[a-z0-9#.,%+*/() '"_-]+$/i.test(value) || value.includes("/*")) return false;
  const functions = value.match(/[a-z][a-z0-9-]*\s*\(/gi) || [];
  return functions.every((fn) => /^(var|rgb|rgba|hsl|hsla|calc|min|max|clamp|repeat|minmax|fit-content|linear-gradient|radial-gradient)\($/i.test(fn));
}

// Allow background photos from the public website's image and upload directories.
function backgroundValue(value: string, publicOrigin: string) {
  const urlFunction = /url\(\s*(["']?)([^()"'\s]+)\1\s*\)/gi;
  const images: string[] = [];
  const remaining = value.replace(urlFunction, (_, _quote, path: string) => {
    const relative = path.replace(/^https:\/\/(?:www\.)?bossclinician\.com(?=\/)/i, "");
    if (!/^\/(?:images|uploads)\/[a-z0-9_./-]+\.(?:jpe?g|webp|png|gif|avif)$/i.test(relative) ||
        relative.split("/").some(part => part === ".." || part === ".")) return "!";
    images.push('url("' + publicOrigin + relative + '")');
    return " ";
  });
  if (!images.length || !allowedValue(remaining || " ")) return undefined;
  let index = 0;
  return value.replace(urlFunction, () => images[index++]);
}

function declarations(container: Container, scope = "content", publicOrigin = "") {
  return (container.nodes ?? []).flatMap((node) => {
    if (node.type !== "decl") return [];
    if (node.prop === "position" && !/^(?:relative|absolute|static)$/.test(node.value)) return [];
    const safeValue = allowedValue(node.value) ? node.value :
      /^(?:background|background-image)$/.test(node.prop) ? backgroundValue(node.value, publicOrigin) : undefined;
    if (!safeValue) return [];
    const variable = /^--[a-z][a-z0-9-]*$/i.test(node.prop);
    if (!variable && !allowedProperties.has(node.prop)) return [];
    const property = variable ? "--" + scope + node.prop : node.prop;
    const value = safeValue.replace(/var\(\s*(--[a-z][a-z0-9-]*)/gi, "var(--" + scope + "$1");
    return [property + ":" + value];
  }).join(";");
}

function scopedCss(container: Container, scope: string, mediaAllowed: boolean, publicOrigin: string): string {
  return (container.nodes ?? []).map((node) => {
    if (node.type === "atrule" && mediaAllowed && node.name === "media" &&
        /^(?:screen\s+and\s+)?\(\s*(?:min|max)-width\s*:\s*\d+(?:\.\d+)?(?:px|em|rem)\s*\)$/i.test(node.params)) {
      return "@container " + node.params.replace(/^screen\s+and\s+/i, "") + "{" + scopedCss(node, scope, false, publicOrigin) + "}";
    }
    if (node.type !== "rule") return "";
    // Each selector starts inside the wrapper. Sibling combinators and pseudo-elements are excluded.
    const selectors = node.selectors.filter((s) => /^(?:[a-zA-Z.*#][\w.*#-]*(?::(?:hover|focus|focus-visible|active|first-child|last-child))?)(?:(?:\s*>\s*|\s+)[a-zA-Z.*#][\w.*#-]*(?::(?:hover|focus|focus-visible|active|first-child|last-child))?)*$/.test(s) || s === ":root")
      .map((s) => s.replace(/^(?:(?:html\s+)?body|html|:root)(?=$|\s|>)/i, "").trim())
      .map((s) => "#" + scope + (s ? " " + s.replace(/([.#])([\w-]+)/g, "$1" + scope + "-$2") : ""));
    const body = declarations(node, scope, publicOrigin);
    return body && selectors.length ? selectors.join(",") + "{" + body + "}" : "";
  }).join("");
}

export function websiteHtmlStyles(html: string, scope: string, publicOrigin = ""): string {
  if (!/^[a-z][\w-]*$/i.test(scope)) return "";
  let collected = "";
  let block = "";
  let inStyle = false;
  const parser = new Parser({
    onopentag(name) { if (name === "style") { inStyle = true; block = ""; } },
    ontext(value) { if (inStyle) block += value; },
    onclosetag(name) {
      if (name !== "style" || !inStyle) return;
      inStyle = false;
      try { collected += scopedCss(postcss.parse(block), scope, true, publicOrigin); } catch { /* Ignore malformed style blocks. */ }
    },
  });
  parser.end(html);
  return collected;
}

export function sanitizeWebsiteHtml(html: string, preview: boolean, scope?: string, publicOrigin?: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "main", "article", "section", "header", "footer", "aside", "div", "span", "p", "br", "hr",
      "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "b", "i", "u", "s",
      "ul", "ol", "li", "blockquote", "pre", "code", "a", "img", "figure", "video", "source", "track",
      "time", "figcaption", "details", "summary", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
    ],
    nonTextTags: ["script", "style", "textarea", "option", "title", "noscript", "iframe", "template"],
    allowedAttributes: {
      "*": ["lang", "dir", "style", "class", "id", "aria-label", "itemscope", "itemtype", "itemprop"],
      time: ["datetime"],
      div: [{ name: "data-boss-component", values: ["club-calculator"] }],
      a: preview ? ["title"] : ["href", "title"],
      img: ["src", "alt", "title", "width", "height", "loading"],
      video: ["src", "poster", "controls", "playsinline", "preload", "autoplay", "muted", "loop"],
      source: ["src", "type"],
      track: ["src", "kind", "srclang", "label", "default"],
      ol: ["start"],
      th: ["scope", "rowspan", "colspan"],
      td: ["rowspan", "colspan"],
    },
    allowedSchemes: ["https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https"], video: ["https"], source: ["https"], track: ["https"] },
    allowProtocolRelative: false,
    parseStyleAttributes: false,
    transformTags: {
      "*": (tagName, attrs) => {
        if (scope && attrs.id && /^[\w-]+$/.test(attrs.id)) attrs.id = scope + "-" + attrs.id;
        else delete attrs.id;
        if (attrs.class && scope) {
          attrs.class = attrs.class.split(/\s+/).filter((name) => /^[a-z_][\w-]*$/i.test(name))
            .map((name) => scope + "-" + name).join(" ");
          if (!attrs.class) delete attrs.class;
        } else delete attrs.class;
        if (scope && attrs.href?.startsWith("#")) attrs.href = "#" + scope + "-" + attrs.href.slice(1);
        if (attrs.style) {
          try {
            const rule = postcss.parse("a{" + attrs.style + "}").first;
            attrs.style = rule?.type === "rule" ? declarations(rule, scope, publicOrigin) : "";
          } catch { delete attrs.style; }
          if (!attrs.style) delete attrs.style;
        }
        for (const key of ["src", "poster"]) {
          if (publicOrigin && /^\/(?!\/)/.test(attrs[key] ?? "") && !attrs[key].includes("\\")) attrs[key] = publicOrigin + attrs[key];
        }
        if (tagName === "video") {
          const background = "autoplay" in attrs && "muted" in attrs && "loop" in attrs;
          if (!background) {
            delete attrs.autoplay;
            attrs.controls = "";
          }
          attrs.playsinline = "";
          attrs.preload = "metadata";
        }
        return { tagName: tagName === "body" ? "div" : tagName, attribs: attrs };
      },
    },
  });
}
