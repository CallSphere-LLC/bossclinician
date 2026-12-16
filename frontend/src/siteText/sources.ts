/**
 * The content objects whose words can be changed from "Website text".
 *
 * Each entry points at an object a page already reads its copy from, so
 * covering a page costs one line here and no change to the page itself. The
 * loaders are dynamic imports: the runtime only pulls in a content module when
 * a published edit belongs to it, and resolves to the same module instance the
 * page renders from.
 */
export interface ObjectSource {
  id: string;
  load: () => Promise<unknown>;
  /** Top-level keys that are data (form steps, prices wiring), not copy. */
  skip?: string[];
}

export interface HtmlSource {
  id: string;
  /** What the editor calls this block. */
  section: string;
  load: () => Promise<string>;
}

export const OBJECT_SOURCES: Record<string, ObjectSource> = {
  lounge: { id: "lounge", load: () => import("@/content/lounge").then((m) => m.lounge) },
  club: { id: "club", load: () => import("@/content/club").then((m) => m.club) },
  boardroom: {
    id: "boardroom",
    load: () => import("@/content/boardroom").then((m) => m.boardroom),
    skip: ["application"],
  },
  retreat: { id: "retreat", load: () => import("@/content/retreats").then((m) => m.retreat) },
  "retreat-interest": {
    id: "retreat-interest",
    load: () => import("@/content/retreatInterest").then((m) => m.retreatInterest),
  },
  "upcoming-retreats": {
    id: "upcoming-retreats",
    load: () => import("@/content/retreatInterest").then((m) => m.upcomingRetreats),
  },
  "hub-sections": {
    id: "hub-sections",
    load: () => import("@/content/resourceHub").then((m) => m.avatarSections),
  },
  "hub-strategist": {
    id: "hub-strategist",
    load: () => import("@/content/resourceHub").then((m) => ({
      credentials: m.strategistCreds,
      paragraphs: m.strategistParagraphs,
    })),
  },
  "hub-final": { id: "hub-final", load: () => import("@/content/resourceHub").then((m) => m.finalCtaLinks) },
  "practice-prep": {
    id: "practice-prep",
    load: () => import("@/content/practicePrepTraining").then((m) => m.practicePrepTraining),
  },
  "practice-prep-video": {
    id: "practice-prep-video",
    load: () => import("@/content/practicePrepTraining").then((m) => m.practicePrepVideo),
  },
  "freedom-masterclass": {
    id: "freedom-masterclass",
    load: () => import("@/content/freedomMasterclass").then((m) => m.freedomMasterclass),
  },
  contact: { id: "contact", load: () => import("@/content/site").then((m) => m.contactPage) },
  home: { id: "home", load: () => import("@/content/home").then((m) => m.homePage) },
  about: { id: "about", load: () => import("@/content/about").then((m) => m.aboutPage) },
  "site-header": { id: "site-header", load: () => import("@/content/siteChrome").then((m) => m.siteHeader) },
  "site-footer": { id: "site-footer", load: () => import("@/content/siteChrome").then((m) => m.siteFooter), skip: ["bookACall"] },
  "business-essentials": { id: "business-essentials", load: () => import("@/content/businessEssentials").then((m) => m.businessEssentials) },
  "practice-reset-planner": { id: "practice-reset-planner", load: () => import("@/content/practiceResetPlanner").then((m) => m.practiceResetPlanner) },
  "reset-planner-form": { id: "reset-planner-form", load: () => import("@/content/kajabiPages").then((m) => m.resetPlannerForm) },
  "resources-page": { id: "resources-page", load: () => import("@/content/resourcesPage").then((m) => m.resourcesPage) },
  "blog-page": { id: "blog-page", load: () => import("@/content/blogPage").then((m) => m.blogPage) },
  store: { id: "store", load: () => import("@/content/storePage").then((m) => m.storePage) },
  courses: { id: "courses", load: () => import("@/content/coursesPage").then((m) => m.coursesPage) },
  "privacy-policy": { id: "privacy-policy", load: () => import("@/content/legal").then((m) => m.privacyPolicy) },
  disclaimer: { id: "disclaimer", load: () => import("@/content/legal").then((m) => m.disclaimer) },
  "financial-disclaimer": { id: "financial-disclaimer", load: () => import("@/content/legal").then((m) => m.financialDisclaimer) },
  "cookie-policy": { id: "cookie-policy", load: () => import("@/content/legal").then((m) => m.cookiePolicy) },
  accessibility: { id: "accessibility", load: () => import("@/content/legal").then((m) => m.accessibilityStatement) },
  "terms-of-use": { id: "terms-of-use", load: () => import("@/content/kajabiPagesLegal").then((m) => m.termsOfUse) },
};

export const HTML_SOURCES: Record<string, HtmlSource> = {
  "html:boardroom-hero": {
    id: "html:boardroom-hero", section: "Top of the page",
    load: () => import("@/content/boardroom-sections/hero.html?raw").then((m) => m.default),
  },
  "html:boardroom-next-hire": {
    id: "html:boardroom-next-hire", section: "Your next hire",
    load: () => import("@/content/boardroom-sections/next-hire.html?raw").then((m) => m.default),
  },
  "html:boardroom-structure": {
    id: "html:boardroom-structure", section: "Practice structure",
    load: () => import("@/content/boardroom-sections/practice-structure.html?raw").then((m) => m.default),
  },
  "html:boardroom-decisions": {
    id: "html:boardroom-decisions", section: "Three decision cards",
    load: () => import("@/content/boardroom-sections/three-decision-cards.html?raw").then((m) => m.default),
  },
  "html:boardroom-dashboard": {
    id: "html:boardroom-dashboard", section: "CEO dashboard",
    load: () => import("@/content/boardroom-sections/ceo-dashboard.html?raw").then((m) => m.default),
  },
  "html:boardroom-membership": {
    id: "html:boardroom-membership", section: "Membership and Resource Hub",
    load: () => import("@/content/boardroom-sections/membership-and-resource-hub.html?raw").then((m) => m.default),
  },
  "html:boardroom-council": {
    id: "html:boardroom-council", section: "CEO Council",
    load: () => import("@/content/boardroom-sections/ceo-council.html?raw").then((m) => m.default),
  },
};
