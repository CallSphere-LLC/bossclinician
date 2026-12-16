import { motion } from "motion/react";
import { Seo } from "@/components/Seo";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { Section } from "@/components/luxe/Section";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { cn } from "@/lib/cn";
import { financialDisclaimer as t } from "@/content/legal";

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const VIEWPORT = { once: true, margin: "-10% 0px -6% 0px" } as const;

export default function FinancialDisclaimer() {
  const reduce = useEntranceMotion();

  return (
    <>
      <Seo
        title={t.seo.title}
        description={t.seo.description}
      />

      <LuxePageHero eyebrow={t.hero.eyebrow} title={t.hero.title} tone="green" />

      <Section surface="base" space="md" aria-label={t.sectionLabel}>
        <motion.article
          className="mx-auto max-w-[70ch] space-y-5"
          initial={reduce ? false : { opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={VIEWPORT}
          transition={{ duration: 0.7, ease: EASE }}
        >
          {t.paragraphs.map((paragraph, i) => (
            <p
              key={i}
              className={cn(
                "copy-luxe text-pretty break-words tracking-[0.02em]",
                // The document's own opening line, which frames everything under it.
                i === 0 && "text-white",
              )}
            >
              {paragraph}
            </p>
          ))}
        </motion.article>
      </Section>
    </>
  );
}
