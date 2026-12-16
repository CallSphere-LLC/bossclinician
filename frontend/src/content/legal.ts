/**
 * The words on the site's own legal pages (/privacy-policy, /disclaimer,
 * /financial-disclaimer, /cookie-policy, /accessibility), one object per page.
 *
 * Plain data, read by the pages at render time, so "Website text" can change
 * any of it. Where a paragraph holds a link, the words either side of the link
 * are separate strings (`before`, `linkText`, `after`); the link addresses stay
 * in the page code. Wording is exactly what the pages carried before the move.
 */

/* ------------------------------------------------------------ Privacy policy */

export const privacyPolicy = {
  seo: {
    title: "Privacy Policy - Boss Clinician | Protecting Your Personal Information",
    description:
      "Read our privacy policy to understand how we collect, use, and protect your personal data. Your privacy matters to us. Learn how we comply with global privacy laws and ensure transparency in how we handle your information.",
  },
  hero: { eyebrow: "Legal", title: "Privacy Policy", updated: "Updated 05/20/2024." },
  /** Screen-reader names and the phone index's toggle. */
  index: { sectionsLabel: "Privacy Policy sections", toggle: "On this page" },
  email: "yvette@bossclinician.com",
  introduction: {
    heading: "Introduction and Summary",
    p1: "We want to make it easy for you to understand what information we collect from you, what we do with it, and how you can request access to this information.",
    p2BeforeEmail:
      "We believe this is a best practice to maintain transparency and trust with our website visitors and clients, and it just so happens that this complies with the laws of many countries around the world, too. If you have questions about this policy, you can contact us at ",
    p3: "We collect as little information from you as possible for a specific and identifiable purpose, and then we commit to using this information only in the way we have specified. When you visit this site, you are agreeing to this Privacy Policy, the collection of information identified in this policy, and you always have the ability to opt out.",
  },
  collect: {
    heading: "What Personal Information We Collect and When",
    p1: "We collect information so that we can make our products and services better tailored to the people who visit our site and do business with us. We collect this information to (i) deliver products and services you have purchased from us, (ii) to notify you about our product or service offerings that you may be interested in, so long as you have given us consent to do so, (iii) to keep track of visitor information to our site and/or or create retargeted and “lookalike” audiences for advertising purposes.",
    p2: "We collect information from you directly and indirectly through third-party services, as follows:",
    youContactUs: "When you contact us...",
    youContactUsItems: [
      "With questions or comments in the contact form.",
      "When you comment on a post directly on the website.",
      "To request more information, schedule a telephone call, or sign up to the newsletter.",
      "To place an order for products or services.",
      "To receive your product or services.",
    ],
    weContactYou: "When we contact you...",
    weContactYouItems: [
      "To provide the goods and services you requested.",
      "To request occasional feedback.",
      "To provide news, updates, and offers through the newsletter, usually by email.",
    ],
    weContactOthers: "When we contact others...",
    weContactOthersItems: [
      "We may see certain personal information from third party apps and services that allow us to complete your order.",
      "We may see certain personal information from third party installations that allow us to remarket our services and products to you on other websites.",
      "We may see certain personal information from third party apps and services that allow us to monitor website traffic, email conversion, and other analytics data.",
      "We may see your personal information when we work with third party processors, like our email provider and web host. For EU residents, please note that this means we may transmit your data across international borders.",
    ],
  },
  controls: {
    heading: "Your Privacy Controls",
    p1: "We use third-party services on our websites to assist in communicating or interacting with the public, including social media services, widgets, apps, pixels, and plugins, as further identified below. These services may distinguish or trace your identity, though, for example, persistent, multi-session cookies.",
    p2: "You can configure your system to delete cookies or disable them. In general, we do not collect or disseminate information collected by these services. When interacting with these third parties, their privacy policies apply. As of the time of this writing, we use:",
    googleAnalytics: {
      before: "Google Analytics: Specifically, Google Analytics collects data about visitors to the Site via",
      cookiesLinkText: "Google advertising cookies",
      and: "and",
      identifiersLinkText: "anonymous identifiers",
      middle:
        ", in addition to other data which may be collected through a standard Google Analytics implementation. We do not merge personally identifiable information with non-personally identifiable information collected through any Google advertising product or feature. Should you wish to opt out of any Google Analytics Advertising features, you are encouraged to change your Ad Settings and Ad Setting for mobile apps, through the NAI’s consumer opt-out, or by using any of the other opt-out options currently available:",
      optOutLinkText: "currently available opt-out",
    },
    paypal: { before: "Paypal. More information is available", linkText: "here", after: "." },
    cookies: {
      linkText: "Cookies",
      body: "are small text files placed on your computer to collect information about the pages you view and your activities on the site. They enable the site to recognize you by, for example, remembering your username, offering a shopping cart, or keeping track of your preferences if you visit the site again. The cookie transmits this information back to the website's computer (or server) which generally is the only computer that can read it. You can set your Web browser to warn you about attempts to place cookies on your computer, or to limit the type of cookies you allow. See also",
      moreLinkText: "more information on how to change cookies settings in popular desktop browsers",
      after: ".",
    },
    items: [
      "This site uses single and multi-session cookies to enhance the visitor experience. Use the link above to opt out.",
      "This site does not sell or share its email list for use by third parties.",
    ],
    p3: "If you choose to opt out of some or all of our data collection, you may not be able to access all features of this website or our services.",
  },
  secure: {
    heading: "Keeping Your Information Secure",
    p1: "We store personal information with third parties that use industry standard practices for data security.",
  },
  rights: {
    heading: "Your Rights to Your Information",
    p1: "You own your personal information and have rights to it. For example, you have the rights to:",
    withdrawBeforeEmail:
      "Withdraw your consent for us to market our products and services to you and otherwise use the personal information you have provided to us. Withdrawing consent is easy. Simply click “unsubscribe” in the footer of our emails, or email ",
    withdrawAfterEmail: ".",
    items: [
      "Request a copy of the information we have about you.",
      "Be forgotten (that is, have your data deleted and/or ask us to stop using your information for any purpose);",
      "Correct inaccurate information we have about you (and that means we will notify other service providers we use, and who hold your personal information for us, of those changes as well);",
      "Object to direct marketing and profiling (for example, we will remove you from our email list and from any list we have uploaded for the purposes of creating custom or retargeted audiences). We also encourage you to disable data collection services on your browser.",
      "Make complaints about the use of your data to regulatory authorities.",
    ],
    p2: "We will comply with these requests within 30 days.",
  },
  compliance: {
    heading: "Compliance",
    p1: "We make commercially reasonable efforts to work with data controllers (like our email provider) who guarantee compliance with privacy laws like the European Union’s General Data Protection Regulation.",
    p2: "We store your personal information only for as long as it is needed to use it for the reasons you have consented to.",
    p3: "Occasionally we will revise this policy and will use your contact information to notify you of these changes if they reduce your privacy rights in any way.",
    officerBeforeEmail: "Our data protection officer is Yvette Howard, at ",
  },
};

