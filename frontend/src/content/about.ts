/**
 * Every word on the About page (/about). The page reads `aboutPage` inside
 * render, so a published "Website text" edit reaches it.
 */
const BRIGHTER_TOMORROW = "https://brightertomorrowtherapy.com/";

export const aboutPage = {
  seo: {
    title: "About Yvette Howard, LCSW | Boss Clinician",
    description:
      "Yvette Howard is an LCSW, group practice owner, doctoral candidate, and Private Practice Strategist helping therapists and clinicians build sustainable, profitable practices.",
  },
  hero: {
    eyebrow: "MEET YVETTE",
    title: "I'm Yvette Howard.",
    titleAccent: "I've been exactly where you are.",
    lede: "LCSW. Group practice owner. Doctoral candidate. Private Practice Strategist. And a therapist who once had 80 clients and still couldn't pay herself fairly.",
    portraitAlt: "Yvette Howard, LCSW, Private Practice Strategist and founder of Boss Clinician",
    credentials: [
    "LCSW",
    "GROUP PRACTICE OWNER",
    "DOCTORAL CANDIDATE",
    "PRIVATE PRACTICE STRATEGIST",
    "FOUNDER · BOSS CLINICIAN",
    ],
    cta: { label: "FIND YOUR NEXT STEP →", href: "/practice-quiz" },
  },
  featured: {
    eyebrow: "FEATURED IN",
    items: [
    {
      label: "BOSS Network",
      href: "https://bringingoutsuccessfulsisters.blogspot.com/2024/05/boss-member-spotlight-yvette-howard.html",
    },
    {
      label: "Bold Journey",
      href: "https://boldjourney.com/story-lesson-highlights-with-yvette-howard-highlight/",
    },
    {
      label: "News 13",
      href: "https://www.ktnv.com/news/fighting-the-stigma-importance-of-getting-more-black-americans-to-seek-mental-health-treatment",
    },
    { label: "Brighter Tomorrow Therapy", href: BRIGHTER_TOMORROW },
    ],
    news5: {
      station: "News 5",
      line: "I joined News 5 to talk about breaking the stigma around therapy.",
      title: "Breaking the Stigma Around Therapy",
      aired: "Aired November 16, 2026",
      videoPath: "/videos/about-news5-stigma",
      captionsPath: "/videos/captions/about-news5-stigma.en.vtt",
    },
  },
  origin: {
    eyebrow: "THE ORIGIN",
    heading: "I wasn't supposed to become a therapist.",
    portraitAlt: "Yvette Howard early in her career",
    body: [
    "I was supposed to stay in my stable part-time job at a dialysis clinic and work for an agency. Follow the safe path. Keep waiting for the right moment to start living my purpose.",
    "But every day, I watched patients sitting hooked up to machines for hours alone, scared, and emotionally drained yet no one was tending to the part of them that hurt the most. They were treated. But they weren't seen.",
    "I didn't know it then, but that's where my real journey began. Not in a textbook. Not in grad school. But in a dialysis center, surrounded by the very real emotional pain that illness, trauma, and life can bring.",
    '"What started as a job… awakened a calling."',
    "Becoming a therapist wasn't just a career shift it felt like stepping into purpose. But I learned quickly that therapy wasn't just about diagnosis and treatment plans. It was about dignity. About sitting with people in their hardest moments and reminding them of their strength.",
    "And while I loved the work... I didn't love the system. The agency hours. The productivity quotas. The endless paperwork. The burnout. I was helping others heal while slowly abandoning my own.",
    ],
  },
  leap: {
    eyebrow: "THE LEAP",
    heading: "So I took the leap nervous, unprepared, and pregnant.",
    portraitAlts: [
      "Yvette Howard taking the leap into private practice",
      "Yvette Howard pregnant and building her practice",
    ],
    body: [
    "In 2018, while still working at the dialysis clinic, I started seeing therapy clients on the side. By the time I left in 2019, I had built a caseload of 15 to 20 clients, a Vistaprint website I put together because I didn't really know what a niche was, headshots I booked off Groupon, I had a minimal business plan of just making sure I had clients with a mission statement to help my community.",
    "I made every mistake you can imagine. I undercharged, overworked, skipped systems, and didn't even know what documentation auditors were looking for until I was audited and nearly lost thousands.",
    "I was accidentally running a practice. Behind closed doors, I was praying it would all work out.",
    "And it did. But not before I pushed myself to 25 to 30 clients a week and hit a wall so hard I couldn't ignore it anymore. A full caseload didn't equal financial peace. It didn't equal freedom. It just meant more of me to give away and less left for the life I was building it all for.",
    ],
  },
  truth: {
    eyebrow: "THE TRUTH NOBODY TOLD ME",
    heading: "I tried every shortcut the industry offered. None of them worked the way they promised.",
    body: [
    "I joined Talkspace looking for volume. What I got was an 80 to 100 client messaging caseload, constant anxiety about crisis risk I couldn't properly assess, and an income that still didn't feel stable. I couldn't do good clinical work in that environment. I left.",
    "I joined Alma with my group practice hoping for referrals and a billing structure that worked for my team. The referrals were minimal, and the billing model didn't fit what I had built. I left that too.",
    "Here's what I learned: platforms are not a business model. They are a temporary solution that creates a permanent dependency. Every clinician I talk to who is struggling is struggling for the same reason they built their income on top of someone else's structure. And that structure was never designed for them to win.",
    ],
    platforms: [
    {
      name: "TALKSPACE",
      body: "80 to 100 clients. Messaging anxiety. Crisis risk I couldn't properly assess. An income that still didn't feel stable.",
    },
    {
      name: "ALMA",
      body: "Minimal referrals. A billing structure that didn't fit my team. Promises that didn't match the reality of running a group practice.",
    },
    ],
  },
  shift: {
    eyebrow: "THE SHIFT",
    heading: "I stopped running a practice by accident and started running one by design.",
    portraitAlt: "Yvette Howard, thriving group practice owner",
    body: [
    "The moment everything changed was when I stopped operating as a therapist who happened to have a private practice and started leading like a CEO who happened to be a therapist.",
    ],
    leadIn: ["That shift created everything I have today:"],
    wins: [
    {
      text: "A thriving multi-six-figure group practice Brighter Tomorrow Counseling Services",
      link: { phrase: "Brighter Tomorrow Counseling Services", href: BRIGHTER_TOMORROW },
    },
    { text: "A W2 team of therapists and admin staff I lead with heart" },
    {
      text: "Systems, workflows, billing, credentialing, and compliance processes that actually work",
    },
    { text: "The freedom to work 3 days a week and run my business from anywhere" },
    {
      text: "And eventually Boss Clinician, LLC the coaching company I wish I'd had when I started",
    },
    ] as { text: string; link?: { phrase: string; href: string } }[],
    close: [
    "You cannot scale on top of a broken structure.",
    "That's not a tagline. It's the lesson I learned the hard way through Talkspace, through Alma, through a full caseload that still left me financially anxious, and through building a group practice with no roadmap. Everything I teach comes from the road I already walked.",
    ],
  },
  now: {
    eyebrow: "NOW",
    title: "Now I help therapists build profitable, heart-led private practices without losing themselves in the process.",
    body: [
    "You're likely here because you're ready to build something of your own. Not just a practice a business, a legacy, a life. You're tired of guessing your way through decisions. Tired of building something that looks successful on paper but doesn't feel good in real life.",
    "And deep down you're asking: Can I build a practice that is both profitable and purposeful? Can I make money without abandoning my heart? Can I actually do this without burning out?",
    "The answer is yes. You can. And you don't have to do it alone.",
    ],
    beliefs: [
    "Therapists deserve to thrive not just survive",
    "Profit and purpose can exist in the same space",
    "You don't need social media burnout to run a successful practice",
    "You can build a business that honors your values, your family, and your peace",
    "When therapists rise entire communities rise with them",
    ],
  },
  build: {
    eyebrow: "WHAT I HELP YOU BUILD",
    title: "A practice built around your life not the other way around.",
    items: [
    {
      title: "PRIVATE PAY OR HYBRID PRACTICE",
      body: "Consistency, clarity, and confidence without depending on platforms to send you clients.",
    },
    {
      title: "ETHICAL, SCALABLE SYSTEMS",
      body: "Credentialing, billing, compliance, documentation, and workflows that work without you in the room.",
    },
    {
      title: "SUSTAINABLE REVENUE",
      body: "Priced correctly, structured intentionally, and protected legally so your income reflects your expertise.",
    },
    {
      title: "LEADERSHIP IDENTITY",
      body: "Moving from therapist to CEO and eventually to employer, mentor, and group practice owner.",
    },
    {
      title: "A BUSINESS THAT SUPPORTS YOUR LIFE",
      body: "Not the other way around. Three days a week, a team that runs without you in every conversation, and a practice you're proud of on your terms.",
    },
    ],
  },
  testimonial: {
    eyebrow: "WHAT CLINICIANS SAY",
    title: "Real results from real clinicians.",
    quote:
      '"Yvette is the mentor every therapist needs. She\'s built exactly what I\'m trying to create, and her experience showed me how to avoid the mistakes most of us make alone. Her guidance gave me the confidence and clarity to move forward with my group practice. Investing in her was an easy yes."',
    name: "Ashley B., LCSW",
  },
  personal: {
    eyebrow: "A LITTLE PERSONAL",
    heading: "Because therapists are humans, too.",
    portraitAlt: "Yvette Howard, LCSW, away from the therapy room",
    body: [
    "I'm a mom. A business owner. A leader. A therapist. A coach. A doctoral student. And a woman who just like you wanted more freedom, fulfillment, and purpose.",
    "When I'm not mentoring therapists or leading my team, you'll find me sipping iced chai tea, planning my next retreat, dancing with my son in the kitchen, or reminding other women that they are capable of so much more than they've been told.",
    "I didn't build Boss Clinician because I had it all figured out. I built it because I needed it and no one had built it yet.",
    "Everything I teach comes from the road I already walked. The burnout, the platforms, the pregnancy, the audit, the group practice all of it. I'm not teaching theory. I'm teaching the path I took to get from where you are to where you want to be.",
    ],
    cta: { label: "FIND YOUR OFFER →", href: "/practice-quiz" },
  },
  closing: {
    eyebrow: "READY TO BUILD?",
    title: "You didn't come this far to stay burnt out and underpaid.",
    intro: "Find the community that matches your season and let's build the practice you actually came here for.",
    buttons: [
      { label: "JOIN THE CLUB", href: "/club" },
      { label: "JOIN THE LOUNGE", href: "/lounge" },
      { label: "APPLY FOR THE BOARDROOM", href: "/boardroom#apply" },
    ],
    quizPrompt: "Not sure which is right for you?",
    quizLink: { label: "Take the free 2-minute quiz →", href: "/practice-quiz" },
  },
};
