import { scrollToSection } from "@/hooks/useHashScroll";
import { SiteThemeToggle } from "./SiteThemeToggle";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Container } from "@/components/ui/Container";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { NavDropdown } from "@/components/layout/NavDropdown";
import { isNavMenu, siteHeader, type NavEntry } from "@/content/siteChrome";
import { cn } from "@/lib/cn";
import { ShoppingCart } from "lucide-react";
import { readCart } from "@/lib/cart";
import { useMember } from "@/hooks/useMember";
import { warmPublicRoute } from "@/ssr/preload";

interface HeaderProps {
  /**
   * On the dark theme the header floats over the hero's own light field, so it
   * starts fully transparent and only materialises into glass once the page
   * scrolls. Light-theme routes always need the solid bar — white nav text on
   * a cream page is invisible.
   */
  transparentAtTop?: boolean;
}

export function Header({ transparentAtTop = false }: HeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const homeLinkRef = useRef<HTMLAnchorElement>(null);
  // One desktop dropdown, and one mobile section, open at a time, so both
  // live here rather than in the menus themselves.
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const location = useLocation();
  const findYourPath = () => {
    setOpen(false);
    if (location.pathname === "/") scrollToSection("offers", false);
  };
  const prefersReducedMotion = useReducedMotion();
  const [cartCount, setCartCount] = useState(0);
  // A signed-in member gets their account in place of Log In, on every public
  // page. `member` is null on the server and on the first client render (the
  // session is restored in an effect), so the markup hydrates as signed-out
  // and switches once the refresh settles.
  const { member } = useMember();
  // Read while rendering, not at module load: "Website text" edits these
  // objects in place (content/siteChrome.ts).
  const { menu: nav, actions: headerActions, brand } = siteHeader;
  const accountAction = member ? siteHeader.memberAction : headerActions.logIn;
  const mobileRows = mobileRowsFor(nav);
  useEffect(() => {
    const menu = siteHeader.menu.find((item) => isNavMenu(item) && item.label === openMenu);
    if (menu && isNavMenu(menu)) menu.items.forEach((item) => warmPublicRoute(item.to));
  }, [openMenu]);
  // The sheet shows every destination at once, so opening it warms all of them
  // rather than one section at a time.
  useEffect(() => {
    if (!open) return;
    for (const row of mobileRowsFor(siteHeader.menu)) if (row.to) warmPublicRoute(row.to);
  }, [open]);
  useEffect(() => {
    const refresh = () => setCartCount(readCart().length);
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("bossclinician-cart", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("bossclinician-cart", refresh);
    };
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
    setOpenMenu(null);
  }, [location.pathname]);

  // An open mobile sheet must not scroll the page behind it.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // The sheet locks page scrolling, so keyboard focus must stay in it until
  // it closes. Escape returns focus to the control that opened it.
  useEffect(() => {
    if (!open) return;
    const sheet = mobileMenuRef.current;
    const links = () => Array.from(
      sheet?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [],
    );
    links()[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        mobileMenuButtonRef.current?.focus();
      } else if (event.key === "Tab") {
        const items = links();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const desktop = window.matchMedia("(min-width: 1280px)");
    const closeOnDesktop = () => {
      if (desktop.matches) {
        setOpen(false);
        homeLinkRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      desktop.removeEventListener("change", closeOnDesktop);
    };
  }, [open]);

  const solid = scrolled || !transparentAtTop || open;

  return (
    <header
      onPointerOver={(event) => {
        const href = (event.target as Element).closest("a")?.getAttribute("href");
        if (href?.startsWith("/") && !href.startsWith("//")) warmPublicRoute(href.split(/[?#]/)[0]);
      }}
      onFocusCapture={(event) => {
        const href = (event.target as Element).closest("a")?.getAttribute("href");
        if (href?.startsWith("/") && !href.startsWith("//")) warmPublicRoute(href.split(/[?#]/)[0]);
      }}
      className={cn(
        "source-navigation sticky top-0 z-50 transition-[background-color,box-shadow,backdrop-filter] duration-500 ease-luxe",
        // 0.8 alpha let bright headings ghost through the bar as they scrolled
        // under it. 0.94 keeps the glass read while staying legible on the dark
        // theme; the blur does the rest of the work.
        solid
          ? "border-b border-white/[0.07] bg-night-deep/[0.94] backdrop-blur-xl backdrop-saturate-150"
          : "border-b border-transparent bg-transparent",
        scrolled && "shadow-[0_18px_50px_-20px_rgba(0,0,0,0.9)]",
      )}
    >
      {/* Foil hairline along the bottom edge — the one piece of gold in the
          chrome, and what makes the bar read as trim rather than a border. */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-x-0 bottom-0 h-px bg-rule-gold transition-opacity duration-500",
          solid ? "opacity-45" : "opacity-0",
        )}
      />

      <Container className="flex h-[68px] items-center justify-between gap-3 sm:gap-6">
        <Link
          ref={homeLinkRef}
          to="/"
          className="group relative shrink-0 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold font-display text-[1.32rem] max-[359px]:text-[1.15rem] font-bold leading-[1.05] tracking-[0.03em] text-white"
          onClick={() => setOpen(false)}
        >
          {`${brand.name} `}<em className="text-foil italic">{brand.nameAccent}</em>
          <span className="mt-1 block font-body text-[0.52rem] font-bold not-italic uppercase tracking-[0.26em] max-[359px]:hidden sm:tracking-[0.34em] text-gold/70 transition-colors duration-300 group-hover:text-gold">
            {brand.tagline}
          </span>
        </Link>

        {/* About, then everything you can join, then everything you can read
            or learn from, then Retreats and the Blog as plain links. The bar
            still starts at xl (below that, including a laptop browser zoomed
            in, the menu button carries everything) and the labels stay on one
            line; the gap is a step tighter at xl so the fifth item fits beside
            the account link and Book A Call at 1280px. */}
        <nav className="hidden items-center gap-4 xl:flex 2xl:gap-8" aria-label="Primary">
          {nav.map((item, index) =>
            isNavMenu(item) ? (
              <NavDropdown
                key={item.label}
                menu={item}
                open={openMenu === item.label}
                onOpenChange={(next) =>
                  // A late close from menu A (its hover grace period) must not
                  // shut menu B, which has opened in the meantime.
                  setOpenMenu((current) =>
                    next ? item.label : current === item.label ? null : current,
                  )
                }
                // Only a menu sitting last in the bar can reach the right edge.
                align={index === nav.length - 1 ? "end" : "center"}
              />
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "group relative whitespace-nowrap py-1 text-[0.75rem] font-medium uppercase tracking-[0.08em] transition-colors duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold",
                    isActive ? "text-white" : "text-white/55 hover:text-white",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {item.label}
                    <span
                      aria-hidden
                      className={cn(
                        "absolute -bottom-0.5 left-0 h-px w-full origin-center bg-rule-gold transition-transform duration-500 ease-luxe",
                        isActive ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100",
                      )}
                    />
                  </>
                )}
              </NavLink>
            ),
          )}
        </nav>

        <div className="flex items-center gap-1 sm:gap-4">
          <Link to="/cart" aria-label={`Cart (${cartCount} items)`} className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gold hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
            <ShoppingCart className="size-5" />
            {cartCount > 0 && <span className="absolute right-0 top-0 rounded-full bg-gold px-1.5 text-xs font-bold text-night-deep">{cartCount}</span>}
          </Link>
          <SiteThemeToggle />
          {/* Members sign in from the marketing header, as on the source site.
              A text link, not a second button: the bar has ONE primary action,
              Book A Call — the call to action bossclinician.com's own header
              carries. Work With Me is the dropdown in the bar and must not
              appear twice; the pill used to repeat it. */}
          <Link
            to={accountAction.to}
            className="hidden whitespace-nowrap py-2 text-[0.75rem] font-medium uppercase tracking-[0.08em] text-white/55 transition-colors duration-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold xl:inline-flex"
          >
            {accountAction.label}
          </Link>
          <div className="hidden xl:block">
            <LuxeButton
              to={headerActions.findYourPath.to}
              onClick={findYourPath}
              variant="foil"
              size="sm"
              className="whitespace-nowrap"
            >
              {headerActions.findYourPath.label}
            </LuxeButton>
          </div>

          <button
            ref={mobileMenuButtonRef}
            type="button"
            className="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold xl:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            <span className="relative block h-4 w-6">
              <span
                className={cn(
                  "absolute left-0 top-0 h-px w-6 bg-gold transition-transform duration-300 ease-luxe",
                  open && "translate-y-[7px] rotate-45",
                )}
              />
              <span
                className={cn(
                  "absolute left-0 top-[7px] h-px w-6 bg-white transition-opacity duration-300",
                  open && "opacity-0",
                )}
              />
              <span
                className={cn(
                  "absolute left-0 top-[14px] h-px w-6 bg-gold transition-transform duration-300 ease-luxe",
                  open && "-translate-y-[7px] -rotate-45",
                )}
              />
            </span>
          </button>
        </div>
      </Container>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={mobileMenuRef}
            id="mobile-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
            transition={{ duration: prefersReducedMotion ? 0.12 : 0.35, ease: [0.22, 1, 0.36, 1] }}
            // The sheet's background must be FULLY opaque. At 95% alpha the
            // hero headline behind it stayed plainly legible through the nav
            // items: on a near-black surface the eye is dark-adapted, so a 5%
            // leak of near-white text is a ~19/255 ghost against a 6/255 field
            // — obvious, where the same leak on a light theme would vanish.
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-68px)] overflow-y-auto border-t border-white/[0.07] bg-night-deep xl:hidden"
          >
            <Container as="nav" aria-label="Mobile" className="flex flex-col py-2">
              {mobileRows.map((row, index) => (
                <Fragment key={row.key}>
                  {/* A hairline between rows, but never between a group
                      heading and the first item it introduces. */}
                  {index > 0 && mobileRows[index - 1].kind !== "heading" && (
                    <div aria-hidden className="rule-faint" />
                  )}
                  {row.kind === "heading" ? (
                    row.to ? (
                      <Link
                        to={row.to}
                        onClick={() => setOpen(false)}
                        className={cn(MOBILE_HEADING, "transition-colors hover:text-gold")}
                      >
                        {row.label}
                      </Link>
                    ) : (
                      <p className={MOBILE_HEADING}>{row.label}</p>
                    )
                  ) : (
                    <NavLink
                      to={row.to}
                      onClick={() => setOpen(false)}
                      className={({ isActive }) =>
                        cn(MOBILE_ITEM, isActive ? "text-gold" : "text-white hover:text-gold")
                      }
                    >
                      {row.label}
                    </NavLink>
                  )}
                </Fragment>
              ))}
              <div aria-hidden className="rule-faint" />

              {/* Work With Me is already the group heading above (it links to
                  the programs page), so the sheet's primary action is the one
                  the desktop bar carries: Find Your Path. */}
              <LuxeButton
                to={headerActions.findYourPath.to}
                variant="foil"
                size="md"
                className="mt-6 w-full"
                onClick={findYourPath}
              >
                {headerActions.findYourPath.label}
              </LuxeButton>
              <LuxeButton
                to={accountAction.to}
                variant="outline"
                size="md"
                className="mt-3 w-full"
                onClick={() => setOpen(false)}
              >
                {accountAction.label}
              </LuxeButton>
            </Container>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

/** One line of the mobile sheet: a destination, or the gold label over a group. */
type MobileRow =
  | { kind: "heading"; key: string; label: string; to?: string }
  | { kind: "link"; key: string; label: string; to: string };

/**
 * The phone menu as the source site lists it: ONE flat list, every destination
 * visible the moment the sheet opens, with gold group labels rather than
 * accordions. There is no hover on touch and nothing here is long enough to
 * need collapsing, so a disclosure only added a tap between a visitor and the
 * page they came for. A group label that has an overview page of its own links
 * to it; the desktop bar keeps its dropdowns, where the label must stay a
 * button because it owns a panel.
 */
// Identity, not wording, picks out these two entries: both can be renamed.
const LEARN_MENU = siteHeader.menu.find((entry) => isNavMenu(entry) && entry.items.some((item) => item.to === "/club"));
const COURSES_LINK = siteHeader.menu.find((entry) => !isNavMenu(entry) && entry.to === "/courses");

function mobileRowsFor(nav: NavEntry[]): MobileRow[] {
  const { learnHeading, exploreHeading } = siteHeader.mobile;
  return nav.flatMap((entry, position): MobileRow[] =>
    isNavMenu(entry)
      ? [
          { kind: "heading", key: `group:${position}`, label: entry === LEARN_MENU ? learnHeading : entry.label, to: entry.to },
          ...entry.items.map(
            (item, index): MobileRow => ({ kind: "link", key: `${position}:${index}`, label: item.label, to: item.to }),
          ),
        ]
      : [...(entry === COURSES_LINK ? [{ kind: "heading" as const, key: "explore", label: exploreHeading }] : []), { kind: "link", key: `${position}`, label: entry.label, to: entry.to }],
  );
}

/** Centred, letterspaced caps — the source menu's type, in this site's scale. */
const MOBILE_ITEM =
  "flex min-h-[56px] items-center justify-center px-4 text-center font-body text-[0.8rem] font-semibold uppercase leading-[1.5] tracking-[0.16em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gold";

const MOBILE_HEADING =
  "flex min-h-[44px] items-center justify-center px-4 pb-1 pt-5 text-center font-body text-[0.6rem] font-bold uppercase leading-[1.6] tracking-[0.28em] text-gold/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gold";
