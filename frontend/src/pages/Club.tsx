import { ProgramFounderVideo } from "@/components/luxe/ProgramFounderVideo";
import { ApprovedTestimonials } from "@/components/luxe/ApprovedTestimonials";
import { motion } from "motion/react";
import { Seo } from "@/components/Seo";
import {
  Cta,
  FounderLetter,
  MarkedList,
  ProgramFaq,
  Prose,
  Pull,
  accentAt,
  rise,
} from "@/components/home/luxe/ProgramSections";
import { GlassCard, type Accent } from "@/components/luxe/GlassCard";
import { LuxeButton, LuxePill } from "@/components/luxe/LuxeButton";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { PaceCalculator } from "@/components/luxe/PaceCalculator";
import { GoldRule, Section, SectionTitle } from "@/components/luxe/Section";
import { TestimonialVideo } from "@/components/luxe/TestimonialVideo";
import { VideoBand } from "@/components/luxe/VideoBand";
import { RevealGroup, RevealItem } from "@/components/ui/Reveal";
import { CLUB_JOIN_ROUTE, club } from "@/content/club";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { cn } from "@/lib/cn";
import { ORGANIZATION_ID, absoluteUrl, faqPageNode } from "@/seo/schema";
import type { JsonLdNode } from "@/seo/types";
import { useHeadContext } from "@/ssr/context";
import { NbccApproval } from "@/components/ce/NbccApproval";

/**
 * The Boss Clinician Club — `/club`, at the path the source site sells it from.
 *
 * The argument runs in the source page's order: who it is for → the DIY years →
 * the warning → a clinician's story → three starting points → the programme →
 * five pillars → bonuses
 * → proof → pace → value → price → the next move → Yvette's letter →
 * objections. Copy lives in content/club.ts and is the published wording.
 *
 * Every Join action opens the Club's own checkout, `/club/checkout`
 * (pages/ClubCheckout.tsx) — never the Kajabi site.
 */

const PORTRAIT = "/images/758479b0818b.png";
const JOIN_ANCHOR = CLUB_JOIN_ROUTE;

/**
 * The source page's own pictures, self-hosted (the CSP allows images from
 * 'self' only) and placed in the sections she shows them in. Pictures that
 * belong to a list item (personas, bonuses, testimonials) sit beside that
 * item's copy in content/club.ts. `width`/`height` are the files' intrinsic
 * sizes, so nothing shifts while they load.
 */
interface Picture {
  src: string;
  alt: string;
  width: number;
  height: number;
}

const TAUGHT_PHOTO: Picture = {
  src: "/images/club/yvette-female-owned-business.webp",
  alt: "Yvette Howard smiling, in a T-shirt that reads “Minding my female owned business”",
  width: 514,
  height: 634,
};
const WARNING_PHOTO: Picture = {
  src: "/images/club/overwhelmed-clinician-at-desk.jpg",
  alt: "A clinician at her desk, head in hand, worn out in front of a laptop",
  width: 1200,
  height: 1200,
};
const ENTER_PHOTO: Picture = {
  src: "/images/club/clinicians-in-conversation.jpg",
  alt: "A group of women talking and laughing together over coffee and notebooks",
  width: 1672,
  height: 940,
};
const PROGRAM_MOCKUP: Picture = {
  src: "/images/club/club-program-mockup.jpg",
  alt: "The Club shown on desktop, laptop, tablet and phone screens: lessons and worksheets",
  width: 1920,
  height: 1080,
};
const NEXT_MOVE_PHOTO: Picture = {
  src: "/images/club/yvette-beach-sunrise.jpg",
  alt: "Yvette on a beach at sunrise, arms raised in a heart shape toward the sun",
  width: 816,
  height: 1440,
};
/** The portrait her letter runs under on the source page. */
const FOUNDER_PHOTO = "/images/5f84052ec83a.jpg";

/**
 * A photograph mounted the way FounderLetter mounts its portrait: a glass
 * card with a thin mat. `imgClassName` carries the crop (aspect + position).
 */
function Framed({
  picture,
  className,
  imgClassName,
}: {
  picture: Picture;
  className?: string;
  imgClassName?: string;
}) {
  return (
    <GlassCard interactive={false} spotlight={false} className={cn("overflow-hidden p-2", className)}>
      <img
        src={picture.src}
        alt={picture.alt}
        width={picture.width}
        height={picture.height}
        loading="lazy"
        decoding="async"
        className={cn("h-auto w-full max-w-full rounded-xl object-cover", imgClassName)}
      />
    </GlassCard>
  );
}

/**
 * The source page's two films, self-hosted (the CSP allows media from 'self'
 * only). Filenames are versioned because nothing under public/ is hashed.
 */
