import { describe, expect, it, vi, beforeEach } from "vitest";

const lookup = vi.hoisted(() => ({ address: "", fail: false, kinds: [] as string[] }));
vi.mock("./notificationRecipients", () => ({
  notificationRecipients: async (kind: string) => {
    lookup.kinds.push(kind);
    if (lookup.fail) throw new Error("db down");
    return lookup.address;
  },
}));

type Mail = { to: string; subject: string; text: string; [key: string]: unknown };
const mail = vi.hoisted(() => ({ sent: [] as Mail[], refuse: "" }));
vi.mock("../email/mailer", () => ({
  sendMail: async (input: Mail) => {
    mail.sent.push(input);
    return input.to === mail.refuse
      ? { messageId: 1, sent: false, providerMessageId: "", error: "address is suppressed" }
      : { messageId: 1, sent: true, providerMessageId: "p", error: "" };
  },
}));

import { sendPaymentMail } from "./paymentReceiptCopy";

const receipt = {
  to: "buyer@example.com",
  subject: "Your receipt: $400.00",
  text: "Thank you.",
  html: "<p>Thank you.</p>",
  topic: "purchase_receipt",
  sourceId: 7,
  memberId: 3,
  contactId: 4,
};

describe("sendPaymentMail", () => {
  beforeEach(() => {
    lookup.address = "owner@example.com";
    lookup.fail = false;
    lookup.kinds = [];
    mail.sent = [];
    mail.refuse = "";
  });

  it("sends the customer her email unchanged and returns that outcome", async () => {
    const outcome = await sendPaymentMail(receipt);
    expect(mail.sent[0]).toEqual(receipt);
    expect(outcome.sent).toBe(true);
  });

  it("sends the owner a separate copy, logged apart from the customer", async () => {
    await sendPaymentMail(receipt);
    expect(mail.sent).toHaveLength(2);
    const copy = mail.sent[1];
    expect(copy.to).toBe("owner@example.com");
    expect(copy.subject).toBe("Copy: Your receipt: $400.00 (sent to buyer@example.com)");
    expect(copy.text).toContain("your copy of the email sent to buyer@example.com");
    expect(copy.text).toContain("Thank you.");
    expect(copy.html).toBe("<p>Thank you.</p>");
    expect(copy.topic).toBe("owner_payment_copy");
    expect(copy.sourceId).toBe(7);
    expect(copy.replyTo).toBe("buyer@example.com");
    expect(copy.memberId).toBeUndefined();
    expect(copy.contactId).toBeUndefined();
  });

  it("reads the address as an alert, so the sale switch cannot silence it", async () => {
    await sendPaymentMail(receipt);
    expect(lookup.kinds).toEqual(["alert"]);
  });

  it("tells the owner when the customer's email could not be sent", async () => {
    mail.refuse = "buyer@example.com";
    const outcome = await sendPaymentMail(receipt);
    expect(outcome.sent).toBe(false);
    expect(mail.sent[1].subject).toContain("not delivered to buyer@example.com");
    expect(mail.sent[1].text).toContain("could NOT be sent to buyer@example.com (address is suppressed)");
  });

  it("sends no copy when there is no owner address", async () => {
    lookup.address = "";
    await sendPaymentMail(receipt);
    expect(mail.sent).toHaveLength(1);
  });

  it("sends no second copy when the owner is the customer", async () => {
    lookup.address = "Buyer@Example.com";
    await sendPaymentMail(receipt);
    expect(mail.sent).toHaveLength(1);
  });

  it("still delivers and does not throw when the owner lookup fails", async () => {
    lookup.fail = true;
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const outcome = await sendPaymentMail(receipt);
    expect(outcome.sent).toBe(true);
    expect(mail.sent).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
