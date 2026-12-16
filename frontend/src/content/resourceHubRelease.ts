/**
 * Resource Hub release switches (sheet row 263).
 *
 * Some hub cards point at pages that were published separately. Each card
 * stays hidden while its switch is `false`:
 *
 *   NET_PUBLISHED            Not Everyone's Therapist cards (all three stages),
 *                            /not-everyones-therapist (row 262).
 *   FREEDOM_AUDIT_PUBLISHED  The Practice Freedom Audit card in Sustain It,
 *                            /practice-freedom-audit (row 264).
 *   GROUP_EDITION_PUBLISHED  The Profile to Profit Group Practice Edition card in
 *                            Lead It, /profile-to-profit-group-practice-edition
 *                            (row 266). With no GROUP_EDITION_HREF the card shows
 *                            no button.
 *
 * Yvette approved the hub (paid shelves and revised copy, previously reviewed
 * at /resource-hub?preview=hub) for public release on 2 Dec 2026, so every
 * switch is on and the preview query string no longer does anything.
 */
import { KICKSTART_OPT_IN_PAUSED } from "./leadMagnets";

/** The paid "Ready to put what you're learning into action?" shelves as a whole (row 263). */
export const PAID_SHELVES_PUBLISHED = true;
export const NET_PUBLISHED = true;
export const FREEDOM_AUDIT_PUBLISHED = true;
export const GROUP_EDITION_PUBLISHED = true;

/** The standalone Kickstart Guide card in Build It (paused 16 Dec 2026, see leadMagnets.ts). */
export const KICKSTART_PUBLISHED = !KICKSTART_OPT_IN_PAUSED;

/** Canonical routes for the gated cards. */
export const NET_HREF = "/not-everyones-therapist";
export const FREEDOM_AUDIT_HREF = "/practice-freedom-audit";
export const GROUP_EDITION_HREF = "/profile-to-profit-group-practice-edition";

export type HubRelease = "net" | "freedomAudit" | "groupEdition" | "kickstart";

const PUBLISHED: Record<HubRelease, boolean> = {
  net: NET_PUBLISHED,
  freedomAudit: FREEDOM_AUDIT_PUBLISHED,
  groupEdition: GROUP_EDITION_PUBLISHED,
  kickstart: KICKSTART_PUBLISHED,
};

/** Whether a card gated on `release` should render. Ungated cards always do. */
export function isHubCardVisible(release: HubRelease | undefined): boolean {
  return !release || PUBLISHED[release];
}
