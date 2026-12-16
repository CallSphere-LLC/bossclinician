import { cartRouter } from "./cart";
import { Router } from "express";
import { healthRouter } from "./health";
import { pagesRouter } from "./pages";
import { blogRouter } from "./blog";
import { coursesRouter } from "./courses";
import { testimonialsRouter } from "./testimonials";
import { resourcesRouter } from "./resources";
import { settingsRouter } from "./settings";
import { leadsRouter } from "./leads";
import { subscribeRouter } from "./subscribe";
import { chatRouter } from "./chat";
import { communityLiveStreamRouter } from "./communityLiveStream";
import { checkoutRouter } from "./checkout";
import { offersRouter } from "./offers";
import { checkoutOfferRouter } from "./checkoutOffer";
import { checkoutRequirementsRouter } from "./checkoutRequirements";
import { stripeWebhookRouter } from "./stripeWebhook";
import { paypalWebhookRouter } from "./paypalWebhook";
import { growthPublicRouter } from "./growthPublic";
import { assessmentsPublicRouter } from "./assessmentsPublic";
import { eventsPublicRouter } from "./eventsPublic";
import { affiliateTrackingRouter } from "./affiliateTracking";
import { affiliateSignupRouter } from "./affiliateSignup";
import { emailWebhookRouter } from "./emailWebhook";
import { emailPrefsRouter } from "./emailPrefs";
import { redirectsRouter } from "./redirects";
import { verifyRouter } from "./verify";
import { retreatMediaRouter } from "./retreatMedia";
import { receiptLinkRouter } from "./receiptLink";
import { bookACallRouter } from "./bookACall";
import { clubBonusRouter } from "./clubBonus";
import { retreatsPublicRouter } from "./retreatsPublic";
import { countdownRouter } from "./countdown";
import { practiceFreedomAuditRouter } from "./practiceFreedomAudit";
import { practiceFreedomScorecardRouter } from "./practiceFreedomScorecard";
import { linkInBioRouter } from "./linkInBio";
import { trafficBeaconRouter } from "./trafficBeacon";

export const publicRouter = Router();

publicRouter.use(healthRouter);
// First-party analytics beacon (consent-gated in the browser; see services/traffic/tracking.ts).
publicRouter.use(trafficBeaconRouter);
publicRouter.use(pagesRouter);
publicRouter.use(blogRouter);
publicRouter.use(coursesRouter);
publicRouter.use(testimonialsRouter);
// /link-in-bio v2 buttons (migration 291).
publicRouter.use(linkInBioRouter);
publicRouter.use(resourcesRouter);
publicRouter.use(settingsRouter);
publicRouter.use(leadsRouter);
publicRouter.use(subscribeRouter);
publicRouter.use(chatRouter);
// Ticket-authenticated, not open: see the router's own note on why it is here.
publicRouter.use(communityLiveStreamRouter);
publicRouter.use(checkoutRouter);
publicRouter.use(offersRouter);
publicRouter.use(checkoutOfferRouter);
// Sale countdown: the email timer GIF, its link and the on-page status (sheet row 250).
publicRouter.use(countdownRouter);
publicRouter.use(checkoutRequirementsRouter);
publicRouter.use(cartRouter);
publicRouter.use(stripeWebhookRouter);
publicRouter.use(paypalWebhookRouter);
publicRouter.use(growthPublicRouter);
// "Email me a copy" on /practice-freedom-audit (sheet row 264).
publicRouter.use(practiceFreedomAuditRouter);
// The Practice Freedom Scorecard (v5) that replaced the audit on the same page.
publicRouter.use(practiceFreedomScorecardRouter);
publicRouter.use(assessmentsPublicRouter);
publicRouter.use(eventsPublicRouter);
publicRouter.use(bookACallRouter);
// The Club's Ramp-Up bonus status for /club and /club/checkout (migration 215).
publicRouter.use(clubBonusRouter);
publicRouter.use(affiliateTrackingRouter);
publicRouter.use(affiliateSignupRouter);
publicRouter.use(emailWebhookRouter);
publicRouter.use(emailPrefsRouter);
publicRouter.use(verifyRouter);
// Signed links to a retreat's private Memories gallery (sheet row 248).
publicRouter.use(retreatMediaRouter);
// /upcoming-retreats listing and the /retreat-interest sign-up (migration 223).
publicRouter.use(retreatsPublicRouter);
// Signed, expiring receipt PDF downloads: see services/receiptLinks.ts.
publicRouter.use(receiptLinkRouter);
publicRouter.use(redirectsRouter);
