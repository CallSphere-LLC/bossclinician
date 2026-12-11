import { describe, expect, it, vi, beforeEach } from "vitest";

const transportSend = vi.hoisted(() => vi.fn());
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: (...a: unknown[]) => transportSend(...a) }) },
}));
vi.mock("../db/pool", () => ({ pool: { query: vi.fn(async () => ({ rows: [{ id: "1" }] })) } }));
vi.mock("./recipientGuard", () => ({ assertRecipientAllowed: () => undefined }));
vi.mock("./sesValidation", () => ({ assertDeliverableRecipient: async () => undefined }));
vi.mock("../config/env", () => ({
  env: {
    nodeEnv: "test",
    publicSiteUrl: "https://www.bossclinician.com",
    smtp: { host: "h", port: 587, user: "u", pass: "p", from: "f@example.com", replyTo: "" },
    ses: { transactionalConfigSet: "", marketingConfigSet: "", snsTopicArn: "" },
  },
}));

import { sendMail, sendMailStrict } from "./mailer";
import { SIGNATURE_NAME } from "./brandShell";

const count = (hay: string, needle: string) => hay.split(needle).length - 1;

describe("mailer branding", () => {
  beforeEach(() => {
    transportSend.mockReset();
    transportSend.mockResolvedValue({ response: "250 Ok 0100019a1b2c3d4e-aaaa", messageId: "x" });
  });

  it("frames a plain html email once, with one signature, and keeps the text part byte-for-byte", async () => {
    const text = "Hi Sample,\n\nYour receipt is below.\n\n— Yvette";
    await sendMail({ to: "a@example.com", subject: "Receipt", text, html: "<p>Hi Sample,</p><p>Your receipt is below.</p><p>— Yvette</p>" });
    const sent = transportSend.mock.calls[0][0];
    expect(sent.text).toBe(text);
    expect(count(sent.html, "<html")).toBe(1);
    expect(count(sent.html, SIGNATURE_NAME)).toBe(1);
  });

  it("converts a text-only send into branded html", async () => {
    await sendMail({ to: "a@example.com", subject: "S", text: "Line one.\n\nLine <two>." });
    const sent = transportSend.mock.calls[0][0];
    expect(sent.html).toContain('data-bc-shell="1"');
    expect(sent.html).toContain("Line &lt;two&gt;.");
    expect(sent.text).toBe("Line one.\n\nLine <two>.");
  });

  it("does not wrap an html document that is already a full document", async () => {
    const doc = "<!doctype html><html data-bc-shell=\"1\"><body><p>Club</p></body></html>";
    await sendMail({ to: "a@example.com", subject: "S", text: "Club", html: doc });
    expect(transportSend.mock.calls[0][0].html).toBe(doc);
  });

  it("strict sends pass caller html through untouched (marketing is never re-framed)", async () => {
    await sendMailStrict({ to: "a@example.com", subject: "S", text: "t", html: "<div>composer</div>" });
    expect(transportSend.mock.calls[0][0].html).toBe("<div>composer</div>");
  });
});
