import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { brandLogo } from "./documentBrand";
import { renderInvoicePdf } from "./invoicePdf";
import { renderReceipt, type ReceiptView } from "./receiptDocument";
import { renderSigningRecordPdf } from "./signingRecordPdf";

/** Every text run pdfkit wrote, decompressed and decoded from its hex strings. */
function pdfText(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  const out: string[] = [];
  const streams = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streams.exec(raw)) !== null) {
    let body: string;
    try {
      body = inflateSync(Buffer.from(match[1], "latin1")).toString("latin1");
    } catch {
      body = match[1];
    }
    for (const hex of body.matchAll(/<([0-9a-fA-F]+)>/g)) out.push(Buffer.from(hex[1], "hex").toString("latin1"));
    out.push(" ");
  }
  return out.join("");
}

const business = { name: "Boss Clinician, LLC", addressLines: [], email: "yvette@bossclinician.com", taxId: "" };

describe("document brand", () => {
  it("ships the trimmed Boss Clinician logo as a PNG", () => {
    const logo = brandLogo();
    expect(logo).not.toBeNull();
    expect(logo!.bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(logo!.dataUri.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("prints a one-page receipt PDF with the letterhead, the PAID stamp and the terms", async () => {
    const pdf = await renderInvoicePdf({
      business,
      orderId: 1042,
      receiptNumber: "R-2026-00042",
      transactionReference: "pi_sample",
      issuedAt: new Date("2026-12-10T18:30:00Z"),
      buyerName: "Sample Client",
      buyerEmail: "sample@example.com",
      buyerAddressLines: [],
      paymentMethod: "Visa ending 4242",
      lines: [{ title: "Business Essentials Planner", quantity: 1, amountCents: 4700 }],
      subtotalCents: 4700,
      discountCents: 0,
      couponCode: "",
      taxCents: 0,
      totalCents: 4700,
      currency: "usd",
      logo: brandLogo()?.bytes ?? null,
      terms: "ZZTERMS no refunds once accessed",
    });
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(1);
    const text = pdfText(pdf);
    for (const expected of ["PAID", "bossclinician.com", "Visa ending 4242", "Order no. 1042", "$47.00", "ZZTERMS"]) {
      expect(text).toContain(expected);
    }
  });

  it("falls back to the standard terms line when no refund policy is set", async () => {
    const pdf = await renderInvoicePdf({
      business: { ...business, email: "" },
      orderId: 7,
      transactionReference: "",
      issuedAt: new Date("2026-12-10T18:30:00Z"),
      buyerName: "Sample Client",
      buyerEmail: "sample@example.com",
      buyerAddressLines: [],
      paymentMethod: "",
      lines: [{ title: "Starter", quantity: 1, amountCents: 1900 }],
      subtotalCents: 1900,
      discountCents: 0,
      couponCode: "",
      taxCents: 0,
      totalCents: 1900,
      currency: "usd",
    });
    const text = pdfText(pdf);
    expect(text).toContain("quote order 7");
    expect(text).toContain("yvette@bossclinician.com");
  });

  it("prints the website and payment method on the receipt page", () => {
    const view: ReceiptView = {
      business,
      title: "Receipt",
      refundPolicy: "",
      billedToName: "Sample Client",
      billedToEmail: "sample@example.com",
      reference: "R-1",
      description: "Starter",
      paid: true,
      paidAt: "2026-12-10T18:30:00Z",
      issuedAt: "2026-12-10T18:30:00Z",
      currency: "usd",
      lines: [{ title: "Starter", quantity: 1, amountCents: 1900 }],
      subtotalCents: 1900,
      discountCents: 0,
      couponCode: "",
      taxCents: 0,
      totalCents: 1900,
      paymentMethod: "Visa ending 4242",
    };
    const html = renderReceipt(view);
    expect(html).toContain("bossclinician.com");
    expect(html).toContain("Payment method");
    expect(html).toContain("Visa ending 4242");
    expect(html).toContain("Paid December 10, 2026");
  });

  it("renders a signing record with every stored fact, footer on each page", async () => {
    const pdf = await renderSigningRecordPdf({
      title: "Boardroom Participant Agreement",
      pdfSha256: "a".repeat(64),
      signedName: "Sample Client",
      signedEmail: "sample@example.com",
      signedAt: new Date("2026-12-10T18:30:00Z"),
      signedAtNote: "before payment",
      orderNumber: "1042",
      disclosureVersion: "2026-09",
      signerIp: "203.0.113.24",
      signerUserAgent: "ZZAGENT",
      disclosureText: "ZZDISCLOSURE",
      intentText: "ZZINTENT",
      enrollment: [["Program", "Boardroom"]],
      evidenceSha256: "b".repeat(64),
      evidenceLabel: "Record hash",
    });
    const text = pdfText(pdf);
    for (const expected of ["SIGNED", "Sample Client", "before payment", "ZZAGENT", "ZZDISCLOSURE", "ZZINTENT", "Boardroom", "a".repeat(64), "b".repeat(64), "Page 1 of 1"]) {
      expect(text).toContain(expected);
    }
  });
});
