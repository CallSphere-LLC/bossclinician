import { useCallback, useEffect, useRef, useState, type DependencyList, type ReactNode } from "react";
import { Link } from "react-router";
import { PlugZap } from "lucide-react";
import { API_BASE, ApiError } from "@/lib/api";
import { sessionFetch } from "@/lib/adminTransport";
import { cn } from "@/lib/cn";
import { Card, Chip, chipRowStyles } from "@/pages/admin/ui/primitives";
import { formatSiteDate, formatSiteDateTime } from "@/pages/admin/ui/siteTime";

/**
 * Shared pieces for the Website Traffic section (overview, visitors, Google
 * Ads, GA4, Search Console, attribution). Every page in `admin/traffic/*`
 * imports from here so the range picker, figures and "not connected" cards look
 * and behave the same everywhere.
 *
 * Numbers use the body font in bold with tabular figures — never the display
 * serif, which is kept for headings.
 */

/* ------------------------------------------------------------------ fetching */

/**
 * Low-level call against `/api/admin/traffic/...` through the admin session
 * transport (same cookies/refresh as `adminApi`). `path` is relative to
 * `/admin/traffic` — pass "/overview" or "overview?days=30".
 */
export async function trafficRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const res = await sessionFetch(`${API_BASE}/admin/traffic${clean}`, { ...init, headers });
  if (!res.ok) {
    let message = "Something went wrong. Please try again in a moment.";
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      message = body.error ?? body.message ?? message;
    } catch {
      // keep the default
    }
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** POST helper for "Sync now", approvals and similar actions. */
export function trafficPost<T>(path: string, body?: unknown): Promise<T> {
  return trafficRequest<T>(path, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

/** PUT helper (settings). */
export function trafficPut<T>(path: string, body: unknown): Promise<T> {
  return trafficRequest<T>(path, {
    method: "PUT",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

export interface TrafficApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/**
 * GET `/api/admin/traffic${path}` and re-fetch whenever `deps` change. Pass
 * `null` as the path to skip fetching (e.g. until an id is known). Keeps the
 * previous data on screen while a reload is in flight.
 */
export function useTrafficApi<T>(path: string | null, deps: DependencyList = []): TrafficApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(path !== null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (path === null) {
      setLoading(false);
      return;
    }
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    trafficRequest<T>(path)
      .then((body) => {
        if (mine === seq.current) setData(body);
      })
      .catch((err: unknown) => {
        if (mine === seq.current) setError(err instanceof Error ? err.message : "Could not load this data.");
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

/* -------------------------------------------------------------- formatting */

const intFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** 12,345 — "—" for null/undefined/NaN. */
export function fmtNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return intFmt.format(Number(value));
}
export const fmtInt = fmtNumber;

/** Compact count: 12.3K, 1.2M. */
export function fmtCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value));
}

/** Cents → "$1,234.56" (drops the cents on whole-dollar amounts ≥ $1,000). */
export function fmtMoney(cents: number | null | undefined, currency = "USD"): string {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return "—";
  const dollars = Number(cents) / 100;
  const whole = Math.abs(dollars) >= 1000 && Number.isInteger(dollars);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(dollars);
}

/** Micros (Google Ads cost) → money string. */
export function fmtMicros(micros: number | null | undefined, currency = "USD"): string {
  if (micros === null || micros === undefined || !Number.isFinite(Number(micros))) return "—";
  return fmtMoney(Math.round(Number(micros) / 10_000), currency);
}

/**
 * Percent. `value` is a ratio (0.123 → "12.3%") unless `isRatio` is false, in
 * which case it is already a percentage (12.3 → "12.3%").
 */
export function fmtPct(value: number | null | undefined, digits = 1, isRatio = true): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const pct = isRatio ? Number(value) * 100 : Number(value);
  return `${pct.toFixed(digits)}%`;
}

/** Seconds → "45s", "3m 12s", "1h 04m". */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) return "—";
  const s = Math.max(0, Math.round(Number(seconds)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}

/** A day in the site's timezone ("Aug 10, 2026"). */
export function fmtDate(value: string | null | undefined): string {
  return formatSiteDate(value);
}

/** An instant in the site's timezone ("Aug 10, 2026 9:47 AM"). */
export function fmtDateTime(value: string | null | undefined): string {
  return formatSiteDateTime(value);
}

/**
 * Count with the right noun: plural(1, "tracked conversion") → "1 tracked
 * conversion", plural(3, "visit") → "3 visits". Pass `many` for irregular plurals.
 */
export function plural(count: number | null | undefined, one: string, many = `${one}s`): string {
  const n = Number(count ?? 0);
  return `${fmtNumber(n)} ${n === 1 ? one : many}`;
}

/** Delta between two figures as a ratio (0.25 = +25%), null when not comparable. */
export function deltaRatio(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current == null || previous == null) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / previous;
}

/* --------------------------------------------------------------- RangePicker */

export const RANGE_OPTIONS = [7, 28, 90, 365] as const;

const RANGE_LABEL: Record<number, string> = { 7: "7 days", 28: "28 days", 30: "30 days", 90: "90 days", 365: "12 months" };

/** A row of chips choosing the number of trailing days. */
export function RangePicker({
  value,
  onChange,
  options = RANGE_OPTIONS as readonly number[],
  className,
}: {
  value: number;
  onChange: (days: number) => void;
  options?: readonly number[];
  className?: string;
}) {
  return (
    <div className={cn(chipRowStyles, className)} role="group" aria-label="Date range">
      {options.map((days) => (
        <Chip key={days} selected={value === days} onClick={() => onChange(days)}>
          {RANGE_LABEL[days] ?? `${days} days`}
        </Chip>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------- KpiTile */

/**
 * One figure. `delta` is a ratio versus the previous period (0.12 = +12%);
 * `invertDelta` flips the colour for figures where down is good (cost, CPA).
 */
export function KpiTile({
  label,
  value,
  delta,
  hint,
  invertDelta = false,
  noDeltaReason,
  icon,
  className,
}: {
  label: string;
  value: ReactNode;
  delta?: number | null;
  hint?: ReactNode;
  invertDelta?: boolean;
  /**
   * When set, no change is shown; a "—" carries this text as its tooltip
   * (e.g. "Not enough data in one of the periods").
   */
  noDeltaReason?: string | null;
  icon?: ReactNode;
  className?: string;
}) {
  if (noDeltaReason) {
    return (
      <KpiTile
        label={label}
        value={value}
        icon={icon}
        className={className}
        hint={
          <>
            <NoDelta reason={noDeltaReason} />
            {hint && <span className="text-ink-soft">{hint}</span>}
          </>
        }
      />
    );
  }
  const hasDelta = delta !== undefined && delta !== null && Number.isFinite(delta);
  const up = hasDelta && (delta as number) > 0;
  const down = hasDelta && (delta as number) < 0;
  const good = invertDelta ? down : up;
  const bad = invertDelta ? up : down;
  return (
    <Card className={cn("flex flex-col gap-1.5 px-5 py-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-ink-soft">{label}</p>
        {icon && <span className="text-ink-soft [&_svg]:size-4">{icon}</span>}
      </div>
      <p className="text-2xl font-bold tabular-nums leading-tight text-ink">{value}</p>
      {(hasDelta || hint) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          {hasDelta && (
            <span
              className={cn(
                "font-semibold tabular-nums",
                good && "text-green-bright",
                bad && "text-red-300",
                !good && !bad && "text-ink-soft",
              )}
            >
              {up ? "▲" : down ? "▼" : "•"} {fmtPct(Math.abs(delta as number), 0)}
            </span>
          )}
          {hasDelta && <span className="text-ink-soft">vs previous period</span>}
          {hint && <span className="text-ink-soft">{hint}</span>}
        </div>
      )}
    </Card>
  );
}

/** "—" in place of a period-over-period change, with the reason as a tooltip. */
export function NoDelta({ reason }: { reason: string }) {
  return (
    <span className="cursor-help font-semibold tabular-nums text-ink-soft" title={reason} aria-label={reason}>
      —
    </span>
  );
}

/**
 * Collapsed "Technical details" for the developer: env names, raw Google
 * errors, job ids. The business owner never has to read these.
 */
export function TechnicalDetails({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <details className={cn("text-xs text-ink-soft", className)}>
      <summary className="cursor-pointer select-none font-semibold text-ink-soft hover:text-ink">Technical details</summary>
      <div className="mt-1.5 space-y-1 break-words">{children}</div>
    </details>
  );
}

/**
 * Short owner-facing sentence for a raw Google / job error (mirrors the
 * server's services/traffic/syncHealth.ts). Null for no error.
 */
export function friendlyGoogleError(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (
    /\b403\b|PERMISSION_DENIED|sufficient permission|not a verified|not verified|not have permission|access denied|forbidden|USER_PERMISSION|CUSTOMER_NOT_ENABLED|NOT_ADS_USER|\b404\b.*(site|property|sc-domain|customer)|(site|property|customer).*\b404\b/i.test(
      raw,
    )
  ) {
    return "Google hasn't granted access yet.";
  }
  if (/invalid_grant|\b401\b|UNAUTHENTICATED|invalid_client|unauthorized_client|token.*(expired|revoked)/i.test(raw)) {
    return "Google didn't accept the saved sign-in. It needs to be reconnected.";
  }
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) return "Google's usage limit was reached. It will try again later.";
  if (/timed? ?out|timeout|ETIMEDOUT|ECONNRESET|socket hang up/i.test(raw)) {
    return "Google took too long to answer. It will try again later.";
  }
  return "Something went wrong talking to Google.";
}

/** A raw Google error as a short sentence, with the full text under "Technical details". */
export function GoogleError({ raw, className }: { raw: string | null | undefined; className?: string }) {
  if (!raw) return null;
  return (
    <div className={cn("space-y-1", className)}>
      <p>{friendlyGoogleError(raw)}</p>
      <TechnicalDetails>
        <p>{raw}</p>
      </TechnicalDetails>
    </div>
  );
}

/* ------------------------------------------------------ connection health */

/**
 * How a Google service is doing, from the server (`health` on /overview,
 * /status and /settings). Based on configuration AND the latest import run, so
 * "Connected" only ever means an import has succeeded.
 */
export type ConnectionState = "not_connected" | "waiting" | "connected" | "needs_access" | "failing";

export interface ConnectionHealth {
  state: ConnectionState;
  /** Short badge text: "Connected", "Needs access", … */
  label: string;
  /** One plain-English sentence for the business owner. */
  message: string;
  /** What to do next, in plain English, when there is something to do. */
  action: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  /** Raw error text, for the "Technical details" disclosure only. */
  technical: string | null;
  /** Server settings that are not set (names only), for "Technical details" only. */
  missing: string[];
}

const CONNECTION_TONE: Record<ConnectionState, "green" | "slate" | "gold" | "red" | "blue"> = {
  connected: "green",
  not_connected: "slate",
  waiting: "blue",
  needs_access: "gold",
  failing: "red",
};

export function connectionTone(state: ConnectionState | null | undefined): "green" | "slate" | "gold" | "red" | "blue" {
  return state ? CONNECTION_TONE[state] : "slate";
}

/* -------------------------------------------------------------- NotConnected */

/**
 * The honest empty state for a Google panel: what is wrong in plain English,
 * what to do, and — collapsed — the technical names for the developer. Never
 * show made-up numbers in its place.
 */
export function NotConnected({
  service,
  title,
  message,
  missing,
  serviceAccountEmail,
  health,
  help,
  settingsLink = true,
  className,
}: {
  /** e.g. "Google Ads", "Google Analytics", "Search Console". */
  service: string;
  /** Optional heading override; defaults to "<service> is not connected". */
  title?: string;
  /** Plain-English explanation; defaults to a generic "ask your developer" line. */
  message?: ReactNode;
  /** Server setting names that are not set — shown only under "Technical details". */
  missing: string[];
  /** Service-account email the owner must grant access to, when known. */
  serviceAccountEmail?: string | null;
  /** Latest connection health, when the page has it: drives title, message and action. */
  health?: ConnectionHealth | null;
  help?: ReactNode;
  settingsLink?: boolean;
  className?: string;
}) {
  const needsAccess = health?.state === "needs_access" || health?.state === "failing";
  const heading =
    title ??
    (health?.state === "needs_access"
      ? `${service} needs access`
      : health?.state === "failing"
        ? `${service} import is failing`
        : `${service} is not connected`);
  const body =
    message ??
    (needsAccess && health
      ? health.message
      : `${service} isn't linked to Boss Clinician yet, so no ${service} numbers are shown. Nothing here is estimated. Ask your developer to connect it.`);
  const technical = [
    ...(missing.length > 0 ? [`Missing server settings: ${missing.join(", ")}`] : []),
    ...(health?.technical ? [`Last error: ${health.technical}`] : []),
  ];
  return (
    <Card className={cn("px-6 py-6", className)}>
      <div className="flex items-start gap-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-hairline text-ink-soft">
          <PlugZap className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-2">
          <h2 className="font-display text-lg text-ink">{heading}</h2>
          <p className="text-sm text-ink-soft">{body}</p>
          {health?.action ? (
            <p className="text-sm font-semibold text-ink">{health.action}</p>
          ) : (
            serviceAccountEmail &&
            needsAccess && (
              <p className="text-sm text-ink-soft">
                Give access to <span className="break-all font-semibold text-ink">{serviceAccountEmail}</span>.
              </p>
            )
          )}
          {help && <div className="text-sm text-ink-soft">{help}</div>}
          {technical.length > 0 && (
            <TechnicalDetails>
              {technical.map((line) => (
                <p key={line}>
                  <code className="break-all">{line}</code>
                </p>
              ))}
            </TechnicalDetails>
          )}
          {settingsLink && (
            <p className="text-sm">
              <Link to="/admin/traffic/settings" className="font-semibold text-gold hover:underline">
                Open Traffic Settings
              </Link>
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

/** A plain section card with a title, for simple tables/lists inside traffic pages. */
export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline/60 px-5 py-4">
        <div className="min-w-0">
          <h2 className="truncate font-display text-base text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-ink-soft">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div>{children}</div>
    </Card>
  );
}

/** Human channel names used across the section. */
export const CHANNEL_LABEL: Record<string, string> = {
  paid_search: "Paid search",
  organic_search: "Organic search",
  social: "Social",
  email: "Email",
  referral: "Referral",
  direct: "Direct",
  ai_assistant: "AI assistants",
  other: "Other",
};

export function channelLabel(channel: string | null | undefined): string {
  if (!channel) return "Unknown";
  return CHANNEL_LABEL[channel] ?? channel.replace(/_/g, " ");
}
