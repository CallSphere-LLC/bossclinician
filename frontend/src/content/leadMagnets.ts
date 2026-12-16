/**
 * The free-guide opt-ins and their thank-you pages, word for word from the
 * Kajabi pages they replace (captured 1 Oct 2026):
 *
 *   /5-step-marketing  ->  /marketing-step-form            (5-Step Marketing Plan)
 *   /insurance-guide  (its Kajabi thank-you page is gone)  (Insurance vs Superbills)
 *   /kickstartguide  ->  /step-by-step-guide-thank-you-page (Kickstart Guide)
 *
 * Each sign-up posts to its own form (migration 097_leadmagnet_pages.sql), which
 * tags the contact and fires the automation that emails the guide. The page
 * after it also links the guide directly, so nobody has to wait for an email.
 *
 * Source typos are kept where they are the owner's words ("PLANING",
 * "But Wait... Want to know how But wait…"): this is a copy of her page, not
 * an edit of it. Kajabi's own decorations (tick icons, theme backgrounds) are
 * replaced by the site's luxe components.
 */

/* ── Shared ─────────────────────────────────────────────────────────── */

/**
 * Yvette, 16 Dec 2026: the Kickstart Guide is no longer offered on its own. It
 * is now the complimentary gift on the Practice Prep Training video page
 * (/preparing-for-pp-video). While this is `true`:
 *   - /kickstartguide (the standalone opt-in) redirects to /practicepreptraining,
 *   - the guide is left off the Resource Hub, /resources and /opt-in lists.
 * Nothing is deleted: the page, its form, the thank-you page
 * (/step-by-step-guide-thank-you-page) and the PDF stay as they are, so earlier
 * recipients keep their download. Set to `false` to bring the opt-in back
 * (and restore its sitemap line in backend/src/routes/public/seo.ts).
 */
export const KICKSTART_OPT_IN_PAUSED = true;
export const KICKSTART_PAUSED_REDIRECT = "/practicepreptraining";

/** The forms created by migration 097. The slugs are the page paths. */
export const LEAD_MAGNET_FORMS = {
  marketingPlan: "marketing-step-form",
  insurance: "insurance-guide",
  kickstart: "kickstartguide",
} as const;

/**
 * Where each free guide lives on this site, in public/downloads. The emails link
 * these same addresses (migrations 097 and 162), so renaming one breaks every
 * email already sent.
 */
export const FREEBIE_FILES = {
  marketingPlan: "/downloads/5-step-marketing-plan.pdf",
  insurance: "/downloads/insurance-vs-superbills-guide.pdf",
  kickstart: "/downloads/private-practice-kickstart-guide.pdf",
} as const;

/** The consent line under most of her Kajabi opt-in forms. */
export const KAJABI_CONSENT =
  "Bossclinician.com needs the contact information you provide to us to contact you about our products and services. You may unsubscribe from these communications at anytime. See our privacy policy for terms and conditions and to learn how we protect your data.";

/**
 * What each free-resource sign-up sends (sheet row 245, 21 Nov 2026): the
 * resource, then the follow-up emails its form's automation actually sends as
 * of 21 Nov 2026. Rendered by `OptInNote`, which adds the unsubscribe option
 * and the privacy-policy link. Change these with the automations.
 */
export const OPT_IN_NOTES = {
  /** marketing-step-form: one email with the plan (automation 10). */
  marketingPlan:
    "You’ll get the 5-Step Marketing Plan by email. This resource is educational only and is not legal, financial, or clinical advice.",
  /** insurance-guide: the guide email plus one follow-up (automations 12, 1433). */
  insurance: "You’ll get the Insurance vs Superbills guide by email, followed by a follow-up email from Yvette.",
  /** kickstartguide: the guide email, then the Kick Start Guide sequence. */
  kickstart:
    "You’ll get the Private Practice Kickstart Guide by email, followed by a short series of emails from Yvette about starting your practice.",
} as const;

/** Shown under every "check your inbox" line: the same file, right now. */
export const DIRECT_DOWNLOAD = {
  label: "Download it now",
  note: "Prefer not to wait for the email? Your copy is right here.",
};

/* ── /5-step-marketing ──────────────────────────────────────────────── */

