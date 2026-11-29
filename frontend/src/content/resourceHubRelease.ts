/**
 * Resource Hub release switches (sheet row 263).
 *
 * Three hub cards point at pages that are not public yet. Each stays hidden
 * until its switch is flipped to `true` here:
 *
 *   NET_PUBLISHED            Not Everyone's Therapist cards (all three stages),
 *                            once /not-everyones-therapist is published (row 262).
 *   FREEDOM_AUDIT_PUBLISHED  The Practice Freedom Audit card in Sustain It, once
 *                            /practice-freedom-audit is deployed (row 264).
 *   GROUP_EDITION_PUBLISHED  The Profile to Profit Group Practice Edition card in
 *                            Lead It, once its separate sales page is approved
 *                            (row 266). Set GROUP_EDITION_HREF to that page too:
 *                            with no address the card shows no button.
 *
 * `/resource-hub?preview=hub` shows every card regardless, so the owner can
 * review the finished page before anything is switched on.
 */
/**
 * The paid "Ready to put what you're learning into action?" shelves as a whole
 * (row 263). Off until Yvette approves the page at /resource-hub?preview=hub:
 * her guide says "Do not publish before approval and QA".
 */
export const PAID_SHELVES_PUBLISHED = false;
export const NET_PUBLISHED = false;
export const FREEDOM_AUDIT_PUBLISHED = false;
export const GROUP_EDITION_PUBLISHED = false;

/** Canonical routes for the gated cards. */
export const NET_HREF = "/not-everyones-therapist";
export const FREEDOM_AUDIT_HREF = "/practice-freedom-audit";
/** Not known yet: the Group Practice Edition sales page is still being prepared. */
export const GROUP_EDITION_HREF = "/profile-to-profit-group-practice-edition";

export type HubRelease = "net" | "freedomAudit" | "groupEdition";

const PUBLISHED: Record<HubRelease, boolean> = {
  net: NET_PUBLISHED,
  freedomAudit: FREEDOM_AUDIT_PUBLISHED,
  groupEdition: GROUP_EDITION_PUBLISHED,
};

/** Query string value that reveals every gated card: `?preview=hub`. */
export const HUB_PREVIEW_VALUE = "hub";

/** Whether a card gated on `release` should render. Ungated cards always do. */
export function isHubCardVisible(release: HubRelease | undefined, preview: boolean): boolean {
  return !release || preview || PUBLISHED[release];
}
