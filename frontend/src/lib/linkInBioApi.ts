import { sessionFetch } from "@/lib/adminTransport";
import { API_BASE } from "@/lib/api";
import { AdminApiError } from "@/lib/retreatsApi";
import type { LinkInBioDesign, PublicLinkInBioButton } from "@/lib/linkInBioPublic";

export { LINK_IN_BIO_PREVIEW } from "@/lib/linkInBioPublic";

/**
 * Admin client for /link-in-bio v2 (migration 291): Admin > Website > Link in bio.
 *
 * Server: backend/src/routes/admin/linkInBio.ts. Public side: linkInBioPublic.ts.
 */

export interface LinkInBioButton extends PublicLinkInBioButton {
  sort: number;
  visible: boolean;
}

export interface LinkInBioPageSettings {
  headline: string;
  published: boolean;
  design: LinkInBioDesign;
  updatedAt: string | null;
  updatedBy: string;
}

/** Unpublished changes (migration 292): shown only at ?preview=v2 until published. */
export interface LinkInBioDraft {
  design: LinkInBioDesign;
  headline: string;
  buttons: LinkInBioButton[];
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

export const linkInBioAdminApi = {
  /** Live page + buttons, and the draft (a copy of live when hasDraft is false). */
  get: () =>
    request<{ page: LinkInBioPageSettings; buttons: LinkInBioButton[]; draft: LinkInBioDraft; hasDraft: boolean }>("/admin/link-in-bio"),
  publishChanges: () => request<LinkInBioPageSettings>("/admin/link-in-bio/draft/publish", { method: "POST" }),
  discardChanges: () => request<void>("/admin/link-in-bio/draft", { method: "DELETE" }),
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

