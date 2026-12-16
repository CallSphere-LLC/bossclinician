import { hasConsent } from "@/lib/consent";

/**
 * Practice Freedom Audit analytics events (row 264 guide): audit_start,
 * audit_complete, results_view, masterclass_click, offer_click.
 *
 * No measurement tag is loaded on the site today, so this only pushes onto
 * `window.dataLayer`, and only after the visitor has allowed analytics
 * cookies. Each event carries the stage and an entry source, never a name,
 * an address, scores or answers. Deduplicated per page visit: a re-render or a
 * double click records one event, a retake (new `run`) records another.
 *
 * `masterclass_register` and `purchase` are confirmed server-side events and
 * belong to the masterclass sign-up and checkout, not this page.
 */
/**
 * Scorecard v5 (15 Dec 2026) keeps the same event names so reporting carries
 * on: audit_start now fires when the lead form is accepted, stage_select is
 * new, and offer_click's `offer` names the program or resource clicked.
 */
export type FreedomAuditEvent = "audit_start" | "stage_select" | "audit_complete" | "results_view" | "masterclass_click" | "offer_click";

const sent = new Set<string>();

export function trackFreedomAudit(
  event: FreedomAuditEvent,
  props: { run: number; stage?: string; source?: string; offer?: string },
): void {
  if (typeof window === "undefined") return;
  const key = `${event}:${props.run}:${props.offer ?? ""}`;
  if (sent.has(key)) return;
  sent.add(key);
  if (!hasConsent("analytics")) return;
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer ?? [];
  w.dataLayer.push({
    event: `freedom_${event}`,
    audit_stage: props.stage ?? "",
    audit_source: props.source ?? "",
    ...(props.offer ? { audit_offer: props.offer } : {}),
  });
}
