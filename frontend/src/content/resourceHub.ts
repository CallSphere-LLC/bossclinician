/**
 * Resource Hub content.
 *
 * Section order and copy follow bossclinician.com/resourcehub as of 15 Oct 2026
 * (her wording, commas where an earlier draft had dashes). Card CTAs are
 * internal routes — never absolute bossclinician.com URLs, which after the
 * domain cutover point back at this app. Each goes to the funnel rebuilt here
 * at its Kajabi path (/kickstartguide, /practicepreptraining,
 * /private-practice-for-you, /5-step-marketing, /freedom-masterclass,
 * /boss-assessment, /hiring-quiz). The section CTA bars point at the offer
 * pages (/club, /lounge, /boardroom).
 */

import { FREEDOM_AUDIT_HREF, GROUP_EDITION_HREF, NET_HREF, type HubRelease } from "./resourceHubRelease";

/** Accent colours available to a hub section. Maps to the brand tokens. */
export type Accent = "green" | "plum" | "ink";

export interface ResourceCardData {
  id: string;
  /** Tag-bar label, e.g. "Free Download". */
  tag: string;
  /** Optional pill rendered inside the tag bar, e.g. "Featured". */
  badge?: string;
  /** Overrides the section accent on the tag bar — paid offers use "dark". */
  tagAccent?: Accent | "dark";
  /** Overrides the section accent on the CTA button. */
  ctaAccent?: Accent;
  /** Featured cards get a 2px accent border instead of the 1px hairline. */
  featured?: boolean;
  title: string;
  officialName?: string;
  description: string;
  /** A short line set under the description, e.g. what the training includes. */
  note?: string;
  ctaLabel: string;
  /** External funnel URL. */
  href: string;
  /** Hidden until this release switch is on (see resourceHubRelease.ts). */
  release?: HubRelease;
}

/**
 * A paid resource in a stage's "small paid-resource section" (row 263). Drawn
 * quieter than the free cards: neutral ribbon, no featured outline.
 */
export interface PaidResourceData {
  /** Stable id, shared by every placement of the same product. */
  id: string;
  /** Format label: Mini-course, Workbook, Guide, Pricing tool. */
  label: string;
  title: string;
  officialName?: string;
  description?: string;
  /** Ordinary public price, e.g. "$47". */
  price: string;
  /** A short line under the price, e.g. "Included in the Boss Clinician Lounge". */
  caption?: string;
  ctaLabel: string;
  /** Canonical product route. Empty means no button yet. */
  href: string;
  /** Existing product image only; never an invented cover. */
  image?: { src: string; alt: string };
  release?: HubRelease;
}

export interface AvatarSectionData {
  /** Also the in-page anchor target used by the sort pills. */
  id: string;
  accent: Accent;
  surface: "white" | "cream";
  eyebrow: string;
  headline: string;
  description: string;
  cards: ResourceCardData[];
  /** Paid resources set below the free cards, before the closing CTA. */
  paid?: { heading: string; cards: PaidResourceData[] };
  cta: { body: string; label: string; to: string };
}

// One canonical entry per product; placements differ only in copy.
const NET_IMAGE = {
  src: "/images/november-resources/niche-bundle.webp",
  alt: "Not Everyone’s Therapist mini-course shown on a desktop, tablet and phone with its niche worksheets",
};
const PROFILE_IMAGE = {
  src: "/images/november-resources/individual.webp",
  alt: "From Profile to Profit workbook cover and pages for writing a therapist directory profile",
};
const PROFILE_HREF = "/courses/from-profile-to-profit";

export interface SortPillData {
  /** Target section id. */
  id: string;
  label: string;
  accent: Accent;
}

export const sortPills: SortPillData[] = [
  { id: "depleted", label: "Just Starting · Build It", accent: "green" },
  { id: "maxedout", label: "Maxed Out · Sustain It", accent: "plum" },
  { id: "stretchedthin", label: "Building a Team · Lead It", accent: "ink" },
];