const INTRO_FILM = {
  src1080: "/videos/club-intro-bg-v2-1080.mp4",
  src720: "/videos/club-intro-bg-v2-720.mp4",
  src540: "/videos/club-intro-bg-v2-540.mp4",
  poster: "/videos/club-intro-bg-v2-poster.jpg",
};
const STORY_FILM = {
  src720: "/videos/club-mike-testimonial-v1-720.mp4",
  src540: "/videos/club-mike-testimonial-v1-540.mp4",
  poster: "/videos/club-mike-testimonial-v1-poster-alt.jpg",
  captions: "/videos/captions/club-mike-testimonial-v1.en.vtt",
};

/**
 * The programme as a priced product, with both published payment options. The
 * prices are parsed out of the strings the pricing band prints, so the markup
 * cannot quote different money from the page.
 */
function productNode(origin: string): JsonLdNode {
  const offers: JsonLdNode[] = [];
  for (const option of club.pricing.options) {
    const match = /\$([\d,]+)/.exec(option.price);
    if (!match) continue;
    offers.push({
      "@type": "Offer",
      name: `${option.price} ${option.terms}`,
      price: match[1].replace(/,/g, ""),
      priceCurrency: "USD",
      url: absoluteUrl(origin, "/club"),
      availability: "https://schema.org/InStock",
      seller: { "@id": `${origin}/${ORGANIZATION_ID}` },
    });
  }

  return {
    "@type": "Product",
    name: "The Boss Clinician Club",
    description: club.seo.description,
    url: absoluteUrl(origin, "/club"),
    image: absoluteUrl(origin, PORTRAIT),
    brand: { "@id": `${origin}/${ORGANIZATION_ID}` },
    offers,
  };
}

export default function Club() {
  const { origin } = useHeadContext();

  return (
    <>
      <Seo
        title={club.seo.title}
        description={club.seo.description}
        image={PORTRAIT}
        jsonLd={[productNode(origin), faqPageNode(origin, "/club", club.faq.items)]}
      />

      <LuxePageHero
        eyebrow="THE CLUB | SELF-PACED PROGRAM"
        title={club.hero.title}
        titleAccent={club.hero.titleAccent}
        tone="mixed"
        align="center"
        lede={
          <>
            {/* Row 245: her approved “I help” statement, in “you” voice. */}
            <span className="block">Start your private practice while still covering your bills and planning for the benefits you rely on.</span>
            <span className="mt-5 block">
              Build while you are working.<br />
              Grow intentionally.<br />
              Transition on your terms.
            </span>
          </>
        }
        actions={
          <div className="flex w-full flex-col items-center gap-5">
            <LuxeButton
              variant="foil"
              size="lg"
              to={JOIN_ANCHOR}
              className="w-full tracking-[0.14em] sm:w-auto sm:tracking-[0.2em]"
            >
              {club.hero.cta}
            </LuxeButton>
            <p className="copy-luxe max-w-xl text-pretty text-sm">{club.hero.includes}</p>
            {/* Row 285: the Ramp-Up Rate Formula now comes with every enrollment. */}
            <LuxePill accent="gold" className="max-w-xl justify-center text-center leading-[1.7]">
              {club.hero.bonus}
            </LuxePill>
          </div>
        }
      />

      <AudienceBand />
      <TaughtSection />
      <StartSection />
      <HoldingBackSection />
      <ProgramFounderVideo program="club" />
      <ClubPhilosophy />
      <QuoteFilmBand />
      <WarningSection />
      <ClinicianStorySection />
      <PersonasSection />
      <EnterSection />
      <PictureThisSection />
      <PillarsSection />
      <ClubDecisionSection />
      <ClubReadinessSection />
      <BonusesSection />
      <TestimonialsSection />
      <PaceSection />
      <ValueSection />
      <ClubFaqJump />
      <div><p className="mx-auto max-w-3xl px-5 text-center text-base">These testimonials describe the previous coaching version of the Club.</p><ApprovedTestimonials program="club" /></div>
      <NextMoveSection />
      <FounderLetter
        eyebrow={club.founder.eyebrow}
        title={club.founder.title}
        paragraphs={club.founder.paragraphs}
        signoff={club.founder.signoff}
        signature={club.founder.signature}
        image={FOUNDER_PHOTO}
        imageAlt="Yvette Howard, LCSW, holding a mug that reads “business coach”"
      />
      <ProgramFaq title={club.faq.title} items={club.faq.items}>
        <Cta label={club.faq.cta} to={JOIN_ANCHOR} />
      </ProgramFaq>
      <AccreditationSection />
    </>
  );
}

/* ── Who this is for — the source's banner line ───────────────────────── */

function AudienceBand() {
  return (
    <Section surface="raised" space="sm" aria-label="Who the Club is for">
      <ul className="mx-auto mb-6 grid max-w-4xl gap-3 rounded-2xl bg-[#f4eefb] p-5 text-base font-medium leading-relaxed text-[#241c37] sm:grid-cols-2 sm:p-7" aria-label="Club enrollment at a glance">
        <li>5.75 continuing education hours</li>
        <li>Lifetime educational access, subject to the enrollment agreement</li>
        <li>12 months of complimentary community access</li>
        <li>Self-paced learning with no completion deadline</li>
        <li>$997 paid in full</li>
        <li>Installment payment option available</li>
      </ul>
      <p className="mx-auto max-w-3xl text-balance text-center text-[0.78rem] font-semibold uppercase leading-[1.9] tracking-[0.16em] text-gold/90">
        For clinicians and psychiatric providers ready to build private practice with the right foundation from the start.
      </p>
    </Section>
  );
}

