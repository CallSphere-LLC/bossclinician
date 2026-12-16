import type { ReactNode } from "react";
import { motion } from "motion/react";
import { Link } from "react-router";
import { Seo } from "@/components/Seo";
import { GlassCard } from "@/components/luxe/GlassCard";
import { TestimonialVideo } from "@/components/luxe/TestimonialVideo";
import { LuxeButton, LuxePill } from "@/components/luxe/LuxeButton";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { GoldRule, Section, SectionTitle } from "@/components/luxe/Section";
import { RevealGroup, RevealItem } from "@/components/ui/Reveal";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { cn } from "@/lib/cn";
import { aboutPage } from "@/content/about";

const EASE_LUXE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const VIEWPORT = { once: true, margin: "-12% 0px -8% 0px" } as const;

/**
 * Paragraphs at or under this length are the narrative's punch lines — "You
 * cannot scale on top of a broken structure." — not body copy. Ranking them by
 * size and setting them in Playfair italic is what turns a wall of equal
 * paragraphs into a story with beats. Derived from the copy's own shape rather
 * than hand-tagged, so an edit upstream still lands in the right voice.
 */
const BEAT_MAX = 55;

type Surface = React.ComponentProps<typeof Section>["surface"];
type AuroraTone = React.ComponentProps<typeof Section>["aurora"];
type Accent = React.ComponentProps<typeof GlassCard>["accent"];

/** Card grids cycle the three brand accents in this order. */
const ACCENTS = ["green", "plum", "gold"] as const satisfies readonly Accent[];

/* ── Routes & outbound links ──────────────────────────────────────────────
   /offer-quiz has no counterpart on this site yet. It must NOT be an absolute
   bossclinician.com link: after the domain cutover that URL is this app, and
   the redirect map (migration 004) already sends /offer-quiz to
   /practice-quiz — so the link goes there directly, in the same tab. The
   Club and Lounge CTAs open their own programme pages; the Boardroom's goes
   to the application on its own page. */
const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;

const LINK_CLASS = cn(
  "rounded-sm text-orchid underline decoration-white/20 underline-offset-[5px]",
  "transition-colors duration-300 hover:text-gold hover:decoration-gold/60",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold",
);

/* ── Copy lives in @/content/about (editable from "Website text"); it is read
   inside render so a published edit reaches the page. ─────────────────── */

interface Win {
  text: string;
  link?: { phrase: string; href: string };
}

/** One rise recipe for the page; only the delay changes. */
function rise(reduce: boolean | null, delay: number) {
  return {
    initial: reduce ? false : { opacity: 0, y: 24 },
    whileInView: { opacity: 1, y: 0 },
    viewport: VIEWPORT,
    transition: { duration: 0.85, delay: reduce ? 0 : delay, ease: EASE_LUXE },
  };
}

