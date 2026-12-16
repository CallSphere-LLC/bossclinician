import { describe, expect, it } from "vitest";
import { sendingState } from "./SequenceSendingControls";

const base = { status: "draft", slug: "s", importKey: null, importApprovedAt: null };

describe("sendingState", () => {
  it("offers Start sending on a new sequence, in plain words", () => {
    const s = sendingState(base);
    expect(s).toMatchObject({ action: "start", buttonLabel: "Start sending", headline: "Not sending yet." });
  });

  it("offers Pause while sending and says how many are part-way through", () => {
    const s = sendingState({ ...base, status: "active" }, 1);
    expect(s.action).toBe("pause");
    expect(s.detail).toContain("1 person is part-way through");
  });

  it("offers Resume (not Start) on a paused sequence", () => {
    const s = sendingState({ ...base, status: "paused" }, 3);
    expect(s).toMatchObject({ action: "resume", buttonLabel: "Resume sending" });
    expect(s.detail).toContain("3 people are waiting");
  });

  it("asks for approval on an unapproved import, then behaves like any sequence", () => {
    expect(sendingState({ ...base, importKey: "k" }).action).toBe("approve");
    expect(sendingState({ ...base, importKey: "k", importApprovedAt: "2026-12-16" }).action).toBe("start");
  });

  it("never offers to switch the retired C1-C3 reminders back on", () => {
    expect(sendingState({ ...base, slug: "club-bonus-reminders", status: "paused" }).action).toBeNull();
    expect(sendingState({ ...base, slug: "club-bonus-reminders", status: "active" }).action).toBe("pause");
  });
});
