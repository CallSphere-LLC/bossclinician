import type { WebsiteDocument, WebsiteDraft } from "@/components/website/WebsiteSections";
import { sessionFetch } from "@/lib/adminTransport";
import { visitorHeaders } from "@/lib/trafficTracker";
import type { HoneypotPayload } from "@/components/forms/useHoneypot";
import type {
  AdminStats,
  AdminUser,
  BlogCard,
  BlogPost,
  ChatResponse,
  CheckoutOrder,
  Course,
  Lead,
  LeadPayload,
  Page,
  PublicForm,
  PublicFunnel,
  Resource,
  Subscriber,
  Testimonial,
} from "@/types";
import type {
  Challenge,
  ChallengeEntry,
  ChatSessionDetail,
  ChatSessionSummary,
  Community,
  CommunityBadge,
  CommunityChannel,
  CommunityComment,
  CommunityDetail,
  CommunityEvent,
  CommunityMembership,
  CommunityPost,
  CourseModule,
  Coupon,
  DashboardOverview,
  Enrollment,
  Invoice,
  LeaderboardEntry,
  MediaAsset,
  MediaVisibility,
  Member,
  Payment,
  Plan,
  RevenueSummary,
  StripeStatus,
  PayPalStatus,
  Subscription,
  AdminAccessGroup,
  AdminAccessGroupGrants,
  AdminAccessGroupMember,
  AdminChannelInvite,
  AdminCommunityReport,
  AdminOfferAccessGroup,
  AdminCommunityOffer,
  AdminLiveVisit,
  AdminPointRule,
  AdminScheduledPost,
  MergeTag,
  MergeTagSource,
  SavedEmailTemplate,
  SendingDomainReport,
  SequenceStatsReport,
} from "@/types/admin";

/**
 * Exported for the resumable upload client, which drives XMLHttpRequest itself
 * (fetch reports no upload progress) and so cannot go through `request` below.
 */
export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api";

class ApiError extends Error {
  status: number;
  readonly mfaRequired: boolean;
  /**
   * The server's per-field corrections, when the refusal named any.
   *
   * Flattened to one sentence per field, matching `CommerceError` — a form puts
   * a single line under the offending box, and zod's array is only ever read
   * for its first entry.
   *
   * Discarding this is what forced a second HTTP client into existence:
   * `adminCommerceApi` carries its own `commerceRequest` purely so the offer
   * editor can name the field it is complaining about. Every other screen on
   * this client could manage only a toast, so "a plan needs a name" arrived as
   * a banner with no indication of which box was wrong.
   */
  readonly fieldErrors: Record<string, string>;
  constructor(
    message: string,
    status: number,
    fieldErrors: Record<string, string> = {},
    mfaRequired = false,
  ) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.mfaRequired = mfaRequired;
  }
}

/**
 * The per-field messages on a refusal, or an empty object.
 *
 * Lets a screen read them without first working out whether the failure was a
 * validation refusal, a network fault, or something fetch threw.
 */
export function fieldErrorsOf(err: unknown): Record<string, string> {
  return err instanceof ApiError ? err.fieldErrors : {};
}

