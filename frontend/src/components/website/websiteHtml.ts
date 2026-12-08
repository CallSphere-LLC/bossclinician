import sanitizeHtml from "sanitize-html";

export function sanitizeWebsiteHtml(html: string, preview: boolean): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "article", "section", "header", "footer", "div", "span", "p", "br", "hr",
      "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "b", "i", "u", "s",
      "ul", "ol", "li", "blockquote", "pre", "code", "a", "img", "figure",
      "figcaption", "details", "summary", "table", "caption", "thead", "tbody",
      "tfoot", "tr", "th", "td",
    ],
    allowedAttributes: {
      "*": ["lang", "dir", "style"],
      a: preview ? ["title"] : ["href", "title"],
      img: ["src", "alt", "title", "width", "height", "loading"],
      ol: ["start"],
      th: ["scope", "rowspan", "colspan"],
      td: ["rowspan", "colspan"],
    },
    allowedSchemes: ["https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https"] },
    allowProtocolRelative: false,
    allowedStyles: {
      "*": {
        color: [/^#[0-9a-f]{3,8}$/i, /^[a-z]+$/i],
        "background-color": [/^#[0-9a-f]{3,8}$/i, /^[a-z]+$/i],
        "text-align": [/^(left|right|center|justify|start|end)$/],
        "font-weight": [/^(normal|bold|[1-9]00)$/],
        "font-size": [/^\d+(?:\.\d+)?(?:px|rem|em|%)$/],
        "text-decoration": [/^(none|underline|line-through)$/],
      },
    },
  });
}
