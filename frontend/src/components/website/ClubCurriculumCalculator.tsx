import { PaceCalculator } from "@/components/luxe/PaceCalculator";
import { club } from "@/content/club";

export function ClubCurriculumCalculator() {
  return <PaceCalculator className="club-draft-calculator" prompt={club.pace.sliderPrompt} resultLabel={club.pace.resultLabel} />;
}
