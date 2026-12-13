import { sendMail, type SendMailInput, type SendMailOutcome } from "../email/mailer";
import { notificationRecipients } from "./notificationRecipients";

/**
 * The owner's copy of what a customer is sent about a payment.
 *
 * Every email about money taken, returned or refused (a purchase receipt, a
 * renewal or payment plan installment, a retreat balance payment, a refund, a
 * plan paid in full, a failed payment) goes to the customer and, as a second
 * message, to the owner. Before this a plan installment taken overnight told
 * only the customer, and the owner had to look in Stripe to know it happened.
 *
 * It is a separate message and not a Bcc header on purpose. The delivery
 * webhook files every SES event under the one `email_messages` row for a
 * message id and acts on that row's address: with a Bcc, the owner's inbox
 * accepting her copy would mark the customer's receipt delivered, and a bounce
 * from either address would suppress the customer. Her copy has its own row
 * (topic `owner_payment_copy`) and its own events.
 *
 * The address is the one in Settings (falling back to NOTIFY_EMAIL), read as an
 * "alert" so the "someone buys something" switch, which governs the separate
 * new-sale summary, cannot silence a record of money moving.
 */
export const OWNER_PAYMENT_COPY_TOPIC = "owner_payment_copy";

/** The owner's version of a customer payment email. Exported for tests. */
export function ownerCopyOf(input: SendMailInput, owner: string, outcome: SendMailOutcome): SendMailInput {
  const note = outcome.sent
    ? `This is your copy of the email sent to ${input.to}.`
    : `This email could NOT be sent to ${input.to} (${outcome.error || "the send failed"}). This is your copy of it.`;
  return {
    to: owner,
    subject: `Copy: ${input.subject} (${outcome.sent ? "sent to" : "not delivered to"} ${input.to})`,
    text: `${note}\n\n${input.text}`,
    ...(input.html ? { html: input.html } : {}),
    ...(input.attachments ? { attachments: input.attachments } : {}),
    // A reply from the owner goes to the customer, not back to the site.
    replyTo: input.to,
    topic: OWNER_PAYMENT_COPY_TOPIC,
    sourceId: input.sourceId ?? null,
  };
}

/**
 * Sends a payment email to the customer, then the owner's copy of it.
 *
 * Returns the customer send's outcome, exactly as `sendMail` does. Never
 * throws: every caller has already taken or returned money, and a copy that
 * cannot be sent must not cost the customer her email or the caller its flow.
 */
export async function sendPaymentMail(input: SendMailInput): Promise<SendMailOutcome> {
  const outcome = await sendMail(input);
  try {
    const owner = (await notificationRecipients("alert")).trim();
    if (owner && input.to && owner.toLowerCase() !== input.to.trim().toLowerCase()) {
      await sendMail(ownerCopyOf(input, owner, outcome));
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[receipts] the owner copy of a payment email failed:", (err as Error).message);
  }
  return outcome;
}
