import { Link } from "react-router";
import { Seo } from "@/components/Seo";
import { useHeadContext } from "@/ssr/context";
import { useHashScroll } from "@/hooks/useHashScroll";
import { absoluteUrl, breadcrumbNode, faqPageNode } from "@/seo/schema";
import type { JsonLdNode } from "@/seo/types";
import { businessEssentials } from "@/content/businessEssentials";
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

/** Kept as exports for callers that read the guide's words directly. */
export const QUICK_START_TITLE = businessEssentials.quickStart.title;
export const QUICK_START_DESCRIPTION = businessEssentials.quickStart.description;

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
  const { quickStart } = businessEssentials;
  return (
    <p className="be-notice">
      <strong>{quickStart.includedLabel}{quickStart.title}.</strong> {quickStart.description}
    </p>
  );
}

const PLANNER_PDF = `${IMG}/boss-clinician-business-planner-preview.pdf`;
const TRACKER_PDF = `${IMG}/boss-clinician-business-tracker-preview.pdf`;

/** The two Tracker gallery images, in the order of `tracker.gallery` in the content file. */
const TRACKER_GALLERY = [
  { src: `${IMG}/tracker-features.webp`, width: 1448, height: 1086 },
  { src: `${IMG}/dashboard-closeup.webp`, width: 1672, height: 941 },
] as const;