/* ---------------------------------------------------------------- Disclaimer */

export const disclaimer = {
  seo: {
    title: "Disclaimer for Boss Clinician | Important Notice",
    description:
      "Please read our Disclaimer for important information regarding the use of case studies, testimonials, and income claims on this website. Results may vary significantly, and there is no guarantee of success.",
  },
  hero: { eyebrow: "Legal", title: "Disclaimer" },
  sectionLabel: "Disclaimer",
  /**
   * The live page states this notice twice inside one paragraph; it is held
   * once and rendered twice, so an edit here changes both halves.
   */
  notice:
    "ANY CASE STUDIES, EXAMPLES, ILLUSTRATIONS, OR TESTIMONIALS CANNOT GUARANTEE THAT YOU WILL ACHIEVE SIMILAR RESULTS. IN FACT, YOUR RESULTS MAY VARY SIGNIFICANTLY AND FACTORS SUCH AS YOUR PERSONAL EFFORT AND MANY OTHER CIRCUMSTANCES MAY AND WILL CAUSE RESULTS TO VARY. ANY AND ALL CLAIMS OR REPRESENTATIONS, AS TO INCOME EARNINGS ON THE SITE, ARE NOT TO BE CONSIDERED AS AVERAGE EARNINGS. THERE CAN BE NO ASSURANCE THAT ANY PRIOR SUCCESSES, OR PAST RESULTS, AS TO INCOME EARNINGS, CAN BE USED AS AN INDICATION OF YOUR FUTURE SUCCESS OR RESULTS. MONETARY AND INCOME RESULTS ARE BASED ON MANY FACTORS. WE HAVE NO WAY OF KNOWING HOW WELL YOU WILL DO, AS WE DO NOT KNOW YOU, YOUR BACKGROUND, YOUR WORK ETHIC, OR YOUR BUSINESS SKILLS OR PRACTICES. THEREFORE, WE DO NOT GUARANTEE OR IMPLY THAT YOU WILL GET RICH, THAT YOU WILL DO AS WELL, OR THAT YOU WILL MAKE ANY MONEY AT ALL. IF YOU RELY UPON FIGURES PROVIDED IN THE SITE; YOU MUST ACCEPT THE RISK OF NOT DOING AS WELL - JUST AS YOU WOULD WITH ANY PROGRAM YOU JOIN.",
};

