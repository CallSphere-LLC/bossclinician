/**
 * Not Everyone's Therapist (sheet row 262, Yvette 27-28 Nov 2026).
 *
 * The renamed Therapist Niche Clarity Accelerator: product 7 / offer 35 keep
 * their ids and their slug, so every existing owner keeps access and every
 * grant stays on the one canonical product. Only the title changes.
 *
 * The copy below is hers, word for word, from
 * Not_Everyones_Therapist_Sales_Page_Background_Hero.txt (Drive
 * 1Wwd3OKfbSrg-BvXJuzVKotsiM6-sBSq7), with the house-style long dashes turned
 * into colons. Prices are NOT in this file: her draft printed "$27" in six
 * places, but $27 is the promotional price for buyers who qualify and $67 is
 * the regular one, so the page prints whatever the live offer charges.
 */

/**
 * Hold (28 Nov): "hold publication of unfinished training until recordings,
 * access terms and delivery are confirmed." While false, the new page shows
 * only with `?preview=net` (and is noindex), the old address keeps working,
 * and nothing links here. Flip to true together with the data script's
 * `--publish-redirect` step (data/262-not-everyones-therapist.cjs).
 */
export const NET_PUBLISHED = false;
export const NET_PREVIEW_PARAM = "net";

/** The canonical address once published. */
export const NET_PATH = "/not-everyones-therapist";
/** The catalogue row (courses 10) and offer 35 still answer to the old slug. */
export const NET_COURSE_SLUG = "therapist-niche-clarity-accelerator";
export const NET_LEGACY_PATH = `/courses/${NET_COURSE_SLUG}`;
/** The optional checkout add-on (product 9). */
export const NET_ADDON_PRODUCT_SLUG = "from-profile-to-profit";

const root = "/images/not-everyones-therapist";

export const netImages = {
  hero: { src: `${root}/hero.webp`, width: 1000, height: 1500 },
  familiar: { src: `${root}/familiar.webp`, width: 1122, height: 1402, alt: "Professional writing notes beside her laptop" },
  explain: { src: `${root}/explain.webp`, width: 1122, height: 1402, alt: "Three professionals talking over coffee" },
  profile: { src: `${root}/profile.webp`, width: 1500, height: 1000, alt: "Professional smiling while working on a laptop" },
  group: { src: `${root}/group.webp`, width: 1122, height: 1402, alt: "Professional leading a discussion with colleagues" },
  bundle: {
    src: `${root}/bundle.webp`,
    width: 1448,
    height: 1086,
    alt: "Illustrative digital training and workbook mockup: Not Everyone’s Therapist, Ideal Client Identifier and ALIGN Workbook",
  },
  bundleOffer: {
    src: `${root}/bundle.webp`,
    width: 1448,
    height: 1086,
    alt: "Illustrative mockup of the course and two included workbooks",
  },
  buildIt: { src: `${root}/build-it.webp`, width: 1500, height: 1000, alt: "Professional in lavender blazer reflecting at her desk" },
  sustainIt: { src: `${root}/sustain-it.webp`, width: 1122, height: 1402, alt: "Professional relaxing on a sofa with a cup of coffee" },
  leadIt: { src: `${root}/lead-it.webp`, width: 1500, height: 1000, alt: "Four professionals collaborating around a laptop" },
  yvette: { src: `${root}/yvette.webp`, width: 1017, height: 1500, alt: "Professional portrait of Yvette Howard" },
} as const;

