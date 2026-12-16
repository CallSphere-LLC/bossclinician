import { Link, useLocation } from "react-router";
import { Container } from "@/components/ui/Container";
import { Aurora } from "@/components/luxe/Aurora";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { siteFooter as footer, type FooterNextStep, type NavMenuFooterLink } from "@/content/siteChrome";
import { cn } from "@/lib/cn";
import { openCookiePreferences } from "@/lib/consent";

/** Read after a link's text for links that open a new tab. */
function NewTab() {
  return <span className="sr-only">{footer.newTab}</span>;
}

function FooterNextStepBlock({ step }: { step: FooterNextStep }) {
  return (
    <div className="mt-8 max-w-sm">
      {step.heading && <p className="text-sm font-semibold text-white">{step.heading}</p>}
      {step.body && <p className="mt-1 text-sm leading-[1.8] text-white/70">{step.body}</p>}
      <div className={cn("flex flex-col items-start gap-1", (step.heading || step.body) && "mt-4")}>
        <NextStepLink link={step.primary} primary />
        {step.secondary && <NextStepLink link={step.secondary} />}
      </div>
    </div>
  );
}

const columnHeading =
  "mb-6 text-[0.6rem] font-bold uppercase tracking-[0.26em] text-gold/70";
/**
 * Footer links measured 18px tall — a stack of sub-thumb-sized targets is the
 * worst tap area on the page. The padding lives on the link (not as negative
 * margin on a tight list): pulling the hit box outward with `-my-*` would make
 * adjacent links' tap areas overlap, which trades a small target for a
 * mis-targeted one. Padding plus a smaller `space-y` gets ~38px of target with
 * a clean 4px gutter between them.
 */
const columnLink =
  "block py-2.5 text-sm text-white/70 transition-colors duration-300 hover:text-gold focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";

/**
 * Where the newsletter signup used to sit (sheet row 245, 21 Nov 2026): a next
 * step instead of an email field. The Club, Lounge and retreat pages carry
 * their own button; every other page points to the practice quiz.
 */
const NEXT_STEP_BY_PATH: Record<string, keyof typeof footer.nextStep> = {
  "/club": "club",
  "/lounge": "lounge",
  "/retreats": "retreats",
};

function nextStepFor(pathname: string): FooterNextStep {
  const path = pathname.replace(/\/$/, "") || "/";
  const steps: Record<string, FooterNextStep> = footer.nextStep;
  return steps[NEXT_STEP_BY_PATH[path] ?? "general"];
}

function NextStepLink({ link, primary }: { link: NavMenuFooterLink; primary?: boolean }) {
  if (!primary) {
    return link.to !== undefined ? (
      <Link to={link.to} className={cn(columnLink, "inline-block")}>{link.label}</Link>
    ) : (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={cn(columnLink, "inline-block")}>
        {link.label}
        <NewTab />
      </a>
    );
  }
  return link.to !== undefined ? (
    <LuxeButton variant="glass" size="sm" to={link.to}>{link.label}</LuxeButton>
  ) : (
    <LuxeButton variant="glass" size="sm" href={link.href}>{link.label}</LuxeButton>
  );
}

