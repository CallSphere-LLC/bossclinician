import { Link } from "react-router";
import { Seo } from "@/components/Seo";
import { useHeadContext } from "@/ssr/context";
import { useHashScroll } from "@/hooks/useHashScroll";
import { absoluteUrl, breadcrumbNode, faqPageNode } from "@/seo/schema";
import type { JsonLdNode } from "@/seo/types";
import "./businessEssentials.css";

/**
 * Boss Clinician Business Essentials — /business-essentials.
 *
 * Ported from the review mockup Yvette approved on 2026-12-08 ("one combined
 * page, three checkouts, bundle most prominent"). Evergreen collection name;
 * only the Planner carries its edition ("Business Planner — 2027 Edition").
 * The Quick-Start Guide (her 2026-12-10 reply) is named on the Tracker and the
 * Bundle. Prices mirror offers business-planner-2027 / business-tracker /
 * ceo-business-bundle-2027 (3700 / 9700 / 11700 cents); checkout re-reads the
 * offer, so a price change in admin must be mirrored here.
 */

const IMG = "/images/business-essentials";
const PATH = "/business-essentials";

export const BUSINESS_ESSENTIALS_OFFERS = {
  planner: { slug: "business-planner-2027", price: 37, name: "Boss Clinician Business Planner — 2027 Edition" },
  tracker: { slug: "business-tracker", price: 97, name: "Boss Clinician Business Tracker" },
  bundle: { slug: "ceo-business-bundle-2027", price: 117, name: "CEO Business Bundle (Planner and Tracker)" },
} as const;

type OfferKey = keyof typeof BUSINESS_ESSENTIALS_OFFERS;
const checkoutHref = (key: OfferKey) => `/checkout/${BUSINESS_ESSENTIALS_OFFERS[key].slug}`;

export const QUICK_START_TITLE = "Business Tracker Quick-Start Guide";
export const QUICK_START_DESCRIPTION =
  "A beginner-friendly guide that walks you through setting up your tracker, understanding your business numbers and establishing simple routines for managing your private practice. Includes practical examples and guidance on what to complete first and what can wait as your practice grows.";

const SEO_TITLE = "Private Practice Business Planner & Tracker | Boss Clinician";
const SEO_DESCRIPTION =
  "Business Essentials for mental health private practice owners: the Business Planner (2027 Edition), the Google Sheets Business Tracker with Quick-Start Guide, or both in the CEO Business Bundle. One-time purchase.";

const FAQ = [
  { q: "Does this replace my EHR?", a: "No. These tools complement your existing EHR and focus on the business side of your practice." },
  { q: "Do I need to be good with spreadsheets?", a: "No. The Tracker includes instructions, organized input fields, built-in calculations and the Business Tracker Quick-Start Guide." },
  { q: "Is there a monthly subscription?", a: "No. Each product is available for a one-time payment." },
  { q: "Is the Business Planner dated?", a: "Yes. The Business Planner is released in annual editions. The current 2027 Edition includes dated planning pages for January through December 2027." },
  { q: "Does my purchase include future planner editions?", a: "Your purchase includes the Business Planner edition identified at the time of purchase. Future annual editions are sold separately." },
  { q: "Can I customize the Business Tracker?", a: "Yes. You receive access to create your own Google Sheets copy and customize it for your practice." },
  { q: "Can I purchase the products separately?", a: "Yes. Choose the Planner, Tracker or complete Bundle." },
  { q: "Can I share my purchase with another clinician?", a: "Your purchase is licensed for individual use within your own practice. Redistribution, resale and unauthorized reproduction are prohibited." },
  { q: "Does this include coaching?", a: "No. These are self-guided digital business management resources." },
  { q: "Can I enter patient information?", a: "These tools are intended for business organization and aggregate metrics, not identifiable patient records." },
  { q: "Are refunds available?", a: "Due to the digital nature of these products, purchases are generally nonrefundable, except where required by applicable law." },
] as const;