// Each section's CTA goes to its own programme's page: /club, /lounge and
// /boardroom.
export const avatarSections: AvatarSectionData[] = [
  {
    id: "depleted",
    accent: "green",
    surface: "white",
    eyebrow: "Section 1 · Build It",
    headline: "Just starting, or starting over.",
    description:
      "For therapists building the foundation, attracting clients, and creating a practice they will not have to undo later.",
    cards: [
      {
        id: "kick-start-guide",
        tag: "Free Download",
        badge: "Featured",
        featured: true,
        title: "Private Practice Kick Start Guide",
        description:
          "Just starting your practice or want to make sure you're building on the right foundation? This guide walks you through exactly what to set up first so you don't waste time or money on the wrong things.",
        ctaLabel: "Download the Free Kick Start Guide",
        href: "/kickstartguide",
        // Paused 16 Dec 2026: the guide is now the gift on the Practice Prep
        // Training video page. Kept here so the switch can bring it back.
        release: "kickstart",
      },
      {
        id: "practice-prep-training",
        tag: "Free Training",
        title: "Build a Private Practice You Won’t Have to Undo Later",
        description:
          "A free training for therapists who are building, rebuilding, or trying to create a stronger foundation for private practice. Learn what to focus on beyond simply getting clients so you can make smarter decisions about your business from the start.",
        ctaLabel: "Watch the Free Training",
        href: "/practicepreptraining",
      },
      {
        id: "ready-quiz",
        tag: "Free Quiz",
        title: "Is Private Practice Actually Right for You Right Now?",
        description:
          "An honest 2-minute quiz for therapists thinking about leaving their agency or platform. Answer 6 quick questions and find out if you are ready, almost ready, or what needs to happen first, plus your personalized next steps.",
        ctaLabel: "Take the Free Quiz",
        href: "/private-practice-for-you",
      },
      {
        id: "marketing-plan",
        tag: "Free Marketing Guide",
        title: "You Opened Your Practice. Now What?",
        description: "5 steps to get your practice noticed and start attracting aligned clients.",
        ctaLabel: "Get the Free 5-Step Marketing Plan",
        href: "/5-step-marketing",
      },
      {
        id: "credential-for-you",
        tag: "Done-For-You Service",
        tagAccent: "dark",
        title: "Credential For You",
        description: "Done-for-you insurance credentialing support for mental health providers.",
        note: "Whether you need help with one insurance company or several, our team can help organize, submit, track, and follow up on your credentialing applications.",
        ctaLabel: "Explore Credentialing Support",
        href: "/credential-for-you",
      },
    ],
    paid: {
      heading: "Ready to put what you’re learning into action?",
      cards: [
        {
          id: "starter-suite",
          label: "Mini-course",
          title: "Private Practice Starter Suite",
          description:
            "Take the first practical steps toward building your practice, from choosing a business model and audience to planning your first client outreach.",
          // Offer 20, the live checkout price (28 Nov 2026).
          price: "$27",
          ctaLabel: "Explore the Starter Suite",
          href: "/courses/private-practice-starter-suite",
          image: {
            src: "/images/starter-suite/starter-suite-bundle-v2-1448.webp",
            alt: "Private Practice Starter Suite: course on a laptop and tablet with the Resource Workbook and three implementation worksheets",
          },
        },
        {
          id: "not-everyones-therapist",
          label: "Mini-course",
          title: "Not Everyone’s Therapist",
          description:
            "Get clear on who you want to reach before you write your website or launch your practice.",
          price: "$67",
          ctaLabel: "Explore the Training",
          href: NET_HREF,
          image: NET_IMAGE,
          release: "net",
        },
      ],
    },
    cta: {
      // Yvette, 16 Dec 2026: no live coaching; her wording, verbatim.
      body: "The Boss Clinician Club is a self-paced private practice education program designed to help clinicians build their private practices with structure and confidence. Members receive lifetime educational access under the enrollment agreement, practical business resources and 12 months of complimentary peer community access.",
      label: "Explore the Club",
      to: "/club",
    },
  },
  {
    id: "maxedout",
    accent: "plum",
    surface: "cream",
    eyebrow: "Section 2 · Sustain It",
    headline: "Fully booked, but still not where you want to be.",
    description:
      "For established clinicians whose practice is working, but requires more time, energy, or clinical output than they want to maintain long-term.",
    cards: [
      {
        id: "free-masterclass",
        tag: "Free Masterclass",
        badge: "Featured",
        featured: true,
        title:
          "How to Create a Private Practice That Supports Your Income, Energy and Future, Without Seeing 25 to 30 Clients Forever",
        description:
          "For established clinicians whose practice is working, but who do not want their income, schedule, and future to depend on staying clinically maxed out. Learn why being fully booked can still leave you maxed out, where your practice may depend too heavily on you, and what needs to change if you want the practice to support your next season.",
        note: "Includes the complimentary Practice Freedom Workbook (downloadable PDF)",
        ctaLabel: "Watch the Free Masterclass",
        href: "/freedom-masterclass",
      },
      {
        id: "practice-freedom-audit",
        tag: "Free Practice Freedom Scorecard",
        title: "The Practice Freedom Audit",
        description:
          "Is your practice supporting your life, or are you spending your life supporting your practice? Explore capacity, income, dependence and future fit in a short assessment.",
        ctaLabel: "Take the Free Audit",
        href: FREEDOM_AUDIT_HREF,
        release: "freedomAudit",
      },
    ],
    // The paid shelf that was here ("Start with one thing you want to change")
    // is replaced by the "What Does Your Practice Need Right Now?" block
    // (practiceSupport below, Yvette 16 Dec 2026), drawn between the audit
    // and this closing Lounge invitation.
    cta: {
      body: "Ready to make the practice you already built work better for your income, energy, and future?",
      label: "Join the Boss Clinician Lounge",
      to: "/lounge",
    },
  },
  {
    id: "stretchedthin",
    accent: "ink",
    surface: "white",
    eyebrow: "Section 3 · Lead It",
    headline: "Building a team, but running on empty.",
    description:
      "For practice owners moving beyond themselves who need support around leadership, team development, systems, and building a business that can grow without everything depending on them.",
    cards: [
      {
        id: "boss-assessment",
        tag: "Free Self-Assessment",
        badge: "Featured · 3 Minutes",
        featured: true,
        title: "Are You Running Your Practice, or Is It Running You?",
        description:
          "Discover which of five hidden blockers is keeping you tied to day-to-day operations, and where to focus first. Answer ten statements, see your results right away, and have them emailed to you.",
        ctaLabel: "Take the Free Assessment",
        href: "/boss-assessment",
      },
      {
        id: "hire-quiz",
        tag: "Free Quiz",
        title: "Are You Ready to Hire Your First Clinician?",
        description:
          "Thinking about hiring but not sure if your practice is ready? Take this 5-minute quiz to find out exactly where you stand, and what to do next. Whether you're ready or not, you'll leave with a clear, personalized action plan.",
        ctaLabel: "Take the Free Quiz",
        href: "/hiring-quiz",
      },
    ],
    paid: {
      heading: "Resources for building client flow across your team",
      cards: [
        {
          id: "not-everyones-therapist",
          label: "Mini-course",
          title: "Not Everyone’s Therapist",
          description:
            "If every clinician’s bio lists the same specialties, how will a referral partner know who to recommend? Clarify your practice positioning and each clinician’s relevant expertise.",
          price: "$67",
          ctaLabel: "Explore the Training",
          href: NET_HREF,
          image: NET_IMAGE,
          release: "net",
        },
        {
          id: "from-profile-to-profit",
          label: "Workbook",
          title: "From Profile to Profit",
          description: "Help clinicians turn their individual expertise into clear, client-centered profiles.",
          price: "$47",
          ctaLabel: "Get the Workbook",
          href: PROFILE_HREF,
          image: PROFILE_IMAGE,
        },
        {
          // Her 28 Nov note: $97 including the Clinician Implementation Pack.
          id: "profile-to-profit-group-practice-edition",
          label: "Workbook",
          title: "From Profile to Profit: Group Practice Edition",
          price: "$97",
          caption: "Including Clinician Implementation Pack",
          ctaLabel: "Get the Group Practice Edition",
          href: GROUP_EDITION_HREF,
          image: { src: "/images/november-resources/gpe.webp", alt: "Group Practice Edition and Clinician Implementation Pack digital workbooks" },
          release: "groupEdition",
        },
        {
          id: "provider-partnership-guide",
          label: "Guide",
          title: "Provider Partnership Guide",
          description:
            "Identify relevant referral partners for your clinical services and build a more intentional outreach plan.",
          // Offer 24, the live checkout price (28 Nov 2026).
          price: "$47",
          ctaLabel: "Explore the Guide",
          href: "/courses/provider-partnership-guide",
          image: {
            src: "/images/674d37182903.jpeg",
            alt: "Provider Partnership Guide cover showing clinicians reviewing a tablet together, with outreach worksheets",
          },
        },
      ],
    },
    cta: {
      body: "Ready for a peer-level mastermind with clinicians building at the same level, guided by Yvette?",
      label: "Explore the Boardroom",
      to: "/boardroom",
    },
  },
];