/* ── 1 · Nobody taught you the business ───────────────────────────────── */

function TaughtSection() {
  const reduce = useEntranceMotion();
  const title = "You Know How to Be the Clinician. Now You Have to Learn How to Be the Owner.";

  return (
    <Section surface="base" space="lg" aurora="plum" auroraIntensity={0.45} aria-label={title}>
      <SectionTitle title={title} className="max-w-3xl" />
      {/* Her portrait beside the argument, as the source sets it; stacked on
          top of it below lg. */}
      <div className="mx-auto mt-7 grid max-w-5xl items-center gap-8 sm:mt-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
        <motion.div {...rise(reduce)} className="mx-auto w-full max-w-xs lg:max-w-sm">
          <Framed picture={TAUGHT_PHOTO} imgClassName="aspect-[4/5] object-top" />
        </motion.div>
        <motion.div {...rise(reduce, 0.1)} className="mx-auto max-w-2xl">
          <Prose paragraphs={[
            "You spent years learning how to assess, diagnose, document, and care for clients.",
            "Then private practice asks you to suddenly understand:",
          ]} />
          <div className="mt-4"><MarkedList items={[
            "business structure", "pricing", "insurance", "credentialing", "billing", "referrals", "policies",
            "scheduling", "expenses", "client flow", "systems", "taxes",
            "and how much money you actually need the practice to produce",
          ]} /></div>
          <Prose className="mt-5" paragraphs={[
            "Nobody taught you this part.",
            "So you start Googling. Joining Facebook groups. Saving posts. Downloading templates. Watching free trainings.",
            "And somehow you end up with more information and less clarity about what to do first.",
          ]} />
        </motion.div>
      </div>
      <Pull className="mt-8 sm:mt-10">The Club gives you structure.</Pull>
    </Section>
  );
}

/* ── 2 · Are you ever going to start? ─────────────────────────────────── */

function StartSection() {
  const reduce = useEntranceMotion();

  return (
    <Section surface="raised" space="lg" aria-label={club.start.title} containerClassName="max-w-3xl">
      <SectionTitle title={club.start.title} />
      <motion.div {...rise(reduce, 0.1)} className="mt-7 sm:mt-8">
        <Prose paragraphs={club.start.intro} />
        <GlassCard accent="plum" interactive={false} className="mt-8 p-7 sm:p-8">
          <MarkedList items={club.start.tried} />
        </GlassCard>
        <p className="mt-8 text-pretty font-display text-[1.25rem] italic leading-[1.45] text-white">
          {club.start.outro}
        </p>
      </motion.div>
    </Section>
  );
}

/* ── 3 · Reliable income, and doing it in the right order ─────────────── */

function HoldingBackSection() {
  const reduce = useEntranceMotion();

  return (
    <Section
      surface="deep"
      space="lg"
      aurora="violet"
      auroraIntensity={0.5}
      aria-label={club.holdingBack.title}
      containerClassName="max-w-3xl"
    >
      <SectionTitle title={club.holdingBack.title} />
      <motion.div {...rise(reduce, 0.1)} className="mt-7 sm:mt-8">
        <Prose paragraphs={[...club.holdingBack.lead, ...club.holdingBack.paragraphs]} />
        <div className="mt-7"><MarkedList items={[
          "Should I credential directly with insurance or start with a platform like Alma, Headway, Rula, Grow, or Talkspace?",
          "Which payer or platform options actually make sense for the kind of practice I want to build?",
        ]} /></div>
      </motion.div>
      <Cta label={club.holdingBack.cta} to={JOIN_ANCHOR} className="mt-7 sm:mt-8" />
    </Section>
  );
}

/* ── 3b · The quote, over the founder's film — as the source runs it ──── */

function QuoteFilmBand() {
  return (
    // Yvette's face sits in the top third of this 16:9 film. A short, wide
    // band cropped it away entirely (only her chin showed at 1440px), so the
    // band is tall enough to hold her head, the crop is anchored near the top,
    // and the line is set as a lower third under her rather than across her face.
    <VideoBand
      {...INTRO_FILM}
      objectPosition="50% 15%"
      captionAt="bottom"
      className="min-h-[26rem] md:min-h-[30rem] lg:min-h-[32rem] xl:min-h-[35rem] 2xl:min-h-[40rem] short:min-h-[28rem]"
      aria-label="A word from the founder"
    >
      <Pull>&ldquo;{club.holdingBack.quote}&rdquo;</Pull>
    </VideoBand>
  );
}

/* ── 4 · The part nobody warns you about ──────────────────────────────── */

