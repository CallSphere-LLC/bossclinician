import { Request, Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { serviceUnavailable } from "../../utils/httpError";
import { renderPage, ssrKeys } from "../../ssr/renderer";
import {
  loadBlogList,
  loadBlogPost,
  loadCourseDetail,
  loadCourses,
  loadResources,
  loadTestimonials,
} from "../../ssr/loaders";
import { loungePricingStatus } from "../../services/loungeSeats";
import { loadPublicPodcast } from "./growthPublic";
import { getListedRetreat, listUpcomingRetreats } from "./retreatsPublic";
import { isWebsitePageKey, loadWebsitePublication } from "../../services/websitePublications";
import { loadPublishedSiteTextSafe } from "../../services/siteText";
import { LINK_IN_BIO_PREVIEW, loadPublicLinkInBio } from "../../services/linkInBio";

/**
 * HTML for the public marketing pages.
 *
 * These are the URLs a crawler asks for and the 125 indexed bossclinician.com
 * paths redirect to, and until now every one of them answered with an empty
 * `<div id="root">`. nginx sends exactly this list here; everything else — the
 * member app, the admin, checkout — keeps being served as the client-rendered
 * shell it has always been. Those are all behind a sign-in, no crawler sees
 * them, and rendering them on the server would multiply the risk for nothing.
 *
 * A route's loader reads what its page needs, and nothing else: the payload is
 * embedded in the document, so anything put in here is published.
 */
export const renderRouter = Router();

type SsrKeys = NonNullable<ReturnType<typeof ssrKeys>>;
type Loader = (req: Request, keys: SsrKeys) => Promise<Record<string, unknown>>;

const websitePublication: Loader = async (req, keys) => {
  const path = req.path.replace(/^\/|\/$/g, "");
  const page = req.params.studioSlug ? "custom:" + req.params.studioSlug : path === "retreats/bali-2027" ? "retreats" : path || "home";
  return typeof keys.websitePublication === "function"
    ? { [keys.websitePublication(page)]: isWebsitePageKey(page) ? await loadWebsitePublication(page) : null }
    : {};
};

const podcast: Loader = async (req, keys) => ({
  [keys.podcast(req.params.slug)]: await loadPublicPodcast(req.params.slug),
});

const ROUTES: { path: string; load?: Loader }[] = [
  {
    path: "/",
    load: async (req, keys) => ({ ...await websitePublication(req, keys), [keys.testimonials()]: await loadTestimonials() }),
  },
  { path: "/about", load: websitePublication },
  {
    path: "/courses",
    load: async (req, keys) => ({ ...await websitePublication(req, keys), [keys.courses()]: await loadCourses() }),
  },
  { path: "/services/:slug", load: async (req, keys) => ({ [keys.courseDetail(req.params.slug)]: await loadCourseDetail(req.params.slug) }) },
  { path: "/downloads/:slug", load: async (req, keys) => ({ [keys.courseDetail(req.params.slug)]: await loadCourseDetail(req.params.slug) }) },
  // Where 55 of the legacy bossclinician.com product URLs land.
  {
    path: "/courses/:slug",
    load: async (req, keys) => ({
      [keys.courseDetail(req.params.slug)]: await loadCourseDetail(req.params.slug),
    }),
  },
  { path: "/documentationondemand", load: async (_req, keys) => ({ [keys.courseDetail("dos-and-donts-of-clinical-documentation-replay")]: await loadCourseDetail("dos-and-donts-of-clinical-documentation-replay") }) },
  { path: "/partners" },
  {
    path: "/resources",
    load: async (req, keys) => ({ ...await websitePublication(req, keys), [keys.resources()]: await loadResources() }),
  },
  { path: "/resource-hub", load: websitePublication },
  {
    // The tag archives are 21 separately indexed URLs on the live site, so the
    // filtered listing is rendered as its own page rather than as the unfiltered
    // one with a query string hanging off it.
    path: "/blog",
    load: async (req, keys) => {
      const tag = typeof req.query.tag === "string" ? req.query.tag : undefined;
      return { ...await websitePublication(req, keys), [keys.blogList(tag)]: await loadBlogList(tag) };
    },
  },
  {
    path: "/blog/:slug",
    load: async (req, keys) => ({
      [keys.blogPost(req.params.slug)]: await loadBlogPost(req.params.slug),
    }),
  },
  { path: "/podcasts/:slug", load: podcast },
  { path: "/podcasts/:slug/episodes/:episodeId", load: podcast },
  { path: "/practicepreptraining" },
  { path: "/retreat-needed-quiz" },
  { path: "/hiring-quiz" },
  { path: "/boss-assessment" },
  { path: "/private-practice-for-you" },
  { path: "/offer-quiz" },
  { path: "/5-step-marketing" },
  { path: "/kickstartguide" },
  { path: "/insurance-guide" },
  { path: "/practice-planner" },
  { path: "/continuing-education-boss-clinician" },
  { path: "/practice-freedom-audit" },
  { path: "/profile-to-profit-group-practice-edition" },
  {
    path: "/not-everyones-therapist",
    load: async (_req, keys) => ({
      [keys.courseDetail("therapist-niche-clarity-accelerator")]: await loadCourseDetail("therapist-niche-clarity-accelerator"),
    }),
  },
  { path: "/cookie-policy" },
  { path: "/accessibility" },
  { path: "/ceu-terms-boss-clinician" },
  { path: "/contact", load: websitePublication },
  { path: "/retreats", load: websitePublication },
  { path: "/retreats/bali-2027", load: websitePublication },
  {
    path: "/retreats/:slug",
    load: async (req, keys) => ({
      [keys.retreatDetail(req.params.slug)]: await getListedRetreat(req.params.slug),
    }),
  },
  // Render the public agreement before hydration so its full text is present
  // for readers/crawlers and the footer does not jump below it on first load.
  { path: "/retreatagreement" },
  // Migration 223. Both names are in nginx/site.conf's no-children regex.
  { path: "/upcoming-retreats", load: async (req, keys) => ({ ...await websitePublication(req, keys), [keys.upcomingRetreats()]: await listUpcomingRetreats() }) },
  { path: "/retreat-interest", load: websitePublication },
  { path: "/store", load: websitePublication },
  { path: "/club", load: websitePublication },
  { path: "/lounge", load: async (req, keys) => ({ ...await websitePublication(req, keys), [keys.loungePricing()]: await loungePricingStatus() }) },
  // Must ship with the matching name in nginx/site.conf's no-children regex.
  { path: "/boardroom", load: websitePublication },
  { path: "/business-essentials", load: websitePublication },
  { path: "/pages/:studioSlug", load: websitePublication },
  // The masterclass sign-up page (migration 077). Same rule as /boardroom. Its
  // thank-you page, /watch-now, is deliberately not here: it greets the visitor
  // by the name in its query string, is noindex, and has nothing a crawler
  // should read, so it stays the client-rendered shell.
  { path: "/freedom-masterclass", load: websitePublication },
  // Credential For You (migration 181). Same rule as /boardroom.
  { path: "/credential-for-you" },
  { path: "/credentialing-next-steps" },
  { path: "/credentialing-request" },
  { path: "/credentialing-intake" },
  { path: "/practice-quiz" },
  { path: "/practice-reset-planner", load: websitePublication },
  // Migration 291. Must ship with `link-in-bio` in nginx/site.conf's no-children
  // regex. Unpublished, it renders the old page; ?preview=v2 renders the new one.
  {
    path: "/link-in-bio",
    load: async (req, keys) => {
      if (typeof keys.linkInBio !== "function") return {};
      const preview = req.query.preview === LINK_IN_BIO_PREVIEW;
      return { [keys.linkInBio(preview)]: await loadPublicLinkInBio(preview) };
    },
  },
  { path: "/privacy-policy" },
  { path: "/terms" },
  { path: "/disclaimer" },
  { path: "/financial-disclaimer" },
];

for (const route of ROUTES) {
  renderRouter.get(
    route.path,
    asyncHandler(async (req, res) => {
      const keys = ssrKeys();

      let data: Record<string, unknown> = {};
      if (keys && route.load) {
        try {
          data = await route.load(req, keys);
        } catch (err) {
          // An unreadable database costs the page its server-rendered content
          // and nothing more: with no seed the browser renders exactly what the
          // server just did — the bundled fallback copy — and then fetches.
          // Visitor-supplied URL: an argument, quoted — see the same line in ssr/renderer.ts.
          console.error("[ssr] %s loaded no data:", JSON.stringify(req.originalUrl), (err as Error).message);
        }
      }

      // Every rendered page carries the owner's published "Website text"
      // edits: the app lays them over its copy before rendering, and the
      // browser does the same before hydrating, so both agree word for word.
      data = { ...data, [keys?.siteText?.() ?? "site-text"]: await loadPublishedSiteTextSafe() };

      const page = await renderPage(req.originalUrl, data);
      if (!page) {
        // No index.html means the frontend build never reached this image.
        // nginx answers a 503 here by serving the SPA container instead.
        throw serviceUnavailable("Page rendering is unavailable");
      }

      res.status(page.status);
      res.type("html");
      // The document carries whatever the visitor's session makes true, so it
      // is revalidated rather than held. Its assets are immutable and cached
      // by their hashed names, which is where the caching actually pays.
      res.set("Cache-Control", "public, max-age=0, must-revalidate");
      res.send(page.html);
    }),
  );
}
