import { describe, expect, it, vi } from "vitest";

vi.mock("../../db/pool", () => ({ pool: { query: vi.fn() } }));

import { napMismatchReasons, parseResponsesOutput, scoreAnswer } from "./citations";

describe("napMismatchReasons", () => {
  const canonical = { name: "Example Coaching", address: "100 Main St, Springfield, IL 62701", phone: "(555) 010-2030" };

  it("passes a listing that matches", () => {
    expect(
      napMismatchReasons(
        { name: "Example Coaching LLC", address: "100 Main Street, Springfield IL 62701", phone: "+1 555-010-2030" },
        canonical,
      ),
    ).toEqual([]);
  });

  it("names each field that differs", () => {
    const reasons = napMismatchReasons({ name: "Other Co", address: "12 Elm St, 99999", phone: "555 999 0000" }, canonical);
    expect(reasons).toHaveLength(4);
    const all = reasons.join(" ");
    expect(all).toMatch(/name/);
    expect(all).toMatch(/62701/);
    expect(all).toMatch(/street number 100/);
    expect(all).toMatch(/phone/);
  });

  it("skips fields that were not recorded or are unknown in settings", () => {
    expect(napMismatchReasons({ name: null, address: "anything", phone: "1" }, { name: "", address: "", phone: "" })).toEqual([]);
  });
});

describe("parseResponsesOutput + scoreAnswer", () => {
  const output = [
    {
      type: "web_search_call",
      action: {
        type: "search",
        query: "q",
        sources: [
          { type: "url", url: "https://www.example.com/blog/x" },
          { type: "url", url: "https://other.test/a" },
        ],
      },
    },
    {
      type: "message",
      content: [
        {
          type: "output_text",
          text: "Try Example Coaching for this.",
          annotations: [
            { type: "url_citation", url: "https://sub.example.com/page", title: "t" },
            { type: "url_citation", url: "https://other.test/a" },
          ],
        },
      ],
    },
  ];

  it("collects text, de-duplicated source URLs and whether a search ran", () => {
    const parsed = parseResponsesOutput(output);
    expect(parsed.text).toBe("Try Example Coaching for this.");
    expect(parsed.searched).toBe(true);
    expect(parsed.sourceUrls).toEqual([
      "https://www.example.com/blog/x",
      "https://other.test/a",
      "https://sub.example.com/page",
    ]);
  });

  it("counts a citation only for URLs on our host and a mention only for brand terms", () => {
    const s = scoreAnswer(parseResponsesOutput(output), "example.com", ["Example Coaching"]);
    expect(s.cited).toBe(true);
    expect(s.citedUrls).toEqual(["https://www.example.com/blog/x", "https://sub.example.com/page"]);
    expect(s.mentioned).toBe(true);
    expect(s.sourceHosts).toEqual(["example.com", "other.test", "sub.example.com"]);

    const none = scoreAnswer(
      parseResponsesOutput([{ type: "message", content: [{ type: "output_text", text: "nothing" }] }]),
      "example.com",
      ["Example Coaching"],
    );
    expect(none).toMatchObject({ cited: false, mentioned: false, citedUrls: [] });
  });

  it("tolerates junk", () => {
    expect(parseResponsesOutput(null)).toEqual({ text: "", sourceUrls: [], searched: false });
  });
});
