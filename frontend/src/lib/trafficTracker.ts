/**
 * First-party website analytics — this site's own visitor measurement.
 *
 * Runs ONLY when the visitor allowed "analytics" in the cookie panel
 * (lib/consent.ts), only on the public site, never in a frame, and never on the
 * admin, the member portal and library, course players, the sign-in screens or
 * checkout results (TRACK_DENY below mirrors the server's own list in
 * backend/src/services/traffic/classify.ts, which refuses those paths again).
 *
 * What it keeps in the browser:
 *   localStorage   bc_vid  a random visitor key (created only after consent)
 *   sessionStorage bc_sid  a random session key, renewed after 30 idle minutes
 * Both are removed the moment analytics consent is withdrawn.
 *
 * What it sends, to this site only (POST /api/traffic/beacon, sendBeacon as
 * text/plain): the page path without its query string, the page title, the
 * referring site, UTM tags and ad click-ids from the landing URL, time on page,
 * how far down the page the visitor scrolled, and clicks on calls-to-action.
 * No third party receives anything. There is no heartbeat: beacons go on route
 * change, when the tab is hidden or closed, and on tracked clicks.
 */

import { useEffect } from "react";
import { useLocation } from "react-router";
import { CONSENT_EVENT, hasConsent } from "@/lib/consent";
import { ADMIN_ORIGIN } from "@/lib/siteOrigins";

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api";
const BEACON_URL = `${API_BASE}/traffic/beacon`;

export const VISITOR_KEY_STORAGE = "bc_vid";
export const SESSION_KEY_STORAGE = "bc_sid";
export const VISITOR_HEADER = "X-BC-Visitor";
const SESSION_IDLE_MS = 30 * 60 * 1000;

/** Never measured — kept in step with NEVER_TRACK in backend/src/services/traffic/classify.ts. */
const TRACK_DENY: readonly RegExp[] = [
  /^\/admin(?:\/|$)/i,
  /^\/api(?:\/|$)/i,
  /^\/account(?:\/|$)/i,
  /^\/library(?:\/|$)/i,
  /^\/community(?:\/|$)/i,
  /^\/coaching(?:\/|$)/i,
  /^\/contracts(?:\/|$)/i,
  /^\/(?:downloads|newsletters|podcasts|work-with-me)$/i,
  /^\/my-events(?:\/|$)/i,
  /^\/host-link(?:\/|$)/i,
  /^\/partners\/dashboard(?:\/|$)/i,
  /^\/retreats\/dashboard(?:\/|$)/i,
  /^\/events\/[^/]+\/room(?:\/|$)/i,
  /^\/(?:login|logout|signup|forgot-password|reset-password|verify-email)(?:\/|$)/i,
  /^\/verify(?:\/|$)/i,
  /^\/book-a-call\/manage(?:\/|$)/i,
  /^\/checkout\/(?:success|paypal)(?:\/|$)/i,
  /^\/receipt(?:\/|$)/i,
];

const CLICK_ID_PARAMS = ["gclid", "gbraid", "wbraid", "fbclid", "msclkid"] as const;
const UTM_PARAMS = ["source", "medium", "campaign", "term", "content"] as const;
const CTA_PATH = /^\/(?:checkout|cart|book-a-call|apply|contact|club|lounge|boardroom|services|retreats|retreat-interest|courses|offers|store|practice-quiz|quiz|practice-freedom-audit|freedom-masterclass|watch-now|funnel|f)(?:\/|$)/i;

function cleanPath(pathname: string): string {
  const p = (pathname || "/").split("#")[0]?.split("?")[0] ?? "/";
  return (p.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/").slice(0, 512);
}

export function isTrackablePath(pathname: string): boolean {
  const path = cleanPath(pathname);
  return !TRACK_DENY.some((re) => re.test(path));
}

function onAdminOrigin(): boolean {
  if (!ADMIN_ORIGIN) return false;
  try {
    return new URL(ADMIN_ORIGIN).origin === window.location.origin;
  } catch {
    return false;
  }
}

function inFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Whether this page, in this browser, may be measured at all. */
function allowedHere(): boolean {
  if (typeof window === "undefined") return false;
  if (!hasConsent("analytics")) return false;
  if (onAdminOrigin() || inFrame()) return false;
  return true;
}

function randomKey(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID().replace(/-/g, "");
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 32);
  }
}

const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;

function readVisitorKey(create: boolean): string | null {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY_STORAGE);
    if (existing && KEY_RE.test(existing)) return existing;
    if (!create) return null;
    const key = randomKey();
    window.localStorage.setItem(VISITOR_KEY_STORAGE, key);
    return key;
  } catch {
    return null;
  }
}