export const fiveStepMarketing = {
  seo: {
    title: "You Opened Your Practice. Now What? | Boss Clinician",
    description:
      "5 steps to get your practice noticed and start attracting aligned clients.",
  },
  back: "← Back to Resource Hub",
  hero: {
    eyebrow: "Free Guide · Boss Clinician",
    title: "You Opened Your Practice.",
    titleAccent: "Now What?",
    lede:
      "5 steps to get your practice noticed and start attracting aligned clients.",
    cta: "Get the Free Marketing Plan",
    meta: "Free · Fillable PDF · Instant access",
  },
  mockup: {
    title: "5 Step Marketing Plan",
    sub: "For Therapists in Private Practice",
    brand: "By Boss Clinician",
    steps: [
      "Define Your Ideal Client",
      "Choose Your Marketing Channels",
      "Craft Your Key Message",
      "Set a Simple Action Plan",
      "Track Your Results",
    ],
  },
  walkAway: {
    eyebrow: "What You'll Walk Away With",
    title: "A clear marketing plan — built around your practice, not someone else's.",
    body:
      "Most marketing advice for therapists assumes you have unlimited time and zero clients to see. This guide was built around your reality. Work through it once, fill it out honestly, and you'll have a focused marketing plan you can actually follow.",
    steps: [
      "Define Your Ideal Client",
      "Choose Your Channels",
      "Craft Your Message",
      "Set Your Action Plan",
      "Track Your Results",
    ],
    closing: "Five steps. One clear direction. No more guessing.",
  },
  who: {
    eyebrow: "Who This Is For",
    title:
      "This guide is for the therapist who is tired of inconsistent marketing that never fills their calendar.",
    body:
      "If you've tried posting consistently and burned out, joined directories that sent nothing, or been told to \"just be more consistent\" without anyone showing you what that actually looks like for a private practice — this guide is for you.",
  },
  about: {
    eyebrow: "From Yvette",
    title: "I made every marketing mistake in the book — so you don't have to.",
    paragraphs: [
      "I tried posting every day. I stayed on every platform. I joined directories that sent me maybe one client a year. And I spent years overcomplicating something that was actually pretty simple once I stripped it back.",
      "This is the plan I wish someone had handed me — focused, fillable, and built for the real schedule of a working therapist.",
    ],
    signature: "— Yvette Howard, LCSW · Private Practice Strategist · Boss Clinician",
    photo: {
      src: "/images/leadmagnets/yvette-marketing-plan.jpg",
      alt: "Yvette Howard, LCSW — Private Practice Strategist, Boss Clinician",
      width: 1200,
      height: 800,
    },
  },
  cta: {
    eyebrow: "Get the Free Guide",
    title: "Your marketing plan — in 5 simple steps.",
    body: "Enter your name and email and we'll send the free fillable PDF straight to your inbox.",
    button: "Get the Free Marketing Plan",
    // Row 245: no "occasional strategy content" — the form sends the plan only.
    privacy: "We respect your privacy. You’ll get the 5-Step Marketing Plan by email.",
  },
} as const;

/* ── /marketing-step-form ───────────────────────────────────────────── */

export const marketingStepForm = {
  seo: {
    title: "You Opened Your Practice. Now What? · Free Guide | Boss Clinician",
    description:
      "Enter your name and email and we'll send the free fillable 5-Step Marketing Plan for therapists straight to your inbox.",
  },
  eyebrow: "Get the Free Guide",
  title: "You Opened Your Practice. Now What?",
  body: "Enter your name and email and we'll send the free fillable PDF straight to your inbox.",
  fields: {
    firstName: "First Name",
    lastName: "Last Name",
    email: "Email",
    practiceYears: {
      label: "How Long Have You Been In Practice",
      options: ["0-1 year", "2-3 years", "4-5+ years"],
    },
  },
  submit: "READY TO MARKET MY PRACTICE",
  consent:
    "By submitting this form you agree to receive emails from Boss Clinician, LLC. This resource is educational only and is not legal, financial, or clinical advice. You can unsubscribe anytime. See our Privacy Policy and Terms.",
  /**
   * Her Kajabi form had no thank-you page of its own (Kajabi showed its stock
   * confirmation), so the confirmation is the page's own promise, kept short.
   */
  success: {
    title: "Your free marketing guide is on its way.",
    body: "Check your inbox — we've sent the free fillable PDF to the email you entered.",
  },
} as const;

/* ── /insurance-guide ───────────────────────────────────────────────── */

