import { Fragment } from "react";
import { useSearchParams } from "react-router";
import { Seo } from "@/components/Seo";
import { Hero } from "@/components/resource-hub/Hero";
import { SortPills } from "@/components/resource-hub/SortPills";
import { AvatarSection } from "@/components/resource-hub/AvatarSection";
import { IncomeCalculator } from "@/components/resource-hub/IncomeCalculator";
import { AboutStrategist } from "@/components/resource-hub/AboutStrategist";
import { FinalCTA } from "@/components/resource-hub/FinalCTA";
import { avatarSections, type AvatarSectionData, type ResourceCardData, type PaidResourceData } from "@/content/resourceHub";
import { HUB_PREVIEW_VALUE, PAID_SHELVES_PUBLISHED, isHubCardVisible } from "@/content/resourceHubRelease";
import { useHashScroll } from "@/hooks/useHashScroll";

const previewCopy: Record<string, Pick<ResourceCardData, "title" | "description" | "ctaLabel" | "officialName">> = {
  "ready-quiz": {
    "title": "Could You Afford to Leave Your Agency Job?",
    "description": "Discover how prepared you are to transition into private practice while accounting for the paycheck, benefits and financial stability you depend on.",
    "ctaLabel": "Take the Free Quiz",
    "officialName": "Private Practice Readiness Quiz"
  },
  "practice-freedom-audit": {
    "title": "Is Your Practice Giving You Freedom or Another Job?",
    "description": "Discover where your practice is costing you time, money and energy, and identify what needs your attention next.",
    "ctaLabel": "Take My Free Audit",
    "officialName": "Interactive Practice Freedom Audit"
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

function applyPreviewCopy<T extends ResourceCardData | PaidResourceData>(card: T, preview: boolean): T {
  const copy = preview ? previewCopy[card.id] : undefined;
  if (!copy) return card;
  return { ...card, ...copy,
    ...(card.id === "not-everyones-therapist" ? {
      href: "/not-everyones-therapist?preview=net",
      price: "$67 planned retail",
      image: { src: "/images/november-resources/niche-thumbnail.webp", alt: "Not Everyone’s Therapist training" },
    } : {}),
  };
}

/**
 * Drops cards whose page is not public yet (resourceHubRelease.ts). With
 * `?preview=hub` nothing is dropped, so the owner can review the whole page.
 */
function releasedSection(section: AvatarSectionData, preview: boolean): AvatarSectionData {
  return {
    ...section,
    cards: section.cards.filter((card) => isHubCardVisible(card.release, preview)).map((card) => applyPreviewCopy(card, preview)),
    paid:
      section.paid && (preview || PAID_SHELVES_PUBLISHED)
        ? {
            ...section.paid,
            cards: section.paid.cards.filter((card) => isHubCardVisible(card.release, preview)).map((card) => applyPreviewCopy(card, preview)),
          }
        : undefined,
  };
}

/**
 * Elevation and light for each avatar band.
 *
 * The page owns the alternation rather than the content file, because it is the
 * only place that knows the calculator sits between bands one and two. Read top
 * to bottom the whole route runs deep → base → raised → deep → base → raised →
 * base → deep: no two consecutive sections share an elevation, which is what
 * gives a single-hue dark page its rhythm.
 */
const BAND = [
  { surface: "raised", aurora: "green" },
  { surface: "base", aurora: "plum" },
  { surface: "raised", aurora: "violet" },
] as const;

export default function ResourceHub() {
  // React Router does not scroll to hash fragments on its own.
  useHashScroll();
  const [searchParams] = useSearchParams();
  const preview = searchParams.get("preview") === HUB_PREVIEW_VALUE;
  const sections = avatarSections.map((section) => releasedSection(section, preview));

  return (
    <>
      <Seo
        noindex={preview}
        title="Resource Hub for Therapists | Boss Clinician"
        description="Tools, guides, planners, and quizzes for therapists and clinicians at every stage of private practice. Find your section and take your next step with Boss Clinician."
      />
      <Hero showNextStep={preview} />
      <SortPills />
      {sections.map((section, index) => {
        const band = BAND[index % BAND.length];

        return (
          <Fragment key={section.id}>
            <AvatarSection section={section} surface={band.surface} aurora={band.aurora} />
            {/* The income calculator breaks up the first two avatar sections. */}
            {index === 0 && <IncomeCalculator />}
          </Fragment>
        );
      })}
      <AboutStrategist />
      <FinalCTA />
    </>
  );
}
