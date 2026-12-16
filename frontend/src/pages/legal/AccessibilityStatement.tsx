import type { ReactNode } from "react";
import { Seo } from "@/components/Seo";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { Section } from "@/components/luxe/Section";
import { cn } from "@/lib/cn";
import { accessibilityStatement as t } from "@/content/legal";

/**
 * /accessibility — the site's accessibility statement (QA sheet row 96).
 *
 * States only what the site actually does. Keep the "What we have done" list
 * true: each item is something in the code (Layout's skip link and landmarks,
 * the global :focus-visible outline in index.css, useEntranceMotion and the
 * reduced-motion rules, captions on the free trainings). The words live in
 * content/legal.ts so "Website text" can edit them.
 */

const LINK = cn(
  "text-gold underline decoration-gold/40 underline-offset-4",
  "transition-colors duration-300 hover:text-gold-bright hover:decoration-gold",
);

function Heading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mt-12 text-balance font-display text-[1.5rem] font-medium leading-snug text-white first:mt-0 sm:text-[1.75rem]">
      {children}
    </h2>
  );
}

function P({ children }: { children: ReactNode }) {
  return <p className="copy-luxe mt-4 text-pretty">{children}</p>;
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="mt-5 space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3.5">
          <span aria-hidden className="mt-[0.55rem] h-1.5 w-1.5 shrink-0 rotate-45 bg-gold" />
          <span className="copy-luxe min-w-0 text-pretty">{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default function AccessibilityStatement() {
  return (
    <>
      <Seo title={t.seo.title} description={t.seo.description} />

      <LuxePageHero eyebrow={t.hero.eyebrow} title={t.hero.title} lede={t.hero.lede} tone="gold" />

      <Section surface="base" space="md" aria-label={t.sectionLabel}>
        <article className="mx-auto max-w-[70ch]">
          <Heading>{t.commitment.heading}</Heading>
          <P>{t.commitment.body}</P>

          <Heading>{t.done.heading}</Heading>
          <List items={t.done.items} />

          <Heading>{t.known.heading}</Heading>
          <List items={t.known.items} />

          <Heading>{t.overlays.heading}</Heading>
          <P>{t.overlays.body}</P>

          <Heading>{t.barrier.heading}</Heading>
          <P>
            {t.barrier.before}{" "}
            <a href={`mailto:${t.email}`} className={LINK}>
              {t.email}
            </a>{" "}
            {t.barrier.after}
          </P>
        </article>
      </Section>
    </>
  );
}
