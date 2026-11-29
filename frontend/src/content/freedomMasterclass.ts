import type { ProgramFaqItem } from "@/components/home/luxe/ProgramSections";

/**
 * The Freedom Masterclass sign-up (/freedom-masterclass) and the page after it
 * (/watch-now), word for word from her Kajabi pages at
 * bossclinician.com/freedom-masterclass and /watch-now (captured 28 Sep 2026).
 *
 * Kept as data so the pages stay a readable list of sections and so a change of
 * wording is a change in one place.
 */
export const freedomMasterclass = {
  seo: {
    title: "Free Masterclass: A Practice That Supports Your Life | Boss Clinician",
    description:
      "A free on-demand masterclass for therapists and psychiatric providers who already built the practice, but do not want their income, schedule, and future to depend on staying clinically maxed out. Includes the complimentary Practice Freedom Workbook.",
  },

  hero: {
    /** Her Kajabi page's full-bleed photo at the top (sheet row 104, 19 Oct 2026). */
    photo: {
      src: "/images/masterclass/masterclass-hero.jpg",
      alt: "Yvette Howard, LCSW",
      width: 976,
      height: 1440,
    },
    eyebrow: "Free On-Demand Masterclass",
    // Row 245: the $500K is labelled as revenue, not owner take-home.
    title: "The Year My Practice Hit $500K in Revenue Was the Same Year I Almost",
    titleAccent: "Walked Away From It.",
    lede:
      "That is when I learned that a successful practice and a sustainable practice are not always the same thing. And that growing the practice was not the same thing as creating more freedom.",
    cta: "Watch the Free Masterclass",
  },

  register: {
    titleLead: "How to Create a Private Practice That Supports Your",
    titleAccent: "Income, Energy and Future,",
    titleTail: "Without Seeing 25 to 30 Clients Forever",
    // Row 245: the audience and the training's benefit, above the long story.
    body:
      "Your practice is established. Your calendar cannot stay this full forever. Watch this free training to see where your income is coming from, what it costs you in time, and what you could change first so you can pay yourself consistently without adding more evenings of sessions.",
    included: "Instant access + complimentary Practice Freedom Workbook included",
    card: {
      eyebrow: "Free Instant Access",
      title: "Watch the masterclass +",
      titleAccent: "get your free workbook",
      firstName: "First name",
      email: "Email",
      // Her Kajabi form's two practice questions, word for word (the keys and
      // options match the `freedom-masterclass` form, migration 123).
      stage: {
        key: "practice_stage",
        label: "Where are you in your private practice right now?",
        placeholder: "Choose one",
        options: [
          "I’m just getting started",
          "I’m rebuilding or restarting",
          "I have an established solo practice",
          "I own a group practice",
        ],
      },
      goal: {
        key: "practice_goal",
        label: "What do you want to build next?",
        placeholder: "Choose one",
        options: [
          "A stronger solo practice",
          "A group practice/team",
          "More income without adding more 1:1 clients",
          "More flexibility and time freedom",
          "I’m not sure yet",
        ],
      },
      chooseOne: "Please choose an answer for each question.",
      submit: "Get Free Access",
      sending: "Saving your seat…",
      /**
       * Row 245: what the sign-up sends — the masterclass and the workbook (row 268:
       * the PDF was renamed The Practice Freedom Workbook), then
       * the "Maxed Out masterclass" sequence (automation 1401). The component
       * adds the unsubscribe option and the privacy-policy link.
       */
      privacy:
        "You’ll get the masterclass and The Practice Freedom Workbook, followed by a series of emails from Yvette about the training and The Lounge.",
      // After a sign-up: the address is confirmed by email before the video.
      confirmTitle: "Check your inbox",
      confirmBody:
        "We've sent a confirmation link to {email}. Click it and the masterclass opens straight away. Not there in a minute? Check your spam or promotions folder.",
      confirmAgain: "Use a different email",
    },
    alsoIncluded:
      "Also included: the complimentary Practice Freedom Workbook to help you apply what you learn to your own practice.",
  },

  forYou: {
    eyebrow: "This is for you if",
    title: "Your practice is working.",
    titleAccent: "But can you keep working like this?",
    items: [
      "Your caseload is full or close to full",
      "Seeing fewer clients sounds good, until you think about what it would do to your income",
      "Taking meaningful time off still feels harder than it should",
      "You are beginning to question whether you want to maintain this pace for another 5, 10, or 15 years",
      "When clients cancel, go biweekly, or referrals slow down, your income feels more vulnerable than you want it to",
    ],
    pullLead: "Your maximum capacity was never supposed to become",
    pullAccent: "your permanent business model.",
    notFor:
      "If your primary challenge is getting your first clients or launching your practice, this training is not designed for that stage.",
    cta: "Watch the Free Masterclass",
  },

  discover: {
    eyebrow: "What you will discover",
    title: "Inside this free masterclass,",
    titleAccent: "you will discover:",
    points: [
      {
        title: "Why being fully booked can still leave your income vulnerable",
        body:
          "See why a full calendar can feel like security, until clients cancel, go biweekly, terminate, or referrals slow down.",
      },
      {
        title: "What slower seasons can reveal about your practice",
        body:
          "Understand when your income depends too heavily on 1:1 clinical hours, and why that does not automatically mean your practice is failing.",
      },
      {
        title: "Three ways your existing practice may be able to create more flexibility",
        body:
          "Explore three ways to rethink capacity, service design, and your clinical expertise without simply adding more 1:1 clients or starting another business.",
      },
    ],
    areas:
      // Row 245: each framework label explained in ordinary words — hers, from
      // the recording (captions/freedom-masterclass.en.vtt).
      "During the training, we will look at three areas of your practice: The Capacity Multiplier (whether one clinical hour can serve more than one client), The Service Design Strategy (how your clinical expertise is structured and delivered), and The Clinical Authority Strategy (how your expertise can create value beyond direct client care). You do not need to use all three. The goal is to see that “add more clients” is not your only option.",
    alsoIncluded:
      "Also included: the complimentary Practice Freedom Workbook to help you identify where your current practice may be creating the most pressure, so you know what deserves your attention first.",
    cta: "Get Free Access",
  },

  proof: {
    testimonial: {
      quote:
        "When I started seeing myself as a business owner, not just a clinician, everything changed. I finally created space in my schedule to rest. Yvette helped me realize I wasn’t just allowed to lead… I was born to.",
      name: "Saritha Farris, LCSW",
    },
    quote: {
      lead: "I did not necessarily need another business.",
      accent: "I needed to build the one I already had differently.",
      name: "Yvette Howard, LCSW",
    },
  },

  host: {
    eyebrow: "Meet your host",
    name: "Yvette Howard",
    // Row 245: the public-facing practice name is Brighter Tomorrow.
    credential: "LCSW · Owner, Brighter Tomorrow · Founder, Boss Clinician Coaching",
    lead: "I built the kind of private practice I once thought would give me freedom.",
    paragraphs: [
      "I opened my practice in 2018, went full-time in 2019, built a full caseload, and eventually grew the business to more than $500,000 in revenue.",
      "From the outside, it looked like success. But the year my practice reached its highest revenue was also the year I seriously questioned whether I wanted to keep doing it. I was working on vacations. Working through time with my son. Carrying too much of the business in my own head and on my own shoulders.",
      "And I kept thinking the answer was somewhere else: another platform, another program, another income stream, maybe even another business.",
      "I did not necessarily need another business. I needed to build the one I already had differently.",
      // Row 245 (bio, resolved): no client count, visit frequency or hours.
      "That changed the way I think about private practice. I currently maintain a small clinical caseload to keep my clinical skills current. The income runs without me in the room. That experience changed how I think about private practice, and now I help established clinicians make the practice they already built work better for their income, energy, and future.",
    ],
    proofs: [
      {
        label: "I built",
        body: "a profitable group practice from scratch, without a business degree or a roadmap",
      },
      {
        label: "I designed",
        body:
          "a practice that runs without me in the room. I currently maintain a small clinical caseload to keep my clinical skills current",
      },
      {
        label: "Now I teach",
        body: "what actually changed, so other therapists do not have to figure it out the hard way",
      },
    ],
    photo: {
      src: "/images/masterclass/yvette-host-portrait.jpg",
      alt: "Yvette Howard, LCSW, smiling in a black T-shirt",
      width: 896,
      height: 1344,
    },
  },

  faq: {
    eyebrow: "Frequently asked questions",
    title: "Questions about the training",
    items: [
      {
        q: "Do I have to stop taking insurance for this to work?",
        a: "No. This is not a “get off insurance” masterclass. The goal is to help you evaluate your current practice and determine what actually supports your income, capacity, and long-term goals.",
      },
      {
        q: "Are you going to tell me I need to become a coach, create a course, or add another income stream?",
        a: "No. Sometimes the answer is not another offer or another business. Sometimes the practice you already built simply needs to work better.",
      },
      {
        q: "Is this for me if I am still trying to build my first caseload?",
        a: "Probably not. This training was created for established clinicians whose practice is already working but requires more from them than they want to maintain long-term.",
      },
    ] satisfies ProgramFaqItem[],
  },

  closing: {
    title: "You Built the Practice.",
    titleAccent: "Now Build One You Can Actually Stay In.",
    body:
      "Learn why your practice may feel harder to sustain than it should, and three ways to create more flexibility inside the business you already built.",
    note: "Instant access + complimentary Practice Freedom Workbook included.",
  },
} as const;

