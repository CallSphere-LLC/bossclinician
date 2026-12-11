/**
 * The Boss Clinician email standard: palette, heading rule, button and the
 * signature block, lifted exactly from the retreat/Club balance emails
 * (services/retreatBalancePlans.ts `retreatEmailHtml`, live since 11-23).
 * Every system email (email/brandShell.ts) and the retreat shell render these
 * same pieces, so there is one header treatment and one signature.
 */

export const STD = {
  ink: "#2a1a3e",
  soft: "#5b5068",
  muted: "#857c8f",
  gold: "#b8913f",
  link: "#76501b",
  page: "#f6f1ea",
  card: "#ffffff",
  hairline: "#e8e0d4",
  serif: "Georgia, 'Times New Roman', Times, serif",
  sans: "Arial, Helvetica, sans-serif",
} as const;

export const SIGNATURE_NAME = "Boss Clinician AI Assistant";
export const SIGNATURE_BEHALF = "Yvette Howard, LCSW";
export const STANDARD_SIGNATURE = `${SIGNATURE_NAME}, on behalf of ${SIGNATURE_BEHALF}`;
export const BRAND_SITE = "https://www.bossclinician.com";

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The heading and the short gold rule under it. */
export function standardHeadingHtml(heading: string): string {
  return (
    `<h1 style="margin:0 0 14px;font-family:${STD.serif};font-size:26px;line-height:1.25;font-weight:normal;color:${STD.ink};">${esc(heading)}</h1>\n` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;"><tr><td width="56" height="3" bgcolor="${STD.gold}" style="width:56px;height:3px;line-height:3px;font-size:0;background-color:${STD.gold};">&nbsp;</td></tr></table>`
  );
}

/** The gold button. `url` and `label` must already be escaped by the caller. */
export function standardButtonHtml(url: string, label: string): string {
  return (
    `<table role="presentation" data-bc-btn="1" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 22px;"><tr>` +
    `<td align="center" bgcolor="${STD.gold}" style="background-color:${STD.gold};border-radius:6px;padding:14px 28px;">` +
    `<a href="${url}" target="_blank" style="display:inline-block;font-family:${STD.sans};font-size:16px;line-height:1.2;font-weight:bold;color:${STD.ink};text-decoration:none;border-radius:6px;">${label}</a>` +
    `</td></tr></table>`
  );
}

/**
 * The signature block: gold rule, the logo on the left, the AI Assistant line on
 * the right. `support` is "none" (owner mail), "reply" or an address.
 */
export function standardSignatureHtml(input: { logoUrl: string; siteUrl?: string; support?: string }): string {
  const site = (input.siteUrl || BRAND_SITE).replace(/\/+$/, "");
  const support =
    !input.support || input.support === "none"
      ? ""
      : input.support === "reply"
        ? `<br>Questions? Reply to this email.`
        : `<br>Questions? Reply to this email or write to <a href="mailto:${esc(input.support)}" style="color:${STD.link};">${esc(input.support)}</a>.`;
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:30px 0 0;"><tr>` +
    `<td width="120" valign="top" style="width:120px;padding:20px 16px 0 0;border-top:1px solid ${STD.gold};">` +
    `<img src="${esc(input.logoUrl)}" width="120" alt="Boss Clinician" style="display:block;border:0">` +
    `</td>` +
    `<td valign="top" style="padding:20px 0 0;border-top:1px solid ${STD.gold};font-family:${STD.sans};font-size:13px;line-height:1.6;color:${STD.soft};">` +
    `<strong style="font-size:14px;color:${STD.ink};">${SIGNATURE_NAME}</strong>` +
    `<br>On behalf of ${SIGNATURE_BEHALF}` +
    `<br>Boss Clinician &middot; <a href="${esc(BRAND_SITE)}" style="color:${STD.link};">bossclinician.com</a>` +
    support +
    `</td></tr></table>`
  );
}
