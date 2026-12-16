import { Navigate } from "react-router";
import {
  KICKSTART_OPT_IN_PAUSED,
  KICKSTART_PAUSED_REDIRECT,
  LEAD_MAGNET_FORMS,
  OPT_IN_NOTES,
  kickstartGuide,
} from "@/content/leadMagnets";
import { GuideLanding } from "./GuideLanding";

/**
 * /kickstartguide — the free Private Practice Kickstart guide. Signing up files
 * a reply on the `kickstartguide` form and lands on
 * /step-by-step-guide-thank-you-page, as her Kajabi form did.
 */
export default function KickstartGuide() {
  // Paused 16 Dec 2026: the guide now comes with the Practice Prep Training.
  if (KICKSTART_OPT_IN_PAUSED) return <Navigate to={KICKSTART_PAUSED_REDIRECT} replace />;
  return (
    <GuideLanding
      content={kickstartGuide}
      formSlug={LEAD_MAGNET_FORMS.kickstart}
      next="/step-by-step-guide-thank-you-page"
      mockup={kickstartGuide.mockup}
      optIn={OPT_IN_NOTES.kickstart}
    />
  );
}
