import { useEffect, useState } from "react";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { RevealGroup, RevealItem } from "@/components/ui/Reveal";
import { PRACTICE_SUPPORT_ID, practiceSupport, type PracticeSupportCard } from "@/content/resourceHub";
import {
  DEFAULT_LOUNGE_PRICING,
  LOUNGE_PRICES,
  fetchLoungePricing,
  type LoungePricingStatus,
} from "@/content/loungePricing";
import { TONE } from "./accents";

/** The Lounge Member monthly price for the current founding/standard phase. */
function useLoungeMemberPrice(): string {
  const [status, setStatus] = useState<LoungePricingStatus>(DEFAULT_LOUNGE_PRICING);
  useEffect(() => {
    let cancelled = false;
    fetchLoungePricing()
      .then((next) => { if (!cancelled) setStatus(next); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  return `From ${LOUNGE_PRICES.member[status.general.phase].monthlyPrice}`;
}

function SupportCard({ card, price }: { card: PracticeSupportCard; price: string }) {
  const tone = TONE.neutral;
  return (
    <GlassCard as="article" accent="neutral" className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        {/* The problem leads; the product answers it. */}
        <h4 className="text-balance font-display text-[1.25rem] font-medium leading-[1.25] text-white sm:text-[1.35rem]">
          {card.problem}
        </h4>
        <img
          src={card.image.src}
          alt={card.image.alt}
          width={480}
          height={270}
          loading="lazy"
          decoding="async"
          className="mt-5 aspect-[16/9] w-full rounded-lg bg-white/90 object-contain p-2"
        />
        <p className={`mt-5 text-[0.7rem] font-bold uppercase leading-snug tracking-[0.12em] sm:text-[0.66rem] sm:tracking-[0.18em] ${tone.label}`}>
          {card.product}
        </p>
        <p className="copy-luxe mt-2 flex-1 text-pretty text-sm">{card.description}</p>
        {/* Prices use the body font, bold and tabular, never the display serif. */}
        <p className="mt-4 font-body text-base font-bold tabular-nums text-white">{price}</p>
        <LuxeButton
          variant="outline"
          size="sm"
          href={card.href}
          className="mt-5 min-h-[44px] w-full tracking-[0.1em] sm:tracking-[0.14em]"
        >
          {card.ctaLabel}
        </LuxeButton>
      </div>
    </GlassCard>
  );
}

/**
 * "What Does Your Practice Need Right Now?" (Yvette, 16 Dec 2026): Sustain It's
 * problem-first product shelf, between the Practice Freedom Audit and the
 * Lounge invitation. Always rendered (no data wait) so /resource-hub#practice-support
 * has a target when useHashScroll runs.
 */
export function PracticeSupport() {
  const loungePrice = useLoungeMemberPrice();
  return (
    <section id={PRACTICE_SUPPORT_ID} className="mt-14 scroll-mt-24" aria-labelledby={`${PRACTICE_SUPPORT_ID}-heading`}>
      <h3
        id={`${PRACTICE_SUPPORT_ID}-heading`}
        className="text-balance font-display text-[1.6rem] font-medium leading-[1.2] text-white sm:text-[2rem]"
      >
        {practiceSupport.heading}
      </h3>
      <p className="copy-luxe mt-4 max-w-[62ch] text-pretty">{practiceSupport.sub}</p>
      <RevealGroup
        as="ul"
        className="mt-8 grid list-none grid-cols-1 items-stretch gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3"
      >
        {practiceSupport.cards.map((card) => (
          <RevealItem key={card.id} as="li" className="h-full">
            <SupportCard card={card} price={card.price ?? loungePrice} />
          </RevealItem>
        ))}
      </RevealGroup>
    </section>
  );
}
