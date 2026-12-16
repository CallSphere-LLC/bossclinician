import { motion } from "motion/react";
import { Link } from "react-router";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { Section, SectionTitle } from "@/components/luxe/Section";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { RevealGroup, RevealItem } from "@/components/ui/Reveal";
import { cn } from "@/lib/cn";
import { homePage } from "@/content/home";

type OfferAccent = "green" | "plum" | "gold";

/*
 * Stage-card copy, CTAs and "I help" lines (website handoff of 21 Nov 2026,
 * sheet row 245) live in content/home.ts → `homePage.offers`. Each programme
 * has its own sales page; the Club and Lounge cards also carry their free
 * training under the main button.
 */


const ACCENT: Record<OfferAccent, { ribbon: string; label: string; rgb: string }> = {
  green: { ribbon: "bg-green-bright/[0.09]", label: "text-green-bright", rgb: "107, 168, 145" },
  plum: { ribbon: "bg-plum-bright/[0.14]", label: "text-lilac", rgb: "167, 139, 196" },
  gold: { ribbon: "bg-gold/[0.10]", label: "text-gold", rgb: "201, 164, 106" },
};

export function LuxeOffers() {
  const reduce = useEntranceMotion();
  const copy = homePage.offers;

  return (
    <Section
      // Every "Find the Support You Need" button on the home page jumps here, as they do on
      // bossclinician.com (#offers). The scroll margin clears the sticky header.
      id="offers"
      // Where "Find the Support You Need" lands, and the answer to the question a visitor
      // most often asks out loud: which one of these is mine.
      data-narrate=""
      data-narrate-label="Find the offer built for your stage"
      className="scroll-mt-20"
      surface="base"
      space="lg"
      aurora="mixed"
      auroraIntensity={0.7}
      aria-label="Coaching programs and mastermind"
    >
      <SectionTitle
        align="center"
        eyebrow={copy.eyebrow}
        title={copy.title}
      />

      {/* Three parallel offers = a list. Capped below lg because the stacked
          single column otherwise runs a ~100-character measure on tablet. */}
      <RevealGroup
        as="ul"
        className="mx-auto mt-10 grid max-w-md list-none grid-cols-1 items-stretch gap-7 sm:mt-10 sm:max-w-xl lg:mt-12 lg:max-w-none lg:grid-cols-3"
      >
        {copy.items.map((offer) => {
          const tone = ACCENT[offer.accent as OfferAccent];

          return (
            <RevealItem key={offer.name} as="li" className="h-full">
              <GlassCard
                accent={offer.accent}
                className="flex h-full flex-col overflow-hidden"
              >
                {/* Tier ribbon. Full-bleed to the card's clipped corners so it
                    reads as a band printed on the panel, not a chip inside it. */}
                <div className={cn("relative px-7 py-3.5 sm:px-8", tone.ribbon)}>
                  <div
                    aria-hidden
                    className="pointer-events-none absolute -top-16 left-0 h-28 w-2/3 blur-2xl"
                    style={{
                      background: `radial-gradient(ellipse at center, rgba(${tone.rgb},0.30) 0%, transparent 70%)`,
                    }}
                  />
                  <p
                    className={cn(
                      "relative flex items-center gap-2.5 text-[0.62rem] font-bold uppercase leading-none tracking-[0.2em]",
                      tone.label,
                    )}
                  >
                    <svg
                      aria-hidden
                      viewBox="0 0 8 8"
                      fill="none"
                      className="h-[7px] w-[7px] shrink-0"
                    >
                      <path d="M4 0.5 7.5 4 4 7.5 0.5 4Z" fill="currentColor" />
                    </svg>
                    <span className="min-w-0">{offer.ribbon}</span>
                  </p>
                </div>
                <div
                  aria-hidden
                  className="h-px w-full"
                  style={{
                    backgroundImage: `linear-gradient(90deg, rgba(${tone.rgb},0.55), rgba(${tone.rgb},0.16) 55%, transparent)`,
                  }}
                />

                <div className="flex flex-1 flex-col p-7 sm:p-8">
                  <h3 className="text-balance font-display text-[1.6rem] font-medium leading-tight text-white">
                    {offer.name}
                  </h3>

                  {/* flex-1 on the body-copy block (below) is what bottom-aligns
                      all three CTAs across cards of unequal copy length. */}
                  <p className="mt-3 text-pretty text-[0.95rem] font-semibold leading-snug text-white">
                    {offer.tagline}
                  </p>

                  <div className="mt-4 flex-1 space-y-3">
                    {offer.desc.map((paragraph) => (
                      <p key={paragraph} className="copy-luxe text-pretty text-sm">
                        {paragraph}
                      </p>
                    ))}
                    {/* The stage's "I help" line (sheet row 245), set apart
                        from the introduction above it. */}
                    <p className="text-pretty text-sm font-medium italic leading-relaxed text-white/90">
                      {offer.help}
                    </p>
                  </div>

                  <div aria-hidden className="rule-faint mt-8 w-full" />

                  <p className={cn("mt-5 text-pretty text-xs font-semibold", tone.label)}>
                    {offer.audience}
                  </p>

                  <LuxeButton
                    variant="gild"
                    size="sm"
                    to={offer.href}
                    className="mt-6 min-h-[44px] w-full"
                  >
                    {offer.cta}
                  </LuxeButton>
                  {offer.secondary && (
                    <LuxeButton
                      variant="glass"
                      size="sm"
                      to={offer.secondary.href}
                      className="mt-3 min-h-[44px] w-full"
                    >
                      <svg viewBox="0 0 16 16" aria-hidden className="h-3 w-3" fill="currentColor">
                        <path d="M4.8 3.1 12.6 8l-7.8 4.9Z" />
                      </svg>
                      {offer.secondary.label}
                    </LuxeButton>
                  )}
                </div>
              </GlassCard>
            </RevealItem>
          );
        })}
      </RevealGroup>

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-12% 0px -8% 0px" }}
        transition={{ duration: 0.7, delay: reduce ? 0 : 0.12, ease: [0.22, 1, 0.36, 1] }}
        className="mx-auto mt-10 max-w-md sm:max-w-xl lg:max-w-none"
      >
        <GlassCard
          accent="plum"
          interactive={false}
          spotlight={false}
          className="flex items-start gap-4 overflow-hidden px-7 py-5 sm:items-center sm:gap-5"
        >
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-[2px] bg-gradient-to-b from-gold-bright via-gold to-gold/20"
          />
          <span
            aria-hidden
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold/25 bg-gold/[0.07] text-gold"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
              <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.1" opacity="0.5" />
              <path d="M12 6.6 14.6 12 12 17.4 9.4 12Z" fill="currentColor" />
            </svg>
          </span>

          <p className="copy-luxe min-w-0 text-pretty text-sm">
            <span className="font-semibold text-white">{copy.quizLead}</span>{" "}
            {copy.quizPrompt}{" "}
            <Link
              to={copy.quizHref}
              className="font-normal text-gold underline decoration-gold/35 underline-offset-4 transition-colors duration-300 ease-luxe hover:text-gold-bright hover:decoration-gold-bright/70"
            >
              {copy.quizLink}
            </Link>
          </p>
        </GlassCard>
      </motion.div>
    </Section>
  );
}
