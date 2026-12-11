/**
 * The Boss Clinician Club — sales page copy.
 *
 * Transcribed from bossclinician.com/club (18 September 2026), section by
 * section and in the page's own order. Every price, value figure, guarantee
 * term and the NBCC statement is the published wording: nothing here is
 * paraphrased, rounded or invented. Two things on the source page are
 * deliberately not carried over — the embedded video testimonial (its player
 * is a third-party embed the site's CSP does not allow) and the interactive
 * "curriculum pace" slider, whose one worked example is kept as static copy.
 */

/**
 * Every Join action opens the Club's own checkout on this site — the page that
 * mirrors Kajabi's hosted one (www.bossclinician.com/offers/tzgjALKU/checkout)
 * and sells it through the site's Stripe checkout.
 */
export const CLUB_JOIN_ROUTE = "/club/checkout";

/** The offer /club/checkout sells (offers.slug; migration 089 publishes it). */
export const CLUB_OFFER_SLUG = "the-club";

/** The Ramp-Up Rate Formula bonus's label on /club and /club/checkout (item 3, 22 Nov). */
export const RAMP_UP_BONUS_LABEL = "INCLUDED WITH EVERY ENROLLMENT";

export const club = {
  seo: {
    // Row 285 (owner-approved SEO, Dec 2026).
    title: "Private Practice Course for Therapists | Boss Clinician",
    description:
      "Start your private practice with self-paced business training, lifetime educational access and 12 months of community access. Enroll for $997.",
  },

  hero: {
    banner:
      "For therapists and psychiatric providers ready to build private practice with the right foundation from the start.",
    eyebrow: "THE CLUB · SELF-PACED PROGRAM",
    title: "Build a Private Practice",
    titleAccent: "You Won’t Have to Undo Later.",
    lede: [
      "A self-paced business education program with no completion deadline, built to help you set up, launch, and grow a private practice in the right order.",
      "Whether you’re starting from scratch, building while employed, or rebuilding after a false start, The Club helps you make smarter decisions now so future-you doesn’t have to come back and fix them later.",
    ],
    cta: "Join the Club",
    includes: "Includes The Boss Move + Credential with Confidence (5.75 CE hours) + 12 months of community + implementation resources.",
    // Yvette, 22 Nov 2026 (item 3): replaces "Enrollment Bonus: Ramp-Up Rate
    // Formula included." The bonus now has a per-subscriber deadline.
    // Row 285: the Ramp-Up Rate Formula is now included with every enrollment.
    bonus: "Every enrollment includes the Ramp-Up Rate Formula.",
  },

  taught: {
    title: "You Learned How to Be a Clinician. Nobody Taught You How to Build the Business.",
    paragraphs: [
      "You spent years earning the degree, completing the clinical hours, and becoming licensed.",
      "But when it came time to actually build a private practice, you were expected to figure out the business side on your own.",
      "The Club gives you a clear place to start — and a structure for building without putting your financial security on the line.",
    ],
    closing:
      "Build while you’re working. Transition on your terms. Create options before you need them.",
  },

  start: {
    title: "So... are you ever actually going to start your own practice?",
    intro: [
      "You are way past daydreaming about this.",
      "You know private practice could give you more control over how you work, who you serve, and what your career looks like next.",
      "But you have tried to figure it out alone. So far, that has looked like:",
    ],
    tried: [
      "Downloading the free templates and watching the free trainings",
      "Buying the books and joining the Facebook groups",
      "Paying for a low cost mentorship that gave you information but no real structure",
      "Saving the posts and screenshotting the checklists",
      "Watching another year pass while you keep researching instead of building something of your own.",
    ],
    outro: "And you have decided it is time for a structured plan you can actually follow.",
  },

  holdingBack: {
    // Row 245 (21 Nov): the "why do you keep holding yourself back?" prompt is
    // replaced by the reliable-income line and the recognition block.
    title: "Wanting your own practice does not erase the need for reliable income and benefits.",
    lead: [
      "You need a plan you can build alongside the life you already have.",
      "You’ve picked the business name. You’ve checked that it isn’t taken. You’ve looked into the LLC and the business credit card. And you still haven’t seen a single client.",
      "You don’t need more motivation. You need to do it in the right order: your funding, your benefits, and your first clients, mapped together.",
    ],
    paragraphs: [
      "In my years coaching therapists, I have watched this same pattern repeat. You've been taught to be a brilliant clinician, but you've not been taught the business side of having a practice.",
      "The dream of you starting your practice is still there but the fear of doing it wrong feels bigger than the pain of staying where you are.",
      "You’ve learned how to work inside someone else’s systems. Now you’re learning how to make the business decisions for yourself — your rates, your schedule, your client mix, your policies, your referral strategy, and the way your practice supports your life.",
      "You already know how to be the clinician. Now it’s time to learn how to be the owner.",
    ],
    quote:
      "You don’t need to wait until you feel completely ready. You need a structure that helps you move forward responsibly.",
    cta: "Join the Club",
  },

  /** The recorded interview the source page plays under this heading. */
  clinicianStory: {
    title: "Hear From a Clinician Who Made Their Boss Move",
    videoTitle: "Clinician testimonial",
  },

  warning: {
    title: "And Here’s the Part Nobody Warns You About Building Private Practice",
    paragraphs: [
      "Even the clinicians who make it out of the DIY phase can end up with a full caseload and still realize there isn’t enough structure underneath the practice. Ask me how I know. 🤦🏾‍♀️",
      "They may be fully booked and still feel underpaid, working more hours in their own practice than they ever did at the agency. Some even start wondering whether going back to employment would feel easier.",
      "They found ways to get clients. They pieced together templates, systems, and advice along the way.",
      "But getting booked and building a sustainable practice are not the same thing.",
      "The things you skip in the beginning often become the things you have to fix later.",
      "That’s exactly why I created The Boss Move inside The Club.",
    ],
    meetsYou:
      "The Club meets you exactly where you are, wherever you are in your practice-building journey.",
    meetsYouBody:
      "You’re not just learning how to fill your caseload. You’re learning how to build the business underneath it — your foundation, numbers, client flow, systems, and owner decision-making — in an order that actually makes sense.",
    closing: "Build it right now so you don’t have to rebuild it later.",
  },

  personas: {
    title: "Which One Relates the Most?",
    subtitle: "The Club was built for all of them.",
    items: [
      {
        label: "The starter",
        image: {
          src: "/images/club/persona-starter.webp",
          alt: "Illustration representing the Starter, a clinician holding a planner and a gold flag",
          width: 480,
          height: 480,
        },
        title: "Never seen a client of your own",
        paragraphs: [
          "Maybe you haven't seen a private practice client yet. You have the license, the clinical skill, and the pull you cannot shake, and you are ready to stop waiting for the moment you feel ready.",
          "You might be working full time and building your exit, or building a second income stream to protect yourself no matter what your agency does next. You do not need to quit anything to start. Building on the side while you have income coming in is a smart, steady way to begin.",
        ],
        tagline: "Build before you leap.",
      },
      {
        label: "The returner",
        image: {
          src: "/images/club/persona-returner.webp",
          alt: "Illustration representing the Returner, a clinician holding a planner and a tablet with a roadmap",
          width: 480,
          height: 480,
        },
        title: "Tried it before, went back",
        paragraphs: [
          "Maybe the caseload slowed down, the income felt unpredictable, or you ended up going back to an agency or platform because it felt safer..",
          "That does not mean private practice was not for you. It may simply mean you were building without enough structure underneath you. This time, you build with a roadmap, support, and clearer business decisions from the beginning.",
        ],
        tagline: "Rebuild it differently this time.",
      },
      {
        label: "The independent",
        image: {
          src: "/images/club/persona-independent.webp",
          alt: "Illustration representing the Independent, a clinician with icons for a website, community, and growth floating beside her",
          width: 480,
          height: 480,
        },
        title: "Gigs wearing a practice's name",
        paragraphs: [
          "Maybe your income comes from platforms, referral apps, insurance panels, or a mix of different sources, working hard for income that never feels solid.",
          "You’ve created income, but you haven’t yet built the structure that makes the business feel truly yours. The Club helps you create clearer systems, stronger client flow, and more control over how your practice operates so it finally becomes yours.",
        ],
        tagline: "Turn scattered income into an intentional practice.",
      },
    ],
    closing:
      "Wherever you are starting from, if you are serious about building a practice that funds the life you actually want, you belong here.",
  },

  enter: {
    eyebrow: "A Plan for a Real Practice (Built on Purpose.)",
    title: "Enter the Club:",
    paragraphs: [
      // Row 245: the employment-to-ownership transition, in her wording.
      "You can picture seeing clients in a practice of your own. What keeps stopping you is everything around the clinical work: deciding what to set up first, finding your first clients, and figuring out when the numbers could support a change in employment. The Club gives you self-paced business education, practical resources, and a year of peer community to work through those decisions.",
      "The curriculum walks you through the business decisions clinicians are rarely taught — setting up the practice, finding aligned clients, understanding your numbers, creating sustainable systems, and building enough consistency to make your next career decision from a place of choice instead of pressure.",
      "For some members, that next decision is leaving a job. For others, it’s reducing their hours, creating a second income stream, or simply knowing their practice is finally built to last.",
    ],
    cta: "Join the Club",
  },

  /** Row 245: what she is working toward — not a result every member is promised. */
  pictureThis: {
    title: "Picture This",
    body: "You send the email asking to go part-time, and you already know how your bills get covered. Your first client payment lands in your own business account. You make the benefits decision with your real numbers in front of you. You tell your family you own a practice, and there’s a plan behind it.",
  },

  pillars: {
    eyebrow: "What's Inside the Club",
    title: "Five Pillars. Your Pace. One Outcome.",
    // Row 245: the support-to-result bridge.
    body: "The Boss Move helps you work through the foundation, in order and at your pace. Credential with Confidence covers the credentialing side in depth. The resources and a year of peer community help you keep implementing, so you can move from collecting information to building your practice deliberately.",
    items: [
      {
        label: "Pillar 01",
        badge: "Most Transformational",
        title: "The Boss Move",
        body: "A 5-module program with NBCC-approved CE content that walks you through the core business decisions behind building a strong private practice — foundation, client flow, income, and systems in an order that makes sense.",
        finePrint:
          "Approved by NBCC under the program title \"Profitable Private Practices: Training for Clinically-Aligned Private Practices\" for 4 clock hours. Boss Clinician, LLC, ACEP No. 7998.",
      },
      {
        label: "Pillar 02",
        title: "Credential with Confidence",
        body: "The in-depth credentialing course, included with your enrollment: how to manage credentialing for yourself or your team with less administrative guesswork.",
        finePrint:
          "Approved by NBCC for 1.75 clock hours. Boss Clinician, LLC, ACEP No. 7998.",
      },
      {
        label: "Pillar 03",
        title: "One Year of Club Community",
        body: "Twelve months of complimentary peer community, starting the day you enroll. Learn and implement alongside clinicians in the same season. Peer discussion, not coaching or individualized advice.",
      },
      {
        label: "Pillar 04",
        title: "Plug-and-Play Business Resources",
        body: "Checklists, outreach tools, email and letter templates, trackers, and practice-building resources so you’re not creating everything from scratch.",
      },
      {
        label: "Pillar 05",
        title: "Prepare to Profit Guided Meditation Journal",
        body: "The mindset support that helps you keep moving when fear shows up, so your business can grow with confidence.",
      },
    ],
  },

  bonuses: {
    title: "Plus, these bonuses",
    body: "A few extra tools to help you move faster once you join — without having to figure everything out from scratch.",
    items: [
      {
        // Row 285 (Dec 2026): the Ramp-Up Rate Formula is included with every enrollment.
        label: RAMP_UP_BONUS_LABEL,
        title: "The Ramp-Up Rate Formula",
        image: {
          src: "/images/club/bonus-ramp-up-rate-formula.jpg",
          alt: "The Ramp-Up Rate Formula shown on a laptop, tablet, and phone",
          width: 1456,
          height: 819,
        },
        body: "Starting your practice comes with enough decisions. Your fee does not have to be another number you choose out of fear or by copying someone else.",
        body2:
          "Use the Ramp-Up Rate Formula to connect your fee to the income your practice needs to support and the number of clients you want to see.",
        note: "Included with every Club enrollment.",
      },
      {
        label: "Bonus 1",
        title: "The First 30 Days Success Planner",
        image: {
          src: "/images/club/bonus-first-30-days-planner.jpg",
          alt: "Clinician reading The First 30 Days Success Planner",
          width: 1456,
          height: 819,
        },
        body: "Your first month inside The Club already mapped out. Use the planner to stay focused on the right milestones, track your progress, and know what to work on next as you begin building your practice.",
        note: "Designed to help you implement — not just consume more information.",
      },
    ],
    closing:
      "The goal isn’t to give you more things to do. It’s to make the next steps easier to follow.",
    cta: "Join the Club",
  },

  testimonials: {
    title: "Hear from clinicians who chose to build differently",
    /** Row 285: these describe the former coaching program, and say so. */
    disclosure:
      "Historical coaching experiences: these clinicians worked with Yvette in her former coaching program, which included live coaching. The Club is now a self-paced educational program and does not include live coaching. Individual results vary and are not guaranteed.",
    items: [
      {
        quote:
          "Yvette helped me launch my private practice while I was still working my full-time job and within a few weeks I was already seeing clients and bringing in consistent extra income. That income gave me the confidence to leave my 9 to 5 and go full time in my own practice",
        name: "Kristan L, LCSW",
        image: {
          src: "/images/club/testimonial-kristan-l.webp",
          alt: "Kristan L, LCSW",
          width: 480,
          height: 480,
        },
      },
      {
        quote:
          "Working with Yvette was an invaluable experience. Her guidance gave me the clarity, confidence, and direction I needed to establish my private practice. I had a vision but needed support in bringing it to life. Yvette provided the information, insight, and encouragement that helped me take the leap and officially create North Star Wellness LLC.",
        name: "Christina Mason, LCSW, CADC",
        image: {
          src: "/images/club/testimonial-christina-mason.webp",
          alt: "Christina Mason, LCSW, CADC",
          width: 480,
          height: 480,
        },
      },
    ],
    /** Sits on its own under the pricing, as it does on the source page. */
    closing: {
      quote:
        "Yvette is truly a person who has a desire to guide, teach and mentor others into their profession. supportive, and patient, and knowledgeable about the ins and outs of the counseling business. Yvette always encouraged me to have faith, confidence in my abilities. I'm now 100% in control of my business and she still will assist me with minor questions as it pertains to the business as well as there for emotional support and has a smile for you.",
      name: "Sharon S LPC",
      image: {
        src: "/images/club/testimonial-sharon-s.webp",
        alt: "Sharon S LPC",
        width: 480,
        height: 480,
      },
    },
  },

  pace: {
    eyebrow: "Your Pace, Your Practice",
    title: "How Much Time Can You Give Your Practice Each Week?",
    body: "You don't need endless free time to make progress inside The Club. Use the calculator below to estimate how quickly you could work through the core Boss Move curriculum based on your weekly implementation time.",
    sliderPrompt: "How many focused hours can you dedicate each week?",
    resultLabel: "Your Estimated Curriculum Pace",
    paragraphs: [
      "But there's no prize for finishing fast.",
      "There is no completion deadline. Your educational access continues for as long as the materials are maintained, so you have time to implement, troubleshoot, and actually build.",
    ],
    closing: "The goal isn't to finish the content. The goal is to build the practice.",
  },

  value: {
    eyebrow: "Let's Talk About The Value",
    title: "Here's what's included",
    subtitle: "Self-Paced Business Education + a Year of Community",
    body: "You're getting the curriculum, the CE courses, the resources, and a year of peer community to help you implement what you're learning while your practice takes shape.",
    items: [
      {
        name: "The Boss Move",
        detail: "5-module private-practice business curriculum + 4.0 NBCC CE hours",
        worth: "",
      },
      {
        name: "Credential with Confidence",
        detail: "In-depth credentialing course + 1.75 NBCC CE hours (5.75 CE hours in total with The Boss Move)",
        worth: "",
      },
      {
        name: "Business-Building Resource Library",
        detail:
          "Checklists, outreach tools, email and letter templates, trackers, and implementation resources",
        worth: "",
      },
      {
        name: "Marketing + Referral Resources",
        detail:
          "Tools to help you create consistent visibility and client flow without relying on random marketing",
        worth: "",
      },
      {
        name: "Prepare to Profit Guided Journal",
        detail:
          "Mindset and decision-making support for the fears that show up when you're building something of your own",
        worth: "",
      },
      {
        name: "Ramp-Up Rate Formula + First 30 Days Success Planner",
        detail: "Connect your fee to the income your practice needs, and know what to work on first",
        worth: "",
      },
      {
        name: "Not Everyone's Therapist",
        detail: "Niche clarity resource to help you attract the clients you serve best",
        worth: "",
      },
      {
        name: "One Year of Club Community",
        detail: "12 consecutive months of complimentary peer community from the day you enroll",
        worth: "",
      },
      {
        name: "Lifetime Educational Access",
        detail: "No completion deadline; access to the designated materials for as long as they are maintained and available, as defined in the Enrollment Agreement",
        worth: "",
      },
    ],
  },

  pricing: {
    title: "Choose the Payment Option That Works Best for You",
    options: [
      { price: "$997", terms: "paid in full" },
      { price: "$366/month", terms: "3 monthly payments ($1,098 total)" },
      { price: "$199/month", terms: "6 monthly payments ($1,194 total)" },
    ],
    cta: "Join the Club",
    note: "You'll receive immediate access to The Boss Move, Credential with Confidence, your enrollment resources, and the Club community.",
    // Row 285: replaces the 14-day guarantee line.
    guarantee: "One-time purchase. No subscription and no automatic renewal.",
  },

  nextMove: {
    eyebrow: "YOUR NEXT MOVE",
    title: "Six Months From Now, You’ll Still Be Six Months Older.",
    paragraphs: [
      "The question is whether you’ll still be researching private practice, saving posts, and wondering when you’re finally going to start…",
      "or whether you’ll have spent those six months actually building it.",
      "You don’t have to quit your job tomorrow.",
      "You don’t have to know every step before you start.",
      "And you definitely don’t have to build it perfectly.",
      "You just need the right next steps, in the right order, with support while you take them.",
    ],
    closing: "Build a Private Practice You Won’t Have to Undo Later.",
    /** Row 245: the closing identity line, under the final headline. */
    identity: "This isn’t only about one email to HR. It’s about becoming a therapist who owns her income.",
    cta: "Join the Club",
  },

  founder: {
    eyebrow: "I LEARNED THIS THE EXPENSIVE WAY",
    title: "Hey, I'm Yvette!",
    paragraphs: [
      "I started my private practice in 2018 while still working part-time at a dialysis clinic.",
      "Like a lot of clinicians, I knew how to do the clinical work. I did not know how to build a business.",
      "So I learned the way most of us do at first — Facebook groups, premade templates, advice from people a few steps ahead of me, and a whole lot of trial and error.",
      "Some of those lessons were expensive.",
      "I undercharged. I skipped systems I didn't know I needed. A Medicaid audit cost me thousands after I discovered the documentation templates I trusted weren't enough. I worked on platforms while building my own practice until I finally did the math and realized how differently I could structure the business for myself.",
      "Eventually, I went all in on my own practice — and spent the next several years learning what I wish someone had taught me from the beginning.",
      "Today I run a multi-six-figure group practice, but here's the part that matters for you:",
      "The decisions that shaped that business started long before I hired a team. They started with learning how to think like an owner.",
      "That's why I built The Club.",
      "I wanted clinicians to have the roadmap, support, and business education I wish I'd had before expensive mistakes became lessons.",
      "You already know how to be the clinician. I'm here to help you learn how to build the practice.",
    ],
    signoff: "All my best,",
    signature: "Yvette Howard, LCSW, Owner of Boss Clinician",
  },

  faq: {
    title: "YOU MAY BE ASKING..",
    items: [
      {
        q: "How long will it take me to complete?",
        a: "There is no completion deadline. The Club is self-paced: use the calculator above to estimate your pace through The Boss Move, and take the time you need to understand and implement each part. Your educational access continues for as long as Boss Clinician maintains and makes the materials available, as defined in the Enrollment Agreement.",
      },
      {
        q: "What happens after my 12 months of community access?",
        a: "Your educational access continues; only the complimentary community period ends. Eligible alumni may choose an additional 12 months of community access at the renewal price shown at the time (currently $197 per year). Renewal is optional and is never charged automatically. When your practice is running, the Lounge is your next room, where practice owners strengthen their rates, income, and systems. Make your boss move in the Club. Elevate your practice in the Lounge.",
        link: { label: "Explore the Lounge", to: "/lounge" },
      },
      {
        q: "Does The Club cover insurance credentialing and billing?",
        a: "Yes, credentialing is covered in depth: Credential with Confidence is included with your enrollment and carries 1.75 NBCC CE hours. The Club does not provide step-by-step billing training or credentialing services.",
        link: {
          label: "About Credential with Confidence",
          to: "/courses/credential-with-confidence",
        },
      },
      {
        q: "Do you offer refunds?",
        a: "Because the Club provides digital educational access, enrollment payments are nonrefundable except as required by applicable law or expressly authorized in writing by Boss Clinician, LLC. Remaining installments under the selected payment plan stay payable if you stop participating, subject to applicable law. Questions: support@bossclinician.com.",
      },
      {
        q: "What if I’m scared about losing benefits?",
        a: "We’ll help you think through the financial and business milestones you want in place before making a transition. You decide whether, when, or if leaving employment makes sense for you.",
      },
      {
        q: "I’ve never run a business before — can I do this?",
        a: "Yes. Most members start with zero business experience. That is exactly why the Club exists.",
      },
      // Item 3 (22 Nov): her two bonus FAQs, verbatim.
      {
        q: "Does enrollment in The Club close?",
        a: "No. The Club is evergreen and open for enrollment, and every enrollment includes the Ramp-Up Rate Formula.",
      },
      {
        q: "Is there live coaching?",
        a: "No. The Club is a self-paced educational program. Yvette may occasionally take part in the community, but enrollment does not include live coaching, individual consultations, personalized feedback, or guaranteed response times.",
      },
      {
        q: "How do the 5.75 CE hours work?",
        a: "The Boss Move is approved by NBCC under the title \"Profitable Private Practices: Training for Clinically-Aligned Private Practices\" for 4.0 clock hours, and Credential with Confidence for 1.75 clock hours. Credit for each course is awarded when you complete its requirements, including the exam and evaluation; enrollment alone does not earn CE credit. Please confirm acceptance with your licensing board.",
      },
    ],
    cta: "Join the Club",
  },

  footerLine: "Build it. Sustain it. Lead it. Leave it on your terms.",
  nbcc: "Boss Clinician, LLC has been approved by NBCC as an Approved Continuing Education Provider, ACEP No. 7998. Programs that do not qualify for NBCC credit are clearly identified. Boss Clinician, LLC is solely responsible for all aspects of the programs. CE grievance, refund, and cancellation policies are available at www.bossclinician.com/continuing-education-boss-clinician or by request at support@bossclinician.com.",
};

