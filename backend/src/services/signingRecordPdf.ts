import PDFDocument from "pdfkit";
import {
  BRAND_LEGAL_NAME,
  BRAND_SUPPORT_EMAIL,
  BRAND_WEBSITE,
  DOC,
  brandLogo,
  drawDocHeader,
  drawLabel,
  drawStamp,
} from "./documentBrand";

/**
 * The signing record for an agreement: who signed what, when, from where, the
 * words they agreed to, and the hashes that prove the record has not changed.
 *
 * Shared by the member contract download and the copy emailed after a checkout
 * agreement, so both read as the same firm's paperwork. Every field is printed
 * exactly as stored; nothing is reworded or recomputed.
 */
export interface SigningRecordInput {
  title: string;
  /** "Version 12", printed under the title when known. */
  versionLabel?: string;
  pdfSha256: string;
  signedName: string;
  signedEmail: string;
  signedAt: Date;
  /** Printed after the time, e.g. "before payment". */
  signedAtNote?: string;
  orderNumber?: string;
  disclosureVersion: string;
  signerIp: string;
  signerUserAgent: string;
  disclosureText: string;
  intentText: string;
  enrollment: Array<[string, string]>;
  evidenceSha256: string;
  /** "Final audit hash" or "Record hash". */
  evidenceLabel?: string;
  events?: Array<{ type: string; at: Date; hash: string }>;
}

function longDate(value: Date): string {
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(value);
}

