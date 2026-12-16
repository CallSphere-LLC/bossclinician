import { MemberPreviewBridge } from "@/components/admin/MemberPreviewBridge";
import { AdminOriginBoundary } from "@/components/admin/AdminOriginBoundary";
import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router";
import { Layout } from "@/components/layout/Layout";
import { RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { AuthProvider } from "@/hooks/useAuth";
import { MemberAuthProvider, RequireMember } from "@/hooks/useMember";
import { lazyRoute, type RouteComponent } from "@/ssr/lazyRoute";
import { MemberVoiceMount, PublicVoiceMount } from "@/voice/surfaces/mount";
import { TrafficTrackerMount } from "@/lib/trafficTracker";

import NotFound from "@/pages/NotFound";
import { websitePages } from "@/components/website/websitePages";
import { PublishedWebsite } from "@/components/website/PublishedWebsite";
// Every page Kajabi published, rebuilt at its own address (2026-10-01): opt-ins
// and their thank-you pages, the reset/planner pages, legal documents, purchase
// thank-you pages, and the quizzes. Each family keeps its own route table.
import { leadMagnetPublicRoutes } from "@/pages/kajabi/leadmagnets/routes";
import { kajabiPublicRoutes } from "@/pages/kajabi/pages/routes";
import { credentialingPublicRoutes } from "@/pages/credentialing/routes";
import { quizRouteTable } from "@/pages/kajabi/quizzes/routeTable";
import { bookACallRoutes } from "@/pages/bookACallRoute";

const AdminApp = lazy(() => import("@/pages/admin/AdminApp"));

// Member surfaces. Split from the marketing bundle because a visitor who never
// signs in should not download the account area, and a member deep in the
// course player should not be carrying the home page's motion code.
const MemberLogin = lazy(() => import("@/pages/member/Login"));
const MemberSignup = lazy(() => import("@/pages/member/Signup"));
const MemberForgotPassword = lazy(() => import("@/pages/member/ForgotPassword"));
const MemberResetPassword = lazy(() => import("@/pages/member/ResetPassword"));
const MemberVerifyEmail = lazy(() => import("@/pages/member/VerifyEmail"));
const MemberHostLink = lazy(() => import("@/pages/member/HostLink"));
const MemberLogout = lazy(() => import("@/pages/member/Logout"));
const MemberAccount = lazy(() => import("@/pages/member/Account"));
const MemberProfile = lazy(() => import("@/pages/member/Profile"));
const MemberSecurity = lazy(() => import("@/pages/member/Security"));
const MemberBilling = lazy(() => import("@/pages/member/Billing"));
const MemberPurchases = lazy(() => import("@/pages/member/Purchases"));
const MemberDownloads = lazy(() => import("@/pages/member/Downloads"));
const MemberEmailPreferences = lazy(() => import("@/pages/member/EmailPreferences"));
const MemberReceipt = lazy(() => import("@/pages/member/Receipt"));
const MemberLibrary = lazy(() => import("@/pages/member/Library"));
const MemberCoursePlayer = lazy(() => import("@/pages/member/CoursePlayer"));
const MemberCommunity = lazy(() => import("@/pages/member/Community"));
const MemberCommunityChannel = lazy(() => import("@/pages/member/CommunityChannel"));
const MemberCommunityProfile = lazy(() => import("@/pages/member/CommunityProfile"));
const MemberCommunityLive = lazy(() => import("@/pages/member/CommunityLive"));
const MemberEvents = lazy(() => import("@/pages/member/Events"));
const MemberCommunityMessages = lazy(() => import("@/pages/member/CommunityMessages"));
const MemberCoaching = lazy(() => import("@/pages/member/Coaching"));
const MemberContracts = lazy(() => import("@/pages/member/Contracts"));
const MemberCoachingSession = lazy(() => import("@/pages/member/CoachingSession"));
const MemberPodcasts = lazy(() => import("@/pages/member/Podcasts"));
const MemberNewsletters = lazy(() => import("@/pages/member/Newsletters"));
const MemberAffiliatePortal = lazy(() => import("@/pages/member/AffiliatePortal"));
// Sheet row 248: the private FlourisHealer Retreat Dashboard (and its alumni deep links).
const MemberRetreatDashboard = lazy(() => import("@/pages/member/RetreatDashboardPage"));
const Cart = lazy(() => import("@/pages/Cart"));
const Checkout = lazy(() => import("@/pages/Checkout"));
const CheckoutUpsell = lazy(() => import("@/pages/CheckoutUpsell"));

/**
 * The order confirmation, named rather than inlined into the table below.
 *
 * It has to be reachable two ways: as a public page, and from the outer router,
 * where it needs a route of its own to keep `/checkout/:offerSlug` from reading
 * "success" as an offer slug. One component behind both, so the two can never
 * drift into loading different chunks.
 */
const CheckoutSuccessPage = lazyRoute(() => import("@/pages/CheckoutSuccess"));
const PayPalReturnPage = lazyRoute(() => import("@/pages/PayPalReturn"));

/**
 * The public marketing surface, as data.
 *
 * A table rather than JSX because two other things read it: `entry-server`
 * resolves the page component for a URL before rendering it to HTML, and
 * `entry-client` resolves the same one before hydrating. A route missing from
 * here would hydrate against a loading placeholder instead of the server's
 * markup, so the routes and the preload list cannot be allowed to drift apart.
 */
/** One component for both podcast addresses, so moving between them does not remount and refetch. */
const PodcastPage = lazyRoute(() => import("@/pages/Podcast"));
/** The Bali sales page, at /retreats and at its destination-and-year address /retreats/bali-2027. */
const RetreatsPage = lazyRoute(() => import("@/pages/Retreats"));

export const PUBLIC_ROUTES: readonly { path: string; Component: RouteComponent }[] = [
  { path: "/", Component: lazyRoute(() => import("@/pages/Home")) },
  { path: "/about", Component: lazyRoute(() => import("@/pages/About")) },
  { path: "/courses", Component: lazyRoute(() => import("@/pages/Courses")) },
  { path: "/services/:slug", Component: lazyRoute(() => import("@/pages/NonCourseProduct")) },
  { path: "/downloads/:slug", Component: lazyRoute(() => import("@/pages/NonCourseProduct")) },
  // Two products argue for themselves at length, so they get a page rather than
  // the catalogue layout. Declared before `/courses/:slug` because the preload
  // map (ssr/preload.ts) resolves a URL by walking this list in order, and the
  // generic page would otherwise be the component both renders preload.
  {
    path: "/courses/credentialing-success-formula",
    Component: lazyRoute(() => import("@/pages/CredentialingSuccessFormula")),
  },
  {
    path: "/courses/credential-with-confidence",
    Component: lazyRoute(() => import("@/pages/CredentialWithConfidence")),
  },
  { path: "/courses/directory-makeover-audit", Component: lazyRoute(() => import("@/pages/LegacyProductRedirect")) },
  { path: "/courses/rate-negotiation-letter-template", Component: lazyRoute(() => import("@/pages/LegacyProductRedirect")) },
  // Row 262: Not Everyone's Therapist. Held behind ?preview=net until
  // NET_PUBLISHED (content/notEveryonesTherapist.ts); the old address is the
  // course page until then and a redirect after.
  { path: "/not-everyones-therapist", Component: lazyRoute(() => import("@/pages/NotEveryonesTherapist")) },
  // Row 266: Profile to Profit Group Practice Edition, published 1 Dec 2026
  // (GPE_PUBLISHED in pages/ProfileToProfitGroupEdition.tsx).
  { path: "/profile-to-profit-group-practice-edition", Component: lazyRoute(() => import("@/pages/ProfileToProfitGroupEdition")) },
  {
    path: "/courses/therapist-niche-clarity-accelerator",
    Component: lazyRoute(() => import("@/pages/NotEveryonesTherapistLegacy")),
  },
  // Where 55 of the legacy bossclinician.com product URLs land.
  { path: "/documentationondemand", Component: lazyRoute(() => import("@/pages/DocumentationOnDemand")) },
  { path: "/courses/:slug", Component: lazyRoute(() => import("@/pages/CourseDetail")) },
  { path: "/partners", Component: lazyRoute(() => import("@/pages/AffiliateSignup")) },
  // The address printed on every certificate and returned as `verifyUrl` by the
  // member API. Public on purpose: the reader is a licensing board, signed out.
  { path: "/verify/:code", Component: lazyRoute(() => import("@/pages/VerifyCertificate")) },
  // One route per builder-created thing, so a quiz or an event is shareable the
  // moment it is published — no deploy to add one.
  { path: "/quiz/:slug", Component: lazyRoute(() => import("@/pages/Quiz")) },
  { path: "/events/:slug", Component: lazyRoute(() => import("@/pages/EventRegister")) },
  { path: "/events/:slug/room", Component: lazyRoute(() => import("@/pages/EventRoom")) },
  { path: "/resources", Component: lazyRoute(() => import("@/pages/Resources")) },
  { path: "/resource-hub", Component: lazyRoute(() => import("@/pages/ResourceHub")) },
  { path: "/blog", Component: lazyRoute(() => import("@/pages/Blog")) },
  { path: "/blog/:slug", Component: lazyRoute(() => import("@/pages/BlogPost")) },
  // A public podcast, at the addresses it had on Kajabi (migration 080 removed
  // the /blog redirects that stood in for it). The member area's own /podcasts
  // list is a different path and stays behind RequireMember.
  { path: "/podcasts/:slug", Component: PodcastPage },
  { path: "/podcasts/:slug/episodes/:episodeId", Component: PodcastPage },
  // Row 245 (21 Nov 2026): /apply is the Boardroom application. The permanent
  // redirect is in nginx/site.conf; this is its client-navigation counterpart.
  { path: "/apply", Component: lazyRoute(() => import("@/pages/ApplyRedirect")) },
  { path: "/checkout/success", Component: CheckoutSuccessPage },
  { path: "/checkout/paypal/return", Component: PayPalReturnPage },
  { path: "/contact", Component: lazyRoute(() => import("@/pages/Contact")) },
  { path: "/retreats", Component: RetreatsPage },
  // Owner reply 22 Nov 2026 item 6 (migration 223). Each listed retreat has a
  // destination-and-year address; Bali's is the same sales page as /retreats
  // (canonical /retreats), declared before the generic one so the preload map
  // resolves it to that page. /retreats/dashboard is the member area's (more
  // specific, matched by the outer router), never this.
  { path: "/retreats/bali-2027", Component: RetreatsPage },
  { path: "/retreats/:slug", Component: lazyRoute(() => import("@/pages/RetreatDetail")) },
  { path: "/upcoming-retreats", Component: lazyRoute(() => import("@/pages/UpcomingRetreats")) },
  { path: "/retreat-interest", Component: lazyRoute(() => import("@/pages/RetreatInterest")) },
  { path: "/store", Component: lazyRoute(() => import("@/pages/Store")) },
  { path: "/club", Component: lazyRoute(() => import("@/pages/Club")) },
  { path: "/club/checkout", Component: lazyRoute(() => import("@/pages/ClubCheckout")) },
  { path: "/lounge", Component: lazyRoute(() => import("@/pages/Lounge")) },
  { path: "/boardroom", Component: lazyRoute(() => import("@/pages/Boardroom")) },
  { path: "/business-essentials", Component: lazyRoute(() => import("@/pages/BusinessEssentials")) },
  { path: "/pages/:slug", Component: lazyRoute(() => import("@/pages/CustomWebsitePage")) },
  // The free masterclass: the sign-up (server-rendered, render.ts), then the
  // page it sends people to, where the video is (client-only and noindex — it
  // greets them by the name in its query string).
  {
    path: "/freedom-masterclass",
    Component: lazyRoute(() => import("@/pages/FreedomMasterclass")),
  },
  { path: "/watch-now", Component: lazyRoute(() => import("@/pages/WatchNow")) },
  { path: "/practice-quiz", Component: lazyRoute(() => import("@/pages/PracticeQuiz")) },
  { path: "/practice-quiz/take", Component: lazyRoute(() => import("@/pages/PracticeQuizTake")) },
  // Sheet row 264: published 2 Dec 2026 (FREEDOM_AUDIT_PUBLISHED in content/practiceFreedomAudit.ts).
  // Replaced by the Practice Freedom Scorecard (v5, 15 Dec 2026) at the same address.
  { path: "/practice-freedom-audit", Component: lazyRoute(() => import("@/pages/PracticeFreedomAudit")) },
  // The saved results the results email links to (random token, noindex).
  { path: "/practice-freedom-audit/results/:token", Component: lazyRoute(() => import("@/pages/PracticeFreedomAudit")) },
  // Alias only: the page replaces it with /practice-freedom-audit (nginx 301s it too).
  { path: "/practice-freedom-scorecard", Component: lazyRoute(() => import("@/pages/PracticeFreedomAudit")) },
  {
    path: "/practice-reset-planner",
    Component: lazyRoute(() => import("@/pages/PracticeResetPlanner")),
  },
  // Forms built in the admin live under one short prefix so a new one is
  // shareable the moment it is published — no route to add here.
  { path: "/f/:slug", Component: lazyRoute(() => import("@/pages/FormPage")) },
  // Same arrangement for funnels: one route walks every step, so a step added
  // in the builder is live without a deploy. The bare path opens the first step.
  { path: "/funnel/:slug", Component: lazyRoute(() => import("@/pages/FunnelPage")) },
  { path: "/funnel/:slug/:step", Component: lazyRoute(() => import("@/pages/FunnelPage")) },
  { path: "/privacy-policy", Component: lazyRoute(() => import("@/pages/legal/PrivacyPolicy")) },
  // The current Terms of Use (effective 10/26/2026) replaced the 2025 site
  // terms; /terms and /terms-of-use show the same document.
  { path: "/terms", Component: lazyRoute(() => import("@/pages/kajabi/pages/TermsOfUse")) },
  { path: "/disclaimer", Component: lazyRoute(() => import("@/pages/legal/Disclaimer")) },
  {
    path: "/financial-disclaimer",
    Component: lazyRoute(() => import("@/pages/legal/FinancialDisclaimer")),
  },
  { path: "/cookie-policy", Component: lazyRoute(() => import("@/pages/legal/CookiePolicy")) },
  { path: "/accessibility", Component: lazyRoute(() => import("@/pages/legal/AccessibilityStatement")) },
  ...leadMagnetPublicRoutes,
  ...kajabiPublicRoutes,
  ...credentialingPublicRoutes,
  ...quizRouteTable,
  ...bookACallRoutes.map(({ path, Component }) => ({ path, Component })),
];

function PublicRoutes() {
  return (
    <Layout>
      <RouteErrorBoundary>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          {PUBLIC_ROUTES.map(({ path, Component }) => {
            const page = path === "/retreats/bali-2027" ? "retreats" : path.slice(1) || "home";
            const element = Object.prototype.hasOwnProperty.call(websitePages, page)
              ? <PublishedWebsite key={page} page={page}><Component /></PublishedWebsite>
              : <Component />;
            return <Route key={path} path={path} element={element} />;
          })}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      </RouteErrorBoundary>
    </Layout>
  );
}

/**
 * The member app: sign-in, the account area, and (from Phase 3) the library.
 *
 * Rendered outside `Layout` on purpose. These pages carry their own chrome —
 * `AuthCard` for the signed-out screens and `MemberShell` for the signed-in
 * ones — because the marketing header, footer and sales chat widget belong to a
 * page that is trying to sell something, not to the product someone has already
 * bought.
 *
 * Returned as `<Route>` elements spliced into the app's one `<Routes>`, never as
 * a nested `<Routes>` of its own. A descendant `<Routes>` matches what is left of
 * the URL *after* its parent route consumed it, so `/account/profile` reaches it
 * as `/profile` and a child declared at `/account/profile` never matches —
 * every member screen renders as a blank page. The admin gets away with a nested
 * `<Routes>` because its children are written relative to `/admin/*`; these are
 * absolute site paths and so belong at the top level.
 */
function memberRoutes() {
  return (
    <Route element={<MemberBoundary />}>
      <Route path="/login" element={<MemberLogin />} />
      <Route path="/signup" element={<MemberSignup />} />
      <Route path="/forgot-password" element={<MemberForgotPassword />} />
      <Route path="/reset-password/:token" element={<MemberResetPassword />} />
      <Route path="/verify-email/:token" element={<MemberVerifyEmail />} />
      {/* Signed-out on purpose: this is the page that does the signing in, for
          the coach arriving from "Join the live room as host" in the admin. */}
      <Route path="/host-link" element={<MemberHostLink />} />
      <Route path="/logout" element={<MemberLogout />} />

      {/* One guard for the whole signed-in half: `RequireMember` renders the
          matched child through `<Outlet>`, so the check happens once rather
          than being repeated — and forgotten — on each new screen. */}
      <Route
        element={
          <RequireMember>
            <Outlet />
            {/* Beside the outlet rather than inside a page: the guard route is
                the nearest element that survives a move from the library to the
                account area, and an unmounted concierge is a dropped call. */}
            <MemberVoiceMount />
          </RequireMember>
        }
      >
        <Route path="/account" element={<MemberAccount />} />
        <Route path="/account/profile" element={<MemberProfile />} />
        <Route path="/account/security" element={<MemberSecurity />} />
        <Route path="/account/billing" element={<MemberBilling />} />
        <Route path="/account/purchases" element={<MemberPurchases />} />
        <Route path="/account/downloads" element={<MemberDownloads />} />
        <Route path="/downloads" element={<Navigate to="/library?tab=documents" replace />} />
        {/* Retired from public view (owner brief, 1 Nov 2026). nginx answers this path with a
            real 301 (migration 189); this covers navigation inside the running app. */}
        <Route path="/work-with-me" element={<Navigate to="/" replace />} />
        <Route path="/account/email" element={<MemberEmailPreferences />} />
        {/* A receipt's permanent address, and its PDF's. Inside RequireMember,
            so a signed-out visit goes to /login and returns here. */}
        <Route path="/account/purchases/:orderId/receipt" element={<MemberReceipt />} />
        <Route path="/account/purchases/:orderId/receipt.pdf" element={<MemberReceipt download />} />
        <Route path="/account/billing/invoices/:invoiceId/receipt" element={<MemberReceipt />} />
        <Route
          path="/account/billing/invoices/:invoiceId/receipt.pdf"
          element={<MemberReceipt download />}
        />

        <Route path="/library" element={<MemberLibrary />} />
        <Route path="/library/:productSlug" element={<MemberCoursePlayer />} />
        <Route
          path="/library/:productSlug/lessons/:lessonSlug"
          element={<MemberCoursePlayer />}
        />
        <Route path="/my-events" element={<MemberEvents />} />
        <Route path="/community" element={<MemberCommunity />} />
        <Route path="/community/:slug" element={<MemberCommunity />} />
        {/* The people directory and one person's profile. Declared alongside
            the channel wildcard below, which is two segments of the same
            shape: React Router ranks a static segment above a dynamic one, so
            `/community/x/members` reaches this and not the wildcard whatever
            order they are written in. That ranking is what makes any future
            `/community/:slug/<something>` page safe to add — it does not have
            to be squeezed in above the wildcard by hand. The one thing it
            cannot survive is a channel actually called "members", which the
            directory would then shadow. */}
        <Route path="/community/:slug/members" element={<MemberCommunityProfile />} />
        <Route
          path="/community/:slug/members/:memberId"
          element={<MemberCommunityProfile />}
        />
        {/* Two segments, no `channels` in the middle: that is the shape the
            API builds into every channel's own `href`, and a route that
            disagreed sent each one to the marketing 404. */}
        {/* Before the channel wildcard below, which would otherwise treat
            "live" as the slug of a channel that does not exist. */}
        <Route path="/community/:slug/live" element={<MemberCommunityLive />} />
        <Route path="/community/:slug/messages" element={<MemberCommunityMessages />} />
        <Route
          path="/community/:slug/messages/:memberId"
          element={<MemberCommunityMessages />}
        />
        <Route path="/community/:slug/:channelSlug" element={<MemberCommunityChannel />} />
        <Route path="/coaching" element={<MemberCoaching />} />
        <Route path="/contracts" element={<MemberContracts />} />
        <Route path="/coaching/sessions/:id" element={<MemberCoachingSession />} />
        <Route path="/podcasts" element={<MemberPodcasts />} />
        <Route path="/partners/dashboard" element={<MemberAffiliatePortal />} />
        <Route path="/newsletters" element={<MemberNewsletters />} />
        {/* Ranked above the public /retreats page by being more specific. */}
        <Route path="/retreats/dashboard" element={<MemberRetreatDashboard />} />
        <Route path="/retreats/dashboard/:slug" element={<MemberRetreatDashboard />} />
        <Route path="/retreats/dashboard/:slug/:section" element={<MemberRetreatDashboard />} />
      </Route>
    </Route>
  );
}

/** The member bundle's loading state, held open until the page's chunk lands. */
function MemberBoundary() {
  return (
    <Suspense fallback={<MemberFallback />}>
      <Outlet />
    </Suspense>
  );
}

export default function App() {
  return (
    // MemberAuthProvider wraps the marketing site too, so the header can offer
    // "My library" to someone already signed in. It costs nothing for a
    // stranger: with no session-hint cookie present it skips the refresh call
    // entirely rather than discovering the absence over the network.
    <AdminOriginBoundary>
    <MemberPreviewBridge>
    <MemberAuthProvider>
      <RouteErrorBoundary>
      <Routes>
        <Route
          path="/admin/*"
          element={
            <AuthProvider>
              <Suspense fallback={<AdminFallback />}>
                <AdminApp />
              </Suspense>
            </AuthProvider>
          }
        />

        {memberRoutes()}

        {/* Ranked above /checkout/:offerSlug — React Router prefers a static
            segment to a dynamic one, so this keeps the success page from being
            read as an offer whose slug happens to be "success". The page is
            rendered here rather than handed to <PublicRoutes>, whose own
            <Routes> would be matching against what is left of the URL after
            this route consumed all of it — and would answer with its 404. */}
        <Route
          path="/checkout/paypal/return"
          element={<Layout><Suspense fallback={<PageFallback />}><PayPalReturnPage /></Suspense></Layout>}
        />
        <Route
          path="/checkout/success"
          element={
            <Layout>
              <Suspense fallback={<PageFallback />}>
                <CheckoutSuccessPage />
              </Suspense>
            </Layout>
          }
        />

        {/* Checkout stays outside RequireMember: it is still a sales page, and a
            guest buying without an account must not meet a sign-in wall. It is
            wrapped in Suspense of its own because it is not part of either
            existing bundle. */}
        <Route path="/cart" element={<Suspense fallback={<MemberFallback />}><Cart /></Suspense>} />
        <Route
          path="/checkout/:offerSlug"
          element={
            <Suspense fallback={<MemberFallback />}>
              <Checkout />
            </Suspense>
          }
        />
        <Route
          path="/checkout/:offerSlug/upsell/:step"
          element={
            <Suspense fallback={<MemberFallback />}>
              <CheckoutUpsell />
            </Suspense>
          }
        />

        <Route path="/*" element={<PublicRoutes />} />
      </Routes>
      </RouteErrorBoundary>

      {/* Outside the route table on purpose. The visitor's concierge has to
          outlive every public navigation it makes, and `Layout` wraps only the
          marketing pages — not the cart, not checkout, not the sign-in screens,
          all of which someone may perfectly well ask to be taken to. It renders
          nothing on the portal's and the admin's own addresses, which mount
          their own. */}
      <PublicVoiceMount />
      {/* First-party analytics: consent-gated, public pages only (lib/trafficTracker.ts). */}
      <TrafficTrackerMount />
    </MemberAuthProvider>
    </MemberPreviewBridge>
    </AdminOriginBoundary>
  );
}

function AdminFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-sand text-ink-soft">
      Loading admin…
    </div>
  );
}

function MemberFallback() {
  return (
    <div className="theme-luxe flex min-h-screen items-center justify-center bg-night-deep">
      <span
        className="size-9 animate-spin rounded-full border-2 border-lilac border-t-plum"
        role="status"
        aria-label="Loading"
      />
    </div>
  );
}

function PageFallback() {
  return <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center px-5 text-orchid">Loading page…</div>;
}
