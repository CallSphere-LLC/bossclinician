import type { ReactNode } from "react";
import { Link } from "react-router";
import { motion } from "motion/react";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { Section, SectionTitle } from "@/components/luxe/Section";
import { GlassCard, type Accent } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { RevealGroup, RevealItem } from "@/components/ui/Reveal";
import { findBlogPostBySlug } from "@/content/blog";
import { homePage } from "@/content/home";

/**
 * Fades the typographic plate (a card with no photo) into the copy block.
 * Photographs no longer get it, nor the plum multiply that went with it: on the
 * light theme the scrim is white and washed the cover out (QA sheet), so a
 * photo now shows at full strength and ends on a hairline.
 */
const COVER_SCRIM =
  "linear-gradient(to top, rgb(var(--c-night, 9 6 17) / 0.96) 0%, rgb(var(--c-night, 9 6 17) / 0.74) 16%, rgb(var(--c-night, 9 6 17) / 0.28) 44%, rgb(var(--c-night, 9 6 17) / 0) 74%)";

type CardAccent = Extract<Accent, "green" | "plum" | "gold">;

/** Feeds the plate gradients that Tailwind cannot express as utilities. */
const ACCENT_RGB: Record<CardAccent, string> = {
  green: "107, 168, 145",
  plum: "141, 110, 190",
  gold: "201, 164, 106",
};

const LINK_CLASSES = [
  "group block h-full rounded-2xl",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold",
].join(" ");

/**
 * Cover plate for a post that has no featured image yet.
 *
 * Same box, same scrim, same hover travel as a photographed card — only the
 * fill changes — so a mixed row still reads as one grid rather than as a
 * broken image. Inventing a stock photo for a post would say something about
 * the post; a graded field says nothing, which is the honest option here.
 */
function CoverPlate({ accent }: { accent: CardAccent }) {
  const rgb = ACCENT_RGB[accent];

  return (
    <>
      <div
        aria-hidden
        className="absolute inset-0 transition-transform duration-700 ease-luxe group-hover:scale-[1.06]"
        style={{
          backgroundImage: [
            `radial-gradient(115% 92% at 24% 10%, rgba(${rgb},0.30) 0%, rgba(${rgb},0.09) 45%, transparent 76%)`,
            "linear-gradient(155deg, rgba(23,14,40,0.96) 0%, rgba(9,6,17,0.98) 100%)",
          ].join(", "),
        }}
      />
      <svg
        aria-hidden
        viewBox="0 0 40 40"
        fill="none"
        className="absolute left-1/2 top-[42%] h-10 w-10 -translate-x-1/2 -translate-y-1/2"
        style={{ color: `rgb(${rgb})` }}
      >
        <circle cx="20" cy="20" r="18.4" stroke="currentColor" strokeWidth="0.9" opacity="0.3" />
        <path d="M20 9 L31 20 L20 31 L9 20 Z" fill="currentColor" opacity="0.5" />
      </svg>
    </>
  );
}

/**
 * The three posts the live site features, in its order (content/home.ts →
 * `homePage.blog.posts`). An editorial selection rather than "the newest
 * three": the running order on the home page is a decision, not a byproduct of
 * publish dates. `fallbackHref` is internal on purpose — after cutover an
 * absolute bossclinician.com link would be this app.
 */
export function LuxeBlogTeaser() {
  const reduce = useEntranceMotion();
  const copy = homePage.blog;

  return (
    <Section
      surface="deep"
      space="lg"
      aurora="violet"
      auroraIntensity={0.45}
      aria-label="From the blog"
    >
      <SectionTitle
        align="center"
        eyebrow={copy.eyebrow}
        title={copy.title}
      />

      {/* Capped to a single readable column below md so the 16:10 covers don't
          balloon to half the viewport height on tablets. */}
      <RevealGroup
        as="ul"
        className="mx-auto mt-10 grid max-w-md list-none grid-cols-1 items-stretch gap-6 sm:mt-10 md:max-w-none md:grid-cols-2 lg:mt-12 lg:grid-cols-3"
      >
        {copy.posts.map((post) => {
          // Resolved at render, not hardcoded: the moment the post lands in
          // the local content file the card starts pointing at it instead of
          // sending the reader off-site.
          const local = post.localSlug ? findBlogPostBySlug(post.localSlug) : undefined;

          const card: ReactNode = (
            <GlassCard accent={post.accent as CardAccent} className="flex h-full flex-col overflow-hidden">
              <div className="relative aspect-[16/10] w-full overflow-hidden">
                {local?.coverImage ? (
                  <>
                    {/* A real photograph shows at full strength — no plum
                        multiply, no fading scrim (on the light theme the scrim
                        was white and washed the photo out). */}
                    <img
                      src={local.coverImage}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 ease-luxe group-hover:scale-[1.04]"
                    />
                    <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-hairline" />
                  </>
                ) : (
                  <>
                    <CoverPlate accent={post.accent as CardAccent} />
                    <div aria-hidden className="absolute inset-0" style={{ background: COVER_SCRIM }} />
                  </>
                )}
              </div>

              <div className="flex flex-1 flex-col px-6 pb-6 pt-5 sm:px-7 sm:pb-7">
                <p className="flex items-center gap-2.5 text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-gold sm:tracking-[0.18em]">
                  <span aria-hidden className="h-px w-4 shrink-0 bg-gold/45" />
                  <span className="min-w-0">{post.category}</span>
                </p>

                {/* No line clamp on either block: the headline and the standfirst
                    are the copy the page is here to deliver, and flex-1 on the
                    excerpt already bottom-aligns the three Read More rows. */}
                <h3 className="mt-3 text-pretty font-display text-[1.15rem] font-medium leading-snug text-white">
                  {post.title}
                </h3>

                <p className="copy-luxe mt-3 flex-1 text-pretty text-sm">{post.excerpt}</p>

                <div aria-hidden className="rule-faint mt-6 w-full" />

                <span className="mt-5 inline-flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-gold">
                  {copy.readMore}
                  <svg
                    aria-hidden
                    viewBox="0 0 20 8"
                    fill="none"
                    className="h-2 w-5 shrink-0 transition-transform duration-500 ease-luxe group-hover:translate-x-1.5 group-focus-visible:translate-x-1.5"
                  >
                    <path
                      d="M0 4h17.2M14 0.9 18 4l-4 3.1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </div>
            </GlassCard>
          );

          return (
            <RevealItem key={post.title} as="li" className="h-full">
              {/* The Link wraps rather than being GlassCard's `as` — GlassCard
                  does not forward arbitrary props, so `to` would be dropped. */}
              {local ? (
                <Link to={`/blog/${local.slug}`} className={LINK_CLASSES}>
                  {card}
                </Link>
              ) : (
                <Link to={post.fallbackHref} className={LINK_CLASSES}>
                  {card}
                </Link>
              )}
            </RevealItem>
          );
        })}
      </RevealGroup>

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-12% 0px -8% 0px" }}
        transition={{ duration: 0.7, delay: reduce ? 0 : 0.12, ease: [0.22, 1, 0.36, 1] }}
        className="mt-12 text-center"
      >
        <LuxeButton variant="outline" size="lg" to={copy.href}>
          {copy.cta}
        </LuxeButton>
      </motion.div>
    </Section>
  );
}