export function Footer() {
  const { pathname } = useLocation();
  // A footer link to the page already on screen changes no route, so Layout's
  // scroll-to-top never fires and the click looked dead (the Boardroom link on
  // /boardroom). Take the reader to the top of the page they asked for.
  const toTopIfCurrent = (to: string) => () => {
    if (to === pathname) window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer className="relative isolate overflow-hidden bg-night-deep" aria-label="Site footer">
      {/* Foil trim along the top edge, then a low-intensity light field. The
          footer is the page's last frame — flat black here undoes the depth
          every section above it just built. */}
      <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-rule-gold opacity-40" />
      <Aurora tone="plum" intensity={0.35} />

      <Container className="relative z-[1] grid gap-12 py-14 sm:py-16 lg:gap-14 lg:py-16 2xl:py-24 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <p className="font-display text-2xl font-bold leading-[1.05] text-white">
            {`${footer.brand.name} `}<em className="text-foil italic">{footer.brand.nameAccent}</em>
          </p>
          <p className="mt-2 text-[0.62rem] font-bold uppercase tracking-[0.3em] text-gold/75">
            {footer.brandTagline}
          </p>
          <p className="mt-6 max-w-sm text-sm leading-[1.8] text-white/70">
            {footer.tagline}
          </p>
          <FooterNextStepBlock step={nextStepFor(pathname)} />
        </div>

        <div>
          <h3 className={columnHeading}>{footer.headings.explore}</h3>
          <ul className="space-y-1">
            {footer.exploreLinks.map((item) => (
              <li key={item.label}>
                <Link to={item.to} onClick={toTopIfCurrent(item.to)} className={columnLink}>
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className={columnHeading}>{footer.headings.resources}</h3>
          <ul className="space-y-1">
            {footer.resourceLinks.map((item) => (
              <li key={item.label}>
                <Link to={item.to} onClick={toTopIfCurrent(item.to)} className={columnLink}>
                  {item.label}
                </Link>
              </li>
            ))}

          </ul>
        </div>

        <div>
          <h3 className={columnHeading}>{footer.headings.connect}</h3>
          <ul className="space-y-1">
            <li>
              <a href={`mailto:${footer.contactEmail}`} className={cn(columnLink, "break-all")}>
                {footer.contactEmail}
              </a>
            </li>
            <li>
              <a
                href={footer.instagram}
                target="_blank"
                rel="noopener noreferrer"
                className={columnLink}
              >
                {`${footer.social.instagram} `}{footer.instagramHandle}
                <NewTab />
              </a>
            </li>
            <li>
              <a
                href={footer.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className={columnLink}
              >
                {footer.social.facebook}
                <NewTab />
              </a>
            </li>
            <li>
              <a
                href={footer.threads}
                target="_blank"
                rel="noopener noreferrer"
                className={columnLink}
              >
                {footer.social.threads}
                <NewTab />
              </a>
            </li>
            <li>
              <a
                href={footer.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                className={columnLink}
              >
                {footer.social.linkedin}
                <NewTab />
              </a>
            </li>
            <li>
              <a
                href={footer.tiktok}
                target="_blank"
                rel="noopener noreferrer"
                className={columnLink}
              >
                {`${footer.social.tiktok} `}{footer.tiktokHandle}
                <NewTab />
              </a>
            </li>
          </ul>
        </div>
      </Container>

      <div className="relative z-[1] border-t border-white/[0.06]">
        <Container className="flex flex-col-reverse items-start justify-between gap-4 py-8 text-xs text-white/60 sm:flex-row sm:items-center">
          {/* UTC on both sides of the handoff. The page is rendered on a server
              running UTC and hydrated in the reader's own zone, so a local year
              would disagree with itself for the few hours either side of New
              Year when the two calendars have not yet met. */}
          <p>
            &copy; {new Date().getUTCFullYear()}{` ${footer.copyright}`}
          </p>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-7 gap-y-2">
            {footer.legalLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="inline-block py-2 text-[0.78rem] text-white/60 transition-colors duration-300 hover:text-gold/80 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
              >
                {link.label}
              </Link>
            ))}
            {pathname.replace(/\/$/, "") === "/retreats" && (
              <Link to={footer.retreatTerms.to} className="inline-block py-2 text-[0.78rem] text-white/60 transition-colors duration-300 hover:text-gold/80 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
                {footer.retreatTerms.label}
              </Link>
            )}
            {/* Reopens the cookie panel (components/consent/CookieConsent.tsx). */}
            <button
              type="button"
              onClick={openCookiePreferences}
              className="inline-block py-2 text-[0.78rem] text-white/60 transition-colors duration-300 hover:text-gold/80 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              {footer.cookiePreferences}
            </button>
          </nav>
        </Container>
      </div>
    </footer>
  );
}
