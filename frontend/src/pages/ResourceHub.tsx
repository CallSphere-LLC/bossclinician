import { Fragment } from "react";
import { useSearchParams } from "react-router";
import { Seo } from "@/components/Seo";
import { Hero } from "@/components/resource-hub/Hero";
import { SortPills } from "@/components/resource-hub/SortPills";
import { AvatarSection } from "@/components/resource-hub/AvatarSection";
import { IncomeCalculator } from "@/components/resource-hub/IncomeCalculator";
import { AboutStrategist } from "@/components/resource-hub/AboutStrategist";
import { FinalCTA } from "@/components/resource-hub/FinalCTA";
import { avatarSections, type AvatarSectionData } from "@/content/resourceHub";
import { HUB_PREVIEW_VALUE, PAID_SHELVES_PUBLISHED, isHubCardVisible } from "@/content/resourceHubRelease";
import { useHashScroll } from "@/hooks/useHashScroll";

/**
 * Drops cards whose page is not public yet (resourceHubRelease.ts). With
 * `?preview=hub` nothing is dropped, so the owner can review the whole page.
 */
function releasedSection(section: AvatarSectionData, preview: boolean): AvatarSectionData {
  return {
    ...section,
    cards: section.cards.filter((card) => isHubCardVisible(card.release, preview)),
    paid:
      section.paid && (preview || PAID_SHELVES_PUBLISHED)
        ? {
            ...section.paid,
            cards: section.paid.cards.filter((card) => isHubCardVisible(card.release, preview)),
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
        title="Resource Hub for Therapists | Boss Clinician"
        description="Tools, guides, planners, and quizzes for therapists and clinicians at every stage of private practice. Find your section and take your next step with Boss Clinician."
      />
      <Hero />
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
