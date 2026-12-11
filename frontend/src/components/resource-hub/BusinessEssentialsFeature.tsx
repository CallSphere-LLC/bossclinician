import { Section } from "@/components/luxe/Section";
import { LuxeButton } from "@/components/luxe/LuxeButton";

/**
 * Featured Business Essentials band on /resource-hub (Yvette 2026-12-09:
 * "A featured Business Essentials section on the main Resources page").
 * Paid tools, so it is labelled with prices and sits after the hero rather
 * than inside the free-resource shelves.
 */
export function BusinessEssentialsFeature() {
  return (
    <Section surface="raised" space="md" aria-labelledby="business-essentials-feature">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-6 md:grid-cols-[1.05fr_1fr]">
        <img
          src="/images/business-essentials/ceo-bundle.webp"
          alt="The Boss Clinician Business Planner on a tablet beside the Business Tracker on a laptop"
          width={1672}
          height={941}
          loading="lazy"
          className="w-full rounded-2xl"
        />
        <div>
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-gold">Featured · Business Essentials</p>
          <h2 id="business-essentials-feature" className="mb-4 font-display text-3xl text-ink md:text-4xl">
            Run your practice like the CEO you are.
          </h2>
          <p className="mb-5 text-ink-dim">
            The Business Planner (2027 Edition) and the Google Sheets Business Tracker, with its Quick-Start Guide. Ready-to-use digital tools for your numbers, deadlines and priorities. One-time purchase, no subscription.
          </p>
          <ul className="mb-6 grid gap-1 text-sm text-ink">
            <li>Business Planner — 2027 Edition · <strong className="tabular-nums">$37</strong></li>
            <li>Business Tracker + Quick-Start Guide · <strong className="tabular-nums">$97</strong></li>
            <li>CEO Business Bundle (both) · <strong className="tabular-nums">$117</strong></li>
          </ul>
          <div className="flex flex-wrap gap-3">
            <LuxeButton to="/business-essentials" variant="foil" className="min-h-[44px]">Explore Business Essentials</LuxeButton>
            <LuxeButton to="/business-essentials#shop" variant="glass" className="min-h-[44px]">Compare options</LuxeButton>
          </div>
        </div>
      </div>
    </Section>
  );
}