/** /watch-now, the page a registration lands on. */
export const watchNow = {
  seo: {
    title: "Your Masterclass Is Ready | Boss Clinician",
    description: "Your next steps for the free Freedom Masterclass.",
  },
  banner: "Masterclass: do not close the window",
  greeting: "Welcome",
  title: "Your next steps:",
  step1: {
    label: "Step 1",
    // Row 268: the downloadable PDF is The Practice Freedom Workbook (the
    // interactive Practice Freedom Audit at /practice-freedom-audit is separate).
    title: "Access The Practice Freedom Workbook",
    // Her sign-up page's own description of the guide; the Kajabi thank-you
    // page had a picture here and no sentence.
    body:
      "The complimentary Practice Freedom Workbook, to help you apply what you learn to your own practice. If you haven’t completed the interactive audit, don’t worry. You can work through the workbook alongside the training.",
    cta: "Download the Workbook Here",
    image: {
      src: "/images/masterclass/action-guide-mockup.jpg",
      alt: "The Practice Freedom Workbook beside the masterclass on a desktop screen",
      width: 1600,
      height: 900,
    },
  },
  step2: {
    label: "Step 2",
    title: "Watch the masterclass",
    poster: {
      src: "/images/masterclass/masterclass-cover.jpg",
      alt: "How to Create a Private Practice That Supports Your Income, Energy and Future, without seeing 25–30+ clients forever. Hosted by Yvette Howard, LCSW.",
      width: 1600,
      height: 900,
    },
    comingSoonTitle: "The masterclass video is coming soon",
    comingSoonBody:
      "Keep this page bookmarked — the video will play right here. Start with your workbook in the meantime.",
    openLabel: "Watch the Masterclass",
    videoTitle: "The Freedom Masterclass with Yvette Howard, LCSW",
    // English captions for the recording migration 122 sets (her Descript
    // video's own transcript). Used only while that exact file is the video;
    // a different video set in Settings plays without them.
    captions: {
      forSrc: "/uploads/landing-freedom-masterclass-720p.mp4",
      src: "/captions/freedom-masterclass.en.vtt",
    },
  },
  lounge: {
    question:
      "Tired of working more than you did for someone else, still haven't taken that vacation, and don't want to add one more thing to your plate?",
    title: "Join the Boss Clinician Lounge",
    cta: "Get Me in the Lounge Please",
    to: "/lounge",
    dmLead: "Have questions before you join?",
    dmLabel: "Send me a DM on Instagram!",
    dmHref: "https://www.instagram.com/profitwithyvette",
    photo: {
      src: "/images/yvette-hero-seated.jpg",
      alt: "Yvette at her desk with her feet up, smiling over an open notebook",
      width: 960,
      height: 1309,
    },
  },
  /** Row 245: first-hire and team needs are routed to the Boardroom. */
  boardroom: {
    lead: "Preparing for your first hire or already leading a team?",
    label: "Explore The Boardroom.",
    to: "/boardroom",
  },
  testimonial: {
    quote:
      "I am grateful to have come across this program to help me become further independent with my private practice. Yvette is been helpful every step of the way by providing resources for my internal dilemmas, and providing support with video play backs , and setting goals to help hold me accountable.",
    // Verbatim from her page, typos included: it is a client's quote.
    name: "Michael M. LCPC",
  },
} as const;
