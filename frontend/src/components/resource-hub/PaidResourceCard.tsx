import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import type { PaidResourceData } from "@/content/resourceHub";
import { TONE } from "./accents";

/**
 * A paid resource (sheet row 263). Deliberately quieter than ResourceCard: the
 * neutral ribbon every paid offer on the hub already uses, no featured
 * outline, a small product image beside the title instead of a full band, and
 * an outline button rather than glass. The free cards above stay the lead.
 */
export function PaidResourceCard({ card }: { card: PaidResourceData }) {
  const tone = TONE.neutral;

  return (
    <GlassCard as="article" accent="neutral" className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-start gap-4">
          {card.image && (
            <img
              src={card.image.src}
              alt={card.image.alt}
              width={96}
              height={72}
              loading="lazy"
              decoding="async"
              className="h-[72px] w-24 shrink-0 rounded-lg bg-white/90 object-contain p-1"
            />
          )}
          <div className="min-w-0">
            <p
              className={`text-[0.7rem] font-bold uppercase leading-none tracking-[0.12em] sm:text-[0.64rem] sm:tracking-[0.18em] ${tone.label}`}
            >
              {card.label}
            </p>
            <h4 className="mt-2.5 text-balance font-display text-[1.1rem] font-medium leading-[1.25] text-white">
              {card.title}
            </h4>
            {card.officialName && card.officialName !== card.title && <p className="mt-2 text-sm text-orchid">{card.officialName}</p>}
          </div>
        </div>

        <div className="mt-4 flex-1">
          {card.description && <p className="copy-luxe text-pretty text-sm">{card.description}</p>}
        </div>

        {/* Prices use the body font, bold and tabular, never the display serif. */}
        <p className="mt-4 font-body text-base font-bold tabular-nums text-white">{card.price}</p>
        {card.caption && <p className="mt-1 text-pretty text-sm text-orchid">{card.caption}</p>}

        {card.href && (
          <LuxeButton
            variant="outline"
            size="sm"
            href={card.href}
            className="mt-5 min-h-[44px] w-full tracking-[0.1em] sm:tracking-[0.14em]"
          >
            {card.ctaLabel}
          </LuxeButton>
        )}
      </div>
    </GlassCard>
  );
}
