/**
 * Words on /store, editable from "Website text". Card links, images and
 * accents stay in the page; the cards here pair with them by position.
 */
export const storePage = {
  seo: {
    title: "Services & Downloads for Therapists | Boss Clinician Store",
    description:
      "Explore The Boardroom, an application-only mastermind, see the Directory Makeover Audit service, or get the Rate Negotiation Letter Template download. Self-paced courses are in the Courses library.",
  },
  eyebrow: "The Boss Clinician Store",
  headline: "Build a smoother, more profitable practice with support!",
  servicesHeading: "SERVICES",
  exploreCourses: "Explore Courses",
  browseResources: "Browse Free Resources",
  services: [
    { name: "The Boardroom", note: "Application-only mastermind", cta: "Explore The Boardroom" },
    { name: "Directory Makeover Audit" },
  ] as { name: string; note?: string; cta?: string }[],
  downloadsHeading: "Downloads",
  downloadsBody: "Templates and tools to keep and use in your practice.",
  download: { name: "Rate Negotiation Letter Template" },
  defaultNote: "See current options and prices",
  getStarted: "Get Started",
  getStartedWith: " with ",
};