/* ------------------------------------------------------ Financial disclaimer */

export const financialDisclaimer = {
  seo: {
    title: "Financial Disclaimer for Boss Clinician | Important Information",
    description:
      "Read our Financial Disclaimer for important information on educational content. It’s not financial, legal, or tax advice. Use at your own risk.",
  },
  hero: { eyebrow: "Legal", title: "Financial Disclaimer" },
  sectionLabel: "Financial Disclaimer",
  /* Reproduced from bossclinician.com/financialdisclaimer, in order, with the
     copied pronoun slips corrected (sheet row 245). The first paragraph is the
     document's own opening line and is set brighter. */
  paragraphs: [
    "WITH REGARDS TO FINANCIAL CONTENT ON THE SITE:",
    "THE SITE EXISTS FOR EDUCATIONAL PURPOSES ONLY, AND THE MATERIALS AND INFORMATION CONTAINED THEREIN ARE FOR GENERAL INFORMATIONAL PURPOSES ONLY. WITH REGARD TO FINANCIAL CONTENT CONTAINED THEREIN: NEITHER COMPANY NOR ITS OWNERS, OFFICERS, DIRECTORS, EMPLOYEES, SUBSIDIARIES, AFFILIATES, LICENSORS, SERVICE PROVIDERS, CONTENT PROVIDERS AND AGENTS ARE FINANCIAL ADVISORS, OR AN INVESTMENT ADVISORY SERVICE, AND NOTHING CONTAINED IN THE SITE IS INTENDED TO BE OR TO BE CONSTRUED AS FINANCIAL ADVICE, OR LEGAL, COMPLIANCE, FINANCIAL, TAX, ACCOUNTING OR RELATED ADVICE.",
    "THE INFORMATION CONTAINED ON THE SITE IS BASED ON SOURCES AND INFORMATION REASONABLY BELIEVED TO BE ACCURATE AS OF THE TIME IT WAS RECORDED OR CREATED. HOWEVER, THIS MATERIAL DEALS WITH TOPICS THAT ARE CONSTANTLY CHANGING AND ARE SUBJECT TO ONGOING CHANGES RELATED TO TECHNOLOGY AND THE MARKET PLACE AS WELL AS LEGAL AND RELATED COMPLIANCE ISSUES. THEREFORE, THE COMPLETENESS AND CURRENT ACCURACY OF THE IN THE SITE CANNOT BE GUARANTEED.",
    "THE EDUCATION AND INFORMATION PRESENTED ON THE SITE IS INTENDED FOR A GENERAL AUDIENCE AND DOES NOT PURPORT TO BE, NOR SHOULD IT BE CONSTRUED AS, SPECIFIC ADVICE TAILORED TO ANY INDIVIDUAL. YOU, AS AN END USER OF THIS INFORMATION MAY THEREFORE USE THIS CONTENT AS A GENERAL GUIDELINE AND NOT AS THE ULTIMATE SOURCE OF CURRENT INFORMATION AND WHEN APPROPRIATE, YOU UNDERSTAND THAT YOU SHOULD CONSULT YOUR OWN LEGAL, ACCOUNTING OR OTHER ADVISORS.",
    "ANY CASE STUDIES, EXAMPLES, ILLUSTRATIONS, OR TESTIMONIALS CANNOT GUARANTEE THAT YOU WILL ACHIEVE SIMILAR RESULTS. IN FACT, YOUR RESULTS MAY VARY SIGNIFICANTLY AND FACTORS SUCH AS YOUR MARKET, PERSONAL EFFORT AND MANY OTHER CIRCUMSTANCES MAY AND WILL CAUSE RESULTS TO VARY.",
    "YOUR USE OF THE INFORMATION CONTAINED HEREIN IS AT YOUR OWN RISK. IT IS YOUR RESPONSIBILITY TO EVALUATE THE ACCURACY, COMPLETENESS OR USEFULNESS OF ANY INFORMATION, OPINION, ADVICE OR OTHER CONTENT CONTAINED IN THE SITE. YOU WILL SEEK THE ADVICE OF PROFESSIONALS, AS APPROPRIATE, REGARDING THE EVALUATION OF ANY SPECIFIC INFORMATION, OPINION, ADVICE OR OTHER CONTENT.",
    "ANY AND ALL CLAIMS OR REPRESENTATIONS, AS TO INCOME EARNINGS ON THE SITE, ARE NOT TO BE CONSIDERED AS AVERAGE EARNINGS. THERE CAN BE NO ASSURANCE THAT ANY PRIOR SUCCESSES, OR PAST RESULTS, AS TO INCOME EARNINGS, CAN BE USED AS AN INDICATION OF YOUR FUTURE SUCCESS OR RESULTS.",
    "MONETARY AND INCOME RESULTS ARE BASED ON MANY FACTORS. COMPANY HAS NO WAY OF KNOWING HOW WELL YOU WILL DO, AS IT DOES NOT KNOW YOU, YOUR BACKGROUND, YOUR WORK ETHIC, OR YOUR BUSINESS SKILLS OR PRACTICES. THEREFORE, COMPANY DOES NOT GUARANTEE OR IMPLY THAT YOU WILL GET RICH, THAT YOU WILL DO AS WELL, OR THAT YOU WILL MAKE ANY MONEY AT ALL. IF YOU RELY UPON FIGURES PROVIDED IN THE SITE; YOU MUST ACCEPT THE RISK OF NOT DOING AS WELL.",
  ],
};

