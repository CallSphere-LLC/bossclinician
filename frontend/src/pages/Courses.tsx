import { useState } from "react";
import { motion } from "motion/react";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { Seo } from "@/components/Seo";
import { Link } from "react-router";
import { GlassCard, type Accent } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { GoldRule, Section, SectionTitle } from "@/components/luxe/Section";
import { RevealGroup, RevealItem } from "@/components/ui/Reveal";
import { useCollection } from "@/hooks/useCollection";
import { ssrKeys } from "@/ssr/keys";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  courses as fallbackCourses,
  courseMeta,
  defaultCourseMeta,
} from "@/content/courses";
import type { Course } from "@/types";
import { coursesPage } from "@/content/coursesPage";

/**
 * Courses — the Obsidian Luxe rebuild of the training library.
 *
 * The 2027 layout Yvette approved (row 272, 2 Dec 2026): the promise, then the
 * catalogue with its stage filter and search, then the manifesto and mission
 * band. Nothing decorative is inserted between the library heading and the
 * grid — the first purchase decision sits as close to the fold as the copy allows.
 */

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Anchor target for the hero's "Explore the Library" action. */
const LIBRARY_ID = "training-library";

// Copy lives in content/coursesPage.ts ("Website text") and is read at render.

/**
 * Break the headline at its natural turn so the second clause can be set in
 * foil italic on its own line. Splitting from the source string rather than
 * retyping the halves keeps the headline byte-identical to the live page — only
 * the space at the seam becomes a line break.
 */
function splitOnce(text: string, marker: string): [string, string | undefined] {
  const at = text.indexOf(marker);
  if (at < 0) return [text, undefined];
  return [text.slice(0, at), text.slice(at + 1)];
}

/** Shared grading recipe for the two editorial photographs on this page. */
const PLATE_GRADE = "brightness-[0.82] contrast-[1.06] saturate-[0.8]";

/**
 * Accent cycles across the grid so a fourteen-card catalogue does not read as
 * one undifferentiated wall of glass. Only the tint, hairline and hover glow
 * change — type colour, geometry and depth stay identical, so the cards read as
 * siblings in a library rather than as tiers in a price ladder.
 */
const CARD_ACCENTS: readonly Accent[] = ["green", "plum", "gold"];

/** One grid definition, shared by the real cards and the loading skeleton. */
const GRID =
  "mx-auto grid max-w-md list-none grid-cols-1 items-stretch gap-6 sm:max-w-none sm:grid-cols-2 sm:gap-7 lg:grid-cols-3";

/**
 * Card actions carry the live site's full sentence-length labels, so the button
 * has to be a wrapping block rather than a chip: full width, tightened tracking
 * and a comfortable line height, with the 44px floor kept.
 */
const CTA_CLASS = "min-h-[44px] w-full px-5 py-3.5 text-center leading-[1.45] tracking-[0.1em]";

const STAGES = [
  { slugs: [], style: "border-hairline text-ink" },
  { slugs: ["private-practice-starter-suite", "prepare-to-profit-journal", "credential-with-confidence", "private-practice-protection-pack", "not-everyones-therapist"], style: "border-emerald-600 bg-emerald-950 text-emerald-100" },
  { slugs: ["not-everyones-therapist", "from-profile-to-profit", "fully-booked-toolkit", "client-consultation-call-script", "marketing-mastery-for-therapists", "provider-partnership-guide", "ramp-up-rate-formula", "private-practice-protection-pack"], style: "border-violet-400 bg-violet-950 text-violet-100" },
  { slugs: ["credentialing-success-formula", "provider-partnership-guide", "private-practice-protection-pack", "not-everyones-therapist"], style: "border-amber-400 bg-slate-950 text-amber-100" },
  { slugs: ["profitable-private-practices-training", "audit-proof-your-practice-on-demand", "dos-and-donts-of-clinical-documentation-replay"], style: "border-hairline text-ink" },
];

/**
 * Library card overrides approved with the 2027 layout (row 272). The catalogue
 * still serves Not Everyone's Therapist under its old slug
 * (therapist-niche-clarity-accelerator, kept so owners keep access), so it is
 * renamed here and deduplicated by slug below.
 */
function libraryCourse(course: Course): Course {
  if (course.slug === "therapist-niche-clarity-accelerator") {
    return { ...course, slug: "not-everyones-therapist", url: "/not-everyones-therapist",
      image: "/images/november-resources/niche-thumbnail.webp",
      ...coursesPage.notEveryonesTherapist };
  }
  if (course.slug === "private-practice-protection-pack") {
    return { ...course, url: "/courses/private-practice-protection-pack",
      image: "/images/november-resources/protection-edition-product-mockup.webp",
      ...coursesPage.protectionPack };
  }
  return course;
}

