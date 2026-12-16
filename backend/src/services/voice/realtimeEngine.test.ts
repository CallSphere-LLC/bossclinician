import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../config/env", () => ({ env: { openai: { baseUrl: "https://provider.test/v1", apiKey: "test-only" } }, voiceEnabled: () => true }));
vi.mock("./sessionStore", () => ({ endSession: vi.fn() }));
import { exchangeOffer, hangupPath, realtimeCallId } from "./liveSession";
import { realtimeSessionConfig, voiceEngine, voiceModel } from "./liveConfig";

const SDP = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("voice engine selection", () => {
  it("defaults to the Realtime API on gpt-realtime-2.1, with live as a one-env rollback", () => {
    expect(voiceEngine()).toBe("realtime");
    expect(voiceModel()).toBe("gpt-realtime-2.1");
    vi.stubEnv("VOICE_ENGINE", "live");
    expect(voiceEngine()).toBe("live");
    expect(voiceModel()).toBe("gpt-6.3-astra");
  });
  it("builds the documented realtime session: type, model, voice, caller transcription, surface rules", () => {
    const config = realtimeSessionConfig({ surface: "admin", voice: "marin" }) as Record<string, any>;
    expect(config).toMatchObject({ type: "realtime", model: "gpt-realtime-2.1", audio: { input: { transcription: { model: "gpt-live-transcribe" } }, output: { voice: "marin" } } });
    expect(config.instructions).toContain("website_text");
    vi.stubEnv("OPENAI_REALTIME_MODEL", "gpt-realtime-2.1-mini");
    expect((realtimeSessionConfig({ surface: "public" }) as { model: string }).model).toBe("gpt-realtime-2.1-mini");
  });
});

describe("realtime SDP broker", () => {
  it("posts sdp + session as multipart to /realtime/calls and reads the call id from Location", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(SDP, { status: 201, headers: { Location: "/v1/realtime/calls/rtc_abc12345" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await exchangeOffer({ sdp: SDP, surface: "admin", voice: "marin" });
    expect(result).toMatchObject({ ok: true, answer: SDP, sessionId: "rtc_abc12345", engine: "realtime" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://provider.test/v1/realtime/calls");
    const form = init.body as FormData;
    expect(form.get("sdp")).toBe(SDP);
    expect(JSON.parse(String(form.get("session")))).toMatchObject({ type: "realtime", model: "gpt-realtime-2.1" });
    expect(init.redirect).toBe("error");
  });
  it("repeats the provider's refusal rather than flattening it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: { message: "model not found" } }, { status: 404 })));
    expect(await exchangeOffer({ sdp: SDP, surface: "public" })).toMatchObject({ ok: false, status: 502, error: expect.stringContaining("model not found") });
  });
  it("still brokers GPT-Live when VOICE_ENGINE=live", async () => {
    vi.stubEnv("VOICE_ENGINE", "live");
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ session: { id: "sess_12345678" }, transport: { sdp: SDP } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await exchangeOffer({ sdp: SDP, surface: "public" })).toMatchObject({ ok: true, sessionId: "sess_12345678" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://provider.test/v1/live/sessions");
  });
  it("hangs up on the right provider path", () => {
    expect(hangupPath("realtime", "rtc_1")).toBe("/realtime/calls/rtc_1/hangup");
    expect(hangupPath("live", "s_1")).toBe("/live/sessions/s_1/hangup");
    expect(realtimeCallId("https://api.openai.com/v1/realtime/calls/rtc_abcdef12")).toBe("rtc_abcdef12");
    expect(realtimeCallId("")).toBeNull();
  });
});