/* ------------------------------------------------------------- Cookie policy */

export interface CookieRow {
  name: string;
  purpose: string;
  lasts: string;
}

export const cookiePolicy = {
  seo: {
    title: "Cookie Policy | Boss Clinician",
    description:
      "Which cookies and browser storage the Boss Clinician website uses, why, and how to change your choice at any time.",
  },
  hero: { eyebrow: "Legal", title: "Cookie Policy", lede: "Last updated December 2, 2026" },
  sectionLabel: "Cookie Policy",
  email: "yvette@bossclinician.com",
  table: { nameHeading: "Name", purposeHeading: "What it does", lastsHeading: "How long", lastsPrefix: "How long: " },
  whatCookiesAre: {
    heading: "What cookies are",
    body: "Cookies are small text files a website stores in your browser. Sites also use similar browser storage (such as local storage) for the same purposes. This policy covers both, and calls them all “cookies”.",
  },
  howWeUse: {
    heading: "How we use them",
    body: "We use only what the site needs to work until you choose otherwise. The first time you visit, a banner asks whether you also allow optional cookies. Nothing optional loads until you accept it, and choosing “Reject non-essential” keeps the site fully usable. We do not sell information collected through cookies.",
  },
  essential: {
    heading: "Essential cookies",
    body: "These keep you signed in, hold your cart, take payments securely and remember your settings. They cannot be switched off here, but you can block them in your browser, in which case parts of the site (signing in, checkout) will not work.",
    caption: "Essential cookies and browser storage",
    rows: [
      {
        name: "bc_member_refresh, bc_member_active",
        purpose: "Keep you signed in to your member account and let the site know a session is open.",
        lasts: "Until you sign out, or the session expires",
      },
      {
        name: "bc_member_docs",
        purpose: "Lets your browser open the course files and documents your membership includes.",
        lasts: "While you are signed in",
      },
      {
        name: "__Host-bc_admin_session, __Host-bc_admin_refresh",
        purpose: "Sign-in for Boss Clinician staff on the admin site. Never set for visitors or members.",
        lasts: "Until sign-out, or the session expires",
      },
      {
        name: "bc_voice_visitor",
        purpose: "Keeps a conversation with the site's assistant together. Set only if you use the assistant.",
        lasts: "Up to 1 year",
      },
      {
        name: "bc_ref",
        purpose:
          "Partner referral. Set only when you arrive by following a Boss Clinician partner's link, so that partner is credited if you buy. It holds a random code, not your name or email.",
        lasts: "The partner program's referral window (usually 30 days)",
      },
      {
        name: "Browser storage (not cookies)",
        purpose:
          "Your cart, your light or dark theme, progress in quizzes and planners, and your cookie choice (bc_cookie_consent). Kept in your browser only.",
        lasts: "Until you clear it",
      },
      {
        name: "Stripe and PayPal",
        purpose:
          "On checkout pages only, our payment providers set their own cookies to process your payment and prevent fraud.",
        lasts: "Set by the provider",
      },
    ] as CookieRow[],
  },
  optional: {
    heading: "Optional cookies",
    body: "Used only if you allow them in the cookie banner or in Cookie preferences.",
    caption: "Optional cookie categories",
    rows: [
      {
        name: "Embedded content and social media",
        purpose:
          "The Instagram feed on the home page is provided by LightWidget, and a page may use a video player hosted by YouTube (privacy-enhanced mode), Vimeo, Loom or Wistia. When they load, those companies may set their own cookies and receive your IP address. Our own videos play from this site and need no permission.",
        lasts: "Set by each provider",
      },
      {
        name: "Analytics: bc_vid, bc_sid (browser storage)",
        purpose:
          "Our own website analytics. bc_vid is a random code that recognises your browser when you come back; bc_sid groups the pages of one visit. Nothing is shared with another company. Removed as soon as you withdraw analytics consent.",
        lasts: "bc_vid until you clear it or withdraw consent; bc_sid until the tab closes or after 30 minutes without activity",
      },
      {
        name: "Third-party analytics and advertising tags",
        purpose:
          "Tools such as the Google Analytics tag or the Meta pixel. We do not run any of these on the site today. If we add them, they will stay off unless you allow analytics.",
        lasts: "—",
      },
    ] as CookieRow[],
  },
  analytics: {
    heading: "Our own website analytics",
    paragraphs: [
      "If you allow analytics, this site measures how it is used, on our own servers only. For each visit we record the pages you view (without anything after the “?” in the address), how long you spend and how far you scroll, the site or campaign that sent you (including advertising click codes such as gclid), clicks on buttons such as “Book a call”, your browser and device type, and an approximate location. We do not store your full IP address: it is shortened to the network it belongs to, and the network’s registered owner (for example a company or university) may be looked up from public internet records.",
      "If you later send an enquiry, book a call, submit a form or quiz, join the mailing list or buy, that visit history is linked to your contact record so we can see what was useful to you. We do not measure the admin site, your member account, the library or course pages, or checkout confirmation pages, and we never sell this information. Raw visit records are deleted after 13 months. Without analytics consent none of this is collected.",
    ],
  },
  otherServices: {
    heading: "Other services this site uses",
    before:
      "The site’s typefaces are delivered by Google Fonts. Google Fonts does not set cookies, but your browser connects to Google to download the font files, which shares your IP address with Google. See the",
    privacyLinkText: "Privacy Policy",
    after: "for how we handle personal information more generally.",
  },
  changingChoice: {
    heading: "Changing your choice",
    body: "You can change or withdraw your choice at any time from “Cookie preferences” at the foot of every page, or with the button below. You can also delete cookies or block them in your browser settings; your browser’s help pages explain how.",
    button: "Open cookie preferences",
  },
  changes: {
    heading: "Changes to this policy",
    body: "We will update this page when the cookies we use change, and change the date at the top. If we add a new optional category, the banner will ask you again.",
  },
  questions: { heading: "Questions", before: "Email", after: "." },
};

