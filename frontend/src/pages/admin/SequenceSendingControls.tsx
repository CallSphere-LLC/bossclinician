import { useEffect, useState } from "react";
import { BadgeCheck, Pause, Play, Repeat } from "lucide-react";
import { toast } from "sonner";
import { marketingApi, type Sequence, type TakeoverPlan } from "@/lib/marketingApi";
import { Button, Card, selectStyles } from "@/pages/admin/ui/primitives";
import { Modal } from "@/pages/admin/ui/Dialog";
import { friendlyError } from "@/pages/admin/ui/friendly";

type Confirm = (options: { title: string; description?: string; confirmLabel?: string; destructive?: boolean }) => Promise<boolean>;

export type SendingAction = "approve" | "start" | "resume" | "pause" | null;

export interface SendingState {
  /** One plain sentence: is it sending, and what that means. */
  headline: string;
  detail: string;
  tone: "on" | "off" | "waiting";
  action: SendingAction;
  buttonLabel: string;
}

/** What the owner sees and can press, for any sequence. Pure, so it is tested. */
export function sendingState(
  sequence: Pick<Sequence, "status" | "slug" | "importKey" | "importApprovedAt">,
  activeCount = 0,
): SendingState {
  const waiting = activeCount === 1 ? "1 person is" : `${activeCount} people are`;
  if (sequence.importKey && !sequence.importApprovedAt) {
    return {
      headline: "Not sending: this imported campaign is waiting for your approval.",
      detail: "Read the emails and the campaign instructions below. When you are happy, approve it. Approving does not send anything; you start sending afterwards.",
      tone: "waiting", action: "approve", buttonLabel: "Approve campaign",
    };
  }
  if (sequence.slug === "club-bonus-reminders") {
    return {
      headline: sequence.status === "active" ? "Sending." : "Off: these reminders were retired with the Club launch.",
      detail: "The Ramp-Up Rate Formula now comes with every Club purchase, so the deadline reminders stay off.",
      tone: "off", action: sequence.status === "active" ? "pause" : null, buttonLabel: "Pause sending",
    };
  }
  if (sequence.status === "active") {
    return {
      headline: "Sending.",
      detail: `New sign-ups are added and emails go out on schedule. ${waiting} part-way through.`,
      tone: "on", action: "pause", buttonLabel: "Pause sending",
    };
  }
  if (sequence.status === "paused") {
    return {
      headline: "Paused: nothing is going out.",
      detail: activeCount > 0
        ? `Nobody new is added. ${waiting} waiting where they stopped and carry on from the next email when you resume.`
        : "Nobody new is added and no emails go out until you resume.",
      tone: "off", action: "resume", buttonLabel: "Resume sending",
    };
  }
  return {
    headline: "Not sending yet.",
    detail: "Nobody is added and no emails go out until you press Start sending.",
    tone: "waiting", action: "start", buttonLabel: "Start sending",
  };
}

const SETTING_NAMES: Record<string, string> = {
  use_contact_timezone: "Send at each person's local time",
  exit_on_purchase: "Stop on any purchase",
  sales_start_position: "Sales emails start at",
  enabled: "Switched on",
  skip_rules: "Skip rules",
  from_name: "From name",
};

const show = (value: unknown) =>
  value === true ? "yes" : value === false ? "no" : value === null || value === "" ? "(none)" : typeof value === "object" ? JSON.stringify(value) : String(value);

