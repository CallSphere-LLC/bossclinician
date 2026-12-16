/**
 * The names a server loader files its result under and a page reads it back by.
 *
 * Re-exported from `entry-server.tsx`, so the backend's loaders call these
 * exact functions rather than repeating the strings. A key that only matched by
 * convention would fail silently: the page would simply fetch again on mount
 * and the mismatch would show up as a flicker in production, not as an error.
 */
export const ssrKeys = {
  websitePublication: (page: string) => `website:publication:${page}`,
  /** Every page: the owner's published "Website text" edits (siteText/runtime.ts). */
  siteText: () => "site-text",
  testimonials: () => "testimonials",
  courses: () => "courses",
  resources: () => "resources",
  /** The archive listing. One key per tag filter — they are different pages. */
  blogList: (tag?: string) => `blog:list:${tag ?? ""}`,
  podcast: (slug: string) => `podcast:${slug}`,
  blogPost: (slug: string) => `blog:post:${slug}`,
  courseDetail: (slug: string) => `course:${slug}`,
  /** /lounge: founding/standard phase and VIP seats (GET /api/lounge/pricing). */
  loungePricing: () => "lounge:pricing",
  /** /upcoming-retreats: listed, not-yet-ended retreats (GET /api/upcoming-retreats). */
  retreatDetail: (slug: string) => `retreats:detail:${slug}`,
  upcomingRetreats: () => "retreats:upcoming",
  /** /link-in-bio: v2 headline + visible buttons, or null v2 while unpublished (migration 291). */
  linkInBio: (preview: boolean) => `link-in-bio:${preview ? "preview" : "live"}`,
} as const;
