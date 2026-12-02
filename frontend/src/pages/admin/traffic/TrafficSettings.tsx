import { useEffect, useState, type ReactNode } from "react";
import { BarChart3, CheckCircle2, Lock, Megaphone, Play, RefreshCw, Search, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, Button, Card, ErrorNotice, Field, Input, PageHeader, Skeleton, Textarea } from "@/pages/admin/ui/primitives";
import { SectionCard, fmtDateTime, trafficPost, trafficPut, useTrafficApi } from "@/pages/admin/traffic/shared";

/**
 * Website Traffic → Settings.
 *
 * Google connections are read-only here: credentials and account ids live in
 * the server's environment (k8s Secret), never in the database or this screen.
 * The page shows which env names are missing and the exact steps to fix them.
 * The switches below are stored in settings key `traffic`.
 */

interface ConnectionStatus {
  connected: boolean;
  missing: string[];
  problem: string | null;
}

interface SettingsData {
  settings: {
    trackingEnabled: boolean;
    botFiltering: boolean;
    excludeInternalContacts: boolean;
    adsAutoUploadConversions: boolean;
    aiAgentAutoRun: boolean;
    retentionMonths: number;
    excludedIps: string[];
    excludedPaths: string[];
    ipTruncation: true;
  };
  env: Record<string, boolean>;
  connections: {
    ga4: ConnectionStatus;
    gsc: ConnectionStatus;
    ads: ConnectionStatus;
    serviceAccountEmail: string | null;
    siteVerification: boolean;
  };
  serviceAccountEmail: string | null;
  jobs: {
    name: string;
    kind: string;
    enabled: boolean;
    everyMinutes: number | null;
    dailyAtMinute: number | null;
    timezone: string;
    lastRunAt: string | null;
    nextRunAt: string | null;
    lastStatus: string | null;
    lastFinishedAt: string | null;
    lastError: string | null;
  }[];
}

interface Draft {
  trackingEnabled: boolean;
  botFiltering: boolean;
  excludeInternalContacts: boolean;
  adsAutoUploadConversions: boolean;
  aiAgentAutoRun: boolean;
  retentionMonths: number;
  excludedIps: string;
  excludedPaths: string;
}

function draftFrom(s: SettingsData["settings"]): Draft {
  return {
    trackingEnabled: s.trackingEnabled,
    botFiltering: s.botFiltering,
    excludeInternalContacts: s.excludeInternalContacts,
    adsAutoUploadConversions: s.adsAutoUploadConversions,
    aiAgentAutoRun: s.aiAgentAutoRun,
    retentionMonths: s.retentionMonths,
    excludedIps: s.excludedIps.join("\n"),
    excludedPaths: s.excludedPaths.join("\n"),
  };
}

const JOB_LABEL: Record<string, string> = {
  "traffic.closeSessions": "Close idle visits",
  "traffic.retention": "Delete old visit history",
  "traffic.ga4Sync": "Google Analytics sync",
  "googleAds.sync": "Google Ads sync",
  "googleAds.uploadConversions": "Send conversions to Google Ads",
  "googleAds.resolveKeywords": "Match ad clicks to keywords",
  "seo.gscSync": "Search Console sync",
  "seo.coverageCrawl": "Index coverage check",
  "seo.aiCitations": "AI citations check",
};

function jobLabel(kind: string): string {
  return JOB_LABEL[kind] ?? kind;
}

