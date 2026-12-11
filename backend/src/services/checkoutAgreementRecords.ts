import type { PoolClient } from "pg";
import { renderSigningRecordPdf } from "./signingRecordPdf";
import { pool } from "../db/pool";
import { env, stripeTestMode } from "../config/env";
import { sendMail, type MailAttachment } from "../email/mailer";
import { escapeHtml } from "../email/templates";
import { appendContractEvent } from "./contractAudit";
import { readContractSource } from "./contractStorage";
import { MEMBER_CONTRACTS_PATH } from "./offerContracts";
import { addInterval } from "./pricing";
import { timeZoneLabel, type EnrollmentTerms } from "./checkoutRequirements";

/**
 * What happens to an agreement signed at checkout once the payment succeeds, and
 * the copies of it: the member's email and the admin's download.
 *
 * Settling runs inside fulfillPayment's transaction and follows the rule beside
 * it there: a charged customer never loses access over a contract, so it works
 * under a savepoint and never throws. The signature row itself is already safe,
 * written before the charge (services/checkoutRequirements.ts).
 */

type Queryable = Pick<PoolClient, "query">;

export interface SignatureRow {
  id: string | number;
  order_id: number | null;
  offer_id: number | null;
  offer_title: string;
  contract_id: string | number;
  contract_title: string;
  pdf_sha256: string;
  signer_member_id: number | null;
  signed_name: string;
  signed_email: string;
  signer_ip: string;
  signer_user_agent: string;
  disclosure_version: string;
  disclosure_text: string;
  intent_text: string;
  enrollment_terms: EnrollmentTerms;
  evidence_sha256: string;
  signed_at: Date | string;
  assignment_id: string | number | null;
  /** The order's accepted checkout boxes (orders.checkout_acknowledgments), when joined. */
  checkout_acknowledgments?: Array<{ key?: string; version?: number; text?: string; acceptedAt?: string }> | null;
}

/** A moment's wall-clock reading in a zone, as if that reading were UTC. */
function wallClockMs(instantMs: number, timeZone: string): { ms: number; year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(instantMs));
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value);
  return {
    ms: Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second")),
    year: part("year"),
    month: part("month"),
    day: part("day"),
  };
}

/**
 * The last moment of the day `days` calendar days after `from`'s date, both read in
 * `timeZone`. The offset is taken at the answer rather than at `from`, and the second
 * pass settles it, so a clock change between the two lands on the right instant.
 */
export function endOfDayInZone(from: Date, timeZone: string, days: number): Date {
  const start = wallClockMs(from.getTime(), timeZone);
  const target = Date.UTC(start.year, start.month - 1, start.day + days, 23, 59, 59);
  let instant = target;
  for (let pass = 0; pass < 2; pass += 1) {
    instant = target - (wallClockMs(instant, timeZone).ms - instant);
  }
  return new Date(instant + 999);
}

function refundDeadlineAfter(terms: EnrollmentTerms, paidAt: Date, days: number): Date {
  if (terms.refundDeadlineTimeZone) {
    try {
      return endOfDayInZone(paidAt, terms.refundDeadlineTimeZone, days);
    } catch {
      // A zone Intl refuses must not cost the buyer their record: settling runs under
      // a savepoint that would drop it. The window itself still applies.
    }
  }
  return new Date(paidAt.getTime() + days * 86_400_000);
}

/** The dates a payment fixes, stored as whole UTC instants. `printedMoment` shows them. */
export function withPaymentDates(terms: EnrollmentTerms, paidAt: Date): EnrollmentTerms {
  return {
    ...terms,
    enrollmentStart: paidAt.toISOString(),
    ...(terms.termMonths ? { enrollmentEnd: addInterval(paidAt, "month", terms.termMonths).toISOString() } : {}),
    ...(terms.refundWindowDays !== null && terms.refundWindowDays !== undefined
      ? { refundDeadline: refundDeadlineAfter(terms, paidAt, terms.refundWindowDays).toISOString() }
      : {}),
  };
}