function WarningSection() {
  const reduce = useEntranceMotion();

  return (
    <Section surface="base" space="lg" aria-label={club.warning.title} containerClassName="max-w-5xl">
      <SectionTitle title={club.warning.title} />
      {/* The source floats this photograph to the right of the copy. */}
      <div className="mt-7 grid items-center gap-8 sm:mt-8 lg:grid-cols-[1.25fr_0.75fr] lg:gap-14">
        <motion.div {...rise(reduce)} className="mx-auto w-full max-w-xs lg:order-last lg:max-w-none">
          <Framed picture={WARNING_PHOTO} imgClassName="aspect-square" />
        </motion.div>
        <motion.div {...rise(reduce, 0.1)} className="mx-auto w-full max-w-3xl">
          <Prose paragraphs={club.warning.paragraphs} />
        </motion.div>
      </div>

      <motion.div {...rise(reduce, 0.15)} className="mx-auto mt-8 max-w-3xl sm:mt-10">
        <GlassCard accent="gold" interactive={false} className="p-7 text-center sm:p-10">
          <h3 className="text-balance font-display text-[1.4rem] font-medium leading-[1.3] text-white sm:text-[1.7rem]">
            {club.warning.meetsYou}
          </h3>
          <GoldRule className="mx-auto mt-6" />
          <p className="copy-luxe mx-auto mt-6 max-w-xl text-pretty">{club.warning.meetsYouBody}</p>
          <p className="mt-7 text-[0.72rem] font-bold uppercase tracking-[0.2em] text-gold">
            {club.warning.closing}
          </p>
        </GlassCard>
      </motion.div>
    </Section>
  );
}

/* ── 4b · A clinician's story, on film ────────────────────────────────── */

/**
 * The proof, straight after the line it answers. The warning band closes on
 * "That's exactly why I created The Boss Move inside The Club." — so a
 * clinician describing the move he actually made belongs here rather than
 * before the problem has been named.
 */
function ClinicianStorySection() {
  return (
    <Section surface="deep" space="lg" aria-label={club.clinicianStory.title} containerClassName="max-w-4xl">
      <SectionTitle title={club.clinicianStory.title} />
      <TestimonialVideo {...STORY_FILM} title={club.clinicianStory.videoTitle} className="mt-7 sm:mt-8" />
    </Section>
  );
}

/* ── 5 · Three starting points ────────────────────────────────────────── */

function PersonasSection() {
  return (
    <Section surface="raised" space="lg" aurora="mixed" auroraIntensity={0.5} aria-label={club.personas.title}>
      <SectionTitle title={club.personas.title} body={club.personas.subtitle} />

      <RevealGroup
        as="ul"
        className="mx-auto mt-8 sm:mt-10 grid max-w-md list-none grid-cols-1 items-stretch gap-6 lg:max-w-none lg:grid-cols-3"
      >
        {club.personas.items.map((persona, i) => (
          <RevealItem key={persona.label} as="li" className="h-full">
            <GlassCard as="article" accent={accentAt(i)} className="flex h-full flex-col p-7 sm:p-8">
              <div className="flex items-center gap-4">
                <img
                  src={persona.image.src}
                  alt={persona.image.alt}
                  width={persona.image.width}
                  height={persona.image.height}
                  loading="lazy"
                  decoding="async"
                  className="h-20 w-20 shrink-0 rounded-full object-cover ring-1 ring-gold/30 sm:h-24 sm:w-24"
                />
                <LuxePill accent={accentAt(i)}>{persona.label}</LuxePill>
              </div>
              <h3 className="mt-5 text-balance font-display text-[1.35rem] font-medium leading-[1.25] text-white">
                {persona.title}
              </h3>
              <GoldRule width="w-10" className="mt-5" />
              <Prose paragraphs={persona.paragraphs} className="mt-5 flex-1 text-sm" />
              <p className="mt-7 font-display text-[1.05rem] italic text-gold">{persona.tagline}</p>
            </GlassCard>
          </RevealItem>
        ))}
      </RevealGroup>

      <Pull className="mt-9 sm:mt-10 lg:mt-12">{club.personas.closing}</Pull>
    </Section>
  );
}

/* ── 6 · Enter the Club ───────────────────────────────────────────────── */

function EnterSection() {
  const reduce = useEntranceMotion();

  return (
    <Section
      surface="deep"
      space="lg"
      aurora="gold"
      auroraIntensity={0.4}
      aria-label={club.enter.title}
      containerClassName="max-w-3xl"
    >
      <SectionTitle eyebrow={club.enter.eyebrow} title={club.enter.title} />
      {/* The source runs this photograph behind the copy under a plum wash.
          Here it is framed instead: type over a photograph cannot hold AA
          contrast in both themes. */}
      <motion.div {...rise(reduce)} className="mt-7 sm:mt-8">
        <Framed picture={ENTER_PHOTO} imgClassName="aspect-[16/9]" />
      </motion.div>
      <motion.div {...rise(reduce, 0.1)} className="mt-7 sm:mt-8">
        <Prose paragraphs={club.enter.paragraphs} />
      </motion.div>
      <Cta label={club.enter.cta} to={JOIN_ANCHOR} className="mt-8 sm:mt-10" />
    </Section>
  );
}

