import { API_BASE } from "@/lib/api";
import { sessionFetch } from "@/lib/adminTransport";
import type { SiteTextOverrides } from "@/siteText/core";

/** Admin › Website text. Server: backend/src/routes/admin/siteText.ts. */

export interface SiteTextSummary {
  page: string;
  revision: number | null;
  draftChanges: number;
  publishedAt: string | null;
  publishedChanges: number;
  hasUnpublished: boolean;
}

export interface SiteTextVersion {
  id: number;
  changeCount: number;
  publishedAt: string;
  publishedBy: string;
  restoredFrom: number | null;
}

export interface SiteTextPageState {
  page: string;
  draft: { overrides: SiteTextOverrides; revision: number; updatedAt: string | null; updatedBy: string | null };
  live: { id: number; overrides: SiteTextOverrides; publishedAt: string } | null;
  history: SiteTextVersion[];
}

/** An error whose message is already written for the owner to read. */
export class SiteTextError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await sessionFetch(`${API_BASE}/admin/site-text${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  }, true);
  if (!res.ok) {
    let message = "";
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      message = body.error ?? body.message ?? "";
    } catch { /* no body */ }
    if (res.status === 401) message = "You've been signed out. Please sign in again.";
    else if (res.status === 403) message = "Your account can't do that. Ask the owner to publish.";
    else if (res.status >= 500 || !message) message = "Something went wrong on our side. Your words are still in the editor; try again in a moment.";
    throw new SiteTextError(message, res.status);
  }
  return (await res.json()) as T;
}

const page = (key: string) => "/" + encodeURIComponent(key);

export const siteTextApi = {
  list: () => call<SiteTextSummary[]>(""),
  get: (key: string) => call<SiteTextPageState>(page(key)),
  save: (key: string, revision: number, overrides: SiteTextOverrides) =>
    call<SiteTextPageState>(page(key), { method: "PUT", body: JSON.stringify({ revision, overrides }) }),
  discard: (key: string) => call<SiteTextPageState>(page(key), { method: "DELETE" }),
  publish: (key: string, revision: number) =>
    call<SiteTextPageState>(page(key) + "/publish", { method: "POST", body: JSON.stringify({ revision }) }),
  restore: (key: string, versionId: number | "original") =>
    call<SiteTextPageState>(`${page(key)}/restore/${versionId}`, { method: "POST", body: "{}" }),
};

export function siteTextErrorMessage(err: unknown): string {
  return err instanceof SiteTextError ? err.message : "We couldn't reach the website. Check your connection and try again.";
}
