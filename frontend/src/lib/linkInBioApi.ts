import { sessionFetch } from "@/lib/adminTransport";
import { API_BASE } from "@/lib/api";
import { AdminApiError } from "@/lib/retreatsApi";
import { hasConsent } from "@/lib/consent";

/**
 * /link-in-bio v2 (migration 291): the public read, the admin client, and the
 * click event every button fires.
 *
 * Server: backend/src/routes/public/linkInBio.ts, backend/src/routes/admin/linkInBio.ts.
 */

export const LINK_IN_BIO_PREVIEW = "v2";

export interface LinkInBioButton {
  id: number;
  key: string;
  label: string;
  description: string;
  url: string;
  sort: number;
  visible: boolean;
  featured: boolean;
}

export type PublicLinkInBioButton = Omit<LinkInBioButton, "sort" | "visible">;

export interface PublicLinkInBio {
  published: boolean;
  /** Null while unpublished and not previewing: the page keeps its old design. */
  v2: { headline: string; buttons: PublicLinkInBioButton[] } | null;
}

export interface LinkInBioPageSettings {
  headline: string;
  published: boolean;
  updatedAt: string | null;
  updatedBy: string;
}

export type LinkInBioButtonInput = Pick<LinkInBioButton, "key" | "label" | "description" | "url" | "visible" | "featured">;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await sessionFetch(`${API_BASE}${path}`, { ...init, headers });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string; details?: Record<string, unknown> };
    throw new AdminApiError(body.error || "Something went wrong. Please try again in a moment.", response.status, body.details ?? null);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function fetchPublicLinkInBio(preview: boolean): Promise<PublicLinkInBio> {
  return request<PublicLinkInBio>(`/link-in-bio${preview ? `?preview=${LINK_IN_BIO_PREVIEW}` : ""}`);
}

export const linkInBioAdminApi = {
  get: () => request<{ page: LinkInBioPageSettings; buttons: LinkInBioButton[] }>("/admin/link-in-bio"),
  saveHeadline: (headline: string) =>
    request<LinkInBioPageSettings>("/admin/link-in-bio/page", { method: "PUT", body: JSON.stringify({ headline }) }),
  setPublished: (published: boolean) =>
    request<LinkInBioPageSettings>("/admin/link-in-bio/publish", { method: "PUT", body: JSON.stringify({ published }) }),
  create: (input: LinkInBioButtonInput) =>
    request<LinkInBioButton>("/admin/link-in-bio/buttons", { method: "POST", body: JSON.stringify(input) }),
  update: (id: number, patch: Partial<Omit<LinkInBioButtonInput, "key">>) =>
    request<LinkInBioButton>(`/admin/link-in-bio/buttons/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  remove: (id: number) => request<void>(`/admin/link-in-bio/buttons/${id}`, { method: "DELETE" }),
  reorder: (ids: number[]) =>
    request<LinkInBioButton[]>("/admin/link-in-bio/buttons/order", { method: "PUT", body: JSON.stringify({ ids }) }),
};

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
