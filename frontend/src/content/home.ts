import { MASTERCLASS_ROUTE } from "@/lib/masterclass";

/**
 * Every word on the home page, section by section, in page order.
 *
 * The home components read this object while they render (never copied into
 * module constants), so a "Website text" edit that changes a string here shows
 * up on the page. Styling (accents, tones) stays in the components; the
 * `accent` keys below are skipped by the editor automatically.
 */
export const homePage = {
  seo: {
    title: "Private Practice Coaching for Therapists | Boss Clinician",
    description:
      "Private practice coaching for therapists from Yvette Howard, LCSW: build a practice that pays you consistently and fits the life you actually have.",
  },

  hero: {
    eyebrow: "YVETTE HOWARD, LCSW | PRIVATE PRACTICE STRATEGIST",
    title: "Build a Private Practice",
    titleAccent: "You Can Actually Stay In.",
    lede:
      "Make your practice pay you consistently and fit the life you actually have, whether you’re still employed, running a solo practice, or leading a team.",
    primaryCta: "Find My Next Step",
    primaryHref: "/practice-quiz",
    secondaryCta: "Find the Support You Need",
    secondaryHref: "#offers",
    motto: "LEAD. HEAL. ELEVATE.",
    brand: "Boss Clinician",
    /** The sign-off line "Build it. · Sustain it. · Lead it. · Leave it on your terms." */
    signOff: ["Build it.", "Sustain it.", "Lead it.", "Leave it on your terms."],
    portraitAlt:
      "Yvette Howard, LCSW, Private Practice Strategist and founder of Boss Clinician, seated at her desk in a purple suit",
  },

  opening: {
    heading:
      "You know how to care for your clients. But who taught you how to build a practice that takes care of you, too?",
    aside: "(And I don’t wanna hear you blaming grad school. 😂)",
    paragraphs: [
      "Maybe you’re figuring out how to leave your agency job without putting your income at risk. Maybe you own the practice, but taking time off still means worrying about money. Or you’ve hired a team, yet every decision still comes back to you.",
      "That’s where I come in.",
      "I’m Yvette Howard, LCSW, owner of Brighter Tomorrow and founder of Boss Clinician. I started my practice while working, built a full caseload, and grew a group practice—then learned that more clients and a bigger team didn’t automatically create more freedom.",
      "Now I help mental health providers work through those business decisions, with support that fits their stage of practice ownership.",
    ],
    cta: "Find the Support You Need",
    href: "#offers",
  },

  credentials: [
    "MULTI-6-FIGURE GROUP PRACTICE OWNER",
    "DOCTORAL CANDIDATE",
    "LCSW",
    "PRIVATE PRACTICE STRATEGIST",
  ],

  coreBelief: {
    heading: "More Is Not Always the Answer. Better Decisions Are.",
    intro: "You may not need:",
    list: [
      "another directory.",
      "another insurance panel.",
      "another certification.",
      "another income stream.",
      "another employee.",
      "another marketing strategy.",
    ],
    paragraphs: [
      "Before you add something new, you need to understand what the practice you already built actually needs.",
      "Boss Clinician helps you make those decisions based on your numbers, your goals, your values, and the life you actually want.",
    ],
    cta: "Find the Support You Need",
    href: "#offers",
  },

  threeThings: {
    eyebrow: "What It Takes to Own a Practice at Every Stage",
    title: "Every stage of practice ownership needs three things.",
    items: [
      {
        numeral: "01",
        title: "A community that actually gets it.",
        body: "Private practice is isolating by design, and that isolation keeps clinicians stuck. You need a room full of people who understand the billing, the burnout, the platforms, and the vision, and building right alongside you.",
      },
      {
        numeral: "02",
        title: "A strategy built for your specific stage.",
        body: "Whether you're building your foundation, making an established practice more sustainable, or learning to lead a growing business, the strategy has to match the stage you're actually in.",
      },
      {
        numeral: "03",
        title: "The tools to actually implement it.",
        body: "Boss Clinician combines practical education, live strategy support, implementation tools, and stage-specific communities so you can actually make the changes your practice needs.",
      },
    ],
    cta: "Find the Support You Need",
    href: "#offers",
  },

  offers: {
    eyebrow: "Find the Offer Built for Your Stage",
    title: "Wherever you are in your practice, there’s support for your next step.",
    items: [
      {
        ribbon: "BUILD IT",
        name: "The Club",
        tagline: "Build a Private Practice You Won’t Have to Undo Later.",
        desc: [
          "You want a practice of your own. You also have bills, benefits, and real reasons not to quit without a plan. Build the foundation at your own pace, with 5.75 CE hours and a year of community.",
        ],
        help: "Start your private practice while still covering your bills and planning for the benefits you rely on.",
        audience: "For: The clinician building or rebuilding",
        cta: "Explore The Club",
        href: "/club",
        secondary: { label: "Watch the Free Training", href: "/practicepreptraining" },
        accent: "green" as const,
      },
      {
        ribbon: "SUSTAIN IT",
        name: "The Lounge",
        tagline: "Build a Financially Secure Practice Without Relying on a Packed Caseload.",
        desc: [
          "Business coaching for established mental health private practice owners who want steadier referrals, stronger finances, and time away from sessions.",
        ],
        help: "Build a plan to pay yourself consistently and make room for time away from sessions.",
        audience: "For: The Established Practice Owner",
        cta: "Explore The Lounge",
        href: "/lounge",
        secondary: { label: "Watch the Free Masterclass", href: MASTERCLASS_ROUTE },
        accent: "plum" as const,
      },
      {
        ribbon: "LEAD IT",
        name: "The Boardroom",
        tagline: "Build a Practice That Can Grow Beyond You.",
        desc: [
          "You’re preparing to hire, or you already have a team. Make decisions about payroll, capacity, leadership, and delegation with a clearer view of the business.",
        ],
        help: "Build a team that can handle daily operations so you can step away.",
        audience: "For: The Practice Owner Building or Leading a Team",
        cta: "Explore The Boardroom",
        href: "/boardroom",
        secondary: undefined as { label: string; href: string } | undefined,
        accent: "gold" as const,
      },
    ],
    quizLead: "Not sure which is right for you?",
    quizPrompt: "Take the 2-minute quiz:",
    quizLink: "Which Boss Clinician Offer Is Right for You?",
    quizHref: "/practice-quiz",
  },

  pictureThis: {
    heading: "What It Looks Like When the Practice Fits Your Life.",
    paragraphs: [
      "You keep your own doctor’s appointment, and nobody’s week falls apart. You say yes to the midweek lunch invite before you check your schedule. You close your laptop on Friday with your notes done. Your team answers the insurance question, and you hear about it after.",
      "That’s not a bigger practice. It’s a better-built one.",
    ],
  },

  retreatFeature: {
    eyebrow: "FlourisHealer Retreats",
    body: "Spend June 15–20, 2027, at a private villa in Ubud, Bali, with therapists, social workers, and other women in helping professions. Join a group outing or take a quiet afternoon by the pool.",
    cta: "Explore FlourisHealer Retreats",
    href: "/retreats",
  },

  meetYvette: {
    portraitAlt:
      "Yvette Howard, LCSW, founder of Boss Clinician, smiling and holding a mug that reads business coach",
    eyebrow: "MEET YOUR STRATEGIST",
    title: "I Didn’t Learn This From the Sidelines.",
    story: [
      "I started my private practice in 2018 and eventually built a multi-six-figure group practice.",
      "I have navigated insurance panels, credentialing, audits, documentation, billing, hiring, contractor-to-employee transitions, payroll, leadership, systems, delegation, and the uncomfortable realization that high revenue does not automatically create freedom.",
      "My practice eventually reached $500,000 in revenue.",
      "And the year we reached our highest revenue was also the year I realized I did not want to keep running the business the same way.",
      "The number did not save me.",
      "The structure underneath it was still built on me.",
      "That changed the way I think about private practice.",
      "Today, I help clinicians make the business decisions I wish more of us understood before we became exhausted trying to hold everything together.",
      "I am not here to convince you to build the biggest practice.",
    ],
    closing: "I am here to help you build the practice that works for your life.",
    credentials: ["LCSW", "GROUP PRACTICE OWNER", "DOCTORAL CANDIDATE", "PRIVATE PRACTICE STRATEGIST"],
    cta: "Read My Full Story",
    href: "/about",
  },

  trust: {
    heading: "You Won’t Get One-Size-Fits-All Advice Here.",
    intro: "I will not automatically tell you to:",
    list: [
      "leave insurance",
      "go cash pay",
      "raise your rates",
      "hire clinicians",
      "start coaching",
      "launch a course",
      "run ads",
      "become an influencer",
    ],
    paragraphs: [
      "Sometimes those things make sense. Sometimes they do not.",
      "The work is figuring out what makes sense for your practice.",
    ],
  },

  quiz: {
    eyebrow: "FREE 2-MINUTE QUIZ",
    title: "Is Your Practice Set Up to",
    titleAccent: "Pay You",
    titleEnd: "or Just Keep You Busy?",
    body: "Find out exactly what type of practice builder you are and get 3 specific next steps for your stage, in 2 minutes.",
    stages: ["Building It", "Sustaining It", "Leading It"],
    cta: "Take the Free Quiz",
    href: "/practice-quiz",
    meta: ["No email required to start", "2 minutes", "4 personalized results"],
  },

  testimonials: {
    eyebrow: "Real Clinicians. Real Results.",
    title: "Hear from the clinicians who chose to build differently.",
  },

  blog: {
    eyebrow: "From the Blog",
    title: "Real talk about building your private practice.",
    posts: [
      {
        category: "Private Practice Strategy",
        title: "Why Your Private Practice Marketing Isn’t Working (And What to Do Instead)",
        excerpt:
          "The marketing I tried when I opened my practice looked productive. Here is how I learned what actually brought the right clients.",
        localSlug: "why-your-private-practice-marketing-isn-t-working-and-what-to-do-instead",
        fallbackHref: "/blog",
        accent: "green" as const,
      },
      {
        category: "Income Strategy",
        title: "How to Stop Seeing 25+ Clients a Week and Still Hit Your Income Goals",
        excerpt:
          "The math behind caseload, income, and capacity, and how to build a model that does not require your maximum clinical output.",
        localSlug: "how-to-stop-seeing-25-clients-a-week-and-still-hit-your-income-goals",
        fallbackHref: "/blog",
        accent: "plum" as const,
      },
      {
        category: "Sustainable Practice",
        title: "Afraid to Charge? Ditching the Money Guilt as a Therapist",
        excerpt:
          "Many therapists struggle with money guilt when charging for services. Learn how to price your work sustainably without compromising ethics or care.",
        localSlug: "money-guilt-therapists-charging-fees",
        fallbackHref: "/blog",
        accent: "gold" as const,
      },
    ],
    readMore: "Read More",
    cta: "Read All Posts",
    href: "/blog",
  },

  instagram: {
    eyebrow: "FOLLOW ALONG ON INSTAGRAM",
    title: "More strategy. Less fluff. Every day.",
    tagline: "Private practice strategy for clinicians building on their own terms",
    topics: [
      { emoji: "📈", label: "Practice Strategy" },
      { emoji: "💡", label: "CEO Mindset" },
      { emoji: "💰", label: "Pricing Tips" },
      { emoji: "👑", label: "Group Practice" },
    ],
    feedTitle: "Latest posts from @bossclinician on Instagram",
    consentWhat: "our latest Instagram posts",
    cta: "Follow on Instagram",
    footnote: "Join thousands of clinicians building smarter practices",
  },

  finalCta: {
    eyebrow: "EVERY STAGE HAS A NEXT STEP. THIS IS YOURS.",
    title: "Build it. Sustain it.",
    titleAccent: "Lead it.",
    body: "Wherever you are in practice ownership, the goal is the same: a practice that supports your income, your energy, and your future, without depending on you for everything. Start with the stage you are in.",
    cta: "Find the Support You Need",
    href: "#offers",
    quizLead: "Not sure where you fit?",
    quizCta: "Take the 2-minute quiz →",
    quizHref: "/practice-quiz",
  },
};