/** The session key, renewed after 30 idle minutes. `fresh` is true for a new session. */
function touchSession(): { key: string; fresh: boolean } | null {
  try {
    const now = Date.now();
    const raw = window.sessionStorage.getItem(SESSION_KEY_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as { k?: unknown; t?: unknown };
      if (typeof parsed.k === "string" && KEY_RE.test(parsed.k) && typeof parsed.t === "number" && now - parsed.t < SESSION_IDLE_MS) {
        window.sessionStorage.setItem(SESSION_KEY_STORAGE, JSON.stringify({ k: parsed.k, t: now }));
        return { key: parsed.k, fresh: false };
      }
    }
    const key = randomKey();
    window.sessionStorage.setItem(SESSION_KEY_STORAGE, JSON.stringify({ k: key, t: now }));
    return { key, fresh: true };
  } catch {
    return null;
  }
}

/** Remove everything this tracker stored (consent withdrawn). */
export function clearTrafficIdentifiers(): void {
  try {
    window.localStorage.removeItem(VISITOR_KEY_STORAGE);
  } catch {
    /* storage blocked */
  }
  try {
    window.sessionStorage.removeItem(SESSION_KEY_STORAGE);
  } catch {
    /* storage blocked */
  }
}

/**
 * `{ "X-BC-Visitor": key }` for a state-changing request to this site's API,
 * so a lead, booking, form, quiz or checkout can be linked to the visit that
 * led to it. Empty without analytics consent, on the admin, or for GET.
 */
export function visitorHeaders(method?: string): Record<string, string> {
  if (typeof window === "undefined") return {};
  const m = (method ?? "GET").toUpperCase();
  if (m === "GET" || m === "HEAD") return {};
  if (!allowedHere() || !isTrackablePath(window.location.pathname)) return {};
  const key = readVisitorKey(false);
  return key ? { [VISITOR_HEADER]: key } : {};
}

/** `init` with the visitor header added (when allowed); never overrides a header already set. */
export function withVisitorHeader(init: RequestInit = {}): RequestInit {
  const extra = visitorHeaders(init.method);
  const names = Object.keys(extra);
  if (names.length === 0) return init;
  const headers = new Headers(init.headers);
  for (const name of names) if (!headers.has(name)) headers.set(name, extra[name] as string);
  return { ...init, headers };
}

type Beacon = Record<string, unknown>;

function send(body: Beacon): void {
  const payload = JSON.stringify(body);
  if (payload.length > 7000) return;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "text/plain;charset=UTF-8" });
      if (navigator.sendBeacon(BEACON_URL, blob)) return;
    }
    void fetch(BEACON_URL, {
      method: "POST",
      body: payload,
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      keepalive: true,
      credentials: "same-origin",
    }).catch(() => undefined);
  } catch {
    /* measurement must never break the page */
  }
}

function landingParams(search: string): { u: Record<string, string>; c: Record<string, string> } {
  const u: Record<string, string> = {};
  const c: Record<string, string> = {};
  try {
    const params = new URLSearchParams(search);
    for (const k of UTM_PARAMS) {
      const v = params.get(`utm_${k}`);
      if (v) u[k] = v.slice(0, 200);
    }
    for (const k of CLICK_ID_PARAMS) {
      const v = params.get(k);
      if (v) c[k] = v.slice(0, 512);
    }
  } catch {
    /* malformed query */
  }
  return { u, c };
}

function externalReferrer(): string | null {
  try {
    const ref = document.referrer;
    if (!ref) return null;
    const url = new URL(ref);
    if (url.origin === window.location.origin) return null;
    return `${url.origin}${url.pathname}`.slice(0, 2048);
  } catch {
    return null;
  }
}

// ── page state ──────────────────────────────────────────────────────────────

interface PageState {
  path: string;
  v: string;
  s: string;
  visibleSince: number | null;
  visibleMs: number;
  maxScroll: number;
  leaveSent: boolean;
}

let current: PageState | null = null;
let listenersBound = false;

function scrollPct(): number {
  const doc = document.documentElement;
  const height = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0);
  const viewport = window.innerHeight || doc.clientHeight;
  if (height <= viewport) return 100;
  return Math.max(0, Math.min(100, Math.round(((window.scrollY + viewport) / height) * 100)));
}

function engagedSeconds(page: PageState): number {
  const running = page.visibleSince !== null ? Date.now() - page.visibleSince : 0;
  return Math.round((page.visibleMs + running) / 1000);
}

function ids(): { v: string; s: string; fresh: boolean } | null {
  const v = readVisitorKey(true);
  const s = touchSession();
  if (!v || !s) return null;
  return { v, s: s.key, fresh: s.fresh };
}

function sendLeave(): void {
  const page = current;
  if (!page || !allowedHere()) return;
  // The page's own session, not a renewed one: a leave never starts a session.
  send({ t: "leave", v: page.v, s: page.s, p: page.path, sec: engagedSeconds(page), sc: page.maxScroll });
  page.leaveSent = true;
}

function onScroll(): void {
  if (current) current.maxScroll = Math.max(current.maxScroll, scrollPct());
}