export const insuranceGuide = {
  seo: {
    title: "Free Insurance vs Superbills Guide for Private Practice Owners",
    description:
      "Download the Insurance vs Superbills guide to understand the benefits, challenges, and requirements for each approach in managing your private practice’s billing. Streamline your practice today!",
  },
  eyebrow: "FREE DOWNLOAD",
  title: "Insurance vs Superbills",
  /** The second block on her page repeats the first under this title. */
  repeatTitle: "Insurance vs. Superbill Guide",
  lede: "Learn the benefits, challenges, and requirements for each approach to streamline your private practice.",
  submit: "DOWNLOAD NOW",
  consent: KAJABI_CONSENT,
  image: {
    src: "/images/leadmagnets/insurance-vs-superbills-guide.webp",
    alt: "Free Guide: Ins & Outs of Insurance vs Superbill",
    width: 900,
    height: 900,
  },
  /** Her Kajabi thank-you page has been deleted; this stands in for it. */
  success: {
    title: "Your Insurance vs Superbills guide is on its way.",
    body: "Check your inbox to grab your new guide!",
  },
} as const;

/* ── /kickstartguide ────────────────────────────────────────────────── */

export const kickstartGuide = {
  seo: {
    title: "Leave your 9-5 and Start a Profitable Private Practice",
    description:
      "A step-by-step guide to help you ditch your 9-5 or agency job and start a profitable private practice.",
  },
  hero: {
    eyebrow: "FREE GUIDE FOR THERAPISTS WANTING TO LEAVE THEIR 9-5",
    title: "THE PRIVATE PRACTICE",
    titleAccent: "KICKSTART",
    lede: "3 Steps to Go From 9-5 to Your Own Profitable Private Practice—Without the Overwhelm",
    cta: "YES, I NEED THIS!",
    image: {
      src: "/images/leadmagnets/kickstart-guide-cover.webp",
      alt: "Cover of the free Private Practice Kickstart Guide: How to Leave Your 9-5 with Confidence",
      width: 900,
      height: 1008,
    },
  },
  mockup: {
    src: "/images/leadmagnets/kickstart-laptop-mockup.webp",
    alt: "The Private Practice Kickstart guide shown on a laptop",
    width: 1000,
    height: 690,
  },
  helpImage: {
    src: "/images/leadmagnets/kickstart-free-guide-will-help.jpg",
    alt: "This free guide will help you — a therapist working on her laptop",
    width: 1000,
    height: 969,
  },
  benefits: [
    {
      title: "Shift to a CEO Mindset",
      body: "Say goodbye to self-doubt and step into your role as a business owner with confidence.",
    },
    {
      title: "Structure Your Private Practice for Success",
      body: "Learn how to organize and streamline your business to support sustainable growth.",
    },
    {
      title: "Craft a Niche That Attracts Clients",
      body: "Define who you serve, what problems you solve, and why clients should choose you.",
    },
    {
      title: "Set Profitable Fees Without Guilt",
      body: "Discover how to calculate your rates confidently, so you’re never underpaid.",
    },
    {
      title: "Transition from 9-5 to Private Practice with Confidence",
      body: "Get a clear roadmap to leave your job and build a practice that thrives",
    },
  ],
  benefitsCta: "GIVE ME THE GOODS!",
  passion: {
    title: "You’re a therapist with a passion for helping others.",
    paragraphs: [
      "The missing link? A clear plan to leave your 9-5 and start a private practice that actually pays. Because without the right steps, your dream practice can feel out of reach.",
      "That’s where I come in—guide in one hand, roadmap in the other. Shall we get started?",
    ],
    whyTitle: "WHY YOU’LL LOVE THIS GUIDE:",
    why: [
      { label: "Actionable Steps", body: "No fluff—just clear, practical steps to move forward." },
      { label: "Expert Tips", body: "Learn from a therapist who successfully made the leap." },
      { label: "Confidence Boost", body: "Mindset shifts to help you own your role as a business owner." },
    ],
    image: {
      src: "/images/leadmagnets/kickstart-celebrate.jpg",
      alt: "A therapist celebrating with her arms raised",
      width: 900,
      height: 1017,
    },
  },
  grab: {
    title: "Grab it now 👇",
    body: "3 Steps to Go From 9-5 to Your Own Profitable Private Practice—Without the Overwhelm",
    submit: "YES, LET'S DO THIS!",
    image: {
      src: "/images/leadmagnets/kickstart-guide-cover.webp",
      alt: "Cover of the free Private Practice Kickstart Guide",
      width: 900,
      height: 1008,
    },
  },
  guide: {
    eyebrow: "Meet Your Guide",
    title: "Hi, I’m Yvette",
    paragraphs: [
      "Therapist turned business coach, self-care enthusiast, and founder of Boss Clinician, helping therapists leave their 9-5 and build thriving private practices.",
      "You’re a talented therapist with a passion for helping others. The missing link? A clear plan to build a profitable practice—without the overwhelm. Because without the right steps, your dream practice can feel out of reach.",
      "That’s where I come in… guide in one hand, strategy in the other—ready to help you make the leap with confidence. Shall we get started?",
    ],
    cta: "Let’s get you started!",
    photo: {
      src: "/images/leadmagnets/yvette-kickstart-guide.jpg",
      alt: "Yvette Howard, LCSW, seated in a green chair",
      width: 359,
      height: 512,
    },
  },
  ps: {
    title: "P.S. Don’t miss out— your dream practice is closer than you think!",
    body: "Grab the guide and start your journey today.",
  },
} as const;