/* ── 6b · Picture this — set the way the Lounge sets its "looks like" card ── */

function PictureThisSection() {
  const reduce = useEntranceMotion();

  return (
    <Section surface="raised" space="lg" aria-label={club.pictureThis.title} containerClassName="max-w-3xl">
      <SectionTitle title={club.pictureThis.title} />
      <motion.div {...rise(reduce, 0.1)} className="mt-7 sm:mt-8">
        <GlassCard accent="plum" interactive={false} className="p-7 sm:p-10">
          <p className="copy-luxe text-pretty">{club.pictureThis.body}</p>
        </GlassCard>
      </motion.div>
    </Section>
  );
}

/* ── 7 · Five pillars ─────────────────────────────────────────────────── */

function PillarsSection() {
  return (
    <Section surface="base" space="lg" aria-label={club.pillars.title}>
      <SectionTitle
        eyebrow={club.pillars.eyebrow}
        title={club.pillars.title}
        body={club.pillars.body}
      />

      {/* The source's product shot. A band of its own there; here it leads
          the section it illustrates. */}
      <Framed picture={PROGRAM_MOCKUP} className="mx-auto mt-8 max-w-3xl sm:mt-10" imgClassName="aspect-[16/9]" />

      {/* Five items: the first spans the row so the remaining four sit 2 × 2
          instead of leaving an orphan under a 3-up grid. */}
      <RevealGroup as="ul" className="mt-8 sm:mt-10 grid list-none grid-cols-1 gap-6 md:grid-cols-2">
        {club.pillars.items.map((pillar, i) => (
          <RevealItem key={pillar.label} as="li" className={i === 0 ? "h-full md:col-span-2" : "h-full"}>
            <GlassCard as="article" accent={i === 0 ? "gold" : accentAt(i)} className="flex h-full flex-col p-7 sm:p-8">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[0.68rem] font-bold uppercase tracking-[0.22em] text-gold/80">
                  {pillar.label}
                </span>
                {pillar.badge && <LuxePill accent="gold">{pillar.badge}</LuxePill>}
              </div>
              <h3 className="mt-4 text-balance font-display text-[1.4rem] font-medium leading-[1.25] text-white">
                {pillar.title}
              </h3>
              <p className="copy-luxe mt-4 text-pretty text-[0.95rem]">{pillar.body}</p>
              {pillar.finePrint && (
                <p className="mt-5 border-t border-white/[0.07] pt-5 text-pretty text-xs leading-[1.7] text-orchid">
                  {pillar.finePrint}
                </p>
              )}
            </GlassCard>
          </RevealItem>
        ))}
      </RevealGroup>
    </Section>
  );
}

/* ── 8 · Bonuses ──────────────────────────────────────────────────────── */

/**
 * The source page singles out the current enrollment bonus: it is the only
 * boxed row in the section (tinted, bordered, with a slow pulsing glow and a
 * floating product shot), it carries a solid badge, and the remaining bonus
 * sits under it as a plain unboxed row. The same hierarchy here — one glass
 * card in the page's foil treatment, then quiet rows — rather than twin cards
 * that gave the two bonuses equal weight (sheet row 109).
 */