/**
 * Revised card copy, approved by Yvette (rows 263+; Scorecard card 16 Dec 2026).
 * Laid onto the cards here, at load, rather than at render, so the shipped
 * wording is what Website Editing Studio lists and her edits there win.
 */
export const approvedCardCopy: Record<string, Pick<ResourceCardData, "title" | "description" | "ctaLabel" | "officialName">> = {
  "ready-quiz": {
    "title": "Could You Afford to Leave Your Agency Job?",
    "description": "Discover how prepared you are to transition into private practice while accounting for the paycheck, benefits and financial stability you depend on.",
    "ctaLabel": "Take the Free Quiz",
    "officialName": "Private Practice Readiness Quiz"
  },
  "practice-freedom-audit": {
    "title": "Discover what’s standing between you and the practice you want.",
    "description": "Whether you’re preparing to launch your private practice, looking to create more freedom in your established practice, or ready to step into your role as a group practice CEO, discover what deserves your attention next.\n\nReceive your personalized score, priority areas and actionable next steps based on where you are in your private practice journey.",
    "ctaLabel": "Take My Free Scorecard",
    "officialName": "Practice Freedom Scorecard"
  },
  "hire-quiz": {
    "title": "Ready to Grow Your Team or Just Tired of Your Caseload?",
    "description": "Discover what needs to be in place before hiring your first clinician so you can make an intentional business decision rather than hiring simply because you're overwhelmed.",
    "ctaLabel": "Find Out If I'm Ready",
    "officialName": "Hiring Readiness Quiz"
  },
  "boss-assessment": {
    "title": "Did You Build a Group Practice or Give Yourself Another Job?",
    "description": "Discover what's keeping your group practice dependent on you, even after you've hired a team, and identify where your leadership and systems need attention.",
    "ctaLabel": "Take the Free Assessment",
    "officialName": "Group Practice Self-Assessment"
  },
  "marketing-plan": {
    "title": "You Opened Your Practice. Now What?",
    "description": "5 steps to get your practice noticed and start attracting aligned clients.",
    "ctaLabel": "Get My Free Guide",
    "officialName": "Free 5-Step Marketing Plan"
  },
  "practice-prep-training": {
    "title": "How to Leave Your Agency Job Without Losing the Financial Stability You Depend On",
    "description": "Learn how to prepare for private practice while making intentional decisions about your income, benefits, business setup and transition from employment.",
    "ctaLabel": "Watch the Free Training",
    "officialName": "Practice Prep Training"
  },
  "free-masterclass": {
    "title": "How to Keep Your Practice Full Without Giving Up Your Evenings, Weekends and Vacations",
    "description": "Discover how to create a more sustainable private practice that supports your income, energy and personal life without relying on daily social media content to attract clients.",
    "ctaLabel": "Watch the Free Masterclass",
    "officialName": "Freedom Masterclass"
  },
  "starter-suite": {
    "title": "From Employee to Practice Owner",
    "description": "Your first three steps toward building a private practice of your own.",
    "ctaLabel": "Explore the Starter Suite",
    "officialName": "Private Practice Starter Suite"
  },
  "not-everyones-therapist": {
    "title": "Not Everyone’s Therapist",
    "description": "Stop marketing to everyone. Start attracting the clients you actually want to work with.",
    "ctaLabel": "Explore the Training",
    "officialName": "Not Everyone’s Therapist"
  },
  "from-profile-to-profit": {
    "title": "Your Profile Gets Views. Why Isn't Anyone Calling?",
    "description": "Turn your therapist directory profile into a clearer invitation for aligned clients to reach out.",
    "ctaLabel": "Get the Workbook",
    "officialName": "From Profile to Profit — Individual Edition"
  },
  "ramp-up-rate-formula": {
    "title": "What Should You Really Be Charging?",
    "description": "Calculate a session rate around your expenses, income goals and the number of clients you actually want to see.",
    "ctaLabel": "Explore the Rate Formula",
    "officialName": "Ramp-Up Rate Formula"
  },
  "profile-to-profit-group-practice-edition": {
    "title": "You Hired a Team. Why Are Clients Still Asking for You?",
    "description": "Help prospective clients recognize your team's expertise without personally rewriting every clinician's profile.",
    "ctaLabel": "Get the Group Practice Edition — $97",
    "officialName": "From Profile to Profit — Group Practice Edition"
  },
  "provider-partnership-guide": {
    "title": "Become the Therapist They Refer To",
    "description": "Know what to say when reaching out to physicians, specialists and other potential referral partners.",
    "ctaLabel": "Get the Guide",
    "officialName": "Provider Partnership Guide"
  }
};

