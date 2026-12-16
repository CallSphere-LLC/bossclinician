import { motion } from "motion/react";
import { Seo } from "@/components/Seo";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { Section } from "@/components/luxe/Section";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { disclaimer as t } from "@/content/legal";

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const VIEWPORT = { once: true, margin: "-10% 0px -6% 0px" } as const;

/**
 * The disclaimer as published at bossclinician.com/disclaimer. The live page
 * states its notice twice inside a single paragraph; the copy (held once,
 * rendered twice) lives in content/legal.ts so "Website text" can edit it.
 */
export default function Disclaimer() {
  const reduce = useEntranceMotion();

  return (
    <>
      <Seo
        title={t.seo.title}
        description={t.seo.description}
      />

      <LuxePageHero eyebrow={t.hero.eyebrow} title={t.hero.title} tone="gold" />

      <Section surface="base" space="md" aria-label={t.sectionLabel}>
        <motion.article
          className="mx-auto max-w-[70ch]"
          initial={reduce ? false : { opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={VIEWPORT}
          transition={{ duration: 0.7, ease: EASE }}
        >
          <p className="copy-luxe text-pretty break-words tracking-[0.02em]">
            {`${t.notice} ${t.notice}`}
          </p>
        </motion.article>
      </Section>
    </>
  );
}
