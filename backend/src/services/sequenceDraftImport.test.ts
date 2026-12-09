import { describe, expect, it } from "vitest";
import { RICH_EMAIL } from "../email/richEmail";
import { parseSequenceDraftSource } from "./sequenceDraftImport";

const draft = {
  format: "proposed-campaign-source-v1",
  status: "draft",
  sequenceName: "Training campaign",
  ownerInstructions: ["Wait for confirmed registration."],
  messages: [
    { key: "follow-up", order: 2, subject: "Follow-up", bodyMarkdown: "Thanks" },
    {
      key: "welcome", order: 1, subject: "Hi {{first_name}}",
      bodyHtml: '<p>Hello {{first_name}}</p><a href="https://example.com/">Open</a>',
      sendInstruction: "Immediately after registration",
    },
  ],
};

describe("sequence draft import", () => {
  it("keeps message identity and timing instructions and uses the sequence personalization field", () => {
    const source = parseSequenceDraftSource(draft);
    expect(source.messages.map(message => message.key)).toEqual(["welcome", "follow-up"]);
    expect(source.messages[0]).toMatchObject({
      subject: "Hi {{firstName}}",
      bodyMd: RICH_EMAIL + '<p>Hello {{firstName}}</p><a href="https://example.com/">Open</a>',
      sendInstruction: "Immediately after registration",
    });
    expect(source.ownerInstructions).toEqual(draft.ownerInstructions);
    expect(parseSequenceDraftSource(draft).campaignKey).toBe(source.campaignKey);
  });

  it("rejects active sources and repeated keys or positions", () => {
    expect(() => parseSequenceDraftSource({ ...draft, status: "active" })).toThrow("draft");
    const [a, b] = draft.messages;
    expect(() => parseSequenceDraftSource({ ...draft, messages: [a, { ...b, key: a.key }] })).toThrow("unique key");
    expect(() => parseSequenceDraftSource({ ...draft, messages: [a, { ...b, order: a.order }] })).toThrow("unique order");
  });

  it("reports unsupported personalization before saving any draft", () => {
    const message = { ...draft.messages[0], bodyMarkdown: "Hi {{courseName}}" };
    expect(() => parseSequenceDraftSource({ ...draft, messages: [message] })).toThrow("courseName");
  });
});
