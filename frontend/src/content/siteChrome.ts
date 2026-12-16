/**
 * The site's header menu and footer: every word and link they show.
 *
 * "Website text" edits these objects in place (siteText/runtime.ts), so the
 * header and footer read them while rendering, never from copies made when a
 * module loads. `siteHeader` and `siteFooter` are what the editor lists;
 * `nav`, `headerActions` and `footer` are the same objects under the names the
 * rest of the site already imports (content/site.ts re-exports them).
 */
export interface NavLinkItem {
  label: string;
  to: string;
}

export type NavBadgeTone = "green" | "plum" | "gold";

/** One row of a header dropdown: a label, and a line saying what is behind it. */
export interface NavMenuItem extends NavLinkItem {
  description: string;
  groupLabel?: string;
  /** Optional pill beside the label ("Monthly", "Apply"). */
  badge?: string;
  badgeTone?: NavBadgeTone;
}

/** A link in a dropdown's footer row: a route (`to`) or an outside URL (`href`). */
export type NavMenuFooterLink =
  | { label: string; to: string; href?: undefined }
  | { label: string; href: string; to?: undefined };

export interface NavMenu {
  label: string;
  /**
   * The group's own overview page. The mobile sheet is a flat list, so its
   * gold group heading is free to be a link and points here. On desktop the
   * heading has to stay a disclosure button (it owns the panel), so the
   * panel's footer carries the same destination.
   */
  to?: string;
  /** Short line set above the items inside the desktop panel. */
  description?: string;
  items: NavMenuItem[];
  /** Links along the bottom edge of the desktop panel, left to right. */
  footer?: NavMenuFooterLink[];
}

export type NavEntry = NavLinkItem | NavMenu;

/** The footer's next-step block (see `footer.nextStep`). */
export interface FooterNextStep {
  heading?: string;
  body?: string;
  primary: NavMenuFooterLink;
  secondary?: NavMenuFooterLink;
}

/** Discriminates a header dropdown from a plain nav link. */
export function isNavMenu(entry: NavEntry): entry is NavMenu {
  return "items" in entry;
}

/**
 * Yvette's calls, booked on this site (pages/BookACall.tsx, migration 102).
 * They used to live on tidycal.com/profitwithyvette; nothing here sends a
 * visitor off-site to book any more.
 */
export const bookingLinks = {
  /** Every call she offers publicly, the free Practice Alignment Call first. */
  chooser: "/book-a-call",
  /** The complimentary fit call (TidyCal's "alignwithyvette"). */
  alignmentCall: "/book-a-call/practice-alignment-call",
};

/** The header's account and booking actions, as the source site's header has them. */
export const headerActions = {
  logIn: { label: "Log In", to: "/login" },
  findYourPath: { label: "Find Your Path", to: "/#offers" },
  // The chooser rather than one call: it leads with the free Practice
  // Alignment Call and lists every other call she offers beneath it.
  bookACall: {
    label: "Book A Call",
    to: bookingLinks.chooser,
  },
};

// The two groups the source site's menu is organised into, in its order:
// About, then everything you can join, then everything you can read or learn
// from. The Club and the Lounge have their own sales pages, at the same paths
// the source site uses. The Boardroom has one too: /boardroom, the short link
// the source site's own navigation used, is Yvette's page for the mastermind
// (pages/Boardroom.tsx) with its application at the foot of it. Until that
// page existed this row pointed at /work-with-me.
export const workWithMeMenu: NavMenu = {
  label: "Learn",
  items: [
    {
      label: "The Club — Self-Paced Course + Community",
      to: "/club",
      description: "",
    },
    {
      label: "Boss Clinician Lounge",
      to: "/lounge",
      description: "",
      groupLabel: "Membership",
      badge: "Monthly",
      badgeTone: "plum",
    },
    {
      label: "Boss Clinician Boardroom",
      to: "/boardroom",
      description: "",
      groupLabel: "Mastermind",
      badge: "Apply",
      badgeTone: "gold",
    },
  ],

};