export default function SequenceSendingControls({
  sequence, activeCount, confirm, onChanged,
}: {
  sequence: Sequence;
  activeCount: number;
  confirm: Confirm;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [takeoverOpen, setTakeoverOpen] = useState(false);
  const mayReplace = Boolean(sequence.importKey && !sequence.replacedSequenceId && sequence.status !== "active");
  // A live sequence with the same emails: this campaign should take over from
  // it, never start beside it (people would get both).
  const [twin, setTwin] = useState<{ id: number; name: string; status: string; active: number } | null>(null);
  useEffect(() => {
    if (!mayReplace) { setTwin(null); return; }
    marketingApi.takeoverCandidates(sequence.id).then((rows) => setTwin(rows[0] ?? null)).catch(() => setTwin(null));
  }, [sequence.id, mayReplace]);
  const base = sendingState(sequence, activeCount);
  const canTakeOver = Boolean(mayReplace && sequence.importApprovedAt && twin);
  const state: SendingState = twin && base.action !== "approve" && base.action !== "pause"
    ? {
        ...base,
        headline: `Not sending from here: the same emails are going out from "${twin.name}".`,
        detail: `${twin.active === 1 ? "1 person is" : `${twin.active} people are`} part-way through there. Use Make this the live campaign to switch over, so nobody gets an email twice.`,
        action: null,
      }
    : twin && base.action === "approve"
      ? { ...base, detail: `${base.detail} The same emails are going out today from "${twin.name}".` }
      : base;

  async function act() {
    if (!state.action) return;
    const questions: Record<Exclude<SendingAction, null>, { title: string; description: string; confirmLabel: string; destructive?: boolean }> = {
      approve: { title: "Approve this campaign?", description: "This records that you have reviewed the emails. Nothing is sent and nobody is added until you start sending.", confirmLabel: "Yes, approve it" },
      start: { title: "Start sending this sequence?", description: "From now on, anyone who signs up through its triggers is added and emails go out on schedule.", confirmLabel: "Yes, start sending" },
      resume: { title: "Resume sending?", description: "Emails start going out again. Anyone waiting carries on from their next email. Nothing already sent is sent again.", confirmLabel: "Yes, resume" },
      pause: { title: "Pause this sequence?", description: `No emails go out and nobody new is added until you resume.${activeCount ? ` ${activeCount === 1 ? "The 1 person" : `The ${activeCount} people`} part-way through will wait where they are.` : ""}`, confirmLabel: "Yes, pause it", destructive: true },
    };
    if (!(await confirm(questions[state.action]))) return;
    setBusy(true);
    try {
      if (state.action === "approve") await marketingApi.approveImportedSequence(sequence.id);
      else await marketingApi.updateSequence(sequence.id, { status: state.action === "pause" ? "paused" : "active" });
      toast.success({ approve: "Campaign approved", start: "Sending started", resume: "Sending resumed", pause: "Sending paused" }[state.action]);
      onChanged();
    } catch (err) {
      toast.error(friendlyError(err, "sequence"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={state.tone === "on" ? "border-emerald-300 p-4" : "border-gold/30 p-4"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 text-sm" role="status">
          <p className="font-semibold text-ink">{state.headline}</p>
          <p className="mt-1 text-ink-soft">{state.detail}</p>
          {sequence.importApprovedAt && (
            <p className="mt-1 text-xs text-ink-soft">
              Approved {new Date(sequence.importApprovedAt).toLocaleString()}{sequence.importApprovedBy ? ` by ${sequence.importApprovedBy}` : ""}.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canTakeOver && (
            <Button size="sm" variant="primary" disabled={busy} onClick={() => setTakeoverOpen(true)}>
              <Repeat />
              Make this the live campaign
            </Button>
          )}
          {state.action && (
            <Button size="sm" variant={state.action === "pause" || canTakeOver ? "secondary" : "primary"} disabled={busy} onClick={() => void act()}>
              {state.action === "approve" ? <BadgeCheck /> : state.action === "pause" ? <Pause /> : <Play />}
              {state.buttonLabel}
            </Button>
          )}
        </div>
      </div>
      {takeoverOpen && (
        <TakeoverDialog sequence={sequence} onClose={() => setTakeoverOpen(false)} onDone={() => { setTakeoverOpen(false); onChanged(); }} />
      )}
    </Card>
  );
}

export function movingSentence(count: number): string {
  if (count === 0) return "Nobody is part-way through, so nobody needs to move.";
  return `${count === 1 ? "1 person" : `${count} people`} part-way through ${count === 1 ? "moves" : "move"} across and ${count === 1 ? "carries" : "carry"} on at the same email, on the same day. Nobody gets an email twice.`;
}

export function switchedOn(plan: Extract<TakeoverPlan, { state: "ready" }>): number[] {
  return plan.emailChanges.filter((c) => c.setting === "enabled" && c.to === true).map((c) => c.position);
}

function TakeoverDialog({ sequence, onClose, onDone }: { sequence: Sequence; onClose: () => void; onDone: () => void }) {
  const [candidates, setCandidates] = useState<Array<{ id: number; name: string; status: string; active: number }> | null>(null);
  const [fromId, setFromId] = useState<number | null>(null);
  const [plan, setPlan] = useState<TakeoverPlan | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    marketingApi.takeoverCandidates(sequence.id).then((rows) => {
      setCandidates(rows);
      if (rows.length === 1) setFromId(rows[0].id);
    }).catch((err) => toast.error(friendlyError(err, "sequence")));
  }, [sequence.id]);

  useEffect(() => {
    setPlan(null);
    if (fromId === null) return;
    marketingApi.previewTakeover(sequence.id, fromId).then(setPlan).catch((err) => toast.error(friendlyError(err, "sequence")));
  }, [sequence.id, fromId]);

  async function run() {
    if (fromId === null) return;
    setWorking(true);
    try {
      const result = await marketingApi.applyTakeover(sequence.id, fromId);
      toast.success(result.state === "done" ? "This was already the live campaign" : "This is now the live campaign");
      onDone();
    } catch (err) {
      toast.error(friendlyError(err, "sequence"));
    } finally {
      setWorking(false);
    }
  }

  const from = candidates?.find((c) => c.id === fromId);
  return (
    <Modal
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title="Make this the live campaign?"
      description="One step, all at once: nothing is half-done if it stops."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={working || plan?.state !== "ready"} onClick={() => void run()}>
            Yes, make this the live campaign
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {candidates === null ? (
          <p className="text-ink-soft">Looking for the campaign this replaces…</p>
        ) : candidates.length === 0 ? (
          <p className="text-ink-soft">No live sequence has the same emails as this one, so there is nothing for it to replace. Use Start sending instead.</p>
        ) : (
          <label className="block">
            <span className="font-semibold text-ink">It replaces</span>
            <select className={selectStyles + " mt-1 w-full"} value={fromId ?? ""} onChange={(e) => setFromId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Choose…</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.status === "active" ? "sending" : "paused"}, {c.active} part-way through)</option>
              ))}
            </select>
          </label>
        )}
        {plan?.state === "refused" && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
            <p className="font-semibold">This can't be done yet:</p>
            <ul className="mt-1 list-disc pl-5">{plan.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          </div>
        )}
        {plan?.state === "done" && <p className="text-ink-soft">{plan.summary}</p>}
        {plan?.state === "ready" && from && (
          <>
            <ul className="list-disc space-y-1 pl-5 text-ink">
              <li>"{sequence.name}" starts sending.</li>
              <li>"{from.name}" is paused and stops getting new sign-ups.</li>
              <li>Every sign-up route that fed "{from.name}" now feeds this campaign.</li>
              <li>{movingSentence(plan.subscriptions.filter((s) => s.status === "active" || s.status === "paused").length)}</li>
              <li>This campaign takes on the live campaign's sending rules, so sending carries on exactly as it does today.</li>
              {switchedOn(plan).length > 0 && (
                <li><strong>Email{switchedOn(plan).length > 1 ? "s" : ""} {switchedOn(plan).join(", ")} will be switched on</strong>, as {switchedOn(plan).length > 1 ? "they are" : "it is"} on the live campaign.</li>
              )}
              {plan.settingChanges.some((c) => c.setting === "use_contact_timezone") && (
                <li><strong>Send time:</strong> {plan.settingChanges.find((c) => c.setting === "use_contact_timezone")?.to ? "each person's local time" : `the sequence's own time zone (${sequence.timezone}), not each person's local time`}, as on the live campaign.</li>
              )}
            </ul>
            {(plan.settingChanges.length > 0 || plan.emailChanges.length > 0) && (
              <details open>
                <summary className="cursor-pointer font-semibold text-ink">Settings this campaign takes over ({plan.settingChanges.length + plan.emailChanges.length})</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
                  {plan.settingChanges.map((c) => <li key={c.setting}>{SETTING_NAMES[c.setting] ?? c.setting}: {show(c.from)} → {show(c.to)}</li>)}
                  {plan.emailChanges.map((c) => <li key={`${c.position}-${c.setting}`}>Email {c.position}, {SETTING_NAMES[c.setting] ?? c.setting}: {show(c.from)} → {show(c.to)}</li>)}
                </ul>
              </details>
            )}
            <details>
              <summary className="cursor-pointer font-semibold text-ink">Who moves</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
                {plan.subscriptions.map((s) => (
                  <li key={s.id}>Contact {s.contactId}: {s.nextEmail}{s.nextSendAt ? `, ${new Date(s.nextSendAt).toLocaleString()}` : ""}</li>
                ))}
              </ul>
            </details>
          </>
        )}
      </div>
    </Modal>
  );
}
