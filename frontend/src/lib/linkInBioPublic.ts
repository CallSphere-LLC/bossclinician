import { API_BASE, ApiError } from "@/lib/api";
import { hasConsent } from "@/lib/consent";

/**
 * /link-in-bio v2 (migration 291), public side: the read the page makes, and
 * the click event every button fires. Kept apart from the admin client
 * (linkInBioApi.ts) so the Instagram landing chunk carries no admin code.
 *
 * Server: backend/src/routes/public/linkInBio.ts.
 */

export const LINK_IN_BIO_PREVIEW = "v2";

export interface PublicLinkInBioButton {
  id: number;
  key: string;
  label: string;
  description: string;
  url: string;
  featured: boolean;
}

export interface PublicLinkInBio {
  published: boolean;
  /** Null while unpublished and not previewing: the page keeps its old design. */
  v2: { headline: string; design?: LinkInBioDesign; buttons: PublicLinkInBioButton[] } | null;
}

/** "v3" is the refined look (migration 292); the draft can carry it before it goes live. */
export type LinkInBioDesign = "v2" | "v3";

/**
 * Splits a headline on *starred* phrases, which the page shows in gold
 * italics. Mirrors splitHeadline in backend/src/services/linkInBio.ts.
 */
export function splitHeadline(headline: string): { text: string; emphasis: boolean }[] {
  const parts: { text: string; emphasis: boolean }[] = [];
  const re = /\*([^*]+)\*/g;
  let last = 0;
  for (let m = re.exec(headline); m; m = re.exec(headline)) {
    if (m.index > last) parts.push({ text: headline.slice(last, m.index), emphasis: false });
    parts.push({ text: m[1], emphasis: true });
    last = m.index + m[0].length;
  }
  if (last < headline.length) parts.push({ text: headline.slice(last), emphasis: false });
  return parts;
}

export function plainHeadline(headline: string): string {
  return splitHeadline(headline).map((p) => p.text).join("");
}

export async function fetchPublicLinkInBio(preview: boolean): Promise<PublicLinkInBio> {
  const response = await fetch(`${API_BASE}/link-in-bio${preview ? `?preview=${LINK_IN_BIO_PREVIEW}` : ""}`);
  if (!response.ok) throw new ApiError("Could not load the links.", response.status);
  return (await response.json()) as PublicLinkInBio;
}

/**
 * GA/GTM side of a button click. The first-party tracker already records a
 * `cta_click` from the button's `data-track` attribute; this pushes the same
 * click onto `window.dataLayer` (after analytics consent) for Google tags.
 */
export function trackLinkInBioClick(button: Pick<PublicLinkInBioButton, "id" | "key" | "label" | "url">): void {
  if (typeof window === "undefined" || !hasConsent("analytics")) return;
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer ?? [];
  w.dataLayer.push({
    event: "link_in_bio_click",
    link_id: button.id,
    link_key: button.key,
    link_label: button.label,
    link_url: button.url,
  });
}

/** The `data-track` value the first-party tracker records as the click's label (max 80 chars). */
export function linkInBioTrackLabel(button: Pick<PublicLinkInBioButton, "key" | "label">): string {
  return `link-in-bio:${button.key}:${button.label}`.slice(0, 80);
}