export const exploreMenu: NavMenu = {
  label: "Explore",
  description: "Learning, tools and reading",
  items: [
    {
      label: "Courses",
      to: "/courses",
      description: "Self-paced trainings and toolkits from the training library.",
    },
    {
      label: "Resource Hub",
      to: "/resource-hub",
      description: "Free tools for where your practice is now, including the income calculator.",
    },
  ],
};

// About first, then the two groups, then Retreats and the Blog. The Blog is a
// bar item rather than a row inside Explore: it is the one thing here a reader
// returns to on its own schedule, and a destination someone comes back for
// should not cost a hover to find. Retreats moved out of Explore into the bar
// at the owner's request (QA sheet row 98, 15 Oct). The pages the menu does not
// carry (Contact, Store, Free Resources, the Practice Quiz) are reached from
// the footer and from the pages that sell them.
// Resources is where her supporting services live (sheet row 214). Credential For
// You is done-for-you and Credential With Confidence is the DIY course: she wants
// both listed, and neither is one of the three programs above.
export const resourcesMenu: NavMenu = {
  label: "Resources",
  items: [
    { label: "Resource Hub", to: "/resource-hub", description: "" },
    // Yvette 2026-12-09/10: Business Essentials in the Resources dropdown.
    { label: "Business Essentials", to: "/business-essentials", description: "Business Planner, Tracker and CEO Bundle" },
    { label: "Credential For You", to: "/credential-for-you", description: "Done-for-you credentialing support" },
    { label: "Credential With Confidence", to: "/courses/credential-with-confidence", description: "DIY credentialing education" },
  ],
};

export const nav: NavEntry[] = [
  { label: "About", to: "/about" },
  workWithMeMenu,
  { label: "Courses", to: "/courses" },
  { label: "Retreats", to: "/retreats" },
  { label: "Blog", to: "/blog" },
  // Last, so the phone's flat list doesn't file Retreats and the Blog under it.
  resourcesMenu,
];