function scheduleText(j: SettingsData["jobs"][number]): string {
  if (j.everyMinutes) {
    if (j.everyMinutes % 1440 === 0) return `Every ${j.everyMinutes / 1440} day(s)`;
    if (j.everyMinutes % 60 === 0) return `Every ${j.everyMinutes / 60} hour(s)`;
    return `Every ${j.everyMinutes} min`;
  }
  if (j.dailyAtMinute !== null) {
    const h = Math.floor(j.dailyAtMinute / 60);
    const m = j.dailyAtMinute % 60;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `Daily at ${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  }
  return "Manual";
}

function EnvName({ name, set }: { name: string; set?: boolean }) {
  return (
    <code
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs",
        set === undefined
          ? "border-hairline bg-white/[0.04] text-ink"
          : set
            ? "border-green-bright/35 bg-green-bright/[0.08] text-ink"
            : "border-red-400/35 bg-red-500/[0.08] text-ink",
      )}
    >
      {set !== undefined && (set ? <CheckCircle2 className="size-3 text-green-bright" /> : <XCircle className="size-3 text-red-300" />)}
      {name}
    </code>
  );
}

function ConnectionCard({
  title,
  icon,
  status,
  detail,
  steps,
  envNames,
  env,
}: {
  title: string;
  icon: ReactNode;
  status: ConnectionStatus;
  detail: ReactNode;
  steps: ReactNode[];
  envNames: string[];
  env: Record<string, boolean>;
}) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-hairline/60 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="text-ink-soft [&_svg]:size-4">{icon}</span>
          <h2 className="font-display text-base text-ink">{title}</h2>
        </div>
        <Badge tone={status.connected ? "green" : "red"}>{status.connected ? "Connected" : "Not connected"}</Badge>
      </div>
      <div className="space-y-3 px-5 py-4 text-sm text-ink-soft">
        {detail}
        {status.problem && <ErrorNotice message={status.problem} />}
        <div>
          <p className="mb-1.5 font-semibold text-ink">Server settings</p>
          <div className="flex flex-wrap gap-1.5">
            {envNames.map((n) => (
              <EnvName key={n} name={n} set={env[n] ?? false} />
            ))}
          </div>
        </div>
        {!status.connected && (
          <div>
            <p className="mb-1.5 font-semibold text-ink">How to connect</p>
            <ol className="list-decimal space-y-1.5 pl-5">
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </Card>
  );
}

/** "Sync now" for one Google source: calls that section's own sync endpoint. */
function SyncButton({
  label,
  path,
  body,
  onDone,
}: {
  label: string;
  path: string;
  body?: unknown;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      await trafficPost(path, body ?? {});
      setMessage(`${label} started. New figures appear when it finishes.`);
      onDone();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not start the sync.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1.5">
      <Button variant="secondary" size="sm" onClick={run} disabled={busy}>
        <RefreshCw className={cn(busy && "animate-spin")} />
        {busy ? "Starting…" : "Sync now"}
      </Button>
      {message && <p className="text-xs text-ink-soft">{message}</p>}
    </div>
  );
}

function Toggle({
  label,
  help,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={cn("flex items-start gap-3 text-sm font-medium text-ink", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 rounded border-hairline text-plum focus-visible:ring-plum/30"
      />
      <span>
        {label}
        {help && <span className="mt-0.5 block text-xs font-normal text-ink-soft">{help}</span>}
      </span>
    </label>
  );
}

export default function TrafficSettings() {
  const { data, error, loading, reload } = useTrafficApi<SettingsData>("/settings");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [runMessage, setRunMessage] = useState<string | null>(null);

  // Seed the form once (a save re-seeds from the PUT response) — not on every
  // reload, so a "Run now" refresh never wipes unsaved edits.
  const [reseed, setReseed] = useState(true);
  useEffect(() => {
    if (data && reseed) {
      setDraft(draftFrom(data.settings));
      setReseed(false);
    }
  }, [data, reseed]);

  const onSynced = () => window.setTimeout(reload, 4000);

  const dirty = data && draft ? JSON.stringify(draftFrom(data.settings)) !== JSON.stringify(draft) : false;

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
    setSaved(false);
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setSaveError(null);
    try {
      const fresh = await trafficPut<SettingsData>("/settings", draft);
      setDraft(draftFrom(fresh.settings));
      setSaved(true);
      reload();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  async function runJob(name: string, label: string) {
    setRunning(name);
    setRunMessage(null);
    try {
      const r = await trafficPost<{ queued: boolean; alreadyRunning: boolean }>(`/jobs/${encodeURIComponent(name)}/run`);
      setRunMessage(r.alreadyRunning ? `${label} is already queued or running.` : `${label} has been queued. It runs within a minute.`);
      window.setTimeout(reload, 4000);
    } catch (err) {
      setRunMessage(err instanceof Error ? err.message : "Could not start that job.");
    } finally {
      setRunning(null);
    }
  }

  const c = data?.connections;
  const sa = data?.serviceAccountEmail;
  const saLine = sa ? (
    <>
      the service account <EnvName name={sa} />
    </>
  ) : (
    "the service account's email (the client_email inside the key file)"
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Website Traffic"
        title="Traffic Settings"
        description="Google connections, visit tracking and background syncs."
        actions={
          <Button variant="secondary" size="sm" onClick={reload} disabled={loading}>
            <RefreshCw className={cn(loading && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      {error && <ErrorNotice message={error} />}

      {!data && loading && (
        <div className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-64" />
          ))}
        </div>
      )}

      {data && c && (
        <>
          <section className="space-y-3">
            <h2 className="font-display text-lg text-ink">Google connections</h2>
            <p className="max-w-3xl text-sm text-ink-soft">
              Credentials and account ids are kept in the server's secret settings, never on this screen, so they can't be
              pointed at another account from here. Ask your developer to set the missing names below.
            </p>
            <div className="grid gap-4 lg:grid-cols-3">
              <ConnectionCard
                title="Google Analytics 4"
                icon={<BarChart3 />}
                status={c.ga4}
                env={data.env}
                envNames={["TRAFFIC_GA_SERVICE_ACCOUNT_JSON", "TRAFFIC_GA4_PROPERTY_ID"]}
                detail={
                  c.ga4.connected ? (
                    <SyncButton label="Google Analytics sync" path="/analytics/sync" body={{ days: 28 }} onDone={onSynced} />
                  ) : null
                }
                steps={[
                  <>In Google Cloud, enable the Google Analytics Data API and create a service account with a JSON key.</>,
                  <>Put the whole key JSON in <EnvName name="TRAFFIC_GA_SERVICE_ACCOUNT_JSON" />.</>,
                  <>In GA4 → Admin → Property access management, add {saLine} as a Viewer.</>,
                  <>Put the numeric property id (GA4 → Admin → Property details) in <EnvName name="TRAFFIC_GA4_PROPERTY_ID" />.</>,
                ]}
              />
              <ConnectionCard
                title="Search Console"
                icon={<Search />}
                status={c.gsc}
                env={data.env}
                envNames={["TRAFFIC_GA_SERVICE_ACCOUNT_JSON", "TRAFFIC_GSC_SITE_URL", "TRAFFIC_GOOGLE_SITE_VERIFICATION"]}
                detail={
                  c.gsc.connected ? <SyncButton label="Search Console sync" path="/seo/sync" onDone={onSynced} /> : null
                }
                steps={[
                  <>Enable the Search Console API on the same Google Cloud project as the service account.</>,
                  <>In Search Console → Settings → Users and permissions, add {saLine} (Full or Restricted).</>,
                  <>
                    Put the property in <EnvName name="TRAFFIC_GSC_SITE_URL" /> — <code>sc-domain:yourdomain.com</code> for a domain
                    property or the exact URL prefix with trailing slash.
                  </>,
                  <>Optional: put the HTML-tag verification token in <EnvName name="TRAFFIC_GOOGLE_SITE_VERIFICATION" />.</>,
                ]}
              />
              <ConnectionCard
                title="Google Ads"
                icon={<Megaphone />}
                status={c.ads}
                env={data.env}
                envNames={[
                  "TRAFFIC_GOOGLE_ADS_CLIENT_ID",
                  "TRAFFIC_GOOGLE_ADS_CLIENT_SECRET",
                  "TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN",
                  "TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN",
                  "TRAFFIC_GOOGLE_ADS_CUSTOMER_ID",
                  "TRAFFIC_GOOGLE_ADS_LOGIN_CUSTOMER_ID",
                ]}
                detail={
                  c.ads.connected ? <SyncButton label="Google Ads sync" path="/google-ads/sync" onDone={onSynced} /> : null
                }
                steps={[
                  <>In Google Ads → Tools → API Center, get a developer token → <EnvName name="TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN" />.</>,
                  <>
                    Create an OAuth client (Desktop app) in Google Cloud → <EnvName name="TRAFFIC_GOOGLE_ADS_CLIENT_ID" /> and{" "}
                    <EnvName name="TRAFFIC_GOOGLE_ADS_CLIENT_SECRET" />.
                  </>,
                  <>
                    Sign in once with the Google account that can see the Ads account (scope <code>adwords</code>) and store the
                    refresh token in <EnvName name="TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN" />.
                  </>,
                  <>
                    Put the 10-digit Ads account id in <EnvName name="TRAFFIC_GOOGLE_ADS_CUSTOMER_ID" />, and the manager (MCC) id
                    in <EnvName name="TRAFFIC_GOOGLE_ADS_LOGIN_CUSTOMER_ID" /> if access goes through one.
                  </>,
                ]}
              />
            </div>
          </section>

          {draft && (
            <SectionCard
              title="Visit tracking"
              subtitle="Only for visitors who accept analytics cookies. Never on the admin, member area, course player or checkout pages."
              action={
                <div className="flex items-center gap-3">
                  {saved && !dirty && <span className="text-xs text-green-bright">Saved</span>}
                  <Button size="sm" onClick={save} disabled={!dirty || saving}>
                    {saving ? "Saving…" : "Save changes"}
                  </Button>
                </div>
              }
            >
              <div className="grid gap-6 px-5 py-5 lg:grid-cols-2">
                <div className="space-y-4">
                  <Toggle
                    label="Track website visits"
                    help="Off stops recording new visits. Nothing already recorded is deleted."
                    checked={draft.trackingEnabled}
                    onChange={(v) => set("trackingEnabled", v)}
                  />
                  <Toggle
                    label="Leave out bots and crawlers"
                    help="Search engine crawlers and automated traffic are kept out of every figure."
                    checked={draft.botFiltering}
                    onChange={(v) => set("botFiltering", v)}
                  />
                  <Toggle
                    label="Leave out your own team"
                    help="Visits by contacts marked internal are not counted."
                    checked={draft.excludeInternalContacts}
                    onChange={(v) => set("excludeInternalContacts", v)}
                  />
                  <Toggle
                    label="Shorten IP addresses before storing them"
                    help="Always on. Only the network part is kept (/24 for IPv4, /48 for IPv6)."
                    checked
                    disabled
                  />
                  <p className="flex items-center gap-1.5 text-xs text-ink-soft">
                    <Lock className="size-3.5" /> Required for privacy; it can't be turned off.
                  </p>
                  <Toggle
                    label="Send sales and leads back to Google Ads automatically"
                    help="Only for visits that came from a Google ad. Off means nothing is sent to Google Ads."
                    checked={draft.adsAutoUploadConversions}
                    onChange={(v) => set("adsAutoUploadConversions", v)}
                  />
                  <Toggle
                    label="Let the ads assistant review your campaigns on its own"
                    help="It only suggests changes; nothing changes in Google Ads until you approve it."
                    checked={draft.aiAgentAutoRun}
                    onChange={(v) => set("aiAgentAutoRun", v)}
                  />
                </div>
                <div className="space-y-4">
                  <Field label="Keep visit history for" hint="months (1–25)">
                    <Input
                      type="number"
                      min={1}
                      max={25}
                      value={draft.retentionMonths}
                      onChange={(e) => set("retentionMonths", Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                      className="max-w-32 tabular-nums"
                    />
                  </Field>
                  <Field label="Don't track these addresses" hint="one per line; a full address or its start">
                    <Textarea
                      rows={4}
                      value={draft.excludedIps}
                      onChange={(e) => set("excludedIps", e.target.value)}
                      placeholder="203.0.113."
                    />
                  </Field>
                  <Field label="Don't track these pages" hint="one per line, starting with /">
                    <Textarea
                      rows={4}
                      value={draft.excludedPaths}
                      onChange={(e) => set("excludedPaths", e.target.value)}
                      placeholder="/thank-you-internal"
                    />
                  </Field>
                </div>
              </div>
              {saveError && (
                <div className="px-5 pb-5">
                  <ErrorNotice message={saveError} />
                </div>
              )}
            </SectionCard>
          )}

          <SectionCard title="Background syncs" subtitle={`Times shown in your site's time zone`}>
            {runMessage && <p className="border-b border-hairline/60 px-5 py-2.5 text-sm text-ink">{runMessage}</p>}
            {data.jobs.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-ink-soft">No traffic syncs are scheduled yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-hairline/60 text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-soft">
                      <th className="px-5 py-2.5 font-semibold">Job</th>
                      <th className="px-3 py-2.5 font-semibold">Schedule</th>
                      <th className="px-3 py-2.5 font-semibold">Last run</th>
                      <th className="px-3 py-2.5 font-semibold">Result</th>
                      <th className="px-3 py-2.5 font-semibold">Next run</th>
                      <th className="px-5 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline/60">
                    {data.jobs.map((j) => {
                      const label = jobLabel(j.kind);
                      return (
                        <tr key={j.name}>
                          <td className="px-5 py-3">
                            <p className="font-semibold text-ink">{label}</p>
                            <p className="text-xs text-ink-soft">{j.kind}</p>
                          </td>
                          <td className="px-3 py-3 text-ink-soft">
                            {j.enabled ? scheduleText(j) : <Badge tone="slate">Paused</Badge>}
                          </td>
                          <td className="px-3 py-3 tabular-nums text-ink-soft">{fmtDateTime(j.lastFinishedAt ?? j.lastRunAt)}</td>
                          <td className="px-3 py-3">
                            {j.lastStatus ? (
                              <Badge
                                tone={j.lastStatus === "succeeded" ? "green" : j.lastStatus === "failed" || j.lastStatus === "dead" ? "red" : "blue"}
                                title={j.lastError ?? undefined}
                              >
                                {j.lastStatus}
                              </Badge>
                            ) : (
                              <span className="text-xs text-ink-soft">Not run yet</span>
                            )}
                            {j.lastError && <p className="mt-1 max-w-xs truncate text-xs text-red-300">{j.lastError}</p>}
                          </td>
                          <td className="px-3 py-3 tabular-nums text-ink-soft">{fmtDateTime(j.nextRunAt)}</td>
                          <td className="px-5 py-3 text-right">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => runJob(j.name, label)}
                              disabled={running !== null}
                            >
                              <Play />
                              {running === j.name ? "Starting…" : "Run now"}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