export default function About() {
  const { seo, hero, featured, origin, leap, truth, shift, now, build, testimonial, personal, closing } = aboutPage;
  const NEWS5 = featured.news5;
  return (
    <>
      {/* The hero portrait is this page's share card. The sitewide Person node
          already names /about as Yvette's URL, so the page has no structured
          data left of its own to declare. */}
      <Seo
        title={seo.title}
        description={seo.description}
        image="/images/about/yvette-hero.jpg"
      />

      <LuxePageHero
        eyebrow={hero.eyebrow}
        title={hero.title}
        titleAccent={hero.titleAccent}
        lede={hero.lede}
        tone="violet"
        aside={
          <Portrait
            src="/images/about/yvette-hero.jpg"
            alt={hero.portraitAlt}
            width={898}
            height={1340}
          />
        }
        actions={
          <div className="flex w-full flex-col gap-7">
            <ul className="flex list-none flex-wrap gap-2 sm:gap-2.5">
              {hero.credentials.map((credential, i) => (
                <li key={credential}>
                  <LuxePill
                    accent={i === hero.credentials.length - 1 ? "gold" : "neutral"}
                    className="text-[0.7rem] tracking-[0.12em] sm:text-[0.64rem] sm:tracking-[0.16em]"
                  >
                    {credential}
                  </LuxePill>
                </li>
              ))}
            </ul>

            <div>
              <LuxeButton
                variant="foil"
                size="lg"
                to={hero.cta.href}
                className="w-full sm:w-auto"
              >
                {hero.cta.label}
              </LuxeButton>
            </div>
          </div>
        }
      />

      {/* ── Featured in ───────────────────────────────────────────────────── */}
      <Section surface="base" space="sm" aria-label="Featured in">
        <div className="text-center">
          <span className="eyebrow-luxe">{featured.eyebrow}</span>
          <RevealGroup
            as="ul"
            className="flex list-none flex-wrap items-center justify-center gap-x-8 gap-y-0 sm:gap-x-12"
          >
            {featured.items.map((item) => (
              <RevealItem as="li" key={item.label}>
                <a
                  href={item.href}
                  {...EXTERNAL}
                  className={cn(
                    "inline-flex min-h-[44px] items-center rounded-sm px-1 font-display text-[1.05rem] italic text-orchid-dim",
                    "transition-colors duration-300 hover:text-gold sm:text-[1.15rem]",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold",
                  )}
                >
                  {item.label}
                </a>
              </RevealItem>
            ))}
            <RevealItem as="li">
              {/* Text, not the station's logo; jumps to the clip below. */}
              <a
                href="#news5"
                className={cn(
                  "inline-flex min-h-[44px] items-center rounded-sm px-1 font-display text-[1.05rem] italic text-orchid-dim",
                  "transition-colors duration-300 hover:text-gold sm:text-[1.15rem]",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold",
                )}
              >
                {NEWS5.station}
              </a>
            </RevealItem>
          </RevealGroup>

          <div id="news5" className="mx-auto mt-10 max-w-3xl scroll-mt-24">
            <p className="copy-luxe text-pretty">
              <span className="font-semibold text-white">{NEWS5.station}:</span> {NEWS5.line}
            </p>
            <TestimonialVideo
              className="mt-6"
              src720={`${NEWS5.videoPath}-720.mp4`}
              src540={`${NEWS5.videoPath}-540.mp4`}
              poster={`${NEWS5.videoPath}-poster.jpg`}
              captions={NEWS5.captionsPath}
              title={`${NEWS5.station}: ${NEWS5.title}`}
            />
            <p className="mt-4 text-sm text-white/70">
              <span className="font-semibold text-white/90">{NEWS5.title}</span>
              <span aria-hidden> · </span>
              <span className="sr-only">, </span>
              {NEWS5.aired}
            </p>
          </div>
        </div>
      </Section>

      {/* ── The founder narrative, in four acts ──────────────────────────────
          Each act keeps its eyebrow + heading in a sticky left rail while its
          paragraphs scroll past — the magazine chapter-title device. */}
      <StoryAct
        eyebrow={origin.eyebrow}
        heading={origin.heading}
        body={origin.body}
        surface="raised"
        aurora="plum"
        auroraIntensity={0.32}
        dropCap
        portrait={
          <Portrait
            src="/images/about/yvette-early-career.jpg"
            alt={origin.portraitAlt}
            width={1050}
            height={1440}
          />
        }
      />

      <StoryAct
        eyebrow={leap.eyebrow}
        heading={leap.heading}
        body={leap.body}
        surface="base"
        aurora="violet"
        auroraIntensity={0.3}
        portrait={
          /* Two photographs, as on the original page. Side by side on desktop
             so the sticky rail stays shorter than the viewport; the gap keeps
             the frames' offset crop marks from colliding. */
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-6">
            <Portrait
              src="/images/about/yvette-leap.jpg"
              alt={leap.portraitAlts[0]}
              width={1080}
              height={1440}
            />
            <Portrait
              src="/images/about/yvette-pregnant.jpg"
              alt={leap.portraitAlts[1]}
              width={1080}
              height={1440}
            />
          </div>
        }
      />

      <StoryAct
        eyebrow={truth.eyebrow}
        heading={truth.heading}
        body={truth.body}
        surface="raised"
        aurora={false}
      >
        <RevealGroup
          as="ul"
          className="mt-8 grid list-none grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6"
        >
          {truth.platforms.map((platform, i) => (
            <RevealItem as="li" key={platform.name} className="h-full">
              <GlassCard
                accent={i === 0 ? "plum" : "gold"}
                className="flex h-full flex-col p-6 sm:p-7"
              >
                <h3 className="text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-gold sm:tracking-[0.2em]">
                  {platform.name}
                </h3>
                <div aria-hidden className="rule-faint mt-4 w-full" />
                <p className="copy-luxe mt-4 text-pretty text-sm">{platform.body}</p>
              </GlassCard>
            </RevealItem>
          ))}
        </RevealGroup>
      </StoryAct>

      <StoryAct
        eyebrow={shift.eyebrow}
        heading={shift.heading}
        body={shift.body}
        surface="base"
        aurora="gold"
        auroraIntensity={0.4}
        portrait={
          <Portrait
            src="/images/about/yvette-group-practice.jpg"
            alt={shift.portraitAlt}
            width={912}
            height={1294}
          />
        }
      >
        {/* `beatMax={0}` keeps this line as plain body copy: it is a lead-in to
            the list beneath it, not one of the narrative's punch lines. */}
        <Prose paragraphs={shift.leadIn} beatMax={0} className="mt-5 max-w-[62ch]" />

        <RevealGroup as="ul" className="mt-6 max-w-[62ch] list-none space-y-4">
          {shift.wins.map((win) => (
            <RevealItem as="li" key={win.text} className="flex items-start gap-3.5">
              <Check className="mt-[0.55rem] text-gold" />
              <span className="copy-luxe min-w-0 text-pretty text-sm">
                <WinText win={win} />
              </span>
            </RevealItem>
          ))}
        </RevealGroup>

        <Prose paragraphs={shift.close} className="mt-8 max-w-[62ch]" />
      </StoryAct>

      {/* ── Now ───────────────────────────────────────────────────────────── */}
      <Section
        surface="deep"
        space="lg"
        aurora="violet"
        auroraIntensity={0.85}
        aria-label="Now"
        containerClassName="text-center"
      >
        <SectionTitle
          align="center"
          eyebrow={now.eyebrow}
          title={now.title}
          className="max-w-4xl"
          titleClassName="text-[1.55rem] sm:text-[2rem] lg:text-[2.35rem]"
        />

        <Prose
          paragraphs={now.body}
          payoff
          className="mx-auto mt-8 max-w-[58ch] text-center"
        />

        <RevealGroup className="mx-auto mt-10 max-w-3xl">
          <RevealItem>
            <GlassCard
              accent="plum"
              spotlight={false}
              interactive={false}
              className="p-6 text-left sm:p-8"
            >
              <ul className="list-none space-y-4">
                {now.beliefs.map((belief) => (
                  <li key={belief} className="flex items-start gap-3.5">
                    <Diamond className="mt-[0.55rem] text-lilac" />
                    <span className="copy-luxe min-w-0 text-pretty text-sm">{belief}</span>
                  </li>
                ))}
              </ul>
            </GlassCard>
          </RevealItem>
        </RevealGroup>
      </Section>

      {/* ── What I help you build ─────────────────────────────────────────── */}
      <Section
        surface="base"
        space="md"
        aurora="green"
        auroraIntensity={0.35}
        aria-label="What I help you build"
      >
        <SectionTitle
          align="left"
          eyebrow={build.eyebrow}
          title={build.title}
          className="max-w-3xl"
          titleClassName="text-[1.7rem] sm:text-[2.1rem] lg:text-[2.5rem]"
        />

        <RevealGroup
          as="ul"
          className="mt-8 grid list-none grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:mt-10 lg:grid-cols-3"
        >
          {build.items.map((item, i) => (
            <RevealItem as="li" key={item.title} className="h-full">
              <GlassCard
                accent={ACCENTS[i % ACCENTS.length]}
                className="flex h-full flex-col p-6 sm:p-7"
              >
                <h3 className="text-[0.72rem] font-semibold uppercase leading-[1.6] tracking-[0.14em] text-gold sm:tracking-[0.18em]">
                  {item.title}
                </h3>
                <div aria-hidden className="rule-faint mt-4 w-full" />
                <p className="copy-luxe mt-4 text-pretty text-sm">{item.body}</p>
              </GlassCard>
            </RevealItem>
          ))}
        </RevealGroup>
      </Section>

      {/* ── What clinicians say ───────────────────────────────────────────── */}
      <Section
        surface="raised"
        space="md"
        aurora="plum"
        auroraIntensity={0.35}
        aria-label="What clinicians say"
        containerClassName="text-center"
      >
        <SectionTitle
          align="center"
          eyebrow={testimonial.eyebrow}
          title={testimonial.title}
          titleClassName="text-[1.7rem] sm:text-[2.1rem] lg:text-[2.5rem]"
        />

        <RevealGroup className="mx-auto mt-8 max-w-3xl">
          <RevealItem>
            <GlassCard
              as="figure"
              accent="gold"
              spotlight={false}
              interactive={false}
              className="p-6 text-left sm:p-9"
            >
              <p aria-hidden className="text-[1rem] tracking-[0.28em] text-gold">
                ★★★★★
              </p>

              <blockquote className="mt-5">
                <p className="text-pretty font-display text-[1.1rem] italic leading-[1.65] text-orchid sm:text-[1.25rem]">
                  {testimonial.quote}
                </p>
              </blockquote>

              <figcaption className="mt-7 flex items-center gap-4">
                <img
                  src="/images/about/testimonial-ashley-b.jpg"
                  alt={testimonial.name}
                  width={320}
                  height={400}
                  loading="lazy"
                  decoding="async"
                  className="h-14 w-14 shrink-0 rounded-full object-cover object-top ring-1 ring-gold/30"
                />
                <span className="min-w-0 text-sm font-semibold text-white">
                  {testimonial.name}
                </span>
              </figcaption>
            </GlassCard>
          </RevealItem>
        </RevealGroup>
      </Section>

      {/* ── A little personal ─────────────────────────────────────────────── */}
      <StoryAct
        eyebrow={personal.eyebrow}
        heading={personal.heading}
        body={personal.body}
        surface="base"
        aurora="mixed"
        auroraIntensity={0.5}
        portrait={
          <Portrait
            src="/images/about/yvette-personal.jpg"
            alt={personal.portraitAlt}
            width={1034}
            height={1288}
          />
        }
      >
        <div className="mt-10">
          <LuxeButton
            variant="foil"
            size="lg"
            to={personal.cta.href}
            className="w-full sm:w-auto"
          >
            {personal.cta.label}
          </LuxeButton>
        </div>
      </StoryAct>

      {/* ── Ready to build? ───────────────────────────────────────────────── */}
      <Section
        surface="deep"
        space="lg"
        aurora="mixed"
        auroraIntensity={1}
        aria-label="Ready to build?"
        containerClassName="text-center"
      >
        <SectionTitle
          align="center"
          eyebrow={closing.eyebrow}
          title={closing.title}
          className="max-w-3xl"
          titleClassName="text-[1.75rem] sm:text-[2.1rem] lg:text-[2.5rem]"
        />

        <ClosingCta />
      </Section>
    </>
  );
}