async function markSigned(client: Queryable, assignmentId: number, memberId: number, signature: SignatureRow, terms: EnrollmentTerms): Promise<void> {
  const signedAt = new Date(signature.signed_at).toISOString();
  // The same keys routes/member/contracts.ts writes, so the member's Contracts
  // page, the evidence PDF and the admin's audit view all read this one too.
  const evidenceHash = await appendContractEvent(client as PoolClient, assignmentId, {
    type: "signed",
    memberId,
    ip: signature.signer_ip,
    userAgent: signature.signer_user_agent,
    data: {
      pdfSha256: signature.pdf_sha256,
      typedName: signature.signed_name,
      email: signature.signed_email,
      disclosureVersion: signature.disclosure_version,
      disclosureText: signature.disclosure_text,
      intentText: signature.intent_text,
      electronicConsent: true,
      signingIntent: true,
      signedAt,
      source: "checkout",
      signatureId: Number(signature.id),
      orderId: signature.order_id,
      enrollmentTerms: terms,
    },
  });
  await client.query(
    `UPDATE participant_contract_assignments
        SET status = 'signed', signed_at = $2, signed_name = $3, signed_email = $4, signer_ip = $5,
            signer_user_agent = $6, disclosure_version = $7, evidence_sha256 = $8
      WHERE id = $1`,
    [assignmentId, signedAt, signature.signed_name, signature.signed_email, signature.signer_ip, signature.signer_user_agent, signature.disclosure_version, evidenceHash]
  );
}

/**
 * Turns this order's signatures into signed assignments on the member who now
 * has access, and closes the invitation it used. Returns how many signatures the
 * order has, so the caller knows whether a copy needs sending.
 *
 * Call before assignOfferContractsSafely: UNIQUE(contract_id, member_id) then
 * stops that function assigning the same contract as "please sign".
 *
 * Someone who already holds this contract keeps that assignment. A pending one
 * is completed only when the signer was signed in as that member: a guest typing
 * an address does not prove they own the account, so it stays pending for the
 * member to sign, and this row still records what the guest signed.
 */
export async function settleCheckoutAgreementsSafely(input: {
  client: Queryable;
  orderId: number;
  memberId: number | null;
}): Promise<number> {
  const { client, orderId, memberId } = input;
  try {
    await client.query("SAVEPOINT checkout_agreements");
    await client.query(
      `UPDATE offer_enrollment_invitations
          SET completed_order_id = $1, completed_at = now()
        WHERE completed_order_id IS NULL
          AND id = (SELECT enrollment_invitation_id FROM orders WHERE id = $1)`,
      [orderId]
    );
    const found = await client.query<SignatureRow>(
      `SELECT * FROM order_agreement_signatures WHERE order_id = $1 ORDER BY id`,
      [orderId]
    );
    if (memberId !== null) {
      const paidAt = new Date();
      for (const signature of found.rows) {
        const terms = withPaymentDates(signature.enrollment_terms, paidAt);
        const inserted = await client.query<{ id: string | number }>(
          `INSERT INTO participant_contract_assignments (contract_id, member_id, source_order_id, source_offer_id)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (contract_id, member_id) DO NOTHING
           RETURNING id`,
          [signature.contract_id, memberId, orderId, signature.offer_id]
        );
        let assignmentId: number;
        if (inserted.rows[0]) {
          assignmentId = Number(inserted.rows[0].id);
          await appendContractEvent(client as PoolClient, assignmentId, {
            type: "assigned",
            data: { contractId: Number(signature.contract_id), memberId, orderId, offerId: signature.offer_id, source: "checkout" },
          });
          await markSigned(client, assignmentId, memberId, signature, terms);
        } else {
          const existing = await client.query<{ id: string | number; status: string }>(
            `SELECT id, status FROM participant_contract_assignments WHERE contract_id = $1 AND member_id = $2 FOR UPDATE`,
            [signature.contract_id, memberId]
          );
          assignmentId = Number(existing.rows[0].id);
          if (existing.rows[0].status === "pending" && signature.signer_member_id === memberId) {
            await markSigned(client, assignmentId, memberId, signature, terms);
          }
        }
        await client.query(
          `UPDATE order_agreement_signatures SET assignment_id = $2, enrollment_terms = $3::jsonb WHERE id = $1`,
          [signature.id, assignmentId, JSON.stringify(terms)]
        );
      }
    }
    await client.query("RELEASE SAVEPOINT checkout_agreements");
    return found.rows.length;
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT checkout_agreements").catch(() => undefined);
    console.error("[contracts] could not settle the agreement signed at checkout", {
      orderId,
      memberId,
      error: error instanceof Error ? error.message : String(error),
    });
    return 0;
  }
}

