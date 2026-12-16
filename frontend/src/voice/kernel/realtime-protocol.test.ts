import { describe, expect, it } from "vitest";
import { RealtimeProtocol } from "./realtime-protocol";
import { realtimeToolsUpdate } from "./live-session.client";

function setup() {
  const wired: any[] = []; const emitted: any[] = [];
  const p = new RealtimeProtocol((e) => wired.push(e), (e) => emitted.push(e));
  return { p, wired, emitted };
}

describe("Realtime protocol (gpt-realtime-2.1)", () => {
  it("reports ready on session.created and sends nothing before it", () => {
    const { p, wired, emitted } = setup();
    p.send({ type: "response.create" });
    expect(wired).toEqual([]);
    p.receive({ type: "session.created", session: {} });
    expect(emitted[0]).toMatchObject({ type: "session.started", realtime: true });
  });

  it("holds response.create until every tool of the response has answered and the response is done", () => {
    const { p, wired, emitted } = setup();
    p.receive({ type: "session.created" });
    p.receive({ type: "response.created" });
    p.receive({ type: "response.function_call_arguments.done", call_id: "a", name: "navigate_to", arguments: "{}" });
    p.receive({ type: "response.function_call_arguments.done", call_id: "b", name: "read_current_page", arguments: "{}" });
    expect(emitted.filter((e) => e.type === "response.function_call_arguments.done")).toHaveLength(2);
    p.send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: "a", output: "ok" } });
    p.send({ type: "response.create" });
    p.receive({ type: "response.done" });
    expect(wired.filter((e) => e.type === "response.create")).toHaveLength(0);
    p.send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: "b", output: "ok" } });
    p.send({ type: "response.create" });
    expect(wired.filter((e) => e.type === "response.create")).toHaveLength(1);
    // A duplicate output for an answered call is dropped.
    p.send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: "b", output: "again" } });
    expect(wired.filter((e) => e.item?.call_id === "b")).toHaveLength(1);
  });

  it("passes captions and user turns straight through", () => {
    const { p, wired, emitted } = setup();
    p.receive({ type: "session.created" });
    p.receive({ type: "conversation.item.input_audio_transcription.completed", item_id: "i1", transcript: "Hello" });
    p.receive({ type: "response.output_audio_transcript.delta", item_id: "o1", delta: "Hi" });
    expect(emitted.map((e) => e.type)).toEqual(expect.arrayContaining(["conversation.item.input_audio_transcription.completed", "response.output_audio_transcript.delta"]));
    p.send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] } });
    p.send({ type: "response.create" });
    expect(wired.map((e) => e.type)).toEqual(["conversation.item.create", "response.create"]);
  });

  it("stops dispatching tools once closing", () => {
    const { p, emitted } = setup();
    p.receive({ type: "session.created" });
    p.closing = true;
    p.receive({ type: "response.function_call_arguments.done", call_id: "x", name: "navigate_to", arguments: "{}" });
    expect(emitted.some((e) => e.type === "response.function_call_arguments.done")).toBe(false);
  });

  it("installs the browser's tools with the documented session.update shape", () => {
    const update = realtimeToolsUpdate({ instructions: "Be candid", tools: [{ name: "website_text", description: "d", parameters: { type: "object" }, execute: () => null }] });
    expect(update).toEqual({ type: "realtime", instructions: "Be candid", tool_choice: "auto", tools: [{ type: "function", name: "website_text", description: "d", parameters: { type: "object" } }] });
  });
});
