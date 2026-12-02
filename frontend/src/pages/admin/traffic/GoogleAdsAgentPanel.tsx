import { useState } from "react";
import { Check, Loader2, ScanSearch, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { Badge, Button, Input } from "@/pages/admin/ui/primitives";
import { useConfirm } from "@/pages/admin/ui/Dialog";
import { SectionCard, fmtDateTime, trafficPost, useTrafficApi, GoogleError } from "@/pages/admin/traffic/shared";
import { ACTION_LABEL, type StoredAction, type StoredRecommendation } from "@/pages/admin/traffic/GoogleAdsShared";

/**
 * The AI review + every proposed change waiting for a decision.
 *
 * Nothing here changes the live ad account until an owner or admin presses
 * Approve on one row and confirms it; the server applies exactly the stored
 * proposal and writes the audit log either way.
 */

const VERDICT_TONE = { scaling: "green", holding: "blue", wasting: "red", insufficient_data: "slate" } as const;
const RISK_TONE = { low: "slate", medium: "gold", high: "red" } as const;
const STATUS_TONE = { proposed: "gold", applying: "blue", applied: "green", failed: "red", dismissed: "slate" } as const;

export function describeAction(a: Pick<StoredAction, "type" | "params" | "campaignName">): string {
  if (a.type === "add_negative_keyword") return `Stop showing ads for "${a.params.text}" (${String(a.params.matchType ?? "PHRASE").toLowerCase()} match) in ${a.campaignName}`;
  if (a.type === "pause_campaign") return `Pause ${a.campaignName}`;
  if (a.type === "enable_campaign") return `Turn ${a.campaignName} back on`;
  return `Set ${a.campaignName}'s daily budget to $${Number(a.params.dailyBudget ?? 0).toFixed(2)}`;
}

export function ActionRow({
  action,
  canApprove,
  onChanged,
  readOnly = false,
}: {
  action: StoredAction;
  canApprove: boolean;
  onChanged: () => void;
  readOnly?: boolean;
}) {
  const [busy, setBusy] = useState<"" | "approve" | "dismiss">("");
  const [confirm, dialog] = useConfirm();
  const open = !readOnly && (action.status === "proposed" || action.status === "failed");

  async function approve() {
    const ok = await confirm({
      title: `${ACTION_LABEL[action.type]}?`,
      description: `${describeAction(action)}. This changes the live Google Ads account straight away and is recorded in the audit log.`,
      confirmLabel: "Yes, apply it",
      destructive: action.type === "pause_campaign" || action.risk === "high",
    });
    if (!ok) return;
    setBusy("approve");
    try {
      await trafficPost(`/google-ads/actions/${action.id}/approve`);
      toast.success("Applied to the Google Ads account.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Google Ads refused the change.");
    } finally {
      setBusy("");
      onChanged();
    }
  }

  async function dismiss() {
    setBusy("dismiss");
    try {
      await trafficPost(`/google-ads/actions/${action.id}/dismiss`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not dismiss that.");
    } finally {
      setBusy("");
      onChanged();
    }
  }

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline/40 px-5 py-4 last:border-b-0">
      {dialog}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink">{ACTION_LABEL[action.type]}</span>
          <Badge tone={RISK_TONE[action.risk] ?? "slate"}>{action.risk} risk</Badge>
          <Badge tone={STATUS_TONE[action.status] ?? "slate"}>{action.status}</Badge>
          {action.source === "manual" && <Badge tone="neutral">from search terms</Badge>}
        </div>
        <p className="text-sm text-ink">{describeAction(action)}</p>
        {action.rationale && <p className="text-sm text-ink-soft">{action.rationale}</p>}
        {action.estimatedImpact && <p className="text-xs text-ink-soft">Expected: {action.estimatedImpact}</p>}
        {action.result && action.status !== "proposed" &&
          (action.status === "failed" ? (
            <GoogleError raw={action.result} className="text-xs text-red-300" />
          ) : (
            <p className="text-xs text-ink-soft">Result: {action.result}</p>
          ))}
        {action.decidedBy && (
          <p className="text-xs text-ink-soft">
            {action.status === "dismissed" ? "Dismissed" : "Decided"} by {action.decidedBy} · {fmtDateTime(action.decidedAt)}
          </p>
        )}
      </div>
      {open && (
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" onClick={dismiss} disabled={busy !== ""}>
            {busy === "dismiss" ? <Loader2 className="animate-spin" /> : <X />} Dismiss
          </Button>
          {canApprove ? (
            <Button size="sm" variant={action.risk === "high" ? "danger" : "primary"} onClick={approve} disabled={busy !== ""}>
              {busy === "approve" ? <Loader2 className="animate-spin" /> : <Check />} {action.status === "failed" ? "Try again" : "Approve"}
            </Button>
          ) : (
            <span className="text-xs text-ink-soft">An owner or admin approves this</span>
          )}
        </div>
      )}
    </li>
  );
}

export function GoogleAdsAgentPanel({ days, aiAvailable }: { days: number; aiAvailable: boolean }) {
  const { user } = useAuth();
  const canApprove = user?.role === "owner" || user?.role === "admin";
  const rec = useTrafficApi<{ recommendation: StoredRecommendation | null }>("/google-ads/recommendations");
  const pending = useTrafficApi<{ actions: StoredAction[] }>("/google-ads/actions?status=proposed&limit=50");
  const history = useTrafficApi<{ actions: StoredAction[] }>("/google-ads/actions?limit=30");
  const [running, setRunning] = useState(false);
  const [question, setQuestion] = useState("");

  const reloadAll = () => {
    rec.reload();
    pending.reload();
    history.reload();
  };

  async function run(q?: string) {
    setRunning(true);
    try {
      await trafficPost("/google-ads/agent", { days, ...(q ? { question: q } : {}) });
      setQuestion("");
      reloadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The AI review failed.");
    } finally {
      setRunning(false);
    }
  }

  const r = rec.data?.recommendation ?? null;
  const recActionIds = new Set((r?.actions ?? []).map((a) => a.id));
  const otherPending = (pending.data?.actions ?? []).filter((a) => !recActionIds.has(a.id));
  const decided = (history.data?.actions ?? []).filter((a) => a.status !== "proposed");

  return (
    <div className="space-y-6">
      <SectionCard
        title="AI Ads review"
        subtitle={r ? `Last run ${fmtDateTime(r.createdAt)} · ${r.rangeDays}-day window · ${r.model}` : "Reads the numbers on this page and proposes changes you approve"}
        action={
          <Button size="sm" onClick={() => run()} disabled={running || !aiAvailable}>
            {running ? <Loader2 className="animate-spin" /> : <ScanSearch />} {r ? "Review again" : "Review my ads"}
          </Button>
        }
      >
        <div className="space-y-5 px-5 py-5">
          {!aiAvailable && <p className="text-sm text-ink-soft">The AI review needs Google Ads spend or first-party data in this range.</p>}
          {rec.error && <p className="text-sm text-red-300">{rec.error}</p>}
          {running && (
            <p className="flex items-center gap-2 text-sm text-ink-soft">
              <Loader2 className="size-4 animate-spin" /> Reviewing the account — this takes up to a minute.
            </p>
          )}
          {!r && !running && !rec.loading && (
            <p className="text-sm text-ink-soft">
              No review yet. It returns a verdict, the findings behind it, recommendations, and concrete changes — none of which
              touch the live account until an owner or admin approves them one by one.
            </p>
          )}
          {r && (
            <>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Badge tone={VERDICT_TONE[r.verdict] ?? "slate"}>{r.verdict.replace(/_/g, " ")}</Badge>
                  {r.question && <span className="truncate text-xs text-ink-soft">You asked: “{r.question}”</span>}
                </div>
                <p className="text-sm text-ink">{r.summary}</p>
                {r.answer && <p className="rounded-xl border border-hairline bg-white/[0.03] px-4 py-3 text-sm text-ink">{r.answer}</p>}
                {r.keyFindings.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">
                    {r.keyFindings.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                )}
              </div>
              {r.recommendations.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                  {r.recommendations.map((x, i) => (
                    <div key={i} className="rounded-xl border border-hairline px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={x.impact === "high" ? "green" : x.impact === "medium" ? "gold" : "slate"}>{x.impact} impact</Badge>
                        <Badge tone="neutral">{x.effort} effort</Badge>
                      </div>
                      <p className="mt-2 text-sm font-semibold text-ink">{x.title}</p>
                      <p className="mt-1 text-sm text-ink-soft">{x.rationale}</p>
                      <p className="mt-2 text-xs text-ink-soft">
                        Expected: {x.expectedOutcome} · Watch: {x.metricToWatch}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (question.trim() && !running) void run(question.trim());
            }}
          >
            <Input
              placeholder="Ask about the account — e.g. which search term is wasting the most and why?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={1000}
              aria-label="Ask the AI about your Google Ads"
            />
            <Button type="submit" variant="secondary" disabled={running || !question.trim() || !aiAvailable}>
              Ask
            </Button>
          </form>
        </div>
      </SectionCard>

      <SectionCard
        title="Proposed changes"
        subtitle={canApprove ? "Approve applies one change to the live account" : "Only an owner or admin can approve these"}
      >
        {(r?.actions ?? []).length + otherPending.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">Nothing waiting. Proposals from the AI review and the search-terms table appear here.</p>
        ) : (
          <ul>
            {[...(r?.actions ?? []).filter((a) => a.status === "proposed" || a.status === "failed" || a.status === "applying"), ...otherPending].map((a) => (
              <ActionRow key={a.id} action={a} canApprove={canApprove} onChanged={reloadAll} />
            ))}
            {(r?.actions ?? []).every((a) => a.status !== "proposed" && a.status !== "failed" && a.status !== "applying") && otherPending.length === 0 && (
              <li className="px-5 py-6 text-sm text-ink-soft">Everything from the last review has been decided.</li>
            )}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Change log" subtitle="Every approved, failed or dismissed change">
        {decided.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">No changes decided yet.</p>
        ) : (
          <ul>
            {decided.map((a) => (
              <ActionRow key={a.id} action={a} canApprove={canApprove} onChanged={reloadAll} readOnly />
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