for (const section of avatarSections) {
  for (const card of [...section.cards, ...(section.paid?.cards ?? [])]) {
    const copy = approvedCardCopy[card.id];
    if (copy) Object.assign(card, copy);
  }
}

/**
 * Sustain It's "What Does Your Practice Need Right Now?" block (Yvette, 16 Dec
 * 2026), anchored at /resource-hub#practice-support. Each card leads with the
 * problem, then the product. Prices are the live checkout prices already used
 * on the hub; the Lounge's comes from /api/lounge/pricing at render time.
 */
export interface PracticeSupportCard {
  id: string;
  problem: string;
  product: string;
  description: string;
  /** Fixed price string; the Lounge card leaves this out and prints its phase price. */
  price?: string;
  ctaLabel: string;
  href: string;
  image: { src: string; alt: string };
}

export const PRACTICE_SUPPORT_ID = "practice-support";

const practiceSupportCards: PracticeSupportCard[] = [
    {
      id: "not-everyones-therapist",
      problem: "I’m struggling to attract the right clients.",
      product: "Not Everyone’s Therapist",
      description: "Stop marketing to everyone. Start attracting the clients you actually want to work with.",
      price: "$67",
      ctaLabel: "Explore the Training",
      href: NET_HREF,
      image: NET_IMAGE,
    },
    {
      id: "from-profile-to-profit",
      problem: "My directory profile isn’t converting views into inquiries.",
      product: "From Profile to Profit — Individual Edition",
      description: "Turn your therapist directory profile into a clearer invitation for aligned clients to reach out.",
      price: "$47",
      ctaLabel: "Explore the Workbook",
      href: PROFILE_HREF,
      image: PROFILE_IMAGE,
    },
    {
      id: "ramp-up-rate-formula",
      problem: "I’m working too much for what I’m earning.",
      product: "Ramp-Up Rate Formula",
      description: "Calculate a session rate around your expenses, income goals and the number of clients you actually want to see.",
      price: "$97",
      ctaLabel: "Explore the Rate Formula",
      href: "/courses/ramp-up-rate-formula",
      image: {
        src: "/images/63feb84d0c9d.webp",
        alt: "Ramp-Up Rate Formula workbook and rate calculators shown on a laptop and tablets",
      },
    },
    {
      id: "business-essentials",
      problem: "I need to get organized and understand my business numbers.",
      product: "Business Essentials",
      description: "The Business Planner and the Google Sheets Business Tracker: ready-to-use digital tools for your numbers, deadlines and priorities. One-time purchase, no subscription.",
      // Planner $37, Tracker $97, CEO Bundle $117 (BusinessEssentialsFeature).
      price: "From $37",
      ctaLabel: "Explore Business Essentials",
      href: "/business-essentials",
      image: {
        src: "/images/business-essentials/ceo-bundle.webp",
        alt: "The Boss Clinician Business Planner on a tablet beside the Business Tracker on a laptop",
      },
    },
    {
      id: "lounge",
      problem: "I need ongoing support to make my practice more sustainable.",
      product: "Boss Clinician Lounge",
      description: "A membership for established clinicians making the practice they already built more sustainable for their income, energy and future.",
      ctaLabel: "Explore the Lounge",
      href: "/lounge",
      image: {
        src: "/images/lounge/lounge-devices-mockup.webp",
        alt: "The Lounge member area shown on a desktop monitor, a laptop and a tablet",
      },
    },
];