function onVisibility(): void {
  if (!current) return;
  if (document.visibilityState === "hidden") {
    if (current.visibleSince !== null) {
      current.visibleMs += Date.now() - current.visibleSince;
      current.visibleSince = null;
    }
    sendLeave();
  } else if (current.visibleSince === null) {
    current.visibleSince = Date.now();
  }
}

function onPageHide(): void {
  sendLeave();
}

function onClick(event: MouseEvent): void {
  if (!current || !allowedHere()) return;
  const target = event.target instanceof Element ? event.target : null;
  const el = target?.closest("a[href], button, [data-track]");
  if (!el) return;
  let name: string | null = null;
  const props: Record<string, string> = {};
  const label = (el.getAttribute("data-track") || el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (label) props.label = label;
  if (el instanceof HTMLAnchorElement) {
    let url: URL | null = null;
    try {
      url = new URL(el.href, window.location.href);
    } catch {
      url = null;
    }
    if (!url || !/^https?:$/.test(url.protocol)) return;
    if (url.origin !== window.location.origin) {
      name = "outbound_click";
      props.href = url.hostname;
    } else if (/\.(?:pdf|zip|docx?|xlsx?|pptx?|epub|mp3)$/i.test(url.pathname)) {
      name = "file_download";
      props.href = cleanPath(url.pathname);
    } else if (CTA_PATH.test(url.pathname) || el.hasAttribute("data-track")) {
      name = "cta_click";
      props.href = cleanPath(url.pathname);
    }
  } else if (el.hasAttribute("data-track") || (el instanceof HTMLButtonElement && el.type === "submit")) {
    name = el instanceof HTMLButtonElement && el.type === "submit" && !el.hasAttribute("data-track") ? "form_submit" : "cta_click";
  }
  if (!name) return;
  const k = ids();
  if (!k) return;
  send({ t: "event", v: k.v, s: k.s, p: current.path, e: name, pr: props });
}

function bindListeners(): void {
  if (listenersBound) return;
  listenersBound = true;
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
  document.addEventListener("click", onClick, { capture: true });
}

function unbindListeners(): void {
  if (!listenersBound) return;
  listenersBound = false;
  window.removeEventListener("scroll", onScroll);
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("pagehide", onPageHide);
  document.removeEventListener("click", onClick, { capture: true });
}

/**
 * Record a page view (call on every route change). Closes the previous page
 * with its time and scroll depth first. A no-op without consent.
 */
export function trackPageview(pathname: string, search: string): void {
  if (typeof window === "undefined") return;
  // Always close the previous page: a tab-hide sent an earlier, shorter figure,
  // and the server keeps the larger one.
  if (current) sendLeave();
  current = null;
  if (!allowedHere()) {
    unbindListeners();
    return;
  }
  const path = cleanPath(pathname);
  if (!isTrackablePath(path)) return;
  const k = ids();
  if (!k) return;
  bindListeners();
  current = {
    path,
    v: k.v,
    s: k.s,
    visibleSince: document.visibilityState === "hidden" ? null : Date.now(),
    visibleMs: 0,
    maxScroll: 0,
    leaveSent: false,
  };
  // Measure the first screen once layout settles.
  window.setTimeout(onScroll, 1200);
  const body: Beacon = { t: "pageview", v: k.v, s: k.s, p: path, ti: document.title.slice(0, 200) };
  // Landing context goes with a new session's first page, which is the one the
  // server stores it from.
  if (k.fresh) {
    const { u, c } = landingParams(search);
    const ref = externalReferrer();
    if (ref) body.r = ref;
    if (Object.keys(u).length) body.u = u;
    if (Object.keys(c).length) body.c = c;
    if (typeof navigator !== "undefined" && (navigator as Navigator & { webdriver?: boolean }).webdriver === true) body.wd = true;
  }
  send(body);
}

/**
 * Follow consent changes: withdrawing analytics clears the identifiers and
 * stops measurement at once; granting it measures the current page.
 * Returns an unsubscribe function.
 */
export function watchTrafficConsent(onGranted: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => {
    if (hasConsent("analytics")) {
      onGranted();
    } else {
      current = null;
      unbindListeners();
      clearTrafficIdentifiers();
    }
  };
  window.addEventListener(CONSENT_EVENT, handler);
  return () => window.removeEventListener(CONSENT_EVENT, handler);
}

/**
 * Mount once, inside the router, outside any layout (App.tsx, beside
 * PublicVoiceMount). Renders nothing; measures each route change.
 */
export function TrafficTrackerMount(): null {
  const location = useLocation();
  useEffect(() => {
    trackPageview(location.pathname, location.search);
  }, [location.pathname, location.search]);
  useEffect(
    () => watchTrafficConsent(() => trackPageview(window.location.pathname, window.location.search)),
    [],
  );
  return null;
}