function productNodes(origin: string): JsonLdNode[] {
  const url = absoluteUrl(origin, PATH);
  const node = (key: OfferKey, description: string, image: string): JsonLdNode => {
    const o = BUSINESS_ESSENTIALS_OFFERS[key];
    return {
      "@type": "Product",
      "@id": `${url}#${key}`,
      name: o.name,
      description,
      image: absoluteUrl(origin, image),
      url: `${url}#${key === "bundle" ? "shop" : key}`,
      brand: { "@type": "Brand", name: "Boss Clinician" },
      offers: {
        "@type": "Offer",
        price: o.price.toFixed(2),
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: absoluteUrl(origin, checkoutHref(key)),
      },
    };
  };
  return [
    node("planner", "148-page digital business planner for mental health private practice owners, 2027 Edition (January–December).", `${IMG}/business-planner.webp`),
    node("tracker", "10-tab Google Sheets business tracker for private practice numbers, budgets and deadlines. Includes the Business Tracker Quick-Start Guide.", `${IMG}/business-tracker.webp`),
    node("bundle", "The Business Planner (2027 Edition) and the Business Tracker with its Quick-Start Guide, in one purchase.", `${IMG}/ceo-bundle.webp`),
  ];
}

function BuyButton({ offer, label, outline = false }: { offer: OfferKey; label: string; outline?: boolean }) {
  return (
    <Link className={outline ? "be-btn be-outline" : "be-btn"} to={checkoutHref(offer)} data-product={offer}>
      {label}
    </Link>
  );
}

function QuickStartNote() {
  return (
    <p className="be-notice">
      <strong>Included: {QUICK_START_TITLE}.</strong> {QUICK_START_DESCRIPTION}
    </p>
  );
}

const PLANNER_PDF = `${IMG}/boss-clinician-business-planner-preview.pdf`;
const TRACKER_PDF = `${IMG}/boss-clinician-business-tracker-preview.pdf`;

