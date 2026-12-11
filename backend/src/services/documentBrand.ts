import fs from "node:fs";
import path from "node:path";
import type { ReceiptLogo } from "./receiptLogo";

/**
 * The look every document the app generates shares: receipts (page and PDF)
 * and signing records.
 *
 * One palette, one header, one footer, so a receipt and an agreement record
 * from the same purchase read as one firm's paperwork. Figures use the body
 * sans in bold; Helvetica's digits are already tabular, which keeps a column
 * of amounts aligned without a font file to ship.
 */

export const DOC = {
  // One standard with the emails: values from email/standardSignature.ts (the retreat shell).
  navy: "#2a1a3e",
  plum: "#76501b",
  gold: "#b8913f",
  goldDeep: "#76501b",
  cream: "#f6f1ea",
  ink: "#2a1a3e",
  body: "#2a1a3e",
  muted: "#5b5068",
  rule: "#e8e0d4",
  paid: "#2F6B4F",
  paidTint: "#EAF3EE",
  due: "#8A5A12",
  dueTint: "#FBF1DF",
} as const;

/** Printed on every document, whatever the settings form holds. */
export const BRAND_WEBSITE = "bossclinician.com";
export const BRAND_LEGAL_NAME = "Boss Clinician, LLC";
export const BRAND_SUPPORT_EMAIL = "yvette@bossclinician.com";

let cached: ReceiptLogo | null | undefined;

/**
 * The bundled Boss Clinician logo (whitespace already trimmed), used whenever
 * no receipt logo has been uploaded. Read once; a missing file costs the
 * document its logo, never the document.
 */
export function brandLogo(): ReceiptLogo | null {
  if (cached !== undefined) return cached;
  try {
    const bytes = fs.readFileSync(path.join(process.cwd(), "assets", "brand", "boss-clinician-logo.png"));
    cached = { bytes, mime: "image/png", dataUri: `data:image/png;base64,${bytes.toString("base64")}` } as ReceiptLogo;
  } catch {
    cached = null;
  }
  return cached;
}

export interface DocHeaderInput {
  logo?: Buffer | null;
  businessName: string;
  email: string;
  addressLines?: string[];
  taxId?: string;
}

/**
 * The letterhead: logo on the left, the business block on the right, a gold
 * hairline under both. Returns the y the content starts at.
 */
export function drawDocHeader(doc: PDFKit.PDFDocument, input: DocHeaderInput, margin: number): number {
  const left = margin;
  const right = doc.page.width - margin;
  const top = margin - 8;

  let drewLogo = false;
  if (input.logo) {
    try {
      doc.image(input.logo, left, top, { fit: [150, 56] });
      drewLogo = true;
    } catch {
      // Drawn without it.
    }
  }
  if (!drewLogo) {
    doc.font("Helvetica-Bold").fontSize(17).fillColor(DOC.plum).text(input.businessName.slice(0, 60), left, top + 14, { width: 260 });
  }

  const blockWidth = 230;
  const bx = right - blockWidth;
  let by = top + 4;
  doc.font("Helvetica-Bold").fontSize(10).fillColor(DOC.ink).text(input.businessName.slice(0, 60), bx, by, { width: blockWidth, align: "right" });
  by += 14;
  doc.font("Helvetica").fontSize(8.5).fillColor(DOC.muted);
  const lines = [
    ...(input.addressLines ?? []),
    BRAND_WEBSITE,
    input.email,
    input.taxId ? `Tax ID ${input.taxId}` : "",
  ].filter((line) => line !== "");
  for (const line of lines.slice(0, 7)) {
    doc.text(line.slice(0, 70), bx, by, { width: blockWidth, align: "right" });
    by += 11.5;
  }

  const ruleY = Math.max(top + 64, by + 8);
  doc.moveTo(left, ruleY).lineTo(right, ruleY).lineWidth(1.25).strokeColor(DOC.gold).stroke();
  return ruleY + 26;
}

/** The small-caps label used above every field. */
export function drawLabel(doc: PDFKit.PDFDocument, text: string, x: number, y: number, width: number, align: "left" | "right" = "left"): void {
  doc.font("Helvetica-Bold").fontSize(7.5).fillColor(DOC.muted).text(text.toUpperCase(), x, y, { width, align, characterSpacing: 0.9 });
}

/**
 * A status stamp: a rounded outline box with the word and a date under it.
 * `x` is the stamp's right edge.
 */
export function drawStamp(doc: PDFKit.PDFDocument, word: string, detail: string, rightX: number, y: number, tone: "paid" | "due"): void {
  const color = tone === "paid" ? DOC.paid : DOC.due;
  const tint = tone === "paid" ? DOC.paidTint : DOC.dueTint;
  const w = 138;
  const h = detail ? 44 : 30;
  const x = rightX - w;
  doc.roundedRect(x, y, w, h, 6).fillAndStroke(tint, color);
  doc.lineWidth(1.25);
  doc.font("Helvetica-Bold").fontSize(13).fillColor(color).text(word, x, y + 8, { width: w, align: "center", characterSpacing: 2.5 });
  if (detail) {
    doc.font("Helvetica").fontSize(8).fillColor(color).text(detail, x, y + 26, { width: w, align: "center" });
  }
}

/** Footer: terms (optional) above a hairline and the brand line. */
export function drawDocFooter(doc: PDFKit.PDFDocument, margin: number, brandLine: string, terms?: string): void {
  const left = margin;
  const width = doc.page.width - margin * 2;
  const baseY = doc.page.height - margin - 10;
  if (terms && terms.trim() !== "") {
    doc.font("Helvetica").fontSize(7.5);
    const h = Math.min(doc.heightOfString(terms.trim(), { width }), 64);
    const ty = baseY - 22 - h;
    drawLabel(doc, "Terms", left, ty - 13, width);
    doc.font("Helvetica").fontSize(7.5).fillColor(DOC.muted).text(terms.trim(), left, ty, { width, height: 64, ellipsis: true, lineGap: 1 });
  }
  doc.moveTo(left, baseY - 10).lineTo(left + width, baseY - 10).lineWidth(0.5).strokeColor(DOC.rule).stroke();
  doc.font("Helvetica").fontSize(7.5).fillColor(DOC.muted).text(brandLine, left, baseY - 2, { width, align: "center", lineBreak: false });
}
