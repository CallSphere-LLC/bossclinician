/**
 * The one frame every Boss Clinician system email arrives in.
 *
 * Templates write plain paragraphs (a greeting, a few sentences, a link). This
 * puts that copy inside the brand: the logo on a cream ground, a white card with
 * a gold rule, a navy button where a paragraph is nothing but a link, the
 * standard signature (exactly once), and a quiet footer.
 *
 * Email rules, not web rules: tables for layout, inline styles for everything
 * that matters, web-safe font stacks, 600px. The <style> block only carries
 * what is safe to lose (narrow-screen padding).
 *
 * A message that is already a full document (`<html>`, `<body>` or the
 * `data-bc-shell` marker: composer marketing mail, the retreat/Club shell) is
 * returned untouched, so nothing is ever framed twice.
 */

export const BRAND = {
  navy: "#313D5A",
  plum: "#5C457D",
  gold: "#C9A84C",
  goldDeep: "#7A5A1E",
  cream: "#F7F2EB",
  ink: "#1E1828",
  body: "#3E3748",
  muted: "#6F6878",
  hairline: "#E8E0D4",
  card: "#FFFFFF",
} as const;

export const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const SERIF = "Georgia, 'Times New Roman', Times, serif";
export const BRAND_LOGO_URL = "https://www.bossclinician.com/images/boss-clinician-logo.png";
export const SIGNATURE_NAME = "Boss Clinician AI Assistant";
export const SIGNATURE_BEHALF = "Yvette Howard, LCSW";
/** The standard signature, as one line. Appears exactly once in every framed email. */
export const STANDARD_SIGNATURE = `${SIGNATURE_NAME}, on behalf of ${SIGNATURE_BEHALF}`;

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** True when the html is already a whole document and must not be framed again. */
export function isFullDocument(html: string): boolean {
  return /<html[\s>]|<body[\s>]|data-bc-shell/i.test(html);
}

/** Kept for callers that ask the old question; a table inside a fragment is content now. */
export function isAlreadyLaidOut(html: string): boolean {
  return isFullDocument(html);
}

function button(href: string, label: string): string {
  return (
    `<table role="presentation" data-bc-btn="1" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 26px;">` +
    `<tr><td align="center" bgcolor="${BRAND.navy}" style="border-radius:8px;background-color:${BRAND.navy};">` +
    `<a href="${href}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${SANS};font-size:15px;` +
    `font-weight:700;line-height:1.2;color:#FFFFFF;text-decoration:none;border-radius:8px;">${label}</a></td></tr></table>`
  );
}

/** A paragraph that holds one link and nothing else is the action of the email. */
export function promoteLoneLinks(html: string): string {
  return html.replace(
    /<p>\s*<a\s+href="([^"]+)"[^>]*>([^<]+)<\/a>\s*<\/p>/gi,
    (_m, href: string, label: string) => button(href, label),
  );
}

const SIGN_OFF = /(?:\s*<p[^>]*>\s*(?:—|&mdash;|--|&#8212;)\s*[^<]{1,60}<\/p>|\s*<p[^>]*>\s*(?:Boss Clinician AI Assistant)[^<]{0,80}<\/p>)\s*$/i;

/**
 * Removes a sign-off paragraph at the very end of the body ("— Yvette",
 * "— Boss Clinician", or an older copy of the AI Assistant line), because the
 * shell adds the standard signature itself. Only the trailing one is touched.
 */
export function stripTrailingSignOff(html: string): string {
  let out = html.trimEnd();
  for (let i = 0; i < 2 && SIGN_OFF.test(out); i += 1) out = out.replace(SIGN_OFF, "").trimEnd();
  return out;
}

/** Body paragraphs, headings, lists, links and data tables, styled inline. */
export function styleBody(html: string): string {
  const td = `font-family:${SANS};font-size:15px;line-height:1.5;color:${BRAND.body};border-bottom:1px solid ${BRAND.hairline};`;
  return html
    .replace(/<p>/gi, `<p style="margin:0 0 18px;font-family:${SANS};font-size:16px;line-height:1.65;color:${BRAND.body};">`)
    .replace(/<h([1-3])>/gi, (_m, n: string) =>
      `<h${n} style="margin:8px 0 14px;font-family:${SERIF};font-size:${n === "1" ? 26 : n === "2" ? 22 : 18}px;line-height:1.3;font-weight:700;color:${BRAND.navy};">`)
    .replace(/<a\s+href="([^"]+)"\s*>/gi, (_m, href: string) =>
      `<a href="${href}" style="color:${BRAND.plum};text-decoration:underline;">`)
    .replace(/<(ul|ol)>/gi, (_m, tag: string) =>
      `<${tag} style="margin:0 0 18px;padding-left:22px;font-family:${SANS};font-size:16px;line-height:1.65;color:${BRAND.body};">`)
    .replace(/<li>/gi, `<li style="margin:0 0 8px;">`)
    .replace(/<strong>/gi, `<strong style="color:${BRAND.ink};">`)
    .replace(/<hr[^>]*>/gi, `<hr style="border:0;margin:0;height:0;">`)
    // A data table (a receipt's lines) spans the card; its cells read in the
    // body font, and a right-aligned cell is a number: bold, tabular figures.
    .replace(/<table(?![^>]*(?:width=|data-bc-btn))([^>]*)>/gi, (_m, attrs: string) =>
      `<table width="100%" cellpadding="0" cellspacing="0" border="0"${attrs.replace(/style="[^"]*"/i, "")} style="width:100%;border-collapse:collapse;margin:6px 0 22px;">`)
    .replace(/<td style="([^"]*text-align:right[^"]*)">/gi, (_m, s: string) =>
      `<td align="right" style="${s.replace(/padding:[^;]+;?/i, "")};padding:10px 0;${td}font-weight:700;color:${BRAND.ink};font-variant-numeric:tabular-nums;white-space:nowrap;">`)
    .replace(/<td style="(?![^"]*text-align:right)([^"]*)">/gi, (_m, s: string) =>
      `<td style="${s.replace(/padding:[^;]+;?/i, "")};padding:10px 16px 10px 0;${td}">`);
}

