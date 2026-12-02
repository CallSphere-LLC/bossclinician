import { useState, type ReactNode } from "react";
import { Bot, ExternalLink, Link2, ListChecks, Pause, Play, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, Button, ErrorNotice, Field, Input, Select, Skeleton, Textarea } from "@/pages/admin/ui/primitives";
import {
  KpiTile,
  NotConnected,
  SectionCard,
  fmtDate,
  fmtDateTime,
  fmtNumber,
  fmtPct,
  trafficPost,
  trafficRequest,
  useTrafficApi,
  plural,
} from "./shared";
import { useConfirm } from "@/pages/admin/ui/Dialog";
import type { SeoStatus } from "./Seo";

/**
 * Organic search → Backlinks and AI citations (with the directory/NAP
 * citation tracker). Writes need marketing.manage on the server and are
 * audit-logged there.
 */

const numCls = "font-sans font-bold tabular-nums";

function Num({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn(numCls, className)}>{children}</span>;
}

function errorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.";
}

function patch<T>(path: string, body: unknown): Promise<T> {
  return trafficRequest<T>(path, { method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
}

function del(path: string): Promise<void> {
  return trafficRequest<void>(path, { method: "DELETE" });
}

const label = (s: string) => s.replace(/_/g, " ");

/* ============================================================= backlinks */

const BACKLINK_STATUSES = ["queued", "in_progress", "submitted", "live", "rejected", "dead"] as const;
const BACKLINK_TYPES = [
  "directory",
  "editorial",
  "podcast",
  "guest_post",
  "review_site",
  "partner",
  "social",
  "forum",
  "listing",
  "association",
  "other",
] as const;

interface Backlink {
  id: number;
  name: string;
  domain: string;
  targetUrl: string;
  liveUrl: string | null;
  domainRating: number | null;
  type: string;
  priority: number;
  status: string;
  contactUrl: string | null;
  costCents: number;
  submittedAt: string | null;
  liveAt: string | null;
  notes: string | null;
}

interface Referral {
  host: string;
  sessions: number;
  visitors: number;
  conversions: number;
  firstSeen: string;
  lastSeen: string;
  channel: string | null;
  topLanding: string | null;
  tracked: boolean;
}

interface BacklinksPayload {
  rows: Backlink[];
  summary: Record<string, { count: number; avgDr: number | null }>;
  referrals: { available: boolean; rows: Referral[] };
}

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-gold">
      {children}
      <ExternalLink className="size-3 shrink-0 opacity-60" aria-hidden="true" />
    </a>
  );
}

function NewBacklinkForm({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", domain: "", targetUrl: "", type: "directory", domainRating: "", priority: "50", contactUrl: "", notes: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus /> Add target
      </Button>
    );
  }
  return (
    <form
      className="grid w-full gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await trafficPost("/seo/backlinks", {
            name: form.name,
            domain: form.domain,
            targetUrl: form.targetUrl,
            type: form.type,
            domainRating: form.domainRating ? Number(form.domainRating) : null,
            priority: Number(form.priority) || 50,
            contactUrl: form.contactUrl || null,
            notes: form.notes || null,
          });
          setOpen(false);
          setForm({ name: "", domain: "", targetUrl: "", type: "directory", domainRating: "", priority: "50", contactUrl: "", notes: "" });
          onSaved();
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Site name"><Input required value={form.name} onChange={set("name")} /></Field>
      <Field label="Domain"><Input required value={form.domain} onChange={set("domain")} placeholder="example.org" /></Field>
      <Field label="Our page to link to"><Input required type="url" value={form.targetUrl} onChange={set("targetUrl")} placeholder="https://…" /></Field>
      <Field label="Type">
        <Select value={form.type} onChange={set("type")}>
          {BACKLINK_TYPES.map((t) => (
            <option key={t} value={t}>{label(t)}</option>
          ))}
        </Select>
      </Field>
      <Field label="Domain rating" hint="0–100, optional"><Input type="number" min={0} max={100} value={form.domainRating} onChange={set("domainRating")} /></Field>
      <Field label="Priority" hint="0–100"><Input type="number" min={0} max={100} value={form.priority} onChange={set("priority")} /></Field>
      <Field label="Contact / submit URL"><Input type="url" value={form.contactUrl} onChange={set("contactUrl")} placeholder="https://…" /></Field>
      <Field label="Notes"><Input value={form.notes} onChange={set("notes")} /></Field>
      {error && <div className="sm:col-span-2 lg:col-span-4"><ErrorNotice message={error} /></div>}
      <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
        <Button type="submit" size="sm" disabled={busy}>Save</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

