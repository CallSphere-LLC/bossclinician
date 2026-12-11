import { describe, expect, it, vi, beforeEach } from "vitest";

const transportSend = vi.hoisted(() => vi.fn());
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: (...a: unknown[]) => transportSend(...a) }) },
}));
vi.mock("../db/pool", () => ({ pool: { query: vi.fn() } }));
vi.mock("./recipientGuard", () => ({ assertRecipientAllowed: () => undefined }));
vi.mock("./sesValidation", () => ({ assertDeliverableRecipient: async () => undefined }));

const smtp = vi.hoisted(() => ({
  host: "email-smtp.us-east-1.amazonaws.com",
  port: 587,
  user: "u",
  pass: "p",
  from: "Yvette <yvette@mail.example.com>",
  replyTo: "",
}));
vi.mock("../config/env", () => ({
  env: { nodeEnv: "test", smtp, ses: { transactionalConfigSet: "", marketingConfigSet: "", snsTopicArn: "" } },
}));

import { sendMailStrict } from "./mailer";

describe("SMTP_REPLY_TO default", () => {
  beforeEach(() => {
    transportSend.mockReset();
    transportSend.mockResolvedValue({ response: "250 Ok 0100019a1b2c3d4e-aaaa", messageId: "x" });
  });

  it("leaves Reply-To unset when neither the caller nor the env gives one", async () => {
    smtp.replyTo = "";
    await sendMailStrict({ to: "a@example.com", subject: "s", text: "t" });
    expect(transportSend.mock.calls[0][0].replyTo).toBeUndefined();
  });

  it("uses the env default when the caller gives none", async () => {
    smtp.replyTo = "yvette@example.com";
    await sendMailStrict({ to: "a@example.com", subject: "s", text: "t" });
    expect(transportSend.mock.calls[0][0].replyTo).toBe("yvette@example.com");
  });

  it("keeps the caller's Reply-To over the env default", async () => {
    smtp.replyTo = "yvette@example.com";
    await sendMailStrict({ to: "a@example.com", subject: "s", text: "t", replyTo: "guest@example.com" });
    expect(transportSend.mock.calls[0][0].replyTo).toBe("guest@example.com");
  });
});