export const practiceSupport = {
  heading: "What Does Your Practice Need Right Now?",
  sub: "You don't necessarily need another comprehensive program. Sometimes, you simply need the right resource to address the specific area of your practice that's holding you back.",
  cards: practiceSupportCards,
};

export const strategistCreds = [
  "LCSW",
  "Multi-6-Figure Group Practice Owner",
  "Doctoral Candidate",
  "Private Practice Strategist",
];

export const strategistParagraphs = [
  "I'm Yvette Howard, LCSW, private practice strategist and founder of Boss Clinician. I've built a multi-six-figure group practice, learned firsthand what happens when growth outpaces sustainability, and spent years helping therapists make smarter decisions about how they build, run, and lead their practices.",
  "Every resource on this page was created from something I had to learn the hard way, so you don't have to.",
];

export interface FinalCtaLink {
  label: string;
  to: string;
  variant: "green" | "plum" | "gold";
}

// One per programme, each to that programme's own page. The Boardroom is by
// application, so its button lands on the application itself.
export const finalCtaLinks: FinalCtaLink[] = [
  { label: "Join the Boss Clinician Club", to: "/club", variant: "green" },
  { label: "Join the Boss Clinician Lounge", to: "/lounge", variant: "plum" },
  { label: "Apply for the Boardroom", to: "/boardroom#apply", variant: "gold" },
];
