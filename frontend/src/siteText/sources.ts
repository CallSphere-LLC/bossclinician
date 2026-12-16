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
