/**
 * Every word on /practice-reset-planner (pages/PracticeResetPlanner.tsx), the
 * Practice Freedom Workbook opt-in, so the page can be edited from "Website
 * text". Copy is from the Practice Freedom Workbook PDF (updated 22 Nov 2026).
 * The form's own submit and success words live in `resetPlannerForm`
 * (content/kajabiPages.ts).
 */
export const practiceResetPlanner = {
  seo: {
    title: "Free Practice Freedom Workbook for Therapists | Boss Clinician",
    description:
      "Because you don’t need to do more. You need to align what you already have. A free fillable audit of four areas of your practice: Capacity, Income, Dependence and Future Fit.",
  },
  hero: {
    eyebrow: "FREE AUDIT · BOSS CLINICIAN",
    title: "The Practice Freedom Workbook",
    titleAccent: "Because you don’t need to do more. You need to align what you already have.",
    subhead:
      "As you move through it, you’ll look at four areas of your practice: Capacity. Income. Dependence. Future Fit.",
    qualifier:
      "Not so you can fix everything today. But so you can see what may be making your current practice difficult to sustain—and identify the first thing that needs your attention.",
    cta: "GET THE FREE AUDIT",
    backLabel: "BACK TO RESOURCE HUB",
    backHref: "/resource-hub",
    reassurance: "Free download · Fillable PDF · Instant access",
    coverBrand: "BOSS CLINICIAN",
    coverTitle: ["The Practice Freedom Workbook"],
    coverSubtitle: ["Because you don’t need to do more. You need to align what you already have."],
  },
  imageAlt: "The Practice Freedom Workbook digital workbook",
  areas: {
    ariaLabel: "What is inside the audit",
    eyebrow: "THE PRACTICE FREEDOM AUDIT",
    title: "Four areas of your practice.",
    titleAccent: "Capacity. Income. Dependence. Future Fit.",
    coverTitle: ["The Practice", "Freedom Audit"],
    coverSubtitle: ["Because you don’t need to do more.", "You need to align what you already have."],
    /** The audit's four areas, each with the question its page opens on. */
    phases: [
      { number: "1", title: "Capacity", body: "Could you keep working at this pace for another 10 years?" },
      { number: "2", title: "Income", body: "What happens financially when you work less?" },
      { number: "3", title: "Dependence", body: "What happens if you disappear for seven days?" },
      { number: "4", title: "Future Fit", body: "Did you build today’s practice only for today’s version of you?" },
    ],
  },
  who: {
    ariaLabel: "Why I created this audit",
    eyebrow: "WHY I CREATED THIS AUDIT",
    title: "You built the practice.",
    titleAccent: "Now let’s make sure you can stay in it.",
    body: "I created this audit because there was a time when my practice looked successful from the outside. My caseload was full. I was helping people. I was building a team. I was making money. But underneath all of that, my practice required too much of me to keep working. What I eventually realized was that I didn’t necessarily need another business. I needed to build the one I already had differently. That is what this guide is designed to help you begin doing.",
    cta: "GET THE FREE AUDIT",
  },
  optIn: {
    ariaLabel: "Get the free audit",
    title: "Don’t fix everything.",
    titleAccent: "Start with the thing making your practice hardest to sustain.",
    body: "Enter your name and email below and we'll deliver The Practice Freedom Workbook directly to your inbox — free, instant, and ready to use today.",
    label: "SEND ME THE FREE AUDIT",
    /** What the sign-up sends; `OptInNote` adds the unsubscribe and privacy-policy link. */
    privacyNote: "You’ll get The Practice Freedom Workbook by email.",
  },
};