function BacklinkRow({ b, onChanged }: { b: Backlink; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveUrl, setLiveUrl] = useState("");
  const [confirm, confirmDialog] = useConfirm();
  const update = async (body: Partial<{ status: string; liveUrl: string | null }>) => {
    setBusy(true);
    setError(null);
    try {
      await patch(`/seo/backlinks/${b.id}`, body);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <tr className="border-b border-hairline/40 align-top last:border-0">
      <td className="px-5 py-2.5">
        <p className="font-semibold text-ink">{b.name}</p>
        <p className="text-xs text-ink-soft">
          {b.domain} · {label(b.type)}
        </p>
        {b.notes && <p className="mt-0.5 max-w-xs truncate text-xs text-ink-soft" title={b.notes}>{b.notes}</p>}
        {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
      </td>
      <td className="px-3 py-2.5 text-right"><Num>{b.domainRating ?? "—"}</Num></td>
      <td className="px-3 py-2.5 text-right"><Num>{b.priority}</Num></td>
      <td className="px-3 py-2.5">
        <Select
          value={b.status}
          disabled={busy}
          aria-label={`Status for ${b.name}`}
          className="h-10 w-36"
          onChange={(e) => void update({ status: e.target.value })}
        >
          {BACKLINK_STATUSES.map((s) => (
            <option key={s} value={s}>{label(s)}</option>
          ))}
        </Select>
      </td>
      <td className="max-w-[14rem] px-3 py-2.5 text-xs text-ink-soft">
        {b.liveUrl ? <ExtLink href={b.liveUrl}>live link</ExtLink> : b.contactUrl ? <ExtLink href={b.contactUrl}>submit</ExtLink> : "—"}
        {b.status === "live" && !b.liveUrl && (
          <form
            className="mt-1 flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (/^https?:\/\/.+/.test(liveUrl.trim())) void update({ liveUrl: liveUrl.trim() });
              else setError("Paste the full address of the page that links here.");
            }}
          >
            <Input
              type="url"
              value={liveUrl}
              onChange={(e) => setLiveUrl(e.target.value)}
              placeholder="Live link URL"
              aria-label={`Live link for ${b.name}`}
              className="h-9 text-xs"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={busy}>
              Save
            </Button>
          </form>
        )}
        <p className="truncate" title={b.targetUrl}>→ {b.targetUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}</p>
      </td>
      <td className="px-3 py-2.5 text-xs text-ink-soft">{b.liveAt ? `live ${fmtDate(b.liveAt)}` : b.submittedAt ? `sent ${fmtDate(b.submittedAt)}` : ""}</td>
      <td className="px-5 py-2.5 text-right">
        <Button
          variant="dangerGhost"
          size="iconSm"
          aria-label={`Remove ${b.name}`}
          disabled={busy}
          onClick={async () => {
            if (!(await confirm({ title: `Remove ${b.name} from the tracker?`, confirmLabel: "Yes, remove it", destructive: true }))) return;
            try {
              await del(`/seo/backlinks/${b.id}`);
              onChanged();
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          <Trash2 />
        </Button>
        {confirmDialog}
      </td>
    </tr>
  );
}

export function BacklinksTab() {
  const data = useTrafficApi<BacklinksPayload>("/seo/backlinks?days=90");
  const d = data.data;
  if (data.error) return <ErrorNotice message={data.error} />;
  if (!d) return <Skeleton className="h-64" />;
  const count = (s: string) => d.summary[s]?.count ?? 0;
  const total = Object.values(d.summary).reduce((a, s) => a + s.count, 0);

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-ink-soft">
        Google's own link report has no API and paid link indexes are not connected, so this is an outreach tracker you
        keep up to date, plus the sites that actually sent visitors here (measured by the site's own visitor tracking).
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Live links" icon={<Link2 />} value={fmtNumber(count("live"))} hint={d.summary.live?.avgDr != null ? `avg. DR ${d.summary.live.avgDr}` : undefined} />
        <KpiTile label="Submitted" value={fmtNumber(count("submitted"))} />
        <KpiTile label="In progress / queued" value={fmtNumber(count("in_progress") + count("queued"))} />
        <KpiTile label="Referring sites (90 days)" value={d.referrals.available ? fmtNumber(d.referrals.rows.length) : "—"} hint={d.referrals.available ? "from visitor tracking" : "visitor tracking not installed yet"} />
      </div>

      <SectionCard title="Outreach tracker" subtitle={plural(total, "target")} action={<NewBacklinkForm onSaved={data.reload} />}>
        {d.rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">
            No targets yet. Add directories, podcasts, associations or partners you want a link from, then move each one
            along as you go.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
                  <th className="px-5 py-2.5 font-semibold">Site</th>
                  <th className="px-3 py-2.5 text-right font-semibold">DR</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Priority</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Link</th>
                  <th className="px-3 py-2.5 font-semibold">When</th>
                  <th className="px-5 py-2.5" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {d.rows.map((b) => (
                  <BacklinkRow key={b.id} b={b} onChanged={data.reload} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Sites sending visitors" subtitle="Last 90 days, bots excluded">
        {!d.referrals.available ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">Visitor tracking is not installed yet, so referring sites can't be listed.</p>
        ) : d.referrals.rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">No visits from other sites in the last 90 days.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
                  <th className="px-5 py-2.5 font-semibold">Site</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Sessions</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Visitors</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Conversions</th>
                  <th className="px-3 py-2.5 font-semibold">Top landing page</th>
                  <th className="px-5 py-2.5 font-semibold">Last visit</th>
                </tr>
              </thead>
              <tbody>
                {d.referrals.rows.map((r) => (
                  <tr key={r.host} className="border-b border-hairline/40 last:border-0">
                    <td className="px-5 py-2.5 text-ink">
                      {r.host}
                      {r.tracked && <Badge tone="green" className="ml-2">tracked</Badge>}
                      {r.channel && <span className="ml-2 text-xs text-ink-soft">{label(r.channel)}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(r.sessions)}</Num></td>
                    <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(r.visitors)}</Num></td>
                    <td className="px-3 py-2.5 text-right"><Num>{fmtNumber(r.conversions)}</Num></td>
                    <td className="max-w-[16rem] truncate px-3 py-2.5 text-ink-soft" title={r.topLanding ?? ""}>{r.topLanding ?? "—"}</td>
                    <td className="px-5 py-2.5 text-ink-soft">{fmtDate(r.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/* ========================================================= AI citations */

interface PromptRow {
  id: number;
  prompt: string;
  active: boolean;
  lastCheckedAt: string | null;
  lastStatus: string | null;
  lastCited: boolean | null;
  lastMentioned: boolean | null;
  lastCitedUrls: string[] | null;
  lastSourceHosts: string[] | null;
  lastAnswer: string | null;
  lastError: string | null;
  lastModel: string | null;
  checks: number;
  citedChecks: number;
}

interface AiPayload {
  configured: boolean;
  missing: string[];
  model: string;
  host: string;
  maxActivePrompts: number;
  prompts: PromptRow[];
  trend: { week: string; checks: number; cited: number; mentioned: number }[];
  topSourceHosts: { host: string; answers: number }[];
}

function PromptItem({ p, configured, onChanged }: { p: PromptRow; configured: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      if (done) setNote(done);
      onChanged();
    } catch (err) {
      setNote(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="px-5 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm text-ink", !p.active && "text-ink-soft line-through")}>{p.prompt}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
            {p.lastStatus === "ok" ? (
              <>
                <Badge tone={p.lastCited ? "green" : "slate"}>{p.lastCited ? "cited" : "not cited"}</Badge>
                <Badge tone={p.lastMentioned ? "blue" : "slate"}>{p.lastMentioned ? "named" : "not named"}</Badge>
              </>
            ) : p.lastStatus === "no_search" ? (
              <Badge tone="gold">no search ran</Badge>
            ) : p.lastStatus === "error" ? (
              <Badge tone="red">check failed</Badge>
            ) : (
              <Badge tone="slate">not checked yet</Badge>
            )}
            {p.lastCheckedAt && <span>{fmtDateTime(p.lastCheckedAt)}</span>}
            {p.checks > 0 && (
              <span>
                cited in <Num>{fmtNumber(p.citedChecks)}</Num> of <Num>{fmtNumber(p.checks)}</Num> checks
              </span>
            )}
            {(p.lastAnswer || p.lastError) && (
              <button type="button" className="font-semibold text-gold hover:underline" onClick={() => setOpen((o) => !o)}>
                {open ? "Hide answer" : "Show answer"}
              </button>
            )}
          </div>
          {open && (
            <div className="mt-2 space-y-2 rounded-xl border border-hairline bg-white/[0.03] p-3 text-xs text-ink-soft">
              {p.lastError && <p className="text-red-300">{p.lastError}</p>}
              {p.lastAnswer && <p className="whitespace-pre-wrap">{p.lastAnswer}</p>}
              {p.lastCitedUrls && p.lastCitedUrls.length > 0 && (
                <p>
                  Our pages cited:{" "}
                  {p.lastCitedUrls.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer noopener" className="mr-2 text-gold hover:underline">
                      {u.replace(/^https?:\/\/[^/]+/, "") || "/"}
                    </a>
                  ))}
                </p>
              )}
              {p.lastSourceHosts && p.lastSourceHosts.length > 0 && <p>Sources: {p.lastSourceHosts.join(", ")}</p>}
              {p.lastModel && <p>Model: {p.lastModel}</p>}
            </div>
          )}
          {note && <p className="mt-1 text-xs text-ink-soft">{note}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || !configured || !p.active}
            onClick={() => act(() => trafficPost("/seo/ai-citations/run", { promptId: p.id }), "Check queued — refresh in a minute.")}
          >
            <Bot /> Check
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            aria-label={p.active ? "Pause prompt" : "Resume prompt"}
            disabled={busy}
            onClick={() => act(() => patch(`/seo/ai-citations/prompts/${p.id}`, { active: !p.active }))}
          >
            {p.active ? <Pause /> : <Play />}
          </Button>
          <Button
            variant="dangerGhost"
            size="iconSm"
            aria-label="Delete prompt"
            disabled={busy}
            onClick={async () => {
              if (await confirm({ title: "Delete this prompt and its check history?", confirmLabel: "Yes, delete it", destructive: true })) {
                void act(() => del(`/seo/ai-citations/prompts/${p.id}`));
              }
            }}
          >
            <Trash2 />
          </Button>
          {confirmDialog}
        </div>
      </div>
    </li>
  );
}

function AiCitationsPanel({ status }: { status: SeoStatus | null }) {
  const data = useTrafficApi<AiPayload>("/seo/ai-citations");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const d = data.data;
  if (data.error) return <ErrorNotice message={data.error} />;
  if (!d) return <Skeleton className="h-64" />;
  const configured = d.configured && (status?.aiCitations.configured ?? true);

  const okChecks = d.prompts.filter((p) => p.lastStatus === "ok");
  const citedNow = okChecks.filter((p) => p.lastCited).length;
  const namedNow = okChecks.filter((p) => p.lastMentioned).length;
  const active = d.prompts.filter((p) => p.active).length;

  return (
    <div className="space-y-6">
      {!configured && (
        <NotConnected
          service="AI citation checks"
          title="AI citation checks are not set up"
          missing={d.missing}
          settingsLink={false}
          message="AI citation checks aren't switched on yet. You can add prompts now; they are checked once your developer turns this on."
        />
      )}
      <p className="max-w-3xl text-sm text-ink-soft">
        Each prompt is asked weekly to an AI assistant (<span className="text-ink">{d.model}</span>) with web search on. "Cited"
        means one of the sources the answer returned is on <strong>{d.host}</strong>; "named" means the answer text
        mentions the brand. Answers change from run to run, so read the trend, not one result.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Prompts tracked" icon={<ListChecks />} value={`${fmtNumber(active)} / ${fmtNumber(d.maxActivePrompts)}`} />
        <KpiTile label="Cited (latest)" value={okChecks.length ? fmtPct(citedNow / okChecks.length, 0) : "—"} hint={okChecks.length ? `${citedNow} of ${okChecks.length} prompts` : "no checks yet"} />
        <KpiTile label="Named (latest)" value={okChecks.length ? fmtPct(namedNow / okChecks.length, 0) : "—"} hint={okChecks.length ? `${namedNow} of ${okChecks.length} prompts` : undefined} />
        <KpiTile label="Checks (6 months)" value={fmtNumber(d.trend.reduce((a, t) => a + t.checks, 0))} />
      </div>

      <SectionCard
        title="Tracked prompts"
        subtitle="Questions a prospective client might ask an AI assistant"
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || !configured || active === 0}
            onClick={async () => {
              setBusy(true);
              setNote(null);
              try {
                const r = await trafficPost<{ alreadyQueued: boolean }>("/seo/ai-citations/run", {});
                setNote(r.alreadyQueued ? "A run is already queued." : "All active prompts queued — results appear in a few minutes.");
              } catch (err) {
                setNote(errorText(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Bot /> Check all now
          </Button>
        }
      >
        <form
          className="flex flex-wrap items-end gap-2 border-b border-hairline/60 px-5 py-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setNote(null);
            try {
              await trafficPost("/seo/ai-citations/prompts", { prompt });
              setPrompt("");
              data.reload();
            } catch (err) {
              setNote(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="New prompt" className="min-w-[18rem] flex-1">
            <Textarea
              rows={2}
              value={prompt}
              maxLength={500}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Who offers private practice coaching for therapists?"
            />
          </Field>
          <Button type="submit" size="sm" disabled={busy || prompt.trim().length < 8}>
            <Plus /> Add
          </Button>
        </form>
        {note && <p className="px-5 pt-3 text-xs text-ink-soft">{note}</p>}
        {d.prompts.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">No prompts yet. Add the questions you want to be the answer to.</p>
        ) : (
          <ul className="divide-y divide-hairline/40">
            {d.prompts.map((p) => (
              <PromptItem key={p.id} p={p} configured={configured} onChanged={data.reload} />
            ))}
          </ul>
        )}
      </SectionCard>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Weekly trend" subtitle="Share of checks that cited / named the site">
          {d.trend.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-ink-soft">No completed checks yet.</p>
          ) : (
            <ul className="divide-y divide-hairline/40">
              {d.trend.map((t) => (
                <li key={t.week} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                  <span className="text-ink-soft">Week of {fmtDate(t.week)}</span>
                  <span className="flex gap-4">
                    <span>cited <Num>{fmtPct(t.checks ? t.cited / t.checks : 0, 0)}</Num></span>
                    <span>named <Num>{fmtPct(t.checks ? t.mentioned / t.checks : 0, 0)}</Num></span>
                    <span className="text-ink-soft"><Num>{fmtNumber(t.checks)}</Num> checks</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
        <SectionCard title="Most-cited sources" subtitle="Sites AI answers relied on (30 days)">
          {d.topSourceHosts.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-ink-soft">No sources recorded yet.</p>
          ) : (
            <ul className="divide-y divide-hairline/40">
              {d.topSourceHosts.map((h) => (
                <li key={h.host} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                  <span className={cn("text-ink", h.host === d.host && "font-semibold text-gold")}>{h.host}</span>
                  <Num>{fmtNumber(h.answers)}</Num>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

/* ----------------------------------------------- directory citations */

const LISTING_STATUSES = [
  "not_started",
  "account_created",
  "submitted",
  "pending_verification",
  "claimed",
  "live",
  "rejected",
  "not_applicable",
] as const;
const LISTING_CATEGORIES = ["general", "local", "professional", "social", "review", "podcast", "navigation"] as const;

interface Listing {
  id: number;
  name: string;
  category: string;
  importance: number;
  submissionUrl: string | null;
  liveUrl: string | null;
  status: string;
  napShownName: string | null;
  napShownAddress: string | null;
  napShownPhone: string | null;
  napMismatch: boolean;
  mismatchReason: string | null;
  lastCheckedAt: string | null;
  notes: string | null;
}

interface ListingsPayload {
  listings: Listing[];
  canonical: { name: string; address: string; phone: string; email: string; website: string };
  summary: { total: number; notStarted: number; inProgress: number; live: number; rejected: number; napMismatches: number };
}

function ListingRow({ l, onChanged }: { l: Listing; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    status: l.status,
    liveUrl: l.liveUrl ?? "",
    napShownName: l.napShownName ?? "",
    napShownAddress: l.napShownAddress ?? "",
    napShownPhone: l.napShownPhone ?? "",
    notes: l.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <li className="px-5 py-3">
      {confirmDialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {l.name}
            <span className="ml-2 text-xs font-normal text-ink-soft">{label(l.category)} · importance {l.importance}</span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
            <Badge tone={l.status === "live" ? "green" : l.status === "rejected" ? "red" : l.status === "not_started" ? "slate" : "blue"}>
              {label(l.status)}
            </Badge>
            {l.napMismatch && <Badge tone="red">NAP mismatch</Badge>}
            {l.mismatchReason && <span className="text-red-300">{l.mismatchReason}</span>}
            {l.liveUrl && <ExtLink href={l.liveUrl}>listing</ExtLink>}
            {!l.liveUrl && l.submissionUrl && <ExtLink href={l.submissionUrl}>submit</ExtLink>}
          </div>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => setEditing((e) => !e)}>{editing ? "Close" : "Update"}</Button>
          <Button
            variant="dangerGhost"
            size="iconSm"
            aria-label={`Remove ${l.name}`}
            onClick={async () => {
              if (!(await confirm({ title: `Remove ${l.name} from the list?`, confirmLabel: "Yes, remove it", destructive: true }))) return;
              try {
                await del(`/seo/citations/${l.id}`);
                onChanged();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      {editing && (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await patch(`/seo/citations/${l.id}`, {
                status: form.status,
                liveUrl: form.liveUrl || null,
                napShownName: form.napShownName || null,
                napShownAddress: form.napShownAddress || null,
                napShownPhone: form.napShownPhone || null,
                notes: form.notes || null,
              });
              setEditing(false);
              onChanged();
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          <Field label="Status">
            <Select value={form.status} onChange={set("status")}>
              {LISTING_STATUSES.map((s) => (
                <option key={s} value={s}>{label(s)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Live listing URL"><Input type="url" value={form.liveUrl} onChange={set("liveUrl")} placeholder="https://…" /></Field>
          <Field label="Notes"><Input value={form.notes} onChange={set("notes")} /></Field>
          <Field label="Name shown"><Input value={form.napShownName} onChange={set("napShownName")} /></Field>
          <Field label="Address shown"><Input value={form.napShownAddress} onChange={set("napShownAddress")} /></Field>
          <Field label="Phone shown"><Input value={form.napShownPhone} onChange={set("napShownPhone")} /></Field>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
            <Button type="submit" size="sm">Save</Button>
          </div>
        </form>
      )}
      {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
    </li>
  );
}

function DirectoryCitations() {
  const data = useTrafficApi<ListingsPayload>("/seo/citations");
  const [form, setForm] = useState({ name: "", category: "general", importance: "50", submissionUrl: "" });
  const [error, setError] = useState<string | null>(null);
  const d = data.data;
  if (data.error) return <ErrorNotice message={data.error} />;
  if (!d) return <Skeleton className="h-48" />;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <SectionCard
      title="Directory listings"
      subtitle={`${fmtNumber(d.summary.live)} live · ${fmtNumber(d.summary.inProgress)} in progress · ${fmtNumber(d.summary.notStarted)} not started${
        d.summary.napMismatches ? ` · ${fmtNumber(d.summary.napMismatches)} with a NAP mismatch` : ""
      }`}
    >
      <div className="border-b border-hairline/60 px-5 py-3 text-xs text-ink-soft">
        Listings should show exactly: <strong className="text-ink">{d.canonical.name}</strong>
        {d.canonical.address && <> · {d.canonical.address}</>}
        {d.canonical.phone && <> · {d.canonical.phone}</>} · {d.canonical.website}
        <span className="block">(from Settings → Business details; the mismatch check compares against these.)</span>
      </div>
      <form
        className="grid gap-3 border-b border-hairline/60 px-5 py-4 sm:grid-cols-2 lg:grid-cols-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            await trafficPost("/seo/citations", {
              name: form.name,
              category: form.category,
              importance: Number(form.importance) || 50,
              submissionUrl: form.submissionUrl || null,
            });
            setForm({ name: "", category: "general", importance: "50", submissionUrl: "" });
            data.reload();
          } catch (err) {
            setError(errorText(err));
          }
        }}
      >
        <Field label="Directory"><Input required value={form.name} onChange={set("name")} placeholder="e.g. Google Business Profile" /></Field>
        <Field label="Category">
          <Select value={form.category} onChange={set("category")}>
            {LISTING_CATEGORIES.map((c) => (
              <option key={c} value={c}>{label(c)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Importance" hint="0–100"><Input type="number" min={0} max={100} value={form.importance} onChange={set("importance")} /></Field>
        <Field label="Sign-up URL"><Input type="url" value={form.submissionUrl} onChange={set("submissionUrl")} placeholder="https://…" /></Field>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={!form.name.trim()}>
            <Plus /> Add directory
          </Button>
        </div>
        {error && <div className="sm:col-span-2 lg:col-span-5"><ErrorNotice message={error} /></div>}
      </form>
      {d.listings.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-ink-soft">No directories tracked yet.</p>
      ) : (
        <ul className="divide-y divide-hairline/40">
          {d.listings.map((l) => (
            <ListingRow key={l.id} l={l} onChanged={data.reload} />
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

export function AiCitationsTab({ status }: { status: SeoStatus | null }) {
  return (
    <div className="space-y-8">
      <AiCitationsPanel status={status} />
      <DirectoryCitations />
    </div>
  );
}