/* ── The record ──────────────────────────────────────────────────────────── */

function utc(value: string): string {
  return `${new Date(value).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

/**
 * A date as the buyer reads it: local to the zone captured at checkout, with the
 * stored UTC instant beside it. A record with no zone prints UTC alone, as it did
 * when it was signed. The replace is for the thin spaces ICU puts before "PM",
 * which the standard PDF fonts cannot draw.
 */
export function printedMoment(value: string, timeZone?: string): string {
  const instant = utc(value);
  if (!timeZone) return instant;
  try {
    const local = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "long", timeStyle: "long" })
      .format(new Date(value))
      .replace(/[\u00a0\u202f]/g, " ");
    return `${local} (${timeZone}); ${instant}`;
  } catch {
    return instant;
  }
}

/**
 * The refund deadline as a buyer reads it. An offer with an end-of-day rule states
 * that rule's own date and zone, whatever zone the buyer was in. Any other offer
 * prints as it always has.
 */
export function printedRefundDeadline(terms: EnrollmentTerms): string {
  if (!terms.refundDeadline) return "";
  const zone = terms.refundDeadlineTimeZone;
  if (!zone) return printedMoment(terms.refundDeadline, terms.timeZone);
  try {
    const date = new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "long" }).format(new Date(terms.refundDeadline));
    return `${date} at 11:59 p.m. ${timeZoneLabel(zone)}`;
  } catch {
    return printedMoment(terms.refundDeadline, terms.timeZone);
  }
}

function recordedRefundDeadline(terms: EnrollmentTerms): string {
  if (!terms.refundDeadline) return terms.refundDeadlineRule ?? "";
  const printed = printedRefundDeadline(terms);
  return terms.refundDeadlineTimeZone && !printed.endsWith(" UTC") ? `${printed}; ${utc(terms.refundDeadline)}` : printed;
}

/** The enrollment record as label/value lines, for any PDF. */
export function enrollmentTermLines(terms: EnrollmentTerms): Array<[string, string]> {
  const lines: Array<[string, string]> = [
    ["Program", terms.offerTitle],
    ["Payment option", terms.paymentOption],
    ["Program term", terms.programTerm],
    ["Start date", terms.enrollmentStart ? printedMoment(terms.enrollmentStart, terms.timeZone) : ""],
    ["End date", terms.enrollmentEnd ? printedMoment(terms.enrollmentEnd, terms.timeZone) : ""],
    ["Total investment", terms.totalInvestment],
    ["Payment arrangement", terms.paymentArrangement],
    ["Due at enrollment", terms.dueToday],
    ["Remaining obligations", terms.remainingObligations],
    ["Further payment terms", terms.obligationsNote],
    ["Order total", terms.charged ? `${terms.charged.total} (subtotal ${terms.charged.subtotal}, discount ${terms.charged.discount}${terms.charged.couponCode ? ` with code ${terms.charged.couponCode}` : ""}, tax ${terms.charged.tax})` : ""],
    ["Included benefits", terms.includedBenefits],
    ["Refund terms", terms.refundTerms],
    ["Refund deadline", recordedRefundDeadline(terms)],
  ];
  return lines.filter(([, value]) => value !== "");
}

/** One signature's full record as a PDF: who, what, when, and the terms accepted. */
export function renderSigningRecord(signature: SignatureRow): Promise<Buffer> {
  return renderSigningRecordPdf({
    title: signature.contract_title,
    versionLabel: `Agreement version ${signature.contract_id}`,
    pdfSha256: signature.pdf_sha256,
    signedName: signature.signed_name,
    signedEmail: signature.signed_email,
    signedAt: new Date(signature.signed_at),
    signedAtNote: "before payment",
    orderNumber: signature.order_id === null || signature.order_id === undefined ? "Unavailable" : String(signature.order_id),
    disclosureVersion: signature.disclosure_version,
    signerIp: signature.signer_ip || "Unavailable",
    signerUserAgent: signature.signer_user_agent || "Unavailable",
    disclosureText: signature.disclosure_text,
    intentText: signature.intent_text,
    // The boxes ticked at checkout (investment acknowledgment, payment
    // authorization), word for word as shown, with when each was accepted.
    enrollment: [
      ...enrollmentTermLines(signature.enrollment_terms),
      ...(Array.isArray(signature.checkout_acknowledgments) ? signature.checkout_acknowledgments : []).map(
        (box): [string, string] => [
          `Acknowledged at checkout (${box.key ?? ""} v${box.version ?? ""}, ${box.acceptedAt ? new Date(box.acceptedAt).toISOString() : "time unavailable"})`,
          box.text ?? "",
        ]
      ),
    ],
    evidenceSha256: signature.evidence_sha256,
    evidenceLabel: "Record hash",
  });
}

export async function loadSignature(id: number): Promise<SignatureRow | null> {
  const found = await pool.query<SignatureRow>(
    `SELECT s.*, o.checkout_acknowledgments FROM order_agreement_signatures s LEFT JOIN orders o ON o.id = s.order_id WHERE s.id = $1`,
    [id]
  );
  return found.rows[0] ?? null;
}

const MAX_ATTACHED_PDF_BYTES = 10 * 1024 * 1024;

/**
 * Sends the member their copy: the agreement they signed and its signing record.
 * Call after COMMIT. Best effort, and silent under Stripe test keys, like purchase
 * delivery. The copy also waits on their Contracts page.
 */
export async function emailSignedAgreementCopies(orderId: number): Promise<void> {
  if (stripeTestMode()) return;
  try {
    const found = await pool.query<SignatureRow & { storage_ref: string; member_id: number | null }>(
      `SELECT s.*, c.storage_ref, o.member_id, o.checkout_acknowledgments
         FROM order_agreement_signatures s
         JOIN participant_contracts c ON c.id = s.contract_id
         JOIN orders o ON o.id = s.order_id
        WHERE s.order_id = $1 AND s.copy_emailed_at IS NULL
        ORDER BY s.id`,
      [orderId]
    );
    for (const signature of found.rows) {
      const attachments: MailAttachment[] = [];
      const original = await readContractSource(signature.storage_ref, MAX_ATTACHED_PDF_BYTES).catch(() => null);
      if (original) attachments.push({ filename: `${signature.contract_title}.pdf`, content: original.toString("base64"), contentType: "application/pdf", encoding: "base64" });
      const record = await renderSigningRecord(signature);
      attachments.push({ filename: "Signing record.pdf", content: record.toString("base64"), contentType: "application/pdf", encoding: "base64" });

      const url = `${env.publicSiteUrl}${MEMBER_CONTRACTS_PATH}`;
      const printedDeadline = printedRefundDeadline(signature.enrollment_terms);
      const deadline = printedDeadline ? `Refund deadline: ${printedDeadline}.` : "";
      const intro = `Here is your copy of ${signature.contract_title}, which you signed when you enrolled in ${signature.offer_title}. The signing record shows the payment terms you accepted.`;
      const outcome = await sendMail({
        topic: "contract_signed_copy",
        sourceId: Number(signature.id),
        memberId: signature.member_id,
        to: signature.signed_email,
        subject: `Your signed agreement: ${signature.contract_title}`,
        text: [`Hi ${signature.signed_name},`, "", intro, ...(deadline ? ["", deadline] : []), "", `You can find it any time in your account: ${url}`, "", "If you have any questions, just reply to this email."].join("\n"),
        html: [
          `<p>Hi ${escapeHtml(signature.signed_name)},</p>`,
          `<p>${escapeHtml(intro)}</p>`,
          ...(deadline ? [`<p>${escapeHtml(deadline)}</p>`] : []),
          `<p>You can find it any time in <a href="${escapeHtml(url)}">your account</a>.</p>`,
          `<p>If you have any questions, just reply to this email.</p>`,
        ].join("\n"),
        attachments,
      });
      if (outcome.sent) await pool.query(`UPDATE order_agreement_signatures SET copy_emailed_at = now() WHERE id = $1`, [signature.id]);
    }
  } catch (error) {
    console.error("[contracts] could not email the signed agreement", {
      orderId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