export const net = {
  seo: {
    title: "Not Everyone’s Therapist | Boss Clinician",
    description:
      "Clarify who you serve, refine your messaging and build a client-centered niche with Boss Clinician’s self-paced training and workbooks.",
  },
  hero: {
    eyebrow: "BOSS CLINICIAN PRESENTS",
    titleLead: "Not Everyone’s",
    titleAccent: "Therapist",
    lead: "You don’t have to be everyone’s therapist to be someone’s first choice.",
    body: [
      "You’re qualified to treat anxiety, depression, trauma and life transitions. So are dozens of other therapists in your directory. Give prospective clients a clearer reason to recognize your services as a potential fit.",
      "A self-paced niche and positioning mini-course for mental healthcare professionals who want to attract more of the clients they enjoy working with, without limiting their clinical scope or posting every day.",
    ],
    /** Her button read "Get Not Everyone’s Therapist — $27"; the price is the live one. */
    cta: "Get Not Everyone’s Therapist",
    note: "Four focused lessons, market research bonus and two implementation workbooks.",
  },
  familiar: {
    eyebrow: "Does this sound familiar?",
    title: "Your profile sounds like every other therapist’s.",
    body: [
      "You open your Psychology Today profile and add another specialty because you don’t want to miss out on potential clients. You rewrite your website bio, look at other therapists’ profiles for inspiration and end up sounding almost exactly like them.",
      "Then someone asks, ‘Who do you specialize in working with?’ And you start listing everything you can treat.",
      "Maybe you’re just starting and worried about turning away your first clients. Maybe you already have a caseload but keep receiving inquiries that don’t fit the work you want to do. Or maybe you own a group practice and every clinician’s profile sounds the same.",
    ],
    callout:
      "You’re not short on clinical expertise. Your audience may simply have trouble seeing where that expertise fits into their life.",
  },
  belief: {
    eyebrow: "The Riches Are in the Niches",
    title: "Being qualified to help many people doesn’t mean your marketing needs to speak to all of them.",
    body: [
      "Imagine a prospective client searching for help after another evening spent replaying conversations with their boss. One profile lists anxiety and stress. Another describes the exact experience they’re trying to change and explains how therapy could support them. The second gives that person more information about whether the therapist might understand their needs.",
      "That’s the difference between listing a specialty and communicating a niche. You can still accept appropriate clients outside your marketing focus. You’re choosing what to lead with, not narrowing your clinical competence.",
    ],
  },
  picture: {
    eyebrow: "Picture the difference",
    title: "Imagine knowing exactly what to say.",
    items: [
      {
        image: netImages.explain,
        title: "Know exactly how to explain who you help",
        body: "Imagine attending a networking event and answering ‘Who do you work with?’ in one clear sentence, instead of listing six diagnoses.",
      },
      {
        image: netImages.profile,
        title: "Write your profile without second-guessing",
        body: "Imagine opening your website editor and knowing exactly what to say. Imagine receiving inquiries from people who understand your services before the first consultation.",
      },
      {
        image: netImages.group,
        title: "Make each clinician’s expertise recognizable",
        body: "For a group owner, imagine each clinician having a distinct message instead of every referral defaulting to you.",
      },
    ],
    note: "Not Everyone’s Therapist helps you build the positioning behind those moments. It does not guarantee inquiries, bookings or revenue.",
  },
  align: {
    eyebrow: "Introducing Not Everyone’s Therapist",
    title: "The ALIGN Method",
    body: "The ALIGN Method helps you connect your clinical expertise with the people you want to reach and the experiences they want to change.",
    steps: [
      { letter: "A", title: "Assess your expertise", body: "Start with clinical competence, strengths and experience." },
      { letter: "L", title: "Locate your ideal client", body: "Identify a specific audience and life circumstances." },
      { letter: "I", title: "Identify everyday struggles", body: "Learn to speak to the problems clients recognize." },
      { letter: "G", title: "Get clear on their goals", body: "Translate broad outcomes into meaningful everyday experiences." },
      { letter: "N", title: "Name your unique positioning", body: "Write a clear help statement and test whether it fits your market." },
    ],
    /** Her button read "Find my niche — $27". */
    cta: "Find my niche",
  },
  inside: {
    eyebrow: "What’s inside",
    title: "Everything waiting for you inside.",
    body: "Four focused lessons, market research bonus and two implementation workbooks.",
    mockupNote:
      "Digital training and downloadable workbooks. Product mockup is illustrative; physical books and devices are not included.",
    lessons: [
      {
        label: "Part 01",
        title: "The Generalist Trap",
        body: "Understand why broad messaging may make it harder to stand out, and why choosing a niche is not the same as turning away appropriate clients.",
      },
      {
        label: "Part 02",
        title: "Inside Your Ideal Client’s Mind",
        body: "Distinguish clinical language from the everyday experiences prospective clients recognize, and understand how relevance and trust support informed decisions.",
      },
      {
        label: "Part 03",
        title: "Become the Go-To Therapist",
        body: "Use ALIGN to write a niche statement grounded in your competence and the audience you want to reach.",
      },
      {
        label: "Part 04",
        title: "One Practice. Multiple Passions.",
        body: "Organize related specialties under an umbrella niche and speak to specific needs without confusing your audience.",
      },
      {
        label: "Bonus",
        title: "Market Research Made Easy",
        body: "Learn to explore public YouTube and Amazon content for recurring language and questions; avoid collecting identifiable client information.",
      },
    ],
    workbooks: [
      {
        label: "Implementation workbook 01",
        title: "The ALIGN Workbook",
        body: "Choose and validate your niche, build a help statement and identify your next action.",
      },
      {
        label: "Implementation workbook 02",
        title: "Ideal Client Identifier",
        body: "Create a reusable audience reference, including a Client Language Bank, desired experiences and appropriate referral pathways.",
      },
    ],
    outcome:
      "Walk away with a completed positioning blueprint you can use when writing directory profiles, website copy and referral materials.",
  },
  stages: {
    eyebrow: "For your stage",
    title: "Wherever you are in practice ownership.",
    items: [
      {
        image: netImages.buildIt,
        title: "Build It",
        tone: "#547376",
        body: "You are preparing to launch. Get clear about who you want to serve before spending money on a website or marketing plan.",
      },
      {
        image: netImages.sustainIt,
        title: "Sustain It",
        tone: "#75618b",
        body: "You already have a practice. Refine your positioning around the clients and work you want more of, rather than accepting every inquiry out of fear of empty appointments.",
      },
      {
        image: netImages.leadIt,
        title: "Lead It",
        tone: "#26334b",
        body: "You own or are preparing to build a team. Identify a practice-wide message and distinct clinician or service-line positioning without forcing everyone into one niche.",
      },
    ],
  },
  coach: {
    eyebrow: "Meet your coach",
    title: "Yvette Howard, LCSW",
    body: [
      "I’m Yvette Howard, LCSW, founder of Boss Clinician and a multi-six-figure group practice owner. I know what it’s like to develop clinical expertise and then have to learn the business skills graduate school didn’t teach.",
      "I created this training to make niche decisions more practical for mental healthcare professionals, whether you’re launching, refining your practice or leading a team.",
    ],
  },
  faq: {
    eyebrow: "Your questions, answered",
    title: "Frequently asked questions",
    items: [
      {
        q: "Do I need to choose one diagnosis?",
        a: "No. Your niche is a marketing focus; your scope of practice, competence and appropriate referrals still guide clinical decisions.",
      },
      {
        q: "What if I enjoy working with different populations?",
        a: "The umbrella and micro-niche lesson helps you organize related interests; unrelated services may need separate messaging.",
      },
      {
        q: "Do I have to become private pay or post daily?",
        a: "No. Positioning applies to insurance and private-pay services, directories, websites and referral conversations.",
      },
      {
        q: "Will this write my Psychology Today profile?",
        a: "You will create the positioning behind your profile. From Profile to Profit is the separate implementation workbook.",
      },
      {
        q: "Will this guarantee more clients?",
        a: "No. Demand, access, location, fees, availability and implementation affect results.",
      },
      {
        q: "How do I access it?",
        a: "This is self-paced digital training with downloadable worksheets. Access duration and refund terms will be provided at checkout.",
      },
    ],
  },
  offer: {
    eyebrow: "Your next move",
    title: "You can keep rewriting the same generic bio. Or you can give yourself a clear message to work from.",
    product: "Not Everyone’s Therapist",
    includes: "Includes four lessons, market research bonus, ALIGN Workbook and Ideal Client Identifier.",
    tagline: "You don’t have to be everyone’s therapist to be someone’s first choice.",
    cta: "Get Not Everyone’s Therapist",
  },
  /**
   * Her "Checkout preview" block. On the page it only describes the add-on;
   * the real choice is the unchecked order bump on the checkout itself
   * (offer_bumps), shown only while that bump is configured.
   */
  addon: {
    eyebrow: "Optional checkout add-on",
    title: "Want to put your new niche message to work right away?",
    product: "From Profile to Profit: Individual Edition",
    body: "Use the directory profile workbook to turn your positioning into a three-paragraph bio, introductory video script, publishing checklist and 30-day tracking plan. Optional; not required to complete Not Everyone’s Therapist.",
    lounge: "Already a Lounge member? From Profile to Profit is included; you do not need to buy it again.",
    orderTotal: "Order total",
    taxes: "Before applicable taxes.",
  },
  footerNote: "Illustrative lifestyle imagery is not a depiction of actual customers or guaranteed outcomes.",
  ownedCta: "Open your training",
} as const;
