import PDFDocument from "pdfkit";
import { formatAmount } from "../utils/money";
import type { BusinessDetails } from "./businessIdentity";
import { BRAND_LEGAL_NAME, BRAND_SUPPORT_EMAIL, BRAND_WEBSITE, DOC, drawDocFooter, drawDocHeader, drawLabel, drawStamp } from "./documentBrand";

/**
 * The receipt a customer keeps, as a PDF attached to their confirmation email.
 *
 * This is a financial document, not a nicety. It is what somebody attaches to an
 * expense claim, hands to a bookkeeper, or produces months later when a card
 * statement is queried — so three properties are non-negotiable:
 *
 *  - **Every figure is passed in, never recomputed.** The amounts here come from
 *    the order that Stripe actually charged against. A PDF that recalculates a
 *    total and disagrees with the card statement is a chargeback with paperwork.
 *  - **It fits on one page.** Every variable-length string is capped and the
 *    line-item table is bounded, because the half of a two-page receipt that
 *    gets printed is never reliably the half with the total on it.
 *  - **Only built-in PDF fonts.** No font file to ship, none to go missing from
 *    a container image and take the receipt down with it.
 */


export interface InvoiceLine {
  title: string;
  quantity: number;
  amountCents: number;
}

export interface InvoiceInput {
  business: BusinessDetails;
  orderId: number;
  /** The receipt record's number ("R-2026-00009"), the reference the HTML receipt leads with. */
  receiptNumber?: string;
  /** Stripe's payment intent id, printed as the transaction reference. */
  transactionReference: string;
  issuedAt: Date;
  buyerName: string;
  buyerEmail: string;
  /** Already-formatted address lines from the order, in print order. */
  buyerAddressLines: string[];
  paymentMethod: string;
  lines: InvoiceLine[];
  subtotalCents: number;
  discountCents: number;
  couponCode: string;
  taxCents: number;
  totalCents: number;
  currency: string;
  /**
   * The receipt logo's bytes, already checked by `receiptLogo` to be a PNG or a
   * JPEG — the only two formats pdfkit draws. Absent means a text heading.
   */
  logo?: Buffer | null;
  /** Her refund policy, printed as the terms at the foot. Empty uses the standard line. */
  terms?: string;
}

function pdfToBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

function longDate(value: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(value);
}

/** The filename a buyer sees in their mail client and their downloads folder. */
export function invoiceFilename(orderId: number, issuedAt: Date): string {
  const date = issuedAt.toISOString().slice(0, 10);
  return `receipt-${date}-${orderId}.pdf`;
}