export const footer = {
  brandTagline: "Lead. Heal. Elevate.",
  tagline:
    "Community, strategy, and mastermind for therapists and clinicians building practices that are actually theirs.",
  exploreLinks: [
    { label: "About Yvette", to: "/about" },
    { label: "Boss Clinician Club", to: "/club" },
    { label: "Boss Clinician Lounge", to: "/lounge" },
    { label: "Boss Clinician Boardroom", to: "/boardroom" },
    { label: "Blog", to: "/blog" },
    // The one page the header menu no longer carries; the rest of what it
    // dropped (Contact, the quiz, the free resources) is already listed here.
    { label: "Store", to: "/store" },
    // Website handoff 21 Nov 2026 (sheet row 245): the retreat stays in the
    // header bar and is also listed here, under its own name.
    { label: "FlourisHealer Retreats", to: "/retreats" },
    { label: "Contact", to: "/contact" },
  ] satisfies NavLinkItem[],
  /**
   * What the footer offers where its newsletter signup used to be. Yvette is
   * not committing to a recurring newsletter (handoff 21 Nov 2026, sheet row
   * 245), so the footer points to a next step instead of asking for an email.
   * `general` is every page's footer; the Club, Lounge and retreat pages get
   * their own button in the same place.
   */
  nextStep: {
    general: {
      heading: "Not sure where to start?",
      body: "Find the next step for your practice.",
      primary: { label: "Find My Next Step", to: "/practice-quiz" },
    },
    // Keyed by name rather than path: an edit's key cannot carry a "/".
    // Footer.tsx maps each page to its entry (NEXT_STEP_BY_PATH).
    club: {
      primary: { label: "Watch the Free Practice Prep Training", to: "/practicepreptraining" },
    },
    lounge: {
      primary: { label: "Watch the Free Freedom Masterclass", to: "/freedom-masterclass" },
    },
    retreats: {
      primary: { label: "Reserve My Private Suite", to: "/checkout/bali-private-room" },
      secondary: { label: "Talk With Yvette About the Retreat", href: "https://tidycal.com/profitwithyvette/retreat" },
    },
  } satisfies Record<string, FooterNextStep>,
  // The source footer's "Free Resources" list as of 15 Oct 2026, under its
  // labels (the two free trainings, then the Resource Hub), followed by the
  // free tools her Resource Hub footer lists, each at its own rebuilt page.
  resourceLinks: [
    { label: "Club: Free Practice Prep Training", to: "/practicepreptraining" },
    { label: "Lounge: Free Masterclass", to: "/freedom-masterclass" },
    { label: "Resource Hub", to: "/resource-hub" },
    { label: "Credential For You", to: "/credential-for-you" },
    { label: "5-Step Marketing Plan", to: "/5-step-marketing" },
    { label: "Group Practice Assessment", to: "/boss-assessment" },
    { label: "Hiring Readiness Quiz", to: "/hiring-quiz" },
  ] satisfies NavLinkItem[],
  legalLinks: [
    { label: "Privacy Policy", to: "/privacy-policy" },
    { label: "Terms of Use", to: "/terms" },
    { label: "CEU Terms", to: "/ceu-terms-boss-clinician" },
    { label: "Financial Disclaimer", to: "/financial-disclaimer" },
    { label: "Disclaimer", to: "/disclaimer" },
    { label: "Cookie Policy", to: "/cookie-policy" },
    { label: "Accessibility", to: "/accessibility" },
  ],
  instagram: "https://instagram.com/bossclinician",
  instagramHandle: "@bossclinician",
  facebook: "https://facebook.com/yvette.hwd",
  threads: "https://threads.net/@bossclinician",
  linkedin: "https://www.linkedin.com/in/yvettelcsw/",
  tiktok: "https://www.tiktok.com/@bossclinician",
  tiktokHandle: "@bossclinician",
  bookACall: bookingLinks.alignmentCall,
  contactEmail: "yvette@bossclinician.com",
  brand: { name: "Boss", nameAccent: "Clinician" },
  headings: { explore: "Explore", resources: "Free Resources", connect: "Connect" },
  /** The words before each social link's handle. */
  social: {
    instagram: "Instagram",
    facebook: "Facebook",
    threads: "Threads",
    linkedin: "LinkedIn",
    tiktok: "TikTok",
  },
  /** Read by screen readers after links that open a new tab. */
  newTab: " (opens in a new tab)",
  /** After "© {year}" at the foot of the page; the year fills itself in. */
  copyright: "Boss Clinician, LLC · Yvette Howard, LCSW · All Rights Reserved",
  /** Shown beside the legal links on the retreat page only. */
  retreatTerms: { label: "Retreat Terms & Agreement", to: "/retreatagreement" },
  cookiePreferences: "Cookie preferences",
};

/** Every word in the site footer (components/layout/Footer.tsx). */
export const siteFooter = footer;

/** Every word in the site header (components/layout/Header.tsx, NavDropdown.tsx, Layout.tsx). */
export const siteHeader = {
  brand: { name: "Boss", nameAccent: "Clinician", tagline: "Lead. Heal. Elevate." },
  /** The bar and its dropdowns, left to right; the phone menu lists the same entries. */
  menu: nav,
  // The two actions the header shows (Book A Call is used elsewhere), as the
  // same objects `headerActions` holds.
  actions: { logIn: headerActions.logIn, findYourPath: headerActions.findYourPath },
  /** What the Log In link becomes for a signed-in member: their account home. */
  memberAction: { label: "My Account", to: "/account" },
  /** The phone menu's gold group labels that differ from the bar. */
  mobile: {
    /** Over the Learn menu's items. */
    learnHeading: "Programs",
    /** Over Courses, Retreats and the Blog. */
    exploreHeading: "Explore",
  },
  skipLink: "Skip to main content",
};