export default function BusinessEssentials() {
  const { origin } = useHeadContext();
  useHashScroll();
  return (
    <div className="be-page">
      <Seo
        title={SEO_TITLE}
        description={SEO_DESCRIPTION}
        canonicalPath={PATH}
        image={`${IMG}/business-essentials-og.jpg`}
        jsonLd={[
          ...productNodes(origin),
          faqPageNode(origin, PATH, FAQ),
          breadcrumbNode(origin, [{ name: "Home", path: "/" }, { name: "Resource Hub", path: "/resource-hub" }, { name: "Business Essentials", path: PATH }]),
        ]}
      />

      <section className="be-hero">
        <div className="be-wrap be-split be-hero-split">
          <div>
            <p className="be-eyebrow">Boss Clinician Business Essentials</p>
            <h1>Stop Just Owning a Practice. Start Running It Like a CEO.</h1>
            <p className="be-lead">You already have an EHR to manage your clients. Now get the tools to manage your business.</p>
            <p>Meet the Boss Clinician Business Planner &amp; Business Tracker — two ready-to-use digital tools designed specifically for mental health private practice owners. Know your numbers, stay ahead of deadlines and organize your business responsibilities without juggling multiple spreadsheets or building a system from scratch.</p>
            <p><strong>No complicated spreadsheet setup. No recurring subscription.</strong></p>
            <a className="be-btn" href="#shop">Shop Business Essentials</a>
            <p className="be-small">Starting at $37 · One-time purchase · Digital products</p>
          </div>
          <img alt="CEO Business Bundle: the Business Planner on a tablet beside the Business Tracker on a laptop" width={1672} height={941} src={`${IMG}/ceo-bundle.webp`} fetchPriority="high" />
        </div>
      </section>

      <div className="be-strip"><div className="be-wrap"><span>Designed by a clinician</span><span>Built for private practice</span><span>No recurring subscription</span></div></div>

      <section className="be-soft">
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">The business behind your clinical work</p>
            <h2>One practice shouldn’t need a dozen different spreadsheets.</h2>
            <p>You’re managing an entire business between therapy sessions. Sound familiar?</p>
          </div>
          <div className="be-scenes">
            <div className="be-scene"><strong>Month-end numbers</strong>Opening your EHR, bank account and spreadsheets to figure out what your practice actually earned.</div>
            <div className="be-scene"><strong>Professional deadlines</strong>Searching your inbox for credentialing updates or checking when your license and CEUs are due.</div>
            <div className="be-scene"><strong>Business priorities</strong>Trying to remember which administrative tasks are still outstanding after your last session.</div>
          </div>
          <div className="be-center" style={{ marginBottom: 0 }}>
            <p className="be-lead"><strong>You don’t need another monthly subscription. You need a system built for the business you actually own.</strong></p>
          </div>
        </div>
      </section>

      <section className="be-story">
        <div className="be-wrap be-split">
          <div className="be-photo"><img alt="Yvette Howard, LCSW, writing in a notebook at her desk" loading="lazy" width={1024} height={1536} src={`${IMG}/founder-desk.webp`} /></div>
          <div>
            <p className="be-eyebrow">Meet the founder</p>
            <h2>Built out of my own need. Created for yours.</h2>
            <p>I originally created this planner for myself. As a licensed clinical social worker and private practice owner, I needed somewhere to organize my business responsibilities, track my goals, stay on top of deadlines and make more intentional decisions.</p>
            <p>Traditional planners weren’t designed around the unique responsibilities of mental health professionals. So I created something that was.</p>
            <p>Now I’m sharing that industry-specific perspective with other clinicians who want to run their businesses with greater intention.</p>
            <p className="be-signature">Yvette Howard, LCSW<br />Founder, Boss Clinician</p>
          </div>
        </div>
      </section>

      <section className="be-lav" id="planner">
        <div className="be-wrap">
          <div className="be-split">
            <a className="be-preview-link" href={PLANNER_PDF} target="_blank" rel="noopener" aria-label="Open the watermarked Business Planner PDF preview (opens in a new tab)">
              <img alt="Business Planner 2027 Edition cover and hyperlinked index" className="be-graphic" width={1254} height={1254} loading="lazy" src={`${IMG}/business-planner.webp`} />
            </a>
            <div>
              <p className="be-eyebrow">01 / Plan your business</p>
              <h2>Boss Clinician Business Planner</h2>
              <p className="be-eyebrow be-edition">2027 Edition · January–December</p>
              <p className="be-lead">Your client appointments aren’t the only things that deserve a place on your calendar.</p>
              <p>148 interactive digital pages to organize your vision, priorities and business responsibilities throughout the year.</p>
              <ul className="be-features">
                <li>Annual vision and SMART goals — turn priorities into actionable plans.</li>
                <li>Daily, weekly and monthly planning; weekly CEO checklists.</li>
                <li>Monthly, quarterly and annual business checklists and reflections.</li>
                <li>Financial planning, monthly budgets and practice performance metrics.</li>
                <li>Licensure, credentialing and continuing education trackers.</li>
                <li>Marketing and content calendars, mindset and self-care check-ins.</li>
                <li>Hyperlinked navigation for easy access.</li>
              </ul>
              <div className="be-price">$37</div>
              <p className="be-small">One-time purchase · Future annual editions sold separately</p>
              <BuyButton offer="planner" label="Get the Business Planner" />
            </div>
          </div>
          <div className="be-inside">
            <a className="be-preview-link" href={PLANNER_PDF} target="_blank" rel="noopener" aria-label="Open the Business Planner sample pages (opens in a new tab)">
              <img alt="Six planner pages: annual goals, monthly planner, weekly checklist, budget, renewals and content calendar" className="be-graphic" width={1448} height={1086} loading="lazy" src={`${IMG}/inside-planner.webp`} />
            </a>
          </div>
        </div>
      </section>

      <section id="tracker">
        <div className="be-wrap">
          <div className="be-split">
            <div>
              <p className="be-eyebrow">02 / Track your business</p>
              <h2>Boss Clinician Business Tracker</h2>
              <h3>You Don’t Need a Business Degree to Understand Your Business.</h3>
              <p className="be-lead">Designed by a clinician, for clinicians.</p>
              <p>The Boss Clinician Business Tracker helps you organize your practice information without building complicated spreadsheets or figuring out formulas on your own.</p>
              <p>Simply enter your information, follow the beginner-friendly guidance, and start understanding what your business numbers are telling you.</p>
              <p><strong>Less guessing. More clarity. Better business decisions.</strong></p>
              <p>Make your own Google Sheets copy, set your practice name and year on the Start Here tab, and fill in the lavender input cells. The Dashboard summarizes what you enter, and color-coded reminders highlight approaching deadlines.</p>
              <ul className="be-features">
                <li><strong>Start Here &amp; Dashboard:</strong> Customize your settings and review essential metrics.</li>
                <li><strong>Checklists &amp; Tasks:</strong> Keep recurring responsibilities and projects visible.</li>
                <li><strong>Goals &amp; KPIs:</strong> Monitor goals, inquiries, clients, sessions and revenue.</li>
                <li><strong>Budget:</strong> Compare planned and actual income and expenses.</li>
                <li><strong>Renewals &amp; Payers:</strong> Track deadlines, credentialing and reimbursement rates.</li>
                <li><strong>Continuing Education:</strong> Monitor completed and required hours.</li>
              </ul>
              <QuickStartNote />
              <div className="be-price">$97</div>
              <p className="be-small">One-time purchase · 10 organized tabs · Quick-Start Guide included</p>
              <BuyButton offer="tracker" label="Get the Business Tracker" />
            </div>
            <a className="be-preview-link" href={TRACKER_PDF} target="_blank" rel="noopener" aria-label="Open the watermarked Business Tracker PDF preview (opens in a new tab)">
              <img alt="Business Tracker on a laptop showing the sample dashboard" className="be-graphic" width={1254} height={1254} loading="lazy" src={`${IMG}/business-tracker.webp`} />
            </a>
          </div>
          <div className="be-gallery">
            <figure>
              <a className="be-preview-link" href={TRACKER_PDF} target="_blank" rel="noopener" aria-label="Open the Business Tracker sample views (opens in a new tab)">
                <img alt="Six Business Tracker sample views including budgeting, KPIs and deadlines" className="be-graphic" width={1448} height={1086} loading="lazy" src={`${IMG}/tracker-features.webp`} />
              </a>
              <figcaption>Six of the business management views included in the Tracker.</figcaption>
            </figure>
            <figure>
              <a className="be-preview-link" href={TRACKER_PDF} target="_blank" rel="noopener" aria-label="Open the Business Tracker dashboard preview (opens in a new tab)">
                <img alt="Business Tracker dashboard close-up with sample settings and metrics" className="be-graphic" width={1672} height={941} loading="lazy" src={`${IMG}/dashboard-closeup.webp`} />
              </a>
              <figcaption>Sample dashboard settings, not actual practice results.</figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section className="be-soft" id="previews">
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">Take a closer look</p>
            <h2>See what’s inside before you buy.</h2>
            <p>Explore the limited, watermarked PDF previews. Both products are delivered digitally in your secure My Purchases library, with access and setup instructions.</p>
          </div>
          <div className="be-gallery">
            <a className="be-preview" href={PLANNER_PDF} target="_blank" rel="noopener">
              <img alt="Business Planner preview cover" width={1448} height={1086} loading="lazy" src={`${IMG}/planner-preview.webp`} />
              <span>Preview the Planner — 2027 Edition (PDF)</span>
            </a>
            <a className="be-preview" href={TRACKER_PDF} target="_blank" rel="noopener">
              <img alt="Business Tracker preview cover" width={1448} height={1086} loading="lazy" src={`${IMG}/tracker-preview.webp`} />
              <span>View the Tracker preview (PDF)</span>
            </a>
          </div>
        </div>
      </section>

      <section id="shop">
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">Better together</p>
            <h2>Plan with intention. Track with confidence.</h2>
            <p>Use the Planner to organize what you’re working toward and the Tracker to monitor your numbers, progress and deadlines. Choose the tools that fit your practice.</p>
          </div>
          <div className="be-options">
            <article className="be-option">
              <h3>Business Planner</h3>
              <p className="be-eyebrow be-edition">2027 Edition</p>
              <div className="be-price">$37</div>
              <p>148-page digital planner for your vision, priorities and responsibilities.</p>
              <BuyButton offer="planner" label="Get the Business Planner" outline />
            </article>
            <article className="be-option">
              <h3>Business Tracker</h3>
              <div className="be-price">$97</div>
              <p>10-tab Google Sheets system for your numbers, deadlines and performance. Includes the {QUICK_START_TITLE}.</p>
              <BuyButton offer="tracker" label="Get the Business Tracker" outline />
            </article>
            <article className="be-option be-featured">
              <p className="be-badge">Both products</p>
              <h3>CEO Business Bundle</h3>
              <div className="be-price">$117</div>
              <p className="be-save"><s>$134</s> combined individual price · Save $17</p>
              <p>The complete Business Planner (2027 Edition) and Business Tracker, plus the {QUICK_START_TITLE}. Two digital products, one payment.</p>
              <BuyButton offer="bundle" label="Get the CEO Business Bundle" />
            </article>
          </div>
          <img alt="Comparison of the Business Planner at $37, the Business Tracker at $97 and the CEO Business Bundle at $117" className="be-graphic be-compare" width={1448} height={1086} loading="lazy" src={`${IMG}/product-comparison.webp`} />
        </div>
      </section>

      <section className="be-lav">
        <div className="be-wrap be-split">
          <div>
            <p className="be-eyebrow">Made for practice owners</p>
            <h2>Is this right for you?</h2>
            <p>These tools are designed for mental health professionals who want a more organized approach to their practice finances, professional renewals, marketing and administration — whether starting, rebuilding or already established.</p>
            <p>They are self-guided digital resources, not coaching, clinical software or a substitute for professional advice.</p>
            <a className="be-btn" href="#shop">Choose your business tools</a>
          </div>
          <img alt="Yvette Howard wearing a female-owned business T-shirt" loading="lazy" width={1024} height={1536} src={`${IMG}/founder-business-tee.webp`} className="be-tee" />
        </div>
      </section>

      <section>
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">Good to know</p>
            <h2>Frequently asked questions</h2>
          </div>
          <div className="be-faq">
            {FAQ.map((item) => (
              <details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>
            ))}
          </div>
        </div>
      </section>

      <section className="be-close">
        <div className="be-wrap be-center">
          <p className="be-eyebrow">Your next CEO move</p>
          <h2>Your clients deserve a great clinician. Your business deserves a great CEO.</h2>
          <p>Know what your practice earned, which deadlines are approaching and what needs your attention next. Give the business you’ve worked so hard to build the structure it deserves.</p>
          <p><strong>Run your practice like the CEO you are.</strong></p>
          <BuyButton offer="bundle" label="Get your CEO Business Bundle — $117" />
          <p className="be-small">One payment. No recurring subscription.</p>
        </div>
      </section>

      <section className="be-legal">
        <div className="be-wrap">
          <p>Digital products only. No physical items or devices included.</p>
          <p>These resources are provided for educational and business organization purposes and are not substitutes for legal, financial, accounting or compliance advice. Users are responsible for verifying requirements applicable to their own practices.</p>
          <p><Link to="/terms">Terms of Use</Link> · <Link to="/privacy-policy">Privacy Policy</Link> · <a href="mailto:support@bossclinician.com">Contact support</a></p>
        </div>
      </section>
    </div>
  );
}