/** The first real sentence of the copy, for the inbox preview line. */
export function preheaderFrom(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0 && !/^(hi|hello|dear)\b/i.test(part) && !/^https?:\/\//i.test(part));
  return (line ?? "").replace(/[*_#`]/g, "").slice(0, 140);
}

export interface BrandedEmailInput {
  /** The inbox preview line. */
  preheader?: string;
  /** The message body as an HTML fragment (paragraphs, lists, a data table). */
  bodyHtml: string;
  /** An explicit call to action, rendered as the button after the body. */
  cta?: { label: string; url: string };
  /** The document title; defaults to "Boss Clinician". */
  subject?: string;
  /** Falls back to the production origin. */
  siteUrl?: string;
  /** Where the reader can opt out, when there is one. */
  unsubscribeUrl?: string;
  /** Why the reader got this; defaults to the account line. */
  reason?: string;
}

/** Builds the branded document. A full document passed in is returned unchanged. */
export function brandedEmailHtml(input: BrandedEmailInput): string {
  if (isFullDocument(input.bodyHtml)) return input.bodyHtml;

  const site = (input.siteUrl || "https://www.bossclinician.com").replace(/\/+$/, "");
  const host = site.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  const body =
    styleBody(promoteLoneLinks(stripTrailingSignOff(input.bodyHtml))) +
    (input.cta ? button(escapeAttr(input.cta.url), escapeText(input.cta.label)) : "");
  const preheader = escapeText((input.preheader ?? "").replace(/\s+/g, " ").trim().slice(0, 200));
  const reason = escapeText(input.reason || "You are receiving this because of your account at");
  const unsubscribe = input.unsubscribeUrl
    ? ` &middot; <a href="${escapeAttr(input.unsubscribeUrl)}" style="color:${BRAND.muted};text-decoration:underline;">Unsubscribe</a>`
    : "";

  return `<!doctype html>
<html lang="en" data-bc-shell="1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeText(input.subject || "Boss Clinician")}</title>
<style>
  @media only screen and (max-width: 620px) {
    .bc-card { padding: 28px 22px 26px !important; }
    .bc-outer { padding: 20px 10px 28px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${BRAND.cream};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${preheader}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.cream}" style="background-color:${BRAND.cream};">
<tr><td align="center" class="bc-outer" style="padding:20px 16px 40px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td align="center" style="padding:0 0 14px;">
      <a href="${escapeAttr(site)}" target="_blank" style="text-decoration:none;">
        <img src="${BRAND_LOGO_URL}" width="168" alt="Boss Clinician" style="display:block;width:168px;max-width:60%;height:auto;border:0;font-family:${SERIF};font-size:24px;font-weight:700;color:${BRAND.navy};">
      </a>
    </td></tr>
    <tr><td bgcolor="${BRAND.card}" style="background-color:${BRAND.card};border:1px solid ${BRAND.hairline};border-top:4px solid ${BRAND.gold};border-radius:12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td class="bc-card" style="padding:38px 44px 34px;">
${body}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 0;">
            <tr><td style="padding:20px 0 0;border-top:1px solid ${BRAND.hairline};font-family:${SANS};font-size:14px;line-height:1.6;color:${BRAND.muted};">
              <span style="font-size:15px;font-weight:700;color:${BRAND.navy};">${SIGNATURE_NAME}</span><br>
              On behalf of ${SIGNATURE_BEHALF}<br>
              <a href="${escapeAttr(site)}" target="_blank" style="color:${BRAND.plum};text-decoration:none;font-weight:600;">${escapeText(host)}</a>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:24px 24px 0;font-family:${SANS};font-size:12px;line-height:1.7;color:${BRAND.muted};">
      ${reason} <a href="${escapeAttr(site)}" style="color:${BRAND.muted};text-decoration:underline;">${escapeText(host)}</a>.
      Replies reach a real person.<br>
      Boss Clinician, LLC${unsubscribe}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

/** Legacy adapter: the mailer and a few services call the shell by this name. */
export interface BrandShellInput {
  html: string;
  subject: string;
  text?: string;
  preheader?: string;
  siteUrl?: string;
  /** No longer needed: a table inside a fragment is always treated as content. */
  tableIsContent?: boolean;
  receiptReason?: string;
  unsubscribeUrl?: string;
}

export function brandEmailHtml(input: BrandShellInput): string {
  return brandedEmailHtml({
    bodyHtml: input.html,
    subject: input.subject,
    preheader: input.preheader?.trim() || preheaderFrom(input.text ?? ""),
    siteUrl: input.siteUrl,
    reason: input.receiptReason,
    unsubscribeUrl: input.unsubscribeUrl,
  });
}