/** Whether the password was accepted and the account now needs its second factor. */
export function isMfaRequiredError(err: unknown): boolean {
  return err instanceof ApiError && err.mfaRequired;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  // Links a lead or sign-up to the visit behind it; empty without analytics consent.
  for (const [name, value] of Object.entries(visitorHeaders(options.method))) {
    if (!headers.has(name)) headers.set(name, value);
  }

  const res = await sessionFetch(`${API_BASE}${path}`, { ...options, headers });

  if (!res.ok) {
    // The status travels on the error; screens turn it into something the
    // business owner can act on (see pages/admin/ui/friendly.ts). This default
    // is the last resort, so it says what to do rather than what broke.
    let message = "Something went wrong. Please try again in a moment.";
    let mfaRequired = false;
    const fieldErrors: Record<string, string> = {};
    try {
      const body = (await res.json()) as {
        error?: string;
        message?: string;
        mfaRequired?: boolean;
        details?: { fieldErrors?: Record<string, string[]> };
      };
      message = body.error ?? body.message ?? message;
      mfaRequired = body.mfaRequired === true;
      for (const [field, messages] of Object.entries(body.details?.fieldErrors ?? {})) {
        const first = messages?.[0];
        if (first) fieldErrors[field] = first;
      }
    } catch {
      // ignore parse errors
    }
    throw new ApiError(message, res.status, fieldErrors, mfaRequired);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

// ---- Public collections ----

export const api = {
  courses: () => request<Course[]>("/courses"),
  /**
   * One course with its curriculum outline and the offers it is sold through.
   * The route every legacy product URL redirects to — see the `redirects` table.
   */
  courseDetail: (slug: string) => request<Course>(`/courses/${encodeURIComponent(slug)}`),
  resources: () => request<Resource[]>("/resources"),
  testimonials: () => request<Testimonial[]>("/testimonials"),
  blogList: (params?: { tag?: string; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.tag) qs.set("tag", params.tag);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ items: BlogCard[]; total: number; page: number; pageSize: number }>(
      `/blog${suffix}`,
    );
  },
  blogPost: (slug: string) => request<BlogPost>(`/blog/${slug}`),
  page: (slug: string) => request<Page>(`/pages/${slug}`),
  settings: () => request<Record<string, unknown>>("/settings"),
  /** `id` is absent when the endpoint answered a bot without storing the row. */
  submitLead: (payload: LeadPayload) =>
    request<{ ok: true; id?: number }>("/leads", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  subscribe: (email: string, source: string, funnelStepId?: number) =>
    request<{ ok: true }>("/subscribe", {
      method: "POST",
      body: JSON.stringify({ email, source, funnelStepId }),
    }),
  /** Reading a form counts as a view server-side; that is what the opt-in rate is measured against. */
  publicForm: (slug: string) => request<PublicForm>(`/forms/${encodeURIComponent(slug)}`),
  /**
   * The endpoint takes the answers under a `data` envelope — the keys are
   * whatever the admin named their fields, so they cannot sit at the top level
   * next to the schema's own properties.
   *
   * `email` is that envelope's one named field, and it is worth filling: left
   * out, the server falls back to a field literally *keyed* `email`, and a
   * form whose email field is keyed anything else creates no lead at all.
   */
  submitForm: (slug: string, data: Record<string, unknown>, email?: string, honeypot?: HoneypotPayload) =>
    request<{ ok: true; message: string; confirmationRequired?: boolean; resultsEmailed?: boolean }>(`/forms/${encodeURIComponent(slug)}/submit`, {
      method: "POST",
      body: JSON.stringify(email ? { data, email, ...honeypot } : { data, ...honeypot }),
    }),
  /** Reading a funnel does not count a view — the step counters do, below. */
  publicFunnel: (slug: string) => request<PublicFunnel>(`/funnels/${encodeURIComponent(slug)}`),
  /** Step counters behind the funnel report. Fire-and-forget: 204, no body. */
  funnelStepEvent: (stepId: number, event: "view" | "click" | "convert") =>
    request<void>(`/funnels/steps/${stepId}/${event}`, { method: "POST" }),
  chat: (sessionId: string | null, message: string) =>
    request<ChatResponse>("/chat", {
      method: "POST",
      body: JSON.stringify({ sessionId, message }),
    }),
  /** Creates a Stripe Checkout Session; returns the hosted-checkout URL. */
  createCheckoutSession: (slug: string, email?: string) =>
    request<{ url: string }>("/checkout/session", {
      method: "POST",
      body: JSON.stringify({ slug, ...(email ? { email } : {}) }),
    }),
  /** Reads back an order by Stripe session id (webhook-confirmed status only). */
  checkoutOrder: (sessionId: string) =>
    request<CheckoutOrder>(`/checkout/session/${encodeURIComponent(sessionId)}`),
};

// ---- Admin ----

/**
 * Splits a whole name into the first/last pair the member row also carries.
 *
 * Everything up to the first space is the first name and the rest is the last,
 * which is wrong for some names and right for the overwhelming majority — and
 * it is only ever used to keep the pair agreeing with the whole name that was
 * typed, never to decide how somebody is addressed. A caller that already holds
 * the two halves passes them and this leaves them alone.
 */
function withSplitName<T extends { name?: string; firstName?: string; lastName?: string }>(
  data: T,
): T {
  if (data.name === undefined || data.firstName !== undefined || data.lastName !== undefined) {
    return data;
  }
  const whole = data.name.trim();
  const gap = whole.indexOf(" ");
  return {
    ...data,
    firstName: gap === -1 ? whole : whole.slice(0, gap),
    lastName: gap === -1 ? "" : whole.slice(gap + 1).trim(),
  };
}

export const adminApi = {
  forgotPassword: (email: string, next?: string) =>
    request<{ ok: true }>("/admin/forgot-password", { method: "POST", body: JSON.stringify({ email, next }) }),
  resetPassword: (token: string, password: string) =>
    request<{ ok: true }>("/admin/reset-password", { method: "POST", body: JSON.stringify({ token, password }) }),
  login: (email: string, password: string, code?: string) =>
    request<{ user: AdminUser }>("/admin/login", {
      method: "POST",
      body: JSON.stringify({ email, password, ...(code ? { code } : {}) }),
    }),
  /** What the sign-in page may offer besides email and password. Needs no session. */
  signinOptions: () => request<{ googleEnabled: boolean }>("/admin/signin-options"),
  /**
   * Ends the session on the server as well as in this browser.
   *
   * Dropping the token locally is not signing out: the session row stays live
   * until it expires, it keeps showing on the "where you're signed in" list as
   * though the laptop were still open, and anything that copied the token
   * before it was cleared still works. Answers 204 and never a body.
   */
  logout: () => request<void>("/admin/logout", { method: "POST" }),
  me: () => request<AdminUser>("/admin/me"),
  stats: () => request<AdminStats>("/admin/stats"),

  blogList: () => request<BlogPost[]>("/admin/blog"),
  blogCreate: (data: Partial<BlogPost>) =>
    request<BlogPost>("/admin/blog", { method: "POST", body: JSON.stringify(data) }),
  blogUpdate: (id: string, data: Partial<BlogPost>) =>
    request<BlogPost>(`/admin/blog/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  blogDelete: (id: string) => request<void>(`/admin/blog/${id}`, { method: "DELETE" }),

  coursesList: () => request<Course[]>("/admin/courses"),
  courseCreate: (data: Partial<Course>) =>
    request<Course>("/admin/courses", { method: "POST", body: JSON.stringify(data) }),
  courseUpdate: (id: string, data: Partial<Course>) =>
    request<Course>(`/admin/courses/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  courseDelete: (id: string) => request<void>(`/admin/courses/${id}`, { method: "DELETE" }),

  testimonialsList: () => request<Testimonial[]>("/admin/testimonials"),
  testimonialCreate: (data: Partial<Testimonial>) =>
    request<Testimonial>("/admin/testimonials", { method: "POST", body: JSON.stringify(data) }),
  testimonialUpdate: (id: string, data: Partial<Testimonial>) =>
    request<Testimonial>(`/admin/testimonials/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  testimonialDelete: (id: string) =>
    request<void>(`/admin/testimonials/${id}`, { method: "DELETE" }),

  resourcesList: () => request<Resource[]>("/admin/resources"),
  resourceCreate: (data: Partial<Resource>) =>
    request<Resource>("/admin/resources", { method: "POST", body: JSON.stringify(data) }),
  resourceUpdate: (id: string, data: Partial<Resource>) =>
    request<Resource>(`/admin/resources/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  resourceDelete: (id: string) => request<void>(`/admin/resources/${id}`, { method: "DELETE" }),

  websiteDraftPages: () => request<{ page: string; title: string }[]>("/admin/website-drafts"),
  websiteDraftGet: (page: string, surface: string) =>
    request<WebsiteDraft | null>(`/admin/website-drafts/${encodeURIComponent(page)}/${encodeURIComponent(surface)}`),
  websiteDraftSave: (page: string, surface: string, draft: WebsiteDraft) =>
    request<WebsiteDraft>(`/admin/website-drafts/${encodeURIComponent(page)}/${encodeURIComponent(surface)}`, {
      method: "PUT", body: JSON.stringify(draft),
    }),

  websiteDraftHistory: (page: string) =>
    request<{ revision: number; publishedAt: string }[]>(`/admin/website-drafts/${encodeURIComponent(page)}/sales/history`),
  websiteDraftVersion: (page: string, revision: number) =>
    request<WebsiteDocument>(`/admin/website-drafts/${encodeURIComponent(page)}/sales/history/${revision}`),

  websiteDraftPublication: (page: string, draft: WebsiteDraft, action: "publish" | "withdraw") =>
    request<WebsiteDraft>(`/admin/website-drafts/${encodeURIComponent(page)}/sales/publication`, {
      method: "POST",
      body: JSON.stringify({ revision: draft.revision, publishedRevision: draft.publishedRevision ?? null, action }),
    }),

  pagesList: () =>
    request<{ slug: string; title: string; description: string; updatedAt: string }[]>(
      "/admin/pages",
    ),
  pageGet: (slug: string) => request<Page>(`/admin/pages/${slug}`),
  pageUpdate: (slug: string, data: Partial<Page>) =>
    request<Page>(`/admin/pages/${slug}`, { method: "PUT", body: JSON.stringify(data) }),

  leadsList: () => request<Lead[]>("/admin/leads"),
  leadUpdate: (id: string, status: string) =>
    request<Lead>(`/admin/leads/${id}`, { method: "PUT", body: JSON.stringify({ status }) }),
  leadDelete: (id: string | number) => request<void>(`/admin/leads/${id}`, { method: "DELETE" }),

  subscribersList: () => request<Subscriber[]>("/admin/subscribers"),

  // Session ids are client-generated UUIDs, but they still travel in the path —
  // encode them rather than trusting their shape.
  chatSessions: () => request<ChatSessionSummary[]>("/admin/chats"),
  chatSession: (id: string) =>
    request<ChatSessionDetail>(`/admin/chats/${encodeURIComponent(id)}`),
  chatSessionDelete: (id: string) =>
    request<{ ok: true }>(`/admin/chats/${encodeURIComponent(id)}`, { method: "DELETE" }),

  settingsGet: () => request<Record<string, unknown>>("/admin/settings"),
  settingsUpdate: (data: Record<string, unknown>) =>
    request<Record<string, unknown>>("/admin/settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  generateBlog: (topic: string, tone?: string, keywords?: string[]) =>
    request<{ title: string; excerpt: string; bodyMd: string; tags: string[] }>(
      "/admin/ai/generate-blog",
      { method: "POST", body: JSON.stringify({ topic, tone, keywords }) },
    ),

  /**
   * `visibility` decides which storage root the file lands in, and it is not
   * optional: a public file is served to anyone at /uploads, a protected one is
   * reachable only through a signed, expiring, member-bound link. A course
   * video and a blog cover are the same mp4 to a mimetype check, so the caller
   * has to say which it is.
   */
  uploadMedia: (file: File, visibility: MediaVisibility) => {
    const form = new FormData();
    form.append("file", file);
    return request<MediaAsset>(`/admin/media?visibility=${visibility}`, {
      method: "POST",
      body: form,
    });
  },

  // ---- Dashboard ----
  overview: () => request<DashboardOverview>("/admin/stats/overview"),

  // ---- Media library ----
  mediaList: (kind?: string) =>
    request<MediaAsset[]>(`/admin/media${kind && kind !== "all" ? `?kind=${kind}` : ""}`),
  mediaRename: (id: number, title: string) =>
    request<MediaAsset>(`/admin/media/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  mediaDelete: (id: number) => request<void>(`/admin/media/${id}`, { method: "DELETE" }),
  /**
   * A URL the admin can actually play or show.
   *
   * A file only buyers can open is stored as `protected:<key>`, which is a
   * reference and not an address — handed straight to a <video> it draws an
   * empty box. This trades it for a signed link that works for a couple of
   * hours. A public file comes back unchanged, so callers never have to ask
   * which sort they are holding.
   */
  mediaPreview: (reference: string) =>
    request<{ url: string; expiresAt: string | null }>("/admin/media/preview", {
      method: "POST",
      body: JSON.stringify({ reference }),
    }),

  // ---- Curriculum ----
  curriculum: (courseId: number) => request<CourseModule[]>(`/admin/curriculum/${courseId}`),
  moduleCreate: (courseId: number, data: { title: string; summary?: string }) =>
    request<CourseModule>(`/admin/curriculum/${courseId}/modules`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  moduleUpdate: (id: number, data: Record<string, unknown>) =>
    request<CourseModule>(`/admin/curriculum/modules/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  moduleDelete: (id: number) =>
    request<void>(`/admin/curriculum/modules/${id}`, { method: "DELETE" }),
  lessonCreate: (moduleId: number, data: Record<string, unknown>) =>
    request<CourseModule["lessons"][number]>(`/admin/curriculum/modules/${moduleId}/lessons`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  lessonUpdate: (id: number, data: Record<string, unknown>) =>
    request<CourseModule["lessons"][number]>(`/admin/curriculum/lessons/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  lessonDelete: (id: number) =>
    request<void>(`/admin/curriculum/lessons/${id}`, { method: "DELETE" }),
  lessonFiles: (id: number) =>
    request<import("@/types/admin").LessonFile[]>(`/admin/curriculum/lessons/${id}/files`),
  lessonFileAdd: (id: number, data: Record<string, unknown>) =>
    request<import("@/types/admin").LessonFile>(`/admin/curriculum/lessons/${id}/files`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  lessonFileDelete: (lessonId: number, fileId: number) =>
    request<void>(`/admin/curriculum/lessons/${lessonId}/files/${fileId}`, { method: "DELETE" }),

  // ---- Members ----
  membersList: () => request<Member[]>("/admin/members"),
  /**
   * The filtered view of the same list. Paging is always sent, which is what
   * makes the endpoint answer with a counted page rather than a bare array —
   * the total is what tells the screen its results were cut short.
   */
  membersSearch: (params: {
    q?: string;
    status?: string;
    courseId?: number;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.status) qs.set("status", params.status);
    if (params.courseId) qs.set("courseId", String(params.courseId));
    qs.set("page", String(params.page ?? 1));
    qs.set("limit", String(params.limit ?? 200));
    return request<{ items: Member[]; total: number; page: number; pageSize: number }>(
      `/admin/members?${qs.toString()}`,
    );
  },
  memberImpersonate: (id: number) =>
    request<{ accessToken: string; member: Member }>(`/admin/members/${id}/impersonate`, {
      method: "POST",
    }),
  memberResetPassword: (id: number) =>
    request<{ ok: true }>(`/admin/members/${id}/reset-password`, { method: "POST" }),
  /**
   * Confirm a member's email address on their behalf, and send the confirmation
   * email again.
   *
   * Confirmation gates posting, commenting and every point a member can earn,
   * and the only key was a link in an email — so while mail is not arriving,
   * nobody can use the social half of the product and nobody could help them.
   * Both are audited on the server.
   */
  memberConfirmEmail: (id: number) =>
    request<{ changed: boolean; confirmation: { label: string; confirmed: boolean } }>(
      `/admin/members/${id}/confirm-email`,
      { method: "POST" },
    ),
  memberResendConfirmation: (id: number) =>
    request<{ state: "sent" | "throttled" | "failed"; to: string; error: string }>(
      `/admin/members/${id}/resend-confirmation`,
      { method: "POST" },
    ),
  memberSuspend: (id: number) => request<void>(`/admin/members/${id}/suspend`, { method: "POST" }),
  memberReactivate: (id: number) =>
    request<void>(`/admin/members/${id}/reactivate`, { method: "POST" }),
  memberExport: (id: number) => request<Record<string, unknown>>(`/admin/members/${id}/export`),
  /**
   * Bypasses `request` because the answer is a spreadsheet, not JSON — the
   * shared helper would try to parse it and throw away the file.
   */
  membersExportCsv: async () => {
    const res = await sessionFetch(`${API_BASE}/admin/members/export.csv`);
    if (!res.ok) {
      throw new ApiError("That download didn't finish. Please try again in a moment.", res.status);
    }
    return res.blob();
  },
  membersImport: (rows: Record<string, string>[]) =>
    request<{
      created: number;
      updated: number;
      skipped: number;
      // The route answers `{ row, reason }` for each rejected line; the other
      // shapes are older ones the screen still knows how to word.
      errors: (string | { row?: number; reason?: string; email?: string; message?: string })[];
    }>("/admin/members/import", { method: "POST", body: JSON.stringify({ rows }) }),
  memberCreate: (data: { email: string; name?: string; status?: string }) =>
    request<Member>("/admin/members", { method: "POST", body: JSON.stringify(data) }),
  /**
   * Saves a member's details.
   *
   * A member's name is stored three ways — `name`, `first_name`, `last_name` —
   * and every screen that shows one prefers the pair, falling back to `name`
   * only when the pair is empty. So sending `name` on its own writes a column
   * nothing displays: the edit box accepts a new name, the save succeeds, and
   * the row in the table is unchanged. Whoever passes a whole name here means
   * "this is what they are called", so the pair is filled in from it unless the
   * caller has the two halves already and passes them itself.
   */
  memberUpdate: (
    id: number,
    data: {
      name?: string;
      firstName?: string;
      lastName?: string;
      timezone?: string;
      status?: string;
    },
  ) =>
    request<Member>(`/admin/members/${id}`, {
      method: "PUT",
      body: JSON.stringify(withSplitName(data)),
    }),
  memberDelete: (id: number) => request<void>(`/admin/members/${id}`, { method: "DELETE" }),
  memberEnrollments: (id: number) => request<Enrollment[]>(`/admin/members/${id}/enrollments`),
  memberEnroll: (id: number, courseId: number) =>
    request<Enrollment>(`/admin/members/${id}/enrollments`, {
      method: "POST",
      body: JSON.stringify({ courseId }),
    }),
  memberUnenroll: (id: number, courseId: number) =>
    request<void>(`/admin/members/${id}/enrollments/${courseId}`, { method: "DELETE" }),

  // ---- Community ----
  /** Live communities; `includeArchived` also returns the archived ones (the Community page only). */
  communities: (opts?: { includeArchived?: boolean }) =>
    request<Community[]>(`/admin/community${opts?.includeArchived ? "?include=archived" : ""}`),
  communityArchive: (id: number) =>
    request<Community>(`/admin/community/${id}/archive`, { method: "POST" }),
  communityRestore: (id: number) =>
    request<Community>(`/admin/community/${id}/restore`, { method: "POST" }),
  communityCreate: (data: Record<string, unknown>) =>
    request<Community>("/admin/community", { method: "POST", body: JSON.stringify(data) }),
  community: (id: number) => request<CommunityDetail>(`/admin/community/${id}`),
  communityUpdate: (id: number, data: Record<string, unknown>) =>
    request<Community>(`/admin/community/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  communityDelete: (id: number) => request<void>(`/admin/community/${id}`, { method: "DELETE" }),

  /* ---- email: saved templates and merge tags (3.2, 3.5) ---- */

  savedTemplates: () => request<SavedEmailTemplate[]>("/admin/saved-templates"),

  savedTemplateCreate: (data: { name: string; subject?: string; bodyMd?: string }) =>
    request<SavedEmailTemplate>("/admin/saved-templates", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  savedTemplateRename: (id: number, name: string) =>
    request<SavedEmailTemplate>(`/admin/saved-templates/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  savedTemplateDuplicate: (id: number) =>
    request<SavedEmailTemplate>(`/admin/saved-templates/${id}/duplicate`, { method: "POST" }),

  savedTemplateDelete: (id: number) =>
    request<void>(`/admin/saved-templates/${id}`, { method: "DELETE" }),

  mergeTags: (source?: MergeTagSource) =>
    request<MergeTag[]>(
      `/admin/saved-templates/merge-tags${source ? `?source=${encodeURIComponent(source)}` : ""}`,
    ),

  /* ---- email: the sending domain (3.9) ---- */

  sendingDomain: (domain?: string) =>
    request<SendingDomainReport>(
      `/admin/sending-domain${domain ? `?domain=${encodeURIComponent(domain)}` : ""}`,
    ),

  /* ---- sequences: specific excludes (3.7) ---- */

  sequenceExcludes: (id: number) =>
    request<{ offers: { id: number; title: string }[]; forms: { id: number; name: string }[] }>(
      `/admin/sequences/${id}/excludes`,
    ),

  sequenceExcludesSave: (id: number, offerIds: number[], formIds: number[]) =>
    request<{ ok: true }>(`/admin/sequences/${id}/excludes`, {
      method: "PUT",
      body: JSON.stringify({ offerIds, formIds }),
    }),

  /* ---- sequences: folder, duplicate an email, joined/left figures ---- */

  sequenceSetFolder: (id: number, folder: string) =>
    request<{ id: number; folder: string }>(`/admin/sequences/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ folder }),
    }),

  sequenceEmailDuplicate: (id: number, emailId: number) =>
    request<{ id: number; position: number; subject: string }>(
      `/admin/sequences/${id}/emails/${emailId}/duplicate`,
      { method: "POST" },
    ),

  sequenceStats: (id: number) => request<SequenceStatsReport>(`/admin/sequences/${id}/stats`),

  /* ---- gamification rules (2.7) ---- */

  pointRules: (communityId: number) =>
    request<AdminPointRule[]>(`/admin/community/${communityId}/point-rules`),

  pointRuleSave: (communityId: number, action: string, data: Record<string, unknown>) =>
    request<AdminPointRule>(`/admin/community/${communityId}/point-rules/${action}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  /* ---- access groups (2.10) ---- */

  accessGroups: (communityId: number) =>
    request<AdminAccessGroup[]>(`/admin/community/${communityId}/access-groups`),

  accessGroupCreate: (communityId: number, data: Record<string, unknown>) =>
    request<AdminAccessGroup>(`/admin/community/${communityId}/access-groups`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  accessGroupSave: (communityId: number, groupId: number, data: Record<string, unknown>) =>
    request<AdminAccessGroup>(`/admin/community/${communityId}/access-groups/${groupId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  accessGroupDelete: (communityId: number, groupId: number) =>
    request<void>(`/admin/community/${communityId}/access-groups/${groupId}`, {
      method: "DELETE",
    }),

  accessGroupMembers: (communityId: number, groupId: number) =>
    request<AdminAccessGroupMember[]>(
      `/admin/community/${communityId}/access-groups/${groupId}/members`,
    ),

  accessGroupAddMember: (communityId: number, groupId: number, memberId: number) =>
    request<{ ok: true }>(`/admin/community/${communityId}/access-groups/${groupId}/members`, {
      method: "POST",
      body: JSON.stringify({ memberId }),
    }),

  accessGroupRemoveMember: (communityId: number, groupId: number, memberId: number) =>
    request<void>(
      `/admin/community/${communityId}/access-groups/${groupId}/members/${memberId}`,
      { method: "DELETE" },
    ),

  /* ---- moderation and scheduling ---- */

  communityReports: (communityId: number, status = "open") =>
    request<AdminCommunityReport[]>(
      `/admin/community/${communityId}/reports?status=${encodeURIComponent(status)}`,
    ),

  communityReportResolve: (communityId: number, reportId: number, action: "hide" | "dismiss") =>
    request<{ ok: true }>(`/admin/community/${communityId}/reports/${reportId}/resolve`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),

  communityScheduledPosts: (communityId: number) =>
    request<AdminScheduledPost[]>(`/admin/community/${communityId}/scheduled-posts`),

  communityScheduledPostSave: (
    communityId: number,
    postId: number,
    data: Record<string, unknown>,
  ) =>
    request<{ id: number }>(`/admin/community/${communityId}/scheduled-posts/${postId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  communityLiveVisits: (communityId: number) =>
    request<AdminLiveVisit[]>(`/admin/community/${communityId}/live-visits`),

  /** A one-time link to the member site that signs the admin in as the host. */
  communityLiveHostLink: (communityId: number) =>
    request<{ url: string; expiresInSeconds: number }>(
      `/admin/community/${communityId}/live/host-link`,
      { method: "POST" },
    ),

  /**
   * The same one-time host link, landing in the community feed (a channel, and
   * optionally one post's replies) so the admin can post and reply as herself.
   * Used by the participant preview, which is read-only (QA row 168).
   */
  communityHostLink: (communityId: number, target: { channel?: string; post?: number } = {}) =>
    request<{ url: string; expiresInSeconds: number }>(
      `/admin/community/${communityId}/host-link`,
      { method: "POST", body: JSON.stringify(target) },
    ),

  communityGuidelinesSave: (communityId: number, guidelinesMd: string) =>
    request<{ reAccceptanceRequired: boolean }>(
      `/admin/community/${communityId}/guidelines`,
      { method: "PUT", body: JSON.stringify({ guidelinesMd }) },
    ),

  channelCreate: (communityId: number, data: Record<string, unknown>) =>
    request<CommunityChannel>(`/admin/community/${communityId}/channels`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  channelUpdate: (id: number, data: Record<string, unknown>) =>
    request<CommunityChannel>(`/admin/community/channels/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  channelDelete: (id: number) =>
    request<void>(`/admin/community/channels/${id}`, { method: "DELETE" }),
  /** Every channel in the community, in the order members should see them. */
  channelReorder: (communityId: number, channelIds: number[]) =>
    request<{ channelIds: number[] }>(`/admin/community/${communityId}/channels/order`, {
      method: "PUT",
      body: JSON.stringify({ channelIds }),
    }),
  /** The offers that sell this community, and the tier each one grants. */
  communityOffers: (communityId: number) =>
    request<AdminCommunityOffer[]>(`/admin/community/${communityId}/offers`),

  /** Who has been let into an invite-only channel. */
  channelInvites: (channelId: number) =>
    request<AdminChannelInvite[]>(`/admin/community/channels/${channelId}/invites`),
  channelInviteAdd: (channelId: number, memberId: number) =>
    request<{ ok: true }>(`/admin/community/channels/${channelId}/invites`, {
      method: "POST",
      body: JSON.stringify({ memberId }),
    }),
  channelInviteRemove: (channelId: number, memberId: number) =>
    request<void>(`/admin/community/channels/${channelId}/invites/${memberId}`, {
      method: "DELETE",
    }),

  /** What sells a tier: the offers, products and plans that name it. */
  accessGroupGrants: (communityId: number, groupId: number) =>
    request<AdminAccessGroupGrants>(
      `/admin/community/${communityId}/access-groups/${groupId}/grants`,
    ),
  /**
   * The tier an offer grants. Its own endpoint so the offer editor can set it
   * with one call; the grant itself is derived from a live purchase, so a
   * refund takes the tier away with the access.
   */
  offerAccessGroup: (offerId: number) =>
    request<AdminOfferAccessGroup>(`/admin/community/offers/${offerId}/access-group`),
  offerAccessGroupSave: (offerId: number, accessGroupId: number | null) =>
    request<AdminOfferAccessGroup>(`/admin/community/offers/${offerId}/access-group`, {
      method: "PUT",
      body: JSON.stringify({ accessGroupId }),
    }),

  channelPosts: (channelId: number) =>
    request<CommunityPost[]>(`/admin/community/channels/${channelId}/posts`),
  // The write answers with the bare row: the counts come only from the list.
  postCreate: (channelId: number, data: Record<string, unknown>) =>
    request<Omit<CommunityPost, "commentCount" | "reactionCount">>(`/admin/community/channels/${channelId}/posts`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  postUpdate: (id: number, data: Record<string, unknown>) =>
    request<Omit<CommunityPost, "commentCount" | "reactionCount">>(`/admin/community/posts/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  postDelete: (id: number) => request<void>(`/admin/community/posts/${id}`, { method: "DELETE" }),
  postComments: (postId: number) =>
    request<CommunityComment[]>(`/admin/community/posts/${postId}/comments`),
  commentDelete: (id: number) =>
    request<void>(`/admin/community/comments/${id}`, { method: "DELETE" }),

  communityMembers: (id: number) =>
    request<CommunityMembership[]>(`/admin/community/${id}/members`),
  communityAddMember: (id: number, memberId: number, role?: string) =>
    request<CommunityMembership>(`/admin/community/${id}/members`, {
      method: "POST",
      body: JSON.stringify({ memberId, role }),
    }),
  membershipUpdate: (id: number, data: { role?: string; points?: number }) =>
    request<CommunityMembership>(`/admin/community/memberships/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  membershipDelete: (id: number) =>
    request<void>(`/admin/community/memberships/${id}`, { method: "DELETE" }),
  leaderboard: (id: number, period: "week" | "month" | "all" = "all") =>
    request<LeaderboardEntry[]>(`/admin/community/${id}/leaderboard?period=${period}`),

  challenges: (communityId: number) =>
    request<Challenge[]>(`/admin/community/${communityId}/challenges`),
  challengeCreate: (communityId: number, data: Record<string, unknown>) =>
    request<Challenge>(`/admin/community/${communityId}/challenges`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  challengeUpdate: (id: number, data: Record<string, unknown>) =>
    request<Challenge>(`/admin/community/challenges/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  challengeDelete: (id: number) =>
    request<void>(`/admin/community/challenges/${id}`, { method: "DELETE" }),
  challengeEntries: (id: number) =>
    request<ChallengeEntry[]>(`/admin/community/challenges/${id}/entries`),
  entryApprove: (id: number) =>
    request<{ ok: true }>(`/admin/community/entries/${id}/approve`, { method: "PUT" }),

  communityEvents: (communityId: number) =>
    request<CommunityEvent[]>(`/admin/community/${communityId}/events`),
  eventCreate: (communityId: number, data: Record<string, unknown>) =>
    request<CommunityEvent>(`/admin/community/${communityId}/events`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  /**
   * Changes a community event that is already on the calendar.
   *
   * Without this the only way to move an event an hour later is to delete it
   * and schedule a new one, which drops every RSVP against it. The events tab
   * in the admin still offers no edit form — wiring one up is what this is for.
   */
  eventUpdate: (id: number, data: Record<string, unknown>) =>
    request<CommunityEvent>(`/admin/community/events/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  eventDelete: (id: number) =>
    request<void>(`/admin/community/events/${id}`, { method: "DELETE" }),

  badges: (communityId: number) =>
    request<CommunityBadge[]>(`/admin/community/${communityId}/badges`),
  badgeCreate: (communityId: number, data: Record<string, unknown>) =>
    request<CommunityBadge>(`/admin/community/${communityId}/badges`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  badgeDelete: (id: number) =>
    request<void>(`/admin/community/badges/${id}`, { method: "DELETE" }),

  // ---- Sales ----
  plans: () => request<Plan[]>("/admin/sales/plans"),
  planCreate: (data: Record<string, unknown>) =>
    request<Plan>("/admin/sales/plans", { method: "POST", body: JSON.stringify(data) }),
  planUpdate: (id: number, data: Record<string, unknown>) =>
    request<Plan>(`/admin/sales/plans/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  planDelete: (id: number) => request<void>(`/admin/sales/plans/${id}`, { method: "DELETE" }),

  payments: () => request<Payment[]>("/admin/sales/payments"),
  subscriptions: () => request<Subscription[]>("/admin/sales/subscriptions"),
  requestSubscriptionCancel: (id: number) =>
    request<Subscription>(`/admin/sales/subscriptions/${id}/request-cancel`, { method: "POST" }),
  invoices: () => request<Invoice[]>("/admin/sales/invoices"),
  revenue: () => request<RevenueSummary>("/admin/sales/revenue"),
  stripeStatus: () => request<StripeStatus>("/admin/sales/stripe-status"),
  paypalStatus: () => request<PayPalStatus>("/admin/sales/paypal-status"),

  coupons: () => request<Coupon[]>("/admin/sales/coupons"),
  couponCreate: (data: Record<string, unknown>) =>
    request<Coupon>("/admin/sales/coupons", { method: "POST", body: JSON.stringify(data) }),
  couponUpdate: (id: number, data: Record<string, unknown>) =>
    request<Coupon>(`/admin/sales/coupons/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  couponToggle: (id: number, active: boolean) =>
    request<Coupon>(`/admin/sales/coupons/${id}`, {
      method: "PUT",
      body: JSON.stringify({ active }),
    }),
  couponDelete: (id: number) => request<void>(`/admin/sales/coupons/${id}`, { method: "DELETE" }),

  // ---- Growth suite ----
  // The backend exposes uniform CRUD for these resources, so one generic
  // helper per verb keeps this section from ballooning into 60 near-identical
  // methods.
  growthList: <T>(resource: string) => request<T[]>(`/admin/growth/${resource}`),
  growthGet: <T>(resource: string, id: number) =>
    request<T>(`/admin/growth/${resource}/${id}`),
  growthCreate: <T>(resource: string, data: Record<string, unknown>) =>
    request<T>(`/admin/growth/${resource}`, { method: "POST", body: JSON.stringify(data) }),
  growthUpdate: <T>(resource: string, id: number, data: Record<string, unknown>) =>
    request<T>(`/admin/growth/${resource}/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  growthDelete: (resource: string, id: number) =>
    request<{ ok: true }>(`/admin/growth/${resource}/${id}`, { method: "DELETE" }),

  // Nested / action endpoints that aren't plain CRUD
  podcastEpisodes: (podcastId: number) =>
    request<import("@/types/admin").PodcastEpisode[]>(
      `/admin/growth/podcasts/${podcastId}/episodes`,
    ),
  feedTokens: (podcastId: number) =>
    request<import("@/types/admin").FeedToken[]>(`/admin/growth/podcasts/${podcastId}/tokens`),
  feedTokenCreate: (podcastId: number, memberId?: number) =>
    request<import("@/types/admin").FeedToken>(`/admin/growth/podcasts/${podcastId}/tokens`, {
      method: "POST",
      body: JSON.stringify({ memberId }),
    }),
  feedTokenRevoke: (id: number) =>
    request<void>(`/admin/growth/tokens/${id}`, { method: "DELETE" }),

  newsletterIssues: (newsletterId: number) =>
    request<import("@/types/admin").NewsletterIssue[]>(
      `/admin/growth/newsletters/${newsletterId}/issues`,
    ),
  issueSend: (id: number) =>
    request<{ ok: true; recipients: number }>(`/admin/growth/issues/${id}/send`, {
      method: "POST",
    }),

  audienceCount: (campaign: {
    audience: string;
    segmentId?: number | null;
    includeTagIds?: number[];
    excludeSegmentIds?: number[];
    excludeTagIds?: number[];
  }) => {
    const query = new URLSearchParams();
    if (campaign.segmentId) query.set("segmentId", String(campaign.segmentId));
    if (campaign.includeTagIds?.length) query.set("includeTagIds", campaign.includeTagIds.join(","));
    if (campaign.excludeSegmentIds?.length) query.set("excludeSegmentIds", campaign.excludeSegmentIds.join(","));
    if (campaign.excludeTagIds?.length) query.set("excludeTagIds", campaign.excludeTagIds.join(","));
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    return request<{ audience: string; count: number }>(
      `/admin/growth/campaigns/audience/${campaign.audience}${suffix}`,
    );
  },
  campaignSend: (id: number) =>
    request<{ ok: true; queued: number }>(`/admin/growth/campaigns/${id}/send`, {
      method: "POST",
    }),
  campaignSchedule: (id: number, scheduledAt: string, timezone: string) =>
    request<import("@/types/admin").Campaign>(`/admin/growth/campaigns/${id}/schedule`, {
      method: "POST",
      body: JSON.stringify({ scheduledAt, timezone }),
    }),
  /**
   * Arms an event-relative schedule: "24 hours before the CEU", or "upon
   * registration, plus two hours".
   *
   * Its own call rather than fields on the campaign save, because the server
   * stamps the arming moment as part of it — that stamp is what stops an
   * already-closed window mailing the whole list on the next scheduler tick.
   */
  campaignScheduleEvent: (
    id: number,
    input: {
      anchorKind: "event_start" | "event_registration";
      anchorEventId: number;
      anchorOffsetMinutes: number;
    },
  ) =>
    request<import("@/types/admin").Campaign>(`/admin/growth/campaigns/${id}/schedule-event`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  campaignCancelSchedule: (id: number) =>
    request<import("@/types/admin").Campaign>(
      `/admin/growth/campaigns/${id}/cancel-schedule`,
      { method: "POST" },
    ),
  campaignTest: (data: { subject: string; bodyMd: string }) =>
    request<{ sent: true; to: string }>("/admin/growth/campaigns/test", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  availabilityRules: () =>
    request<{ rules: import("@/types/admin").AvailabilityRule[] }>("/admin/availability/rules"),
  availabilityRuleCreate: (data: Record<string, unknown>) =>
    request<{ rule: import("@/types/admin").AvailabilityRule }>("/admin/availability/rules", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  availabilityRuleDelete: (id: number) =>
    request<{ deleted: true }>(`/admin/availability/rules/${id}`, { method: "DELETE" }),
  availabilityOverrides: () =>
    request<{
      timezone: string;
      overrides: import("@/types/admin").AvailabilityOverride[];
    }>("/admin/availability/overrides"),
  availabilityOverrideCreate: (data: Record<string, unknown>) =>
    request<{ override: import("@/types/admin").AvailabilityOverride }>(
      "/admin/availability/overrides",
      { method: "POST", body: JSON.stringify(data) },
    ),
  availabilityOverrideDelete: (id: number) =>
    request<{ deleted: true }>(`/admin/availability/overrides/${id}`, { method: "DELETE" }),
  availabilityPreview: (durationMinutes = 60) =>
    request<import("@/types/admin").AvailabilityPreview>(
      `/admin/availability/preview?durationMinutes=${durationMinutes}`,
    ),

  funnelSteps: (funnelId: number) =>
    request<import("@/types/admin").FunnelStep[]>(`/admin/growth/funnels/${funnelId}/steps`),
  funnelBlueprint: (data: Record<string, unknown>) =>
    request<{
      funnel: import("@/types/admin").Funnel;
      stageCount: number;
      emailCount: number;
      formId: number;
      tagId: number;
      sequenceId: number;
    }>("/admin/growth/funnels/blueprint", { method: "POST", body: JSON.stringify(data) }),

  automationActions: (id: number) =>
    request<import("@/types/admin").AutomationAction[]>(
      `/admin/growth/automations/${id}/actions`,
    ),
  automationRuns: (id: number) =>
    request<import("@/types/admin").AutomationRun[]>(`/admin/growth/automations/${id}/runs`),
  automationTest: (id: number, payload: Record<string, unknown>) =>
    request<{ ok: true; note: string }>(`/admin/growth/automations/${id}/test`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  coachingSessions: (offerId?: number) =>
    request<import("@/types/admin").CoachingSession[]>(
      `/admin/growth/coaching/sessions${offerId ? `?offerId=${offerId}` : ""}`,
    ),
  coachingClients: (q = "") =>
    request<{ clients: Array<{ kind: "member" | "contact"; id: number; name: string; email: string }> }>(
      `/admin/growth/coaching/clients${q ? `?q=${encodeURIComponent(q)}` : ""}`,
    ),

  formSubmissions: (formId: number) =>
    request<import("@/types/admin").FormSubmission[]>(`/admin/growth/forms/${formId}/submissions`),

  // ---- Reports ----
  reportSubscriptions: () =>
    request<import("@/types/admin").SubscriptionReport>("/admin/growth/reports/subscriptions"),
  reportAudience: () =>
    request<import("@/types/admin").AudienceReport>("/admin/growth/reports/audience"),
  reportFunnels: () =>
    request<import("@/types/admin").FunnelReport[]>("/admin/growth/reports/funnels"),
  reportContent: () =>
    request<import("@/types/admin").ContentReport>("/admin/growth/reports/content"),
};

/*
 * The XHR upload that used to live here is gone. Every admin upload now goes
 * through lib/uploads/manager.ts, which sends the file in chunks it can retry
 * and resume; a single POST of a 400MB video had no way to survive the
 * connection dropping, which on the connections this admin is used from is not
 * an edge case.
 */

export { ApiError };

export const getWebsitePublication = (page: string) =>
  request<WebsiteDocument | null>(`/website-publications/${encodeURIComponent(page)}`);