/**
 * `/club/checkout` — transcribed from Kajabi's checkout page for the Club offer
 * (www.bossclinician.com/offers/tzgjALKU/checkout, 1 October 2026) and its
 * public checkout API. Prices are NOT here: the order form reads them from the
 * offer (`the-club`), so the page can never quote different money from the
 * charge. The one edit: the source's NBCC line says policies are "available at
 * [LINK] or by request" — an unfilled placeholder. It now names the NBCC policy
 * page, /continuing-education-boss-clinician (the Nevada-board page is /ceu-terms).
 */
export const clubCheckout = {
  seo: {
    title: "Join The Club | Boss Clinician",
    description:
      "You're one step away from the Club: self-paced business education where therapists build a private practice without losing their security to get there. $997 paid in full, three monthly payments of $366 ($1,098 total), or six monthly payments of $199 ($1,194 total).",
  },
  eyebrow: "THE CLUB · SECURE CHECKOUT",
  title: "You're One Step Away From the Club",
  subtitle:
    "The self-paced program where therapists build a private practice without losing their security to get there.",
  /** The source's own mockup, already self-hosted for /club. */
  image: {
    src: "/images/club/club-program-mockup.jpg",
    alt: "The Club shown on desktop, laptop, tablet and phone screens: lessons and worksheets",
    width: 1920,
    height: 1080,
  },
  formHeadline: "Complete your enrollment",
  includesTitle: "Everything you need to make your boss move:",
  includes: [
    {
      title: "The Boss Move Signature Program",
      body: "All 5 modules with 4.0 NBCC clock hours. The exact build order that works: foundation, clients, income, systems. Move at your pace, with no completion deadline.",
    },
    {
      title: "Credential with Confidence",
      body: "The in-depth credentialing course, with 1.75 NBCC clock hours. Together with The Boss Move: 5.75 CE hours, awarded as you complete each course's requirements.",
    },
    {
      title: "One Year of Club Community",
      body: "Twelve consecutive months of complimentary peer community from the day you enroll, with clinicians building in the same season you are.",
    },
    {
      title: "The First 30 Days Success Planner + Readiness Tracker",
      body: "Momentum from day one, with every milestone mapped so you always know what comes next.",
    },
    {
      title: "Every Template You Need",
      body: "Checklists, client and provider letter templates, plus done-for-you branding and marketing materials including business cards, postcards, email signatures, and 250 blog article ideas.",
    },
    {
      title: "The Prepare to Profit Guided Meditation Journal",
      body: "The mindset work that keeps the build moving when fear shows up.",
    },
  ],
  // Item 3 (22 Nov): the Ramp-Up bonus is no longer included with every
  // enrollment, so the heading no longer says it is.
  bonusesTitle: "Plus these bonuses, included with every enrollment:",
  // QA sheet row 111 (19 Oct): the Niche Clarity Accelerator and the Kickstart
  // Call are gone; the First 30 Days Success Planner is Bonus 1 in the owner's
  // words, and the fast action bonus stays.
  bonuses: [
    {
      label: "BONUS #1",
      title: "The First 30 Days Success Planner",
      body: "Your first month inside The Club already mapped out. Use the planner to stay focused on the right milestones, track your progress, and know what to work on next as you begin building your practice. Designed to help you implement — not just consume more information.",
    },
    {
      // Item 3 (22 Nov): her bonus copy. RAMP_UP_BONUS_LABEL marks the entry
      // the page drops for a subscriber whose window has closed, and under
      // which it adds an eligible subscriber's own date.
      label: RAMP_UP_BONUS_LABEL,
      title: "The Ramp-Up Rate Formula",
      body: "Starting your practice comes with enough decisions. Your fee does not have to be another number you choose out of fear or by copying someone else. Use the Ramp-Up Rate Formula to connect your fee to the income your practice needs to support and the number of clients you want to see. Included with every Club enrollment. (Does not carry NBCC credit.)",
    },
  ],
  nbcc: "The Club includes 5.75 NBCC CE hours across two courses. The Boss Move is approved by NBCC under the program title \"Profitable Private Practices: Training for Clinically-Aligned Private Practices\" for 4.0 clock hours; your certificate of completion will carry the approved program title. Credential with Confidence is approved for 1.75 clock hours. Credit for each course is awarded on completion of its requirements, including the exam and evaluation; enrollment alone does not earn CE credit. Boss Clinician, LLC has been approved by NBCC as an Approved Continuing Education Provider, ACEP No. 7998. Programs that do not qualify for NBCC credit are clearly identified. Boss Clinician, LLC is solely responsible for all aspects of the programs. Community access and bonus materials do not carry NBCC credit. CE grievance, refund, and cancellation policies are available at www.bossclinician.com/continuing-education-boss-clinician or by request at support@bossclinician.com.",
  refund: {
    title: "Refund policy",
    body: "Because the Club provides digital educational access, enrollment payments are nonrefundable except as required by applicable law or expressly authorized in writing by Boss Clinician, LLC. Voluntary nonparticipation or not completing the materials does not cancel remaining installments, subject to applicable law. This does not waive nonwaivable consumer rights. Requests: support@bossclinician.com.",
    link: { label: "Click here for full details.", to: "/terms" },
  },
  security: {
    title: "Security and Privacy Policy",
    body: "All personal information you submit is encrypted and secure. We will not share or trade online information that you provide us (including e-mail addresses).",
  },
  /** Kajabi's service agreement, shown above its "I accept" checkbox. */
  agreement: {
    title: "Educational Program Enrollment Agreement (effective December 5, 2026)",
    body: "By enrolling, I accept the Boss Clinician Club Educational Program Enrollment Agreement and the Terms of Use, and I understand: the Club is an evergreen, self-paced educational program with no completion deadline, not a coaching program; enrollment is $997 paid in full, three monthly payments of $366 ($1,098 total), or six monthly payments of $199 ($1,194 total). Each installment option is a fixed purchase that ends after the final scheduled payment; lifetime educational access means access to the designated materials for as long as Boss Clinician maintains and makes them available; complimentary Club community access lasts 12 consecutive months, and optional alumni renewal is never charged without my separate authorization; enrollment payments are nonrefundable except as required by law or expressly authorized in writing; CE credit (5.75 hours across The Boss Move and Credential with Confidence) is earned only by completing each course's requirements; materials are for my individual use only; and the Club provides business education, not clinical supervision, legal, tax, or financial advice, with no specific results guaranteed.",
    note: "You will review and sign the full agreement in the order form below before paying.",
  },
  unavailable: {
    title: "Enrollment isn't open right now",
    body: "Something stopped this checkout from opening. Please try again in a moment, or get in touch and we'll enroll you directly.",
  },
};
