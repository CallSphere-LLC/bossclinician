/**
 * realtime-protocol.ts — the Realtime API (gpt-realtime-2.1) behind the same
 * interface as `LiveProtocol`.
 *
 * The session layer already speaks Realtime-shaped events (that is what
 * `LiveProtocol` translates GPT-Live INTO), so most events pass straight
 * through. What this class adds is the one rule the Realtime API enforces and
 * the session layer does not: only one response may be in flight. A tool
 * output, or a typed turn, that asks for `response.create` while the model is
 * still answering — or while another tool from the same response is still
 * running — is held until `response.done` and then sent once.
 *
 * Event names are from developers.openai.com/api/docs/guides/realtime-conversations
 * and /realtime-transcription: `session.created`, `response.created`,
 * `response.function_call_arguments.done` (call_id, name, arguments),
 * `response.done`, `response.output_audio_transcript.delta|done`,
 * `conversation.item.input_audio_transcription.completed`.
 */
export class RealtimeProtocol {
  started = false;
  closed = false;
  closing = false;
  usageSeconds: number | null = null;
  private active = false;
  private wantResponse = false;
  private pending = new Set<string>();
  private completed = new Set<string>();
  private wire: (event: any) => void;
  private emit: (event: any) => void;
  constructor(wire: (event: any) => void, emit: (event: any) => void) {
    this.wire = wire;
    this.emit = emit;
  }

  send(event: any) {
    if (!this.started || this.closed || this.closing) return;
    if (event.type === "conversation.item.create" && event.item?.type === "function_call_output") {
      const id = event.item.call_id;
      if (!this.pending.has(id) || this.completed.has(id)) return;
      this.pending.delete(id);
      this.completed.add(id);
      this.wire(event);
      return;
    }
    if (event.type === "response.create") {
      this.wantResponse = true;
      this.flushResponse();
      return;
    }
    this.wire(event);
  }

  private flushResponse() {
    if (!this.wantResponse || this.active || this.pending.size > 0 || this.closed || this.closing) return;
    this.wantResponse = false;
    this.active = true;
    this.wire({ type: "response.create" });
  }

  receive(event: any) {
    switch (event.type) {
      case "session.created":
        this.started = true;
        // The session layer waits for GPT-Live's name for "ready".
        this.emit({ type: "session.started", realtime: true, session: event.session });
        return;
      case "response.created":
        this.active = true;
        break;
      case "response.function_call_arguments.done":
        if (this.closing || this.closed) return;
        if (this.pending.has(event.call_id) || this.completed.has(event.call_id)) return;
        this.pending.add(event.call_id);
        break;
      case "response.done":
        this.active = false;
        this.emit(event);
        this.flushResponse();
        return;
    }
    this.emit(event);
  }

  /** Nothing is buffered here: transcripts arrive whole from the provider. */
  flush() {}
}