function courseAction(slug: string) {
  const { actions } = coursesPage;
  if (slug === "from-profile-to-profit") return actions.workbook;
  if (["fully-booked-toolkit", "marketing-mastery-for-therapists"].includes(slug)) return actions.toolkit;
  if (["credential-with-confidence", "credentialing-success-formula", "not-everyones-therapist", ...STAGES[4].slugs].includes(slug)) return actions.training;
  return actions.product;
}

export default function Courses() {
  const { data: courses, loading } = useCollection(api.courses, fallbackCourses, ssrKeys.courses());
  const [stage, setStage] = useState(0);
  const [query, setQuery] = useState("");
  const [HERO_TITLE, HERO_ACCENT] = splitOnce(coursesPage.headline, " for the Decision");
  const published = courses.filter((c) => c.published && c.slug !== "rate-negotiation-letter-template" && c.slug !== "directory-makeover-audit").sort((a, b) => a.sort - b.sort);

  const term = query.toLocaleLowerCase().trim();
  const catalogue = [...new Map(published.map(libraryCourse).map((course) => [course.slug, course])).values()]
    .filter((course) => stage === 0 || STAGES[stage].slugs.includes(course.slug))
    .filter((course) => [course.title, course.subtitle, course.description].join(" ").toLocaleLowerCase().includes(term));

  return (
    <>
      <Seo
        title={coursesPage.seo.title}
        description={coursesPage.seo.description}
      />

      <LuxePageHero
        eyebrow={coursesPage.eyebrow}
        title={HERO_TITLE}
        titleAccent={HERO_ACCENT}
        tone="violet"
        actions={
          <LuxeButton variant="foil" size="lg" href={`#${LIBRARY_ID}`}>
            {coursesPage.exploreLibrary}
          </LuxeButton>
        }
        aside={<LibraryPlate />}
      />

      <Section
        id={LIBRARY_ID}
        // The catalogue itself, as opposed to the manifesto above it.
        data-narrate=""
        data-narrate-label="The Boss Clinician training library"
        surface="base"
        space="md"
        aurora="mixed"
        auroraIntensity={0.45}
        aria-label="Course library"
        className="scroll-mt-24"
      >
        <SectionTitle
          title={
            <>
              {coursesPage.libraryTitleLead}{" "}
              <span className="text-foil font-display italic">
                {coursesPage.libraryTitleAccent}
              </span>
            </>
          }
          body={coursesPage.libraryBody}
        />

        <div className="mt-8 space-y-5">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Practice stage">
            {STAGES.map((entry, index) => (
              <button key={index} type="button" aria-pressed={stage === index} onClick={() => setStage(index)}
                className={cn("min-h-11 rounded-full border px-4 text-sm transition-shadow",
                  entry.style, stage === index && "font-semibold ring-2 ring-gold ring-offset-2 ring-offset-night")}>
                {coursesPage.stages[index]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <label className="block w-full max-w-md text-sm font-semibold text-ink">
              {coursesPage.searchLabel}
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
                className="mt-2 block min-h-11 w-full rounded-lg border border-hairline bg-night px-3 text-ink"
                placeholder={coursesPage.searchPlaceholder} />
            </label>
            <LuxeButton variant="outline" to="/resource-hub">{coursesPage.browseFree}</LuxeButton>
          </div>
        </div>

        <div className="mt-10">
          {loading && published.length === 0 ? (
            <CatalogueSkeleton />
          ) : catalogue.length === 0 ? (
            published.length > 0 ? <p role="status" className="text-ink">{coursesPage.noMatch}</p> : <EmptyLibrary />
          ) : (
            <RevealGroup as="ul" className={GRID}>
              {catalogue.map((course, i) => (
                <RevealItem key={course.id} as="li" className="h-full">
                  <CourseCard course={course} accent={CARD_ACCENTS[i % CARD_ACCENTS.length]} />
                </RevealItem>
              ))}
            </RevealGroup>
          )}
        </div>
      </Section>
      <MissionBand />
    </>
  );
}

/* ── Manifesto + mission ──────────────────────────────────────────────────── */

/**
 * The live page runs its all-caps manifesto strip straight into the mission
 * panel, so they share one band here: two bands for two short statements would
 * have cost a full screen of scroll on a phone for no extra meaning.
 */
function MissionBand() {
  const reduce = useEntranceMotion();

  return (
    <Section
      surface="raised"
      space="md"
      aurora="plum"
      auroraIntensity={0.35}
      aria-label="Boss Clinician mission"
    >
      <motion.p
        initial={reduce ? false : { opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-12% 0px -8% 0px" }}
        transition={{ duration: 0.7, ease: EASE }}
        className={cn(
          "mx-auto max-w-4xl text-balance text-center font-display font-semibold uppercase",
          "text-[0.88rem] leading-[1.75] tracking-[0.12em] text-orchid",
          "sm:text-[1.02rem] sm:leading-[1.8] sm:tracking-[0.18em]",
        )}
      >
        {coursesPage.manifesto}
      </motion.p>

      <GoldRule className="mx-auto mt-8" />

      <GlassCard
        accent="plum"
        interactive={false}
        spotlight={false}
        className={cn(
          "mt-10 grid items-center gap-8 px-6 py-8",
          "sm:px-9 sm:py-10 lg:grid-cols-[0.4fr_0.6fr] lg:px-12",
        )}
      >
        <MissionPortrait />

        <motion.div
          initial={reduce ? false : { opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-12% 0px -8% 0px" }}
          transition={{ duration: 0.75, ease: EASE }}
          className="text-center lg:text-left"
        >
          <h2 className="text-balance font-display text-[2rem] font-medium leading-[1.12] text-white sm:text-[2.4rem]">
            {coursesPage.missionTitle}
            <span className="text-foil mt-1 block font-display italic">{coursesPage.missionAccent}</span>
          </h2>

          <GoldRule className="mx-auto mt-7 lg:mx-0" />

          <p className="copy-luxe mt-7 text-pretty">{coursesPage.mission}</p>
        </motion.div>
      </GlassCard>
    </Section>
  );
}

/* ── Editorial plates ─────────────────────────────────────────────────────── */

/**
 * Graded to the same recipe as the rest of the site's photographs: a daylight
 * image dropped straight onto near-black reads as a lit rectangle pasted on the
 * page, so it is dimmed, desaturated, vignetted and tinted into the plum.
 */
function LibraryPlate() {
  return (
    <div className="relative isolate mx-auto max-w-[19rem] sm:max-w-sm lg:max-w-none">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-8 -z-10 rounded-[2.5rem] blur-3xl"
        style={{
          background:
            "radial-gradient(62% 55% at 50% 34%, rgba(123,94,167,0.42) 0%, transparent 72%)",
        }}
      />

      <div className="relative overflow-hidden rounded-2xl border border-gold/25 shadow-[0_44px_100px_-36px_rgba(0,0,0,0.95)]">
        <img
          src="/images/ea58a63aae60.png"
          alt={coursesPage.libraryImageAlt}
          width={815}
          height={720}
          decoding="async"
          className={cn("aspect-[815/720] w-full max-w-full object-cover", PLATE_GRADE)}
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(112%_78%_at_50%_28%,transparent_26%,rgba(10,7,19,0.46)_66%,rgba(6,4,11,0.88)_100%)]"
        />
        <div aria-hidden className="absolute inset-0 bg-glow-violet/20 mix-blend-soft-light" />
      </div>

      {/* Offset registration marks — the frame reads as a mounted plate. */}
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

/**
 * The mission portrait is supplied as a circular cut-out on transparency, so it
 * is framed as a medallion rather than a plate — a rectangular frame would ring
 * empty corners.
 */
function MissionPortrait() {
  return (
    <div className="relative isolate mx-auto w-full max-w-[14rem] sm:max-w-[16rem] lg:max-w-none">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-6 -z-10 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(58% 58% at 50% 42%, rgba(123,94,167,0.48) 0%, transparent 72%)",
        }}
      />

      <div className="relative overflow-hidden rounded-full border border-gold/30 shadow-[0_36px_84px_-34px_rgba(0,0,0,0.95)]">
        <img
          src="/images/faff351d997d.png"
          alt={coursesPage.portraitAlt}
          width={867}
          height={867}
          loading="lazy"
          decoding="async"
          className="aspect-square w-full max-w-full object-cover"
        />
      </div>
    </div>
  );
}

/* ── Card ─────────────────────────────────────────────────────────────────── */

function CourseCard({ course, accent }: { course: Course; accent: Accent }) {
  const href = course.slug === "dos-and-donts-of-clinical-documentation-replay" ? "/documentationondemand"
    : ["not-everyones-therapist", "private-practice-protection-pack"].includes(course.slug) ? course.url : `/courses/${course.slug}`;
  const meta = courseMeta[course.slug] ?? defaultCourseMeta;

  return (
    <GlassCard as="article" accent={accent} className="group flex h-full flex-col overflow-hidden">
      {/* Cover, at full strength. It used to be dimmed, desaturated, put under
          a violet multiply and faded into the card with a scrim — on the light
          theme that scrim is white, and the product shots read as milky and
          washed out (QA sheet). The cover is what sells the course, so it now
          ends on a crisp edge: a hairline plus the foil rule. */}
      <Link
        to={href}
        aria-label={`${coursesPage.viewPrefix}${course.title}`}
        className="media-well relative block aspect-[16/10] w-full overflow-hidden border-b border-hairline bg-night-deep"
      >
        <img
          src={course.image}
          alt={meta.imageAlt ?? course.title}
          loading="lazy"
          decoding="async"
          className="h-full w-full max-w-full object-cover transition-transform duration-700 ease-luxe group-hover:scale-[1.04]"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent"
        />
      </Link>

      <div className="flex flex-1 flex-col px-6 pb-6 pt-5 text-center sm:px-7 sm:pb-7">
        <h3 className="text-balance font-display text-[1.05rem] font-medium leading-[1.32] tracking-[0.04em] text-white sm:text-[1.12rem]">
          <Link to={href} className="hover:text-gold focus-visible:underline">{course.title}</Link>
        </h3>

        <p className="mt-2.5 text-pretty text-[0.98rem] font-semibold leading-snug text-lilac">
          {course.subtitle}
        </p>

        <p className="copy-luxe mt-4 text-pretty text-[0.95rem] leading-[1.7]">{course.description}</p>

        {/* Feature bullets stay on each course's own page: the approved 2027
            library (row 272) shows title, subtitle and description only.
            mt-auto here — not flex-1 on the copy — bottom-aligns the action
            across cards whose descriptions run to different lengths. */}
        <div className="mt-auto pt-6">
          <div aria-hidden className="rule-faint w-full" />

          {course.priceText && (
            <p className="mt-5 font-body text-xl font-bold leading-tight tabular-nums text-gold">
              {course.priceText}
            </p>
          )}

          <div className="mt-5">
            <LuxeButton variant="glass" size="sm" to={href} className={CTA_CLASS}>
              {courseAction(course.slug)}
            </LuxeButton>
          </div>
        </div>
      </div>
    </GlassCard>
  );
}

/* ── Loading ──────────────────────────────────────────────────────────────── */

/**
 * Only rendered when there is nothing at all to show (the API is in flight and
 * the bundled fallback has not landed). Ghost cards in the real grid geometry
 * mean the layout does not jump when the collection resolves.
 */
function CatalogueSkeleton() {
  return (
    <div>
      <p role="status" className="copy-luxe text-center text-sm">
        {coursesPage.loading}
      </p>

      <ul aria-hidden className={cn(GRID, "mt-8")}>
        {[0, 1, 2].map((i) => (
          <li key={i} className="h-full">
            <GlassCard
              interactive={false}
              spotlight={false}
              className="flex h-full flex-col overflow-hidden"
            >
              <div className="aspect-[16/10] w-full animate-pulse bg-white/[0.05] motion-reduce:animate-none" />
              <div className="flex flex-1 flex-col items-center gap-3 px-6 pb-6 pt-5 sm:px-7 sm:pb-7">
                <div className="h-4 w-3/4 animate-pulse rounded bg-white/[0.07] motion-reduce:animate-none" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.05] motion-reduce:animate-none" />
                <div className="mt-2 h-2.5 w-full animate-pulse rounded bg-white/[0.04] motion-reduce:animate-none" />
                <div className="h-2.5 w-5/6 animate-pulse rounded bg-white/[0.04] motion-reduce:animate-none" />
              </div>
            </GlassCard>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── Empty ────────────────────────────────────────────────────────────────── */

/** Nothing published (or an empty API response) must still land somewhere. */
function EmptyLibrary() {
  return (
    <GlassCard
      accent="gold"
      interactive={false}
      spotlight={false}
      className="mx-auto max-w-xl px-6 py-10 text-center sm:px-10"
    >
      <span
        aria-hidden
        className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-gold/25 bg-gold/[0.07] text-gold"
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
          <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.1" opacity="0.5" />
          <path d="M12 6.6 14.6 12 12 17.4 9.4 12Z" fill="currentColor" />
        </svg>
      </span>

      <p role="status" className="copy-luxe mt-5 text-pretty text-sm">
        {coursesPage.empty}
      </p>

      <LuxeButton variant="glass" size="sm" to="/resource-hub" className="mt-6 min-h-[44px]">
        {coursesPage.emptyCta}
      </LuxeButton>
    </GlassCard>
  );
}