/* ── Narrative act ────────────────────────────────────────────────────── */

interface StoryActProps {
  eyebrow: string;
  heading: string;
  body: readonly string[];
  surface: Surface;
  aurora: AuroraTone;
  auroraIntensity?: number;
  dropCap?: boolean;
  /** Optional graded photograph pinned under the heading in the left rail. */
  portrait?: ReactNode;
  /** Extra blocks rendered under the prose in the reading column. */
  children?: ReactNode;
}

function StoryAct({
  eyebrow,
  heading,
  body,
  surface,
  aurora,
  auroraIntensity = 0.4,
  dropCap = false,
  portrait,
  children,
}: StoryActProps) {
  const reduce = useEntranceMotion();

  return (
    <Section
      surface={surface}
      space="md"
      aurora={aurora}
      auroraIntensity={auroraIntensity}
      aria-label={heading}
    >
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:gap-14">
        {/* `self-stretch` overrides the grid's `items-start` for this column
            only: a sticky child needs a containing block taller than itself,
            and a content-sized grid item gives it nowhere to travel. */}
        <div className="lg:self-stretch">
          <div className="lg:sticky lg:top-28">
            <motion.div {...rise(reduce, 0.04)}>
              <span className="eyebrow-luxe">{eyebrow}</span>
              <h2 className="text-balance font-display text-[1.6rem] font-medium leading-[1.16] text-white sm:text-[1.9rem] lg:text-[2.05rem]">
                {heading}
              </h2>
            </motion.div>

            <motion.div {...rise(reduce, 0.12)}>
              <GoldRule className="mt-6" />
            </motion.div>

            {portrait && (
              <motion.div
                {...rise(reduce, 0.2)}
                className="mx-auto mt-9 w-full max-w-[17rem] sm:max-w-xs lg:mt-10 lg:max-w-none"
              >
                {portrait}
              </motion.div>
            )}
          </div>
        </div>

        {/* One entrance per act rather than per paragraph: long-form reading
            should not have to wait on six separate observers. */}
        <motion.div {...rise(reduce, 0.16)}>
          <Prose paragraphs={body} dropCap={dropCap} className="max-w-[62ch]" />
          {children}
        </motion.div>
      </div>
    </Section>
  );
}

