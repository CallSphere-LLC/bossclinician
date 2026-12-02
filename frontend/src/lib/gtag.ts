import { useEffect } from "react";
import { useLocation } from "react-router";
import { api } from "@/lib/api";
import { CONSENT_EVENT, hasConsent } from "@/lib/consent";
import { isAdminUiPath } from "@/lib/hostAccess";

/**
 * Google Analytics 4 (gtag.js) — loaded only with consent.
 *
 * Rules (Website Traffic brief, rule 5):
 * - Nothing loads until the visitor allows the `analytics` cookie category
 *   (lib/consent.ts). Choosing later loads it then; withdrawing consent sets
 *   GA's documented `ga-disable-<id>` kill switch, denies analytics storage and
 *   clears the `_ga` cookies.
 * - The measurement id comes from the public settings allow-list
 *   (`analytics.ga4MeasurementId`, backend routes/public/settings.ts). No id, no tag.
 * - Never on the admin host or `/admin`, and never on member / library /
 *   course player / checkout-success style pages that carry personal data.
 * - The site's CSP is `script-src 'self' …` with no inline scripts, so the tag
 *   is injected by `src` only and `gtag()` is defined here, in bundled code.
 *
 * Page views: the SPA sends its own `page_view` on every route change
 * (`send_page_view: false` on config), with the query string reduced to
 * campaign parameters so an email or token in a URL never reaches Google.
 */

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

const MEASUREMENT_ID_RE = /^G-[A-Z0-9]{4,20}$/;

/** Paths where no analytics tag may run. Prefix match, lower-cased. */
const EXCLUDED_PREFIXES = [
  "/admin",
  "/account",
  "/member",
  "/members",
  "/library",
  "/learn",
  "/community",
  "/coaching",
  "/checkout/success",
  "/checkout/paypal",
  "/verify",
  "/receipt",
];

/** Query parameters kept on page_location (attribution only). */
const KEPT_PARAMS = /^(utm_[a-z]+|gclid|gbraid|wbraid|fbclid|msclkid)$/i;

export function isValidMeasurementId(id: unknown): id is string {
  return typeof id === "string" && MEASUREMENT_ID_RE.test(id.trim());
}

export function isExcludedPath(pathname: string): boolean {
  if (isAdminUiPath(pathname)) return true;
  const p = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  return EXCLUDED_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

function isAdminHost(): boolean {
  return typeof window !== "undefined" && /^admin\./i.test(window.location.hostname);
}

/** `https://x/a?email=..&utm_source=y#h` → `https://x/a?utm_source=y`. */
export function sanitizeLocation(href: string): string {
  try {
    const url = new URL(href);
    const kept = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      if (KEPT_PARAMS.test(key)) kept.append(key, value);
    });
    const qs = kept.toString();
    return `${url.origin}${url.pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return "";
  }
}

let idPromise: Promise<string | null> | null = null;

function measurementId(): Promise<string | null> {
  if (!idPromise) {
    idPromise = api
      .settings()
      .then((settings) => {
        const id = (settings.analytics as { ga4MeasurementId?: unknown } | undefined)?.ga4MeasurementId;
        return isValidMeasurementId(id) ? id.trim() : null;
      })
      .catch(() => null);
  }
  return idPromise;
}

let loadedId: string | null = null;

function ensureGtag(): (...args: unknown[]) => void {
  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    // gtag.js reads the Arguments object itself, not an array copy.
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
  }
  return window.gtag;
}

function load(id: string): void {
  const gtag = ensureGtag();
  window[`ga-disable-${id}`] = false;
  if (loadedId === id) {
    gtag("consent", "update", { analytics_storage: "granted" });
    return;
  }
  gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  gtag("js", new Date());
  gtag("config", id, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
  loadedId = id;
}

function clearGaCookies(): void {
  const host = window.location.hostname;
  const parts = host.split(".");
  const domains = ["", host, parts.length > 1 ? `.${parts.slice(-2).join(".")}` : ""].filter((d, i, a) => a.indexOf(d) === i);
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim();
    if (!name || !/^_ga(_|$)/.test(name)) continue;
    for (const domain of domains) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ""}`;
    }
  }
}

function disable(): void {
  if (!loadedId) return;
  window[`ga-disable-${loadedId}`] = true;
  window.gtag?.("consent", "update", { analytics_storage: "denied" });
  clearGaCookies();
}

function sendPageView(): void {
  if (!loadedId || !window.gtag || window[`ga-disable-${loadedId}`]) return;
  window.gtag("event", "page_view", {
    page_location: sanitizeLocation(window.location.href),
    page_path: window.location.pathname,
    page_title: document.title,
  });
}

/**
 * Mount once inside the public layout: `<GtagLoader />`. Renders nothing.
 */
export function GtagLoader(): null {
  const location = useLocation();
  const excluded = isExcludedPath(location.pathname);

  // Load / unload with consent.
  useEffect(() => {
    if (isAdminHost()) return;
    let cancelled = false;
    const apply = () => {
      if (excluded) {
        // gtag.js survives SPA navigation: switch it off on pages it must not see.
        if (loadedId) window[`ga-disable-${loadedId}`] = true;
        return;
      }
      if (hasConsent("analytics")) {
        void measurementId().then((id) => {
          if (cancelled || !id || !hasConsent("analytics")) return;
          const first = loadedId !== id;
          load(id);
          if (first) window.setTimeout(sendPageView, 150);
        });
      } else {
        disable();
      }
    };
    apply();
    window.addEventListener(CONSENT_EVENT, apply);
    return () => {
      cancelled = true;
      window.removeEventListener(CONSENT_EVENT, apply);
      // Leaving the public layout (member area, course player, …): stop GA there.
      if (loadedId) window[`ga-disable-${loadedId}`] = true;
    };
  }, [excluded]);

  // One page_view per route change (after the page has set its title).
  useEffect(() => {
    if (excluded || !loadedId) return;
    const t = window.setTimeout(sendPageView, 150);
    return () => window.clearTimeout(t);
  }, [location.pathname, location.search, excluded]);

  return null;
}