export async function renderInvoicePdf(input: InvoiceInput): Promise<Buffer> {
  const money = (cents: number): string => formatAmount(cents, input.currency);
  const businessName = input.business.name || BRAND_LEGAL_NAME;
  const businessEmail = input.business.email || BRAND_SUPPORT_EMAIL;

  const doc = new PDFDocument({
    size: "LETTER",
    margin: 0,
    info: {
      Title: `Receipt ${input.receiptNumber || input.orderId} — ${businessName}`,
      Author: businessName,
      Subject: `Order ${input.orderId}`,
    },
  });

  // 0.75in all round: inside every office printer's unprintable edge on both
  // Letter and A4, which is narrower by 0.2in.
  const margin = 54;
  const left = margin;
  const right = doc.page.width - margin;
  const width = right - left;

  /* -------------------------------------------------------- the letterhead */

  let y = drawDocHeader(
    doc,
    {
      logo: input.logo ?? null,
      businessName,
      email: businessEmail,
      addressLines: input.business.addressLines,
      taxId: input.business.taxId,
    },
    margin,
  );

  /* --------------------------------------------------- title and the stamp */

  const paidDate = longDate(input.issuedAt);
  doc.font("Helvetica-Bold").fontSize(24).fillColor(DOC.navy).text("Receipt", left, y, { width: 300 });
  const refs = [
    input.receiptNumber ? `Receipt no. ${input.receiptNumber}` : "",
    `Order no. ${input.orderId}`,
  ].filter((part) => part !== "");
  doc.font("Helvetica").fontSize(9.5).fillColor(DOC.muted).text(refs.join("   ·   "), left, y + 32, { width: 320 });
  drawStamp(doc, "PAID", paidDate, right, y + 2, "paid");
  y += 72;

  /* ------------------------------------------------------ who, when, how */

  const colGap = 18;
  const colWidth = (width - colGap * 2) / 3;
  const cols = [left, left + colWidth + colGap, left + (colWidth + colGap) * 2];
  const top = y;

  drawLabel(doc, "Billed to", cols[0], top, colWidth);
  let ly = top + 14;
  const buyer = [input.buyerName, input.buyerEmail, ...input.buyerAddressLines].filter((line) => line !== "").slice(0, 6);
  buyer.forEach((line, index) => {
    doc.font(index === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(9.5).fillColor(index === 0 ? DOC.ink : DOC.body);
    doc.text(line.slice(0, 60), cols[0], ly, { width: colWidth, lineBreak: false, ellipsis: true });
    ly += 13;
  });

  const field = (x: number, fy: number, label: string, value: string): number => {
    drawLabel(doc, label, x, fy, colWidth);
    doc.font("Helvetica").fontSize(9.5).fillColor(DOC.ink).text(value.slice(0, 60) || "—", x, fy + 14, { width: colWidth });
    return fy + 36;
  };
  let my = field(cols[1], top, "Date paid", paidDate);
  my = field(cols[1], my, "Payment method", input.paymentMethod || "—");
  let ry = field(cols[2], top, "Order number", String(input.orderId));
  ry = field(cols[2], ry, "Transaction", input.transactionReference || "—");

  y = Math.max(ly, my, ry) + 18;

  /* ------------------------------------------------------------ the items */

  const qtyWidth = 44;
  const amtWidth = 96;
  const descWidth = width - qtyWidth - amtWidth - 24;
  const qtyX = left + 12 + descWidth;
  const amtX = right - 12 - amtWidth;

  doc.rect(left, y, width, 24).fill(DOC.cream);
  drawLabel(doc, "Description", left + 12, y + 8.5, descWidth);
  drawLabel(doc, "Qty", qtyX, y + 8.5, qtyWidth, "right");
  drawLabel(doc, "Amount", amtX, y + 8.5, amtWidth, "right");
  y += 24;

  // Bounded so a bundle with fifty products cannot push the total off the page.
  // The count of what was dropped still prints, because a receipt that silently
  // omits a line the customer paid for is one they are right to query.
  const shown = input.lines.slice(0, 12);
  for (const line of shown) {
    const title = line.title.slice(0, 90);
    doc.font("Helvetica").fontSize(10);
    const rowHeight = Math.max(30, doc.heightOfString(title, { width: descWidth }) + 18);
    doc.fillColor(DOC.ink).text(title, left + 12, y + 9.5, { width: descWidth });
    doc.fillColor(DOC.body).text(String(line.quantity), qtyX, y + 9.5, { width: qtyWidth, align: "right" });
    doc.font("Helvetica-Bold").fillColor(DOC.ink).text(money(line.amountCents), amtX, y + 9.5, { width: amtWidth, align: "right" });
    y += rowHeight;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(DOC.rule).stroke();
  }
  if (input.lines.length > shown.length) {
    doc.font("Helvetica-Oblique").fontSize(8.5).fillColor(DOC.muted);
    doc.text(`and ${input.lines.length - shown.length} more item(s)`, left + 12, y + 8);
    y += 22;
  }

  /* ------------------------------------------------------------ the totals */

  // Subtotal and tax always print, $0.00 included, matching the HTML receipt: a
  // receipt handed to an accountant has to show that no tax was charged rather
  // than leave it to be inferred. The discount prints only when there was one.
  y += 14;
  const boxWidth = 240;
  const bx = right - boxWidth;
  const summary: [string, string][] = [["Subtotal", money(input.subtotalCents)]];
  if (input.discountCents > 0) {
    summary.push([input.couponCode ? `Coupon: ${input.couponCode}` : "Discount", `-${money(input.discountCents)}`]);
  }
  summary.push(["Tax", money(input.taxCents)]);
  for (const [label, value] of summary) {
    doc.font("Helvetica").fontSize(9.5).fillColor(DOC.body).text(label.slice(0, 40), bx + 12, y, { width: 130 });
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(DOC.ink).text(value, right - 12 - amtWidth, y, { width: amtWidth, align: "right" });
    y += 17;
  }
  y += 4;
  doc.roundedRect(bx, y, boxWidth, 34, 4).fill(DOC.navy);
  doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#FFFFFF").text("Total paid", bx + 12, y + 11.5, { width: 120 });
  doc.font("Helvetica-Bold").fontSize(13).fillColor("#FFFFFF").text(money(input.totalCents), right - 12 - 120, y + 10, { width: 120, align: "right" });
  y += 34;

  /* ------------------------------------------------------------- the footer */

  // Her own note sits under the totals, bounded so it can never reach the footer.
  const footerNote = (input.business.footerNote ?? "").trim();
  if (footerNote !== "") {
    doc.font("Helvetica").fontSize(8.5).fillColor(DOC.body);
    doc.text(footerNote, left, Math.max(y + 26, doc.page.height - margin - 190), { width: width * 0.6, height: 44, ellipsis: true });
  }

  const terms = (input.terms ?? "").trim() ||
    "Keep this receipt for your records. Digital programs and memberships are delivered to your Boss Clinician account; " +
    `questions about this order go to ${businessEmail} — please quote order ${input.orderId}.`;
  drawDocFooter(doc, margin, `${businessName}  ·  ${BRAND_WEBSITE}  ·  ${businessEmail}`, terms);

  return pdfToBuffer(doc);
}