/* ── Prose ────────────────────────────────────────────────────────────── */

interface ProseProps {
  paragraphs: readonly string[];
  /** Foil drop cap on the first paragraph. Once per page, at the story's open. */
  dropCap?: boolean;
  /** Lift the final paragraph the way a beat is lifted — for closing lines. */
  payoff?: boolean;
  /** Length below which a paragraph is set as a beat. 0 disables lifting. */
  beatMax?: number;
  className?: string;
}

const BEAT_CLASS =
  "text-pretty py-1.5 font-display text-[1.15rem] italic leading-[1.6] text-orchid sm:text-[1.3rem]";

function Prose({
  paragraphs,
  dropCap = false,
  payoff = false,
  beatMax = BEAT_MAX,
  className,
}: ProseProps) {
  return (
    <div className={cn("space-y-5", className)}>
      {paragraphs.map((paragraph, i) => {
        const lifted =
          paragraph.length <= beatMax || (payoff && i === paragraphs.length - 1);

        if (lifted) {
          return (
            <p key={paragraph} className={BEAT_CLASS}>
              {paragraph}
            </p>
          );
        }

        return (
          <p key={paragraph} className="copy-luxe text-pretty">
            {dropCap && i === 0 ? (
              <>
                {/* Float, not ::first-letter: the cap is its own one-glyph box,
                    so the rest of the line stays in normal inline flow beside
                    it. The leading space of the remainder is trimmed because a
                    line box drops white space at its start — without that the
                    next word would sit flush against the cap. */}
                <span className="text-foil float-left mr-[0.1em] mt-1 font-display text-[3.25rem] font-medium leading-[0.8] sm:text-[3.5rem]">
                  {paragraph.slice(0, 1)}
                </span>
                {paragraph.slice(1).replace(/^\s+/, "")}
              </>
            ) : (
              paragraph
            )}
          </p>
        );
      })}
    </div>
  );
}