export default function BusinessEssentials() {
  const { origin } = useHeadContext();
  useHashScroll();
  const { seo, quickStart, hero, strip, problem, founder, planner, tracker, previews, shop, fit, faq, close, legal } = businessEssentials;
  return (
    <div className="be-page">
      <Seo
        title={seo.title}
        description={seo.description}
        canonicalPath={PATH}
        image={`${IMG}/business-essentials-og.jpg`}
        jsonLd={[
          ...productNodes(origin),
          faqPageNode(origin, PATH, faq.items),
          breadcrumbNode(origin, [{ name: "Home", path: "/" }, { name: "Resource Hub", path: "/resource-hub" }, { name: "Business Essentials", path: PATH }]),
        ]}
      />

      <section className="be-hero">
        <div className="be-wrap be-split be-hero-split">
          <div>
            <p className="be-eyebrow">{hero.eyebrow}</p>
            <h1>{hero.title}</h1>
            <p className="be-lead">{hero.lede}</p>
            <p>{hero.body}</p>
            <p><strong>{hero.emphasis}</strong></p>
            <a className="be-btn" href={hero.ctaHref}>{hero.cta}</a>
            <p className="be-small">{hero.note}</p>
          </div>
          <img alt={hero.imageAlt} width={1672} height={941} src={`${IMG}/ceo-bundle.webp`} fetchPriority="high" />
        </div>
      </section>

      <div className="be-strip"><div className="be-wrap">{strip.map((item, i) => <span key={i}>{item}</span>)}</div></div>

      <section className="be-soft">
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">{problem.eyebrow}</p>
            <h2>{problem.title}</h2>
            <p>{problem.intro}</p>
          </div>
          <div className="be-scenes">
            {problem.scenes.map((scene, i) => (
              <div key={i} className="be-scene"><strong>{scene.title}</strong>{scene.body}</div>
            ))}
          </div>
          <div className="be-center" style={{ marginBottom: 0 }}>
            <p className="be-lead"><strong>{problem.closing}</strong></p>
          </div>
        </div>
      </section>

      <section className="be-story">
        <div className="be-wrap be-split">
          <div className="be-photo"><img alt={founder.imageAlt} loading="lazy" width={1024} height={1536} src={`${IMG}/founder-desk.webp`} /></div>
          <div>
            <p className="be-eyebrow">{founder.eyebrow}</p>
            <h2>{founder.title}</h2>
            {founder.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
            <p className="be-signature">{founder.signatureName}<br />{founder.signatureRole}</p>
          </div>
        </div>
      </section>

      <section className="be-lav" id="planner">
        <div className="be-wrap">
          <div className="be-split">
            <a className="be-preview-link" href={PLANNER_PDF} target="_blank" rel="noopener" aria-label={planner.previewAria}>
              <img alt={planner.imageAlt} className="be-graphic" width={1254} height={1254} loading="lazy" src={`${IMG}/business-planner.webp`} />
            </a>
            <div>
              <p className="be-eyebrow">{planner.eyebrow}</p>
              <h2>{planner.title}</h2>
              <p className="be-eyebrow be-edition">{planner.edition}</p>
              <p className="be-lead">{planner.lede}</p>
              <p>{planner.body}</p>
              <ul className="be-features">
                {planner.features.map((item, i) => <li key={i}>{item}</li>)}
              </ul>
              <div className="be-price">{planner.price}</div>
              <p className="be-small">{planner.note}</p>
              <BuyButton offer="planner" label={planner.cta} />
            </div>
          </div>
          <div className="be-inside">
            <a className="be-preview-link" href={PLANNER_PDF} target="_blank" rel="noopener" aria-label={planner.insideAria}>
              <img alt={planner.insideAlt} className="be-graphic" width={1448} height={1086} loading="lazy" src={`${IMG}/inside-planner.webp`} />
            </a>
          </div>
        </div>
      </section>

      <section id="tracker">
        <div className="be-wrap">
          <div className="be-split">
            <div>
              <p className="be-eyebrow">{tracker.eyebrow}</p>
              <h2>{tracker.title}</h2>
              <h3>{tracker.subtitle}</h3>
              <p className="be-lead">{tracker.lede}</p>
              {tracker.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
              <p><strong>{tracker.emphasis}</strong></p>
              <p>{tracker.setup}</p>
              <ul className="be-features">
                {tracker.features.map((item, i) => <li key={i}><strong>{item.label}</strong>{` ${item.text}`}</li>)}
              </ul>
              <QuickStartNote />
              <div className="be-price">{tracker.price}</div>
              <p className="be-small">{tracker.note}</p>
              <BuyButton offer="tracker" label={tracker.cta} />
            </div>
            <a className="be-preview-link" href={TRACKER_PDF} target="_blank" rel="noopener" aria-label={tracker.previewAria}>
              <img alt={tracker.imageAlt} className="be-graphic" width={1254} height={1254} loading="lazy" src={`${IMG}/business-tracker.webp`} />
            </a>
          </div>
          <div className="be-gallery">
            {tracker.gallery.map((item, i) => (
              <figure key={i}>
                <a className="be-preview-link" href={TRACKER_PDF} target="_blank" rel="noopener" aria-label={item.aria}>
                  <img alt={item.alt} className="be-graphic" width={TRACKER_GALLERY[i]?.width} height={TRACKER_GALLERY[i]?.height} loading="lazy" src={TRACKER_GALLERY[i]?.src} />
                </a>
                <figcaption>{item.caption}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <section className="be-soft" id="previews">
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">{previews.eyebrow}</p>
            <h2>{previews.title}</h2>
            <p>{previews.body}</p>
          </div>
          <div className="be-gallery">
            <a className="be-preview" href={PLANNER_PDF} target="_blank" rel="noopener">
              <img alt={previews.plannerAlt} width={1448} height={1086} loading="lazy" src={`${IMG}/planner-preview.webp`} />
              <span>{previews.plannerLabel}</span>
            </a>
            <a className="be-preview" href={TRACKER_PDF} target="_blank" rel="noopener">
              <img alt={previews.trackerAlt} width={1448} height={1086} loading="lazy" src={`${IMG}/tracker-preview.webp`} />
              <span>{previews.trackerLabel}</span>
            </a>
          </div>
        </div>
      </section>

      <section id="shop">
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">{shop.eyebrow}</p>
            <h2>{shop.title}</h2>
            <p>{shop.body}</p>
          </div>
          <div className="be-options">
            <article className="be-option">
              <h3>{shop.planner.title}</h3>
              <p className="be-eyebrow be-edition">{shop.planner.edition}</p>
              <div className="be-price">{shop.planner.price}</div>
              <p>{shop.planner.body}</p>
              <BuyButton offer="planner" label={shop.planner.cta} outline />
            </article>
            <article className="be-option">
              <h3>{shop.tracker.title}</h3>
              <div className="be-price">{shop.tracker.price}</div>
              <p>{shop.tracker.bodyBefore}{quickStart.title}{shop.tracker.bodyAfter}</p>
              <BuyButton offer="tracker" label={shop.tracker.cta} outline />
            </article>
            <article className="be-option be-featured">
              <p className="be-badge">{shop.bundle.badge}</p>
              <h3>{shop.bundle.title}</h3>
              <div className="be-price">{shop.bundle.price}</div>
              <p className="be-save"><s>{shop.bundle.wasPrice}</s>{` ${shop.bundle.saving}`}</p>
              <p>{shop.bundle.bodyBefore}{quickStart.title}{shop.bundle.bodyAfter}</p>
              <BuyButton offer="bundle" label={shop.bundle.cta} />
            </article>
          </div>
          <img alt={shop.compareAlt} className="be-graphic be-compare" width={1448} height={1086} loading="lazy" src={`${IMG}/product-comparison.webp`} />
        </div>
      </section>

      <section className="be-lav">
        <div className="be-wrap be-split">
          <div>
            <p className="be-eyebrow">{fit.eyebrow}</p>
            <h2>{fit.title}</h2>
            {fit.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
            <a className="be-btn" href={fit.ctaHref}>{fit.cta}</a>
          </div>
          <img alt={fit.imageAlt} loading="lazy" width={1024} height={1536} src={`${IMG}/founder-business-tee.webp`} className="be-tee" />
        </div>
      </section>

      <section>
        <div className="be-wrap">
          <div className="be-center">
            <p className="be-eyebrow">{faq.eyebrow}</p>
            <h2>{faq.title}</h2>
          </div>
          <div className="be-faq">
            {faq.items.map((item, i) => (
              <details key={i}><summary>{item.q}</summary><p>{item.a}</p></details>
            ))}
          </div>
        </div>
      </section>

      <section className="be-close">
        <div className="be-wrap be-center">
          <p className="be-eyebrow">{close.eyebrow}</p>
          <h2>{close.title}</h2>
          <p>{close.body}</p>
          <p><strong>{close.emphasis}</strong></p>
          <BuyButton offer="bundle" label={close.cta} />
          <p className="be-small">{close.note}</p>
        </div>
      </section>

      <section className="be-legal">
        <div className="be-wrap">
          {legal.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
          <p><Link to={legal.termsHref}>{legal.termsLabel}</Link> · <Link to={legal.privacyHref}>{legal.privacyLabel}</Link> · <a href={legal.supportHref}>{legal.supportLabel}</a></p>
        </div>
      </section>
    </div>
  );
}
