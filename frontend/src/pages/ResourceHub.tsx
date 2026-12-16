import { Fragment } from "react";
import { Seo } from "@/components/Seo";
import { Hero } from "@/components/resource-hub/Hero";
import { SortPills } from "@/components/resource-hub/SortPills";
import { AvatarSection } from "@/components/resource-hub/AvatarSection";
import { IncomeCalculator } from "@/components/resource-hub/IncomeCalculator";
import { AboutStrategist } from "@/components/resource-hub/AboutStrategist";
import { FinalCTA } from "@/components/resource-hub/FinalCTA";
import { PracticeSupport } from "@/components/resource-hub/PracticeSupport";
import { BusinessEssentialsFeature } from "@/components/resource-hub/BusinessEssentialsFeature";
import { avatarSections, type AvatarSectionData, type ResourceCardData, type PaidResourceData } from "@/content/resourceHub";
import { NET_HREF, PAID_SHELVES_PUBLISHED, isHubCardVisible } from "@/content/resourceHubRelease";
import { useHashScroll } from "@/hooks/useHashScroll";


function applyApprovedCopy<T extends ResourceCardData | PaidResourceData>(card: T): T {
  if (card.id !== "not-everyones-therapist") return card;
  return { ...card,
    ...(card.id === "not-everyones-therapist" ? {
      href: NET_HREF,
      price: "$67",
      image: { src: "/images/november-resources/niche-thumbnail.webp", alt: "Not Everyone’s Therapist training" },
    } : {}),
  };
}

/** Drops cards whose page is not public (resourceHubRelease.ts) and applies the approved copy. */
function releasedSection(section: AvatarSectionData): AvatarSectionData {
  return {
    ...section,
    cards: section.cards.filter((card) => isHubCardVisible(card.release)).map(applyApprovedCopy),
    paid:
      section.paid && PAID_SHELVES_PUBLISHED
        ? {
            ...section.paid,
            cards: section.paid.cards.filter((card) => isHubCardVisible(card.release)).map(applyApprovedCopy),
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
  const sections = avatarSections.map(releasedSection);

  return (
    <>
      <Seo
        title="Resource Hub for Therapists | Boss Clinician"
        description="Tools, guides, planners, and quizzes for therapists and clinicians at every stage of private practice. Find your section and take your next step with Boss Clinician."
      />
      <Hero />
      <SortPills />
      <BusinessEssentialsFeature />
      {sections.map((section, index) => {
        const band = BAND[index % BAND.length];

        return (
          <Fragment key={section.id}>
            <AvatarSection
              section={section}
              surface={band.surface}
              aurora={band.aurora}
              beforeCta={section.id === "maxedout" ? <PracticeSupport /> : undefined}
            />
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