function BonusesSection() {
  // Row 285: every enrollee receives the Ramp-Up Rate Formula, so it is always
  // featured; the per-subscriber 14-day window no longer applies to the Club.
  const [featured, ...rest] = club.bonuses.items;

  return (
    <Section
      id="bonuses"
      surface="raised"
      space="lg"
      aurora="gold"
      auroraIntensity={0.35}
      aria-label={club.bonuses.title}
    >
      <SectionTitle title={club.bonuses.title} body={club.bonuses.body} />

      <RevealGroup as="ul" className="mx-auto mt-8 sm:mt-10 grid max-w-4xl list-none grid-cols-1 gap-6">
        {featured && (
        <RevealItem as="li">
          <GlassCard
            as="article"
            accent="gold"
            className="grid items-center gap-7 p-7 sm:p-8 md:grid-cols-[0.42fr_0.58fr] md:gap-10 lg:p-10"
          >
            {/* The glow the source animates on its featured row: the gold ring
                breathing behind the card. Still at rest for reduced motion. */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 -z-[1] animate-pulse-glow rounded-2xl shadow-glow-gold motion-reduce:animate-none"
            />
            <img
              src={featured.image.src}
              alt={featured.image.alt}
              width={featured.image.width}
              height={featured.image.height}
              loading="lazy"
              decoding="async"
              className="aspect-[16/9] h-auto w-full max-w-full rounded-xl object-cover motion-safe:animate-float"
            />
            <div className="flex flex-col items-start">
              <span className="inline-flex items-center rounded-full bg-gold-foil px-4 py-2 text-[0.68rem] font-bold uppercase tracking-[0.18em] text-night-deep shadow-[0_10px_28px_-12px_rgba(201,164,106,0.7)]">
                {featured.label}
              </span>
              <h3 className="mt-5 text-balance font-display text-[1.6rem] font-medium leading-[1.2] text-white sm:text-[1.85rem]">
                {featured.title}
              </h3>
              <p className="copy-luxe mt-4 text-pretty text-[0.95rem]">{featured.body}</p>
              {featured.body2 && <p className="copy-luxe mt-3 text-pretty text-[0.95rem]">{featured.body2}</p>}
              <p className="mt-6 text-pretty text-xs font-bold uppercase leading-[1.7] tracking-[0.14em] text-gold">
                {featured.note}
              </p>
            </div>
          </GlassCard>
        </RevealItem>
        )}

        {rest.map((bonus) => (
          <RevealItem key={bonus.title} as="li">
            <article className="grid items-center gap-6 border-t border-white/[0.07] px-2 pt-8 sm:px-4 md:grid-cols-[0.32fr_0.68fr] md:gap-10">
              <img
                src={bonus.image.src}
                alt={bonus.image.alt}
                width={bonus.image.width}
                height={bonus.image.height}
                loading="lazy"
                decoding="async"
                className="aspect-[16/9] h-auto w-full max-w-full rounded-xl object-cover"
              />
              <div className="flex flex-col items-start">
                <LuxePill accent="plum">{bonus.label}</LuxePill>
                <h3 className="mt-4 text-balance font-display text-[1.35rem] font-medium leading-[1.25] text-white">
                  {bonus.title}
                </h3>
                <p className="copy-luxe mt-3 text-pretty text-[0.95rem]">{bonus.body}</p>
                <p className="mt-4 text-pretty text-xs font-semibold uppercase leading-[1.7] tracking-[0.12em] text-orchid">
                  {bonus.note}
                </p>
              </div>
            </article>
          </RevealItem>
        ))}
      </RevealGroup>

      <Pull className="mt-9 sm:mt-10 lg:mt-12">{club.bonuses.closing}</Pull>
      <Cta label={club.bonuses.cta} to={JOIN_ANCHOR} className="mt-7 sm:mt-8" />
    </Section>
  );
}

/* ── 9 · Proof ────────────────────────────────────────────────────────── */

function TestimonialsSection() {
  return (
    <Section surface="deep" space="lg" aria-label={club.testimonials.title}>
      <SectionTitle title={club.testimonials.title} />
      <p className="mx-auto mt-4 max-w-3xl text-pretty text-center text-xs leading-[1.7] text-orchid-faint">
        {club.testimonials.disclosure}
      </p>
      <RevealGroup
        as="ul"
        className="mx-auto mt-8 sm:mt-10 grid max-w-5xl list-none grid-cols-1 gap-6 md:grid-cols-2"
      >
        {club.testimonials.items.map((item, i) => (
          <RevealItem key={item.name} as="li" className="h-full">
            <PhotoQuoteCard quote={item.quote} name={item.name} image={item.image} accent={accentAt(i)} />
          </RevealItem>
        ))}
      </RevealGroup>
    </Section>
  );
}

/**
 * The shared QuoteCard with the clinician's headshot, as the source shows each
 * of them. Same figure, glyph, rule and caption; the photograph joins the name.
 */
function PhotoQuoteCard({
  quote,
  name,
  image,
  accent = "gold",
}: {
  quote: string;
  name: string;
  image: Picture;
  accent?: Accent;
}) {
  return (
    <GlassCard as="figure" accent={accent} interactive={false} className="flex h-full flex-col p-7 sm:p-8">
      <span aria-hidden className="text-foil font-display text-[3rem] leading-none">
        &ldquo;
      </span>
      <blockquote className="copy-luxe mt-2 flex-1 text-pretty text-[0.95rem] italic">{quote}</blockquote>
      <GoldRule width="w-10" className="mt-6" />
      <figcaption className="mt-5 flex items-center gap-4">
        {/* The name is printed beside it, so the photograph stays silent. */}
        <img
          src={image.src}
          alt=""
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
          className="h-20 w-20 shrink-0 rounded-full object-cover ring-1 ring-gold/30"
        />
        <span className="min-w-0 text-[0.72rem] font-semibold uppercase tracking-[0.16em] text-gold">{name}</span>
      </figcaption>
    </GlassCard>
  );
}

/* ── 10 · Pace ────────────────────────────────────────────────────────── */

function PaceSection() {
  const reduce = useEntranceMotion();

  return (
    <Section surface="base" space="lg" aria-label={club.pace.title} containerClassName="max-w-3xl">
      <SectionTitle eyebrow={club.pace.eyebrow} title={club.pace.title} body={club.pace.body} />

      {/* The source's slider, with the source's arithmetic — see PaceCalculator. */}
      <motion.div {...rise(reduce, 0.1)} className="mt-7 sm:mt-8">
        <PaceCalculator prompt={club.pace.sliderPrompt} resultLabel={club.pace.resultLabel} />
        <Prose paragraphs={club.pace.paragraphs} align="center" className="mt-7 sm:mt-8" />
      </motion.div>

      <Pull className="mt-7 sm:mt-8">{club.pace.closing}</Pull>
    </Section>
  );
}

/* ── 11 · Value and price ─────────────────────────────────────────────── */

function ValueSection() {
  const reduce = useEntranceMotion();

  return (
    <Section
      id="join"
      surface="raised"
      space="lg"
      aurora="mixed"
      auroraIntensity={0.55}
      aria-label={club.value.title}
      className="scroll-mt-24"
      containerClassName="max-w-4xl"
    >
      <SectionTitle eyebrow={club.value.eyebrow} title={club.value.title} />

      <motion.div {...rise(reduce, 0.1)} className="mt-8 sm:mt-10">
        <GlassCard accent="gold" interactive={false} className="p-7 sm:p-10">
          <h3 className="text-balance text-center font-display text-[1.45rem] font-medium leading-[1.3] text-white sm:text-[1.75rem]">
            {club.value.subtitle}
          </h3>
          <p className="copy-luxe mx-auto mt-5 max-w-2xl text-pretty text-center">{club.value.body}</p>

          <ul className="mt-9 divide-y divide-white/[0.07] border-y border-white/[0.07]">
            {club.value.items.map((item) => (
              <li
                key={item.name}
                className="flex flex-col gap-1.5 py-5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8"
              >
                <div className="min-w-0">
                  <p className="font-display text-[1.1rem] font-medium text-white">{item.name}</p>
                  <p className="copy-luxe mt-1 text-pretty text-sm">{item.detail}</p>
                </div>
                <p className="shrink-0 whitespace-nowrap text-sm font-semibold text-gold">{item.worth}</p>
              </li>
            ))}
          </ul>

          <h3 className="mt-7 sm:mt-8 text-balance text-center text-[0.74rem] font-bold uppercase tracking-[0.2em] text-gold/85">
            {club.pricing.title}
          </h3>

          <div className="mt-7 flex flex-col items-center justify-center gap-5 sm:flex-row sm:gap-10">
            {club.pricing.options.map((option, i) => (
              <div key={option.price} className="flex items-center gap-5 sm:gap-10">
                {i > 0 && (
                  <span aria-hidden className="hidden font-display text-lg italic text-orchid sm:block">
                    or
                  </span>
                )}
                <p className="text-center">
                  <span className="text-foil block font-display text-[2.4rem] font-medium leading-none tracking-tight sm:text-[2.9rem]">
                    {option.price}
                  </span>
                  <span className="mt-2 block text-[0.72rem] font-semibold uppercase tracking-[0.16em] text-orchid">
                    {option.terms}
                  </span>
                </p>
              </div>
            ))}
          </div>

          <Cta label={club.pricing.cta} to={CLUB_JOIN_ROUTE} note={club.pricing.note} className="mt-7 sm:mt-8" />
          <p className="mt-5 text-center text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-green-bright">
            {club.pricing.guarantee}
          </p>
        </GlassCard>
      </motion.div>

      <motion.div {...rise(reduce, 0.15)} className="mx-auto mt-7 sm:mt-8 max-w-3xl">
        <PhotoQuoteCard
          quote={club.testimonials.closing.quote}
          name={club.testimonials.closing.name}
          image={club.testimonials.closing.image}
          accent="plum"
        />
      </motion.div>
    </Section>
  );
}

/* ── 12 · Your next move ──────────────────────────────────────────────── */

function NextMoveSection() {
  const reduce = useEntranceMotion();

  return (
    <Section
      surface="deep"
      space="xl"
      aria-label={club.nextMove.title}
      containerClassName="max-w-3xl"
      // The band is dark in both themes, so the veil below stays a veil and the
      // heading over it stays white when the site is in its light theme.
      data-media-surface
      backdrop={
        <>
          {/* The source sets these words over this photograph. A tall 9:16
              frame cropped into a wide band keeps the horizon, the sun and
              Yvette's silhouette in view at every width; the `y` bias holds
              the horizon high enough that the surf is not all a phone gets. */}
          <img
            src={NEXT_MOVE_PHOTO.src}
            alt=""
            aria-hidden
            width={NEXT_MOVE_PHOTO.width}
            height={NEXT_MOVE_PHOTO.height}
            loading="lazy"
            decoding="async"
            className="pointer-events-none absolute inset-0 size-full object-cover object-[center_45%]"
          />
          {/* Two token-based veils, not a radial: the light theme hides
              `bg-[radial-gradient(…)]` decorations outright, and this one is
              load-bearing. Together they hold ~11:1 on the white headline and
              ~5:1 on the foil eyebrow against the brightest pixel in the
              photograph (the sun), and close to the page floor at both edges
              so the band hands off to its neighbours without a seam. */}
          <div aria-hidden className="absolute inset-0 bg-night/55" />
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-b from-night-deep via-night-deep/55 to-night-deep"
          />
        </>
      }
    >
      <SectionTitle eyebrow={club.nextMove.eyebrow} title={club.nextMove.title} />
      {/* Body copy lifts off `copy-luxe`'s orchid for this band only. Orchid is
          the calm read on a flat near-black floor (5.2:1); against the sun in
          this photograph, even under the veil, it falls to 3.0:1. White at 85%
          holds 8.8:1 there and stays white on the light theme. */}
      <motion.div {...rise(reduce, 0.1)} className="mx-auto mt-7 w-full max-w-2xl sm:mt-8">
        <Prose
          paragraphs={club.nextMove.paragraphs}
          align="center"
          className="[&>p]:text-white/85"
        />
      </motion.div>
      <Pull className="mt-8 sm:mt-10">{club.nextMove.closing}</Pull>
      <p className="mx-auto mt-5 max-w-2xl text-balance text-center text-white/85">{club.nextMove.identity}</p>
      <Cta label={club.nextMove.cta} to={JOIN_ANCHOR} className="mt-7 sm:mt-8" />
    </Section>
  );
}

/* ── 13 · Accreditation — the source page's closing statement ─────────── */

function AccreditationSection() {
  return (
    <Section surface="deep" space="sm" aria-label="Continuing education accreditation" containerClassName="max-w-3xl">
      <p className="text-balance text-center font-display text-[1.2rem] italic text-white sm:text-[1.4rem]">
        {club.footerLine}
      </p>
      <NbccApproval text={club.nbcc} className="mt-6" />
    </Section>
  );
}


/* Keep this adjacent to buyer recognition; the approved Club VSL goes immediately above it. */
function ClubPhilosophy() {
  const title = "Learn How Your Practice Works Before You Delegate Parts of It.";
  return (
    <Section surface="raised" space="lg" aria-label={title} containerClassName="max-w-3xl">
      <SectionTitle title={title} />
      <div className="mt-7 space-y-5">
        <Prose paragraphs={[
          "I believe practice owners should understand the basic functions of their business before outsourcing them.",
          "That does not mean you should do billing, admin, or every operational task forever.",
          "It means you should understand enough to know:",
        ]} />
        <MarkedList items={[
          "what good billing looks like", "how insurance affects your numbers", "how credentialing works",
          "how third-party platforms affect your economics and client flow", "what your systems are supposed to accomplish",
          "what your policies need to protect", "what your practice actually costs to operate",
        ]} />
        <Prose paragraphs={["Because it is hard to manage something you never learned to understand."]} />
      </div>
      <Pull className="mt-8">Learn it first. Delegate it later.</Pull>
    </Section>
  );
}

function ClubDecisionSection() {
  const title = "Inside The Club, you will learn how to make smarter decisions about:";
  return (
    <Section surface="raised" space="md" aria-label={title} containerClassName="max-w-3xl">
      <SectionTitle title={title} />
      <GlassCard interactive={false} className="mt-7 p-6 sm:p-8">
        <MarkedList items={[
          "your business foundation", "pricing and financial targets",
          "insurance, private pay, third-party platforms, or a hybrid model",
          "credentialing", "client attraction and referral strategy", "policies and systems",
          "your schedule", "your transition from employment", "what you actually need before leaving your job",
        ]} />
      </GlassCard>
      <Prose className="mt-7" paragraphs={[
        "Credentialing gets its own in-depth course: Credential with Confidence is included with your enrollment.",
        "You will not leave with a carbon-copy practice.",
        "You will understand how to make decisions for yours.",
      ]} />
    </Section>
  );
}

function ClubReadinessSection() {
  const title = "The Club is for you if:";
  return (
    <Section surface="deep" space="md" aria-label={title} containerClassName="max-w-3xl">
      <SectionTitle title={title} />
      <div className="mt-7 space-y-6">
        <MarkedList items={[
          "you have not started yet", "you are building while employed", "you started but know your foundation is shaky",
          "you have been researching longer than you have been implementing", "you want structure and practical guidance you can follow at your own pace",
          "you want to leave employment when the numbers support it, not just because you are burned out",
        ]} />
        <Prose paragraphs={[
          "The Club is not for you if you already have an established practice and your primary problem is sustainability, caseload dependence, or owner workload.",
          "That is what The Lounge is for.",
        ]} />
        <div className="flex flex-wrap gap-4">
          <LuxeButton to="/lounge" variant="outline">Explore The Lounge</LuxeButton>
          <LuxeButton to="/boardroom" variant="outline">See The Boardroom</LuxeButton>
        </div>
      </div>
    </Section>
  );
}

function ClubFaqJump() {
  return (
    <Section surface="raised" space="sm" aria-label="Have More Questions?" containerClassName="max-w-3xl">
      <SectionTitle title="Have More Questions?" body="See what clinicians commonly ask before joining." />
      <div className="mt-6 flex flex-wrap justify-center gap-4">
        <LuxeButton href="#faq" variant="outline">View FAQs</LuxeButton>
        <LuxeButton to="/practicepreptraining" variant="outline">Start with the Free Practice Prep Training</LuxeButton>
        <LuxeButton to="/blog" variant="outline">Read the Private Practice Blog</LuxeButton>
      </div>
    </Section>
  );
}