/** Splits a win at its linked phrase so the anchor keeps the line verbatim. */
function WinText({ win }: { win: Win }) {
  if (!win.link) return <>{win.text}</>;

  const at = win.text.indexOf(win.link.phrase);
  if (at < 0) return <>{win.text}</>;

  return (
    <>
      {win.text.slice(0, at)}
      <a href={win.link.href} {...EXTERNAL} className={LINK_CLASS}>
        {win.link.phrase}
      </a>
      {win.text.slice(at + win.link.phrase.length)}
    </>
  );
}

/* ── Portrait ─────────────────────────────────────────────────────────── */

/**
 * Preserve the original photograph colors.
 *
 * Deliberately motionless: every caller already wraps it in an animated
 * container whose `initial` is guarded by `useEntranceMotion`.
 */
function Portrait({
  src,
  alt,
  width,
  height,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
}) {
  return (
    <div className="relative isolate mx-auto w-full max-w-[17rem] sm:max-w-xs lg:max-w-none">
      {/* Plum bloom behind the frame. Without a light source of its own the
          portrait reads as a rectangle cut out of the page. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-8 -z-10 rounded-[2.5rem] blur-3xl"
        style={{
          background:
            "radial-gradient(62% 55% at 44% 34%, rgba(123,94,167,0.42) 0%, transparent 72%)",
        }}
      />

      <div className="relative overflow-hidden rounded-2xl border border-gold/25 shadow-[0_44px_100px_-36px_rgba(0,0,0,0.95)]">
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          className="aspect-[4/5] w-full max-w-full object-cover object-top"
        />
      </div>

      {/* Offset crop marks — a printer's registration frame sitting a few
          pixels outside the photograph, so the eye reads a mounted plate. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -left-3 -top-3 h-12 w-12 rounded-tl-xl border-l border-t border-gold/45 sm:-left-4 sm:-top-4 sm:h-16 sm:w-16"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-3 -right-3 h-12 w-12 rounded-br-xl border-b border-r border-gold/45 sm:-bottom-4 sm:-right-4 sm:h-16 sm:w-16"
      />
    </div>
  );
}

/* ── Closing CTA ──────────────────────────────────────────────────────── */

function ClosingCta() {
  const reduce = useEntranceMotion();
  const { closing } = aboutPage;

  return (
    <>
      <motion.p
        {...rise(reduce, 0.1)}
        className="copy-luxe mx-auto mt-8 max-w-[52ch] text-pretty"
      >
        {closing.intro}
      </motion.p>

      {/* Stacked on phones so the longest label never has to fit a 320px line
          box. All three are the same gilded outline: they are sibling offers,
          and each fills gold on hover or keyboard focus. */}
      <motion.div
        {...rise(reduce, 0.18)}
        className="mx-auto mt-10 flex max-w-sm flex-col items-stretch gap-4 sm:max-w-none sm:flex-row sm:flex-wrap sm:items-center sm:justify-center"
      >
        {closing.buttons.map((button) => (
          <LuxeButton key={button.href} variant="gild" size="md" to={button.href} className="w-full sm:w-auto">
            {button.label}
          </LuxeButton>
        ))}
      </motion.div>

      <motion.div
        {...rise(reduce, 0.26)}
        className="mt-8 flex flex-wrap items-center justify-center gap-x-2"
      >
        <span className="copy-luxe text-sm">{closing.quizPrompt}</span>
        <Link
          to={closing.quizLink.href}
          className={cn(LINK_CLASS, "inline-flex min-h-[44px] items-center text-sm")}
        >
          {closing.quizLink.label}
        </Link>
      </motion.div>
    </>
  );
}

/* ── Marks ────────────────────────────────────────────────────────────── */

function Diamond({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 8 8"
      fill="none"
      className={cn("h-2 w-2 shrink-0", className)}
    >
      <path d="M4 0.5 7.5 4 4 7.5 0.5 4Z" fill="currentColor" />
    </svg>
  );
}

function Check({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("h-3.5 w-3.5 shrink-0", className)}
    >
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  );
}