export function renderSigningRecordPdf(input: SigningRecordInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const margin = 54;
    const doc = new PDFDocument({
      size: "LETTER",
      margins: { top: margin, bottom: margin + 20, left: margin, right: margin },
      bufferPages: true,
      info: { Title: `Signing record — ${input.title}`, Author: BRAND_LEGAL_NAME },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = margin;
    const right = doc.page.width - margin;
    const width = right - left;
    const bottom = () => doc.page.height - margin - 34;
    const ensure = (y: number, need: number): number => {
      if (y + need <= bottom()) return y;
      doc.addPage();
      return margin;
    };

    let y = drawDocHeader(doc, { logo: brandLogo()?.bytes ?? null, businessName: BRAND_LEGAL_NAME, email: BRAND_SUPPORT_EMAIL }, margin);

    doc.font("Helvetica-Bold").fontSize(22).fillColor(DOC.navy).text("Signing record", left, y, { width: width - 160 });
    doc.font("Helvetica").fontSize(10.5).fillColor(DOC.body).text(input.title, left, y + 30, { width: width - 160 });
    const titleBottom = doc.y;
    drawStamp(doc, "SIGNED", longDate(input.signedAt), right, y + 2, "paid");
    y = Math.max(titleBottom + (input.versionLabel ? 0 : 0), y + 50);
    if (input.versionLabel) {
      doc.font("Helvetica").fontSize(9).fillColor(DOC.muted).text(input.versionLabel, left, y + 2, { width: width - 160 });
      y = doc.y;
    }
    y += 22;

    // Two-column key facts.
    const colGap = 24;
    const colWidth = (width - colGap) / 2;
    const facts: Array<[string, string]> = [
      ["Signed by", `${input.signedName} (${input.signedEmail})`],
      ["Signed at (UTC)", `${input.signedAt.toISOString()}${input.signedAtNote ? `, ${input.signedAtNote}` : ""}`],
      ...(input.orderNumber !== undefined ? [["Order", input.orderNumber] as [string, string]] : []),
      ["Disclosure version", input.disclosureVersion || "Unavailable"],
      ["Signer IP", input.signerIp || "Unavailable"],
      ["Browser", input.signerUserAgent || "Unavailable"],
    ];
    for (let i = 0; i < facts.length; i += 2) {
      let rowBottom = y;
      for (let j = 0; j < 2 && i + j < facts.length; j++) {
        const [label, value] = facts[i + j];
        const x = left + j * (colWidth + colGap);
        drawLabel(doc, label, x, y, colWidth);
        doc.font("Helvetica").fontSize(9.5).fillColor(DOC.ink).text(value, x, y + 13, { width: colWidth });
        rowBottom = Math.max(rowBottom, doc.y);
      }
      y = rowBottom + 12;
    }

    let ruled = false;
    const section = (heading: string): void => {
      y = ensure(y + 8, 60);
      if (!ruled && y > margin) doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(DOC.rule).stroke();
      ruled = false;
      y += 14;
      doc.font("Helvetica-Bold").fontSize(12).fillColor(DOC.navy).text(heading, left, y, { width });
      y = doc.y + 8;
    };
    const paragraph = (text: string): void => {
      doc.font("Helvetica").fontSize(9.5);
      y = ensure(y, Math.min(doc.heightOfString(text, { width }), 120));
      doc.fillColor(DOC.body).text(text, left, y, { width, lineGap: 2 });
      y = doc.y + 8;
    };

    section("What was agreed");
    paragraph(input.disclosureText);
    paragraph(input.intentText);

    if (input.enrollment.length > 0) {
      section("Enrollment record");
      const labelWidth = 150;
      for (const [label, value] of input.enrollment) {
        doc.font("Helvetica").fontSize(9.5);
        const h = Math.max(doc.heightOfString(value, { width: width - labelWidth - 24 }), 12) + 12;
        y = ensure(y, h);
        doc.font("Helvetica").fontSize(9).fillColor(DOC.muted).text(label, left + 10, y + 6, { width: labelWidth });
        doc.font("Helvetica-Bold").fontSize(9.5).fillColor(DOC.ink).text(value, left + labelWidth + 14, y + 6, { width: width - labelWidth - 24 });
        y += h;
        doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(DOC.rule).stroke();
      }
      ruled = true;
      y -= 8;
    }

    section("Integrity");
    const hash = (label: string, value: string): void => {
      y = ensure(y, 30);
      drawLabel(doc, label, left, y, width);
      doc.font("Courier").fontSize(8.5).fillColor(DOC.ink).text(value || "Unavailable", left, y + 12, { width });
      y = doc.y + 8;
    };
    hash("Original PDF SHA-256", input.pdfSha256);
    hash(input.evidenceLabel ?? "Final audit hash", input.evidenceSha256);

    if (input.events && input.events.length > 0) {
      section("Audit events");
      const typeW = 64;
      const atW = 128;
      for (const event of input.events) {
        y = ensure(y, 16);
        doc.font("Helvetica-Bold").fontSize(8.5).fillColor(DOC.ink).text(event.type, left, y, { width: typeW });
        doc.font("Helvetica").fontSize(8.5).fillColor(DOC.body).text(event.at.toISOString(), left + typeW, y, { width: atW });
        doc.font("Courier").fontSize(7).fillColor(DOC.muted).text(event.hash, left + typeW + atW, y + 0.5, { width: width - typeW - atW, lineBreak: false, ellipsis: true });
        y += 15;
      }
    }

    // Footer on every page, drawn last so the page count is known.
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      // Inside the bottom margin on purpose; without this pdfkit would start a
      // fresh page for the footer line.
      doc.page.margins.bottom = 0;
      const fy = doc.page.height - margin - 10;
      doc.moveTo(left, fy - 10).lineTo(right, fy - 10).lineWidth(0.5).strokeColor(DOC.rule).stroke();
      doc.font("Helvetica").fontSize(7.5).fillColor(DOC.muted).text(
        `${BRAND_LEGAL_NAME}  ·  ${BRAND_WEBSITE}  ·  ${BRAND_SUPPORT_EMAIL}  ·  Page ${i - range.start + 1} of ${range.count}`,
        left, fy - 2, { width, align: "center", lineBreak: false },
      );
    }
    doc.end();
  });
}
