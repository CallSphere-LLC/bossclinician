import { Link } from "react-router";
import { Seo } from "@/components/Seo";
import {
  plainHeadline,
  splitHeadline,
  linkInBioTrackLabel,
  type LinkInBioDesign,
  trackLinkInBioClick,
  type PublicLinkInBioButton,
} from "@/lib/linkInBioPublic";
// Both inlined for the same reason as the classic page: a lazy route's CSS
// chunk is not linked into the server render.
import baseCss from "./linkInBio.css?inline";
import v2Css from "./linkInBioV2.css?inline";
import { LINK_IN_BIO_AVATAR, LINK_IN_BIO_LOGO, LINK_IN_BIO_POLICIES, LINK_IN_BIO_SEO, LINK_IN_BIO_SOCIALS } from "./linkInBioShared";

/**
 * /link-in-bio v2 (Yvette, 16 Dec 2026): headshot, name, handle, one headline,
 * then her buttons from Admin > Website > Link in bio (migration 291), then
 * socials and policies. No bio, testimonials, credentials or stage copy.
 *
 * Shown on the live page only once published; before that, only at
 * ?preview=v2, which is noindex.
 */
export default function LinkInBioV2({
  headline,
  design = "v2",
  buttons,
  noindex,
}: {
  headline: string;
  design?: LinkInBioDesign;
  buttons: PublicLinkInBioButton[];
  noindex: boolean;
}) {
  const year = new Date().getFullYear();
  return (
    <div className={`lib-page lib-v2${design === "v3" ? " lib-v3" : ""}`} data-media-surface>
      <Seo title={LINK_IN_BIO_SEO.title} description={plainHeadline(headline) || LINK_IN_BIO_SEO.description} image={LINK_IN_BIO_SEO.image} noindex={noindex} />
      <style dangerouslySetInnerHTML={{ __html: baseCss + v2Css }} />

      <div className="lib-wrap">
        <div className="lib-profile">
          <div className="lib-avatar">
            <img src={LINK_IN_BIO_AVATAR.src} alt={LINK_IN_BIO_AVATAR.alt} width={96} height={96} decoding="async" />
          </div>
          <p className="lib-name">
            Hey, I’m Yvette Howard, <em>LCSW.</em>
          </p>
          <p className="lib-handle">@bossclinician</p>
          <h1 className="lib-v2-headline">
            {splitHeadline(headline).map((part, i) =>
              part.emphasis ? (
                <em key={i} className="lib-v2-em">
                  {part.text}
                </em>
              ) : (
                <span key={i}>{part.text}</span>
              ),
            )}
          </h1>
        </div>

        <div className="lib-v2-rule" aria-hidden />

        <nav aria-label="Links">
          <ul className="lib-v2-links">
            {buttons.map((button) => (
              <li key={button.id}>
                <LinkButton button={button} />
              </li>
            ))}
          </ul>
        </nav>

        <ul className="lib-social" aria-label="Social media">
          {LINK_IN_BIO_SOCIALS.map((s) => (
            <li key={s.href}>
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="lib-social-link">
                {s.label.replace(/^📷 /, "")}
              </a>
            </li>
          ))}
        </ul>

        <div className="lib-footer">
          <Link to="/" className="lib-logo" aria-label="Boss Clinician home">
            <img src={LINK_IN_BIO_LOGO.src} alt={LINK_IN_BIO_LOGO.alt} width={92} height={45} decoding="async" />
          </Link>
          <p>© {year} Boss Clinician, LLC · Yvette Howard, LCSW</p>
          <nav aria-label="Policies" className="lib-policies">
            {LINK_IN_BIO_POLICIES.map((p) => (
              <Link key={p.to} to={p.to}>
                {p.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}

function LinkButton({ button }: { button: PublicLinkInBioButton }) {
  const className = `lib-v2-btn${button.featured ? " lib-v2-btn--featured" : ""}`;
  const content = (
    <>
      <span className="lib-v2-text">
        <span className="lib-v2-label">{button.label}</span>
        {button.description && <span className="lib-v2-desc">{button.description}</span>}
      </span>
      <svg className="lib-v2-arrow" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </>
  );
  const common = {
    className,
    "data-track": linkInBioTrackLabel(button),
    "data-link-id": button.id,
    onClick: () => trackLinkInBioClick(button),
  };
  // Site paths navigate in place; an https address is another site.
  return button.url.startsWith("/") ? (
    <Link to={button.url} {...common}>
      {content}
    </Link>
  ) : (
    <a href={button.url} target="_blank" rel="noopener noreferrer" {...common}>
      {content}
    </a>
  );
}