/* --------------------------------------------------- Accessibility statement */

export const accessibilityStatement = {
  seo: {
    title: "Accessibility Statement | Boss Clinician",
    description:
      "Boss Clinician's commitment to an accessible website: what we have done, what we are still working on, and how to ask for help.",
  },
  hero: { eyebrow: "Legal", title: "Accessibility Statement", lede: "Last updated October 17, 2026" },
  sectionLabel: "Accessibility Statement",
  email: "yvette@bossclinician.com",
  commitment: {
    heading: "Our commitment",
    body: "Boss Clinician wants every clinician to be able to use this website, including people who use a screen reader, a keyboard, voice control, magnification or captions. We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA, and we test the site with these needs in mind as we build it.",
  },
  /* Keep this list true: each item is something in the code (Layout's skip
     link and landmarks, the global :focus-visible outline, useEntranceMotion
     and the reduced-motion rules, captions on the free trainings). */
  done: {
    heading: "What we have done",
    items: [
      "A “Skip to main content” link as the first thing on every page, and clear page regions (header, navigation, main content, footer) for screen readers.",
      "Every page can be used with a keyboard, with a visible gold outline showing where you are.",
      "Text alternatives for meaningful images; decorative images are hidden from screen readers.",
      "Buttons that show only an icon (cart, menu, theme) have a spoken name.",
      "Text sized and coloured for contrast against the background, in both the dark and light themes.",
      "If your device is set to reduce motion, page animations and moving backgrounds stop, and decorative background videos show a still image instead.",
      "Our free training videos play in the site's own player, with English captions.",
      "Our sign-up forms label every field and announce errors when they appear.",
      "Pages reflow for small screens and browser zoom.",
    ],
  },
  known: {
    heading: "What we are still working on",
    items: [
      "Some older PDF downloads and worksheets are not fully tagged for screen readers. Ask us and we will send an accessible version.",
      "Recordings published before October 2026 may not have captions yet.",
      "Content embedded from other companies (such as the Instagram feed) is controlled by those companies.",
    ],
  },
  overlays: {
    heading: "No overlays",
    body: "We do not use an accessibility “overlay” widget. We build accessibility into the pages themselves, so they work with the assistive technology you already use.",
  },
  barrier: {
    heading: "Tell us about a barrier",
    before: "If something on this site is hard to use, or you need information in a different format, email",
    after:
      "with the page address and what happened. We aim to reply within 2 business days and will work with you to provide the information or service another way while we fix it.",
  },
};