/* ── /step-by-step-guide-thank-you-page ─────────────────────────────── */

export const kickstartThankYou = {
  seo: {
    title: "Get Your Pathway to Private Practice Guide + Free Training",
    description:
      "Congratulations on unlocking your Pathway to Private Practice guide! You’re just a step away from leaving your 9-5 and stepping into a profitable private practice. Check your inbox for the guide, and don’t forget to register for the free training to learn the exact steps to start your journey!",
  },
  shout: "Yesssss!!!!!!",
  title: "Your Private Practice Kickstart Guide Is All Yours!",
  body: "Your days of collecting the same ol' paycheck and 1 to 3% annual raises are soon to be a thing of the past.",
  inbox: "Check your inbox to grab your new guide!",
  junk: "(Don't see it after a few minutes? Try checking your Junk Folder",
  upsell: {
    title: "Are you ready to take quick action to get your private practice started?",
    subtitle: "Sign up for the PRIVATE PRACTICE STARTER SUITE for only $27",
    body:
      "Whether you're ready to start your journey to private practice on the side or looking for practical tools to ensure a successful practice, this is your go-to resource bundle.",
    cta: "SIGN UP FOR THE STARTER PACK ($27)",
    to: "/courses/private-practice-starter-suite",
  },
  photo: {
    src: "/images/leadmagnets/thank-you-celebrate.jpg",
    alt: "A therapist celebrating at her desk",
    width: 1200,
    height: 933,
  },
} as const;

/* ── /opt-in ────────────────────────────────────────────────────────── */

/**
 * Her Kajabi /opt-in page was an unfinished template — its headings were still
 * Kajabi's "[ Describe the value ]" placeholders and its form fed no freebie.
 * Rather than publish placeholder brackets, the address lists the free guides
 * that do exist, and keeps the template's two real lines.
 */
export const optIn = {
  seo: {
    title: "Free Guides for Therapists | Boss Clinician",
    description:
      "Free guides for therapists building a private practice: the 5-Step Marketing Plan, the Private Practice Kickstart Guide and the Insurance vs Superbills guide.",
  },
  eyebrow: "Free resources",
  title: "Get it now",
  lede: "Choose your free guide below. We won't send spam. Unsubscribe at any time.",
  guides: [
    {
      title: "5-Step Marketing Plan For Therapists in Private Practice",
      body: "A free, fillable guide to attract aligned clients without posting every day.",
      to: "/5-step-marketing",
      cta: "Get the Free Marketing Plan",
      image: "/images/leadmagnets/yvette-marketing-plan.jpg",
    },
    {
      title: "The Private Practice Kickstart",
      body: "3 Steps to Go From 9-5 to Your Own Profitable Private Practice—Without the Overwhelm",
      to: "/kickstartguide",
      cta: "YES, I NEED THIS!",
      image: "/images/leadmagnets/kickstart-guide-cover.webp",
    },
    {
      title: "Insurance vs Superbills",
      body: "Learn the benefits, challenges, and requirements for each approach to streamline your private practice.",
      to: "/insurance-guide",
      cta: "DOWNLOAD NOW",
      image: "/images/leadmagnets/insurance-vs-superbills-guide.webp",
    },
  ],
} as const;
