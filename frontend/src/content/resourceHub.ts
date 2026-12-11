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
      // Row 245: "monthly kits" is not a Club benefit.
      body: "Ready for the full foundation-building experience with live coaching, practical resources, and a community that actually gets it?",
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
        tag: "Free Interactive Assessment",
        title: "The Practice Freedom Audit",
        description:
          "Is your practice supporting your life, or are you spending your life supporting your practice? Explore capacity, income, dependence and future fit in a short assessment.",
        ctaLabel: "Take the Free Audit",
        href: FREEDOM_AUDIT_HREF,
        release: "freedomAudit",
      },
    ],
    paid: {
      heading: "Start with one thing you want to change",
      cards: [
        {
          id: "not-everyones-therapist",
          label: "Mini-course",
          title: "Not Everyone’s Therapist",
          description:
            "Your profile lists anxiety, depression and trauma. So do many others. Clarify who you want to reach and what makes your expertise relevant.",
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
          description:
            "Paying for directory listings but receiving few relevant inquiries? Rewrite your profile using client-centered prompts, examples and a publishing checklist.",
          price: "$47",
          caption: "Included in the Boss Clinician Lounge",
          ctaLabel: "Get the Workbook",
          href: PROFILE_HREF,
          image: PROFILE_IMAGE,
        },
        {
          id: "ramp-up-rate-formula",
          label: "Pricing tool",
          title: "Ramp-Up Rate Formula",
          description:
            "Compare private-pay rate and caseload scenarios before making a rate decision.",
          // Offer 23, the live checkout price (28 Nov 2026).
          price: "$97",
          ctaLabel: "Explore the Formula",
          href: "/courses/ramp-up-rate-formula",
          image: {
            src: "/images/63feb84d0c9d.webp",
            alt: "Ramp-Up Rate Formula workbook and rate calculators shown on a laptop and tablets",
          },
        },
      ],
    },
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
