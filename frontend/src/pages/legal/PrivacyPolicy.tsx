import type { ReactNode } from "react";
import { motion } from "motion/react";
import { Seo } from "@/components/Seo";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { LuxePill } from "@/components/luxe/LuxeButton";
import { GoldRule, Section } from "@/components/luxe/Section";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { cn } from "@/lib/cn";
import { privacyPolicy as t } from "@/content/legal";

/* ── Document model ───────────────────────────────────────────────────────
   The live policy is a structured document — titled clauses, sub-headed
   groups and bulleted lists — so it is stored as that structure rather than
   as a flat paragraph array. The words, reproduced verbatim from
   bossclinician.com/privacy-policy, live in content/legal.ts so "Website
   text" can edit them; the clauses are assembled at render time. */

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const VIEWPORT = { once: true, margin: "-10% 0px -6% 0px" } as const;

const LINK = cn(
  "text-gold underline decoration-gold/40 underline-offset-4",
  "transition-colors duration-300 hover:text-gold-bright hover:decoration-gold",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold",
);

function Mail() {
  return (
    <a href={`mailto:${t.email}`} className={LINK}>
      {t.email}
    </a>
  );
}

/** Third-party references keep their original destinations. */
function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
    </a>
  );
}

type Block =
  | { kind: "p"; body: ReactNode }
  | { kind: "h3"; body: string }
  | { kind: "ul"; items: ReactNode[] };

interface Clause {
  id: string;
  heading: string;
  blocks: Block[];
}

function buildClauses(): Clause[] {
  const c = t.controls;
  return [
    {
      id: "introduction-and-summary",
      heading: t.introduction.heading,
      blocks: [
        { kind: "p", body: t.introduction.p1 },
        { kind: "p", body: <>{t.introduction.p2BeforeEmail}<Mail /></> },
        { kind: "p", body: t.introduction.p3 },
      ],
    },
    {
      id: "what-personal-information-we-collect-and-when",
      heading: t.collect.heading,
      blocks: [
        { kind: "p", body: t.collect.p1 },
        { kind: "p", body: t.collect.p2 },
        { kind: "h3", body: t.collect.youContactUs },
        { kind: "ul", items: t.collect.youContactUsItems },
        { kind: "h3", body: t.collect.weContactYou },
        { kind: "ul", items: t.collect.weContactYouItems },
        { kind: "h3", body: t.collect.weContactOthers },
        { kind: "ul", items: t.collect.weContactOthersItems },
      ],
    },
    {
      id: "your-privacy-controls",
      heading: c.heading,
      blocks: [
        { kind: "p", body: c.p1 },
        { kind: "p", body: c.p2 },
        {
          kind: "p",
          body: (
            <>
              {c.googleAnalytics.before}{" "}
              <Ext href="http://www.google.com/policies/technologies/types/">
                {c.googleAnalytics.cookiesLinkText}
              </Ext>{" "}
              {c.googleAnalytics.and}{" "}
              <Ext href="https://www.google.com/policies/privacy/key-terms/#toc-terms-identifier">
                {c.googleAnalytics.identifiersLinkText}
              </Ext>
              {c.googleAnalytics.middle}{" "}
              <Ext href="https://tools.google.com/dlpage/gaoptout/">{c.googleAnalytics.optOutLinkText}</Ext>
            </>
          ),
        },
        {
          kind: "p",
          body: (
            <>
              {c.paypal.before}{" "}
              <Ext href="https://www.paypal.com/webapps/mpp/ua/privacy-full">{c.paypal.linkText}</Ext>{c.paypal.after}
            </>
          ),
        },
        {
          kind: "p",
          body: (
            <>
              <Ext href="https://www.ftc.gov/site-information/privacy-policy/internet-cookies">
                {c.cookies.linkText}
              </Ext>{" "}
              {c.cookies.body}{" "}
              <Ext href="http://www.usa.gov/optout-instructions.shtml">
                {c.cookies.moreLinkText}
              </Ext>
              {c.cookies.after}
            </>
          ),
        },
        { kind: "ul", items: c.items },
        { kind: "p", body: c.p3 },
      ],
    },
    {
      id: "keeping-your-information-secure",
      heading: t.secure.heading,
      blocks: [{ kind: "p", body: t.secure.p1 }],
    },
    {
      id: "your-rights-to-your-information",
      heading: t.rights.heading,
      blocks: [
        { kind: "p", body: t.rights.p1 },
        {
          kind: "ul",
          items: [
            <>{t.rights.withdrawBeforeEmail}<Mail />{t.rights.withdrawAfterEmail}</>,
            ...t.rights.items,
          ],
        },
        { kind: "p", body: t.rights.p2 },
      ],
    },
    {
      id: "compliance",
      heading: t.compliance.heading,
      blocks: [
        { kind: "p", body: t.compliance.p1 },
        { kind: "p", body: t.compliance.p2 },
        { kind: "p", body: t.compliance.p3 },
        { kind: "p", body: <>{t.compliance.officerBeforeEmail}<Mail /></> },
      ],
    },
  ];
}

/** Dash-marked list, so the policy's bulleted clauses stay real list items. */
function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="mt-5 space-y-3.5 first:mt-0">
      {items.map((item, i) => (
        <li key={i} className="copy-luxe flex gap-3.5">
          <span aria-hidden className="mt-[0.9em] h-px w-3 shrink-0 bg-gold/60" />
          <span className="min-w-0 text-pretty break-words">{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default function PrivacyPolicy() {
  const reduce = useEntranceMotion();
  const CLAUSES = buildClauses();

  return (
    <>
      <Seo
        title={t.seo.title}
        description={t.seo.description}
      />

      <LuxePageHero
        eyebrow={t.hero.eyebrow}
        title={t.hero.title}
        tone="violet"
        actions={<LuxePill accent="gold">{t.hero.updated}</LuxePill>}
      />

      <Section surface="base" space="md" aria-label={t.hero.title}>
        <div className="mx-auto max-w-[62rem] xl:grid xl:grid-cols-[minmax(0,1fr)_15rem] xl:gap-8">
          <nav aria-label={t.index.sectionsLabel} className="mb-10 xl:hidden">
            <details className="rounded-xl border border-gold/25 bg-white/[0.04] p-4">
              <summary className="cursor-pointer rounded-md px-1 py-2 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
                {t.index.toggle}
              </summary>
              <ul className="mt-3 border-t border-white/10 pt-3">
                {CLAUSES.map((clause) => (
                  <li key={clause.id}>
                    <a
                      href={`#${clause.id}`}
                      className="block min-h-[44px] rounded-md px-2 py-3 text-sm leading-snug text-orchid-dim hover:bg-white/[0.05] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                    >
                      {clause.heading}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          </nav>
          <article className="mx-auto max-w-[70ch] space-y-10 xl:mx-0">
            {CLAUSES.map((clause) => (
              <motion.section
                key={clause.id}
                id={clause.id}
                aria-labelledby={`${clause.id}-heading`}
                className="scroll-mt-28"
                initial={reduce ? false : { opacity: 0, y: 22 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={VIEWPORT}
                transition={{ duration: 0.7, ease: EASE }}
              >
                <GoldRule width="w-8" className="mb-5" />
                <h2
                  id={`${clause.id}-heading`}
                  className="text-balance font-display text-[1.3rem] font-medium leading-[1.3] text-white sm:text-[1.55rem]"
                >
                  {clause.heading}
                </h2>

                <div className="mt-6">
                  {clause.blocks.map((block, i) => {
                    if (block.kind === "h3") {
                      return (
                        <h3
                          key={i}
                          className="text-foil mt-8 font-display text-[1.05rem] italic leading-snug first:mt-0 sm:text-[1.15rem]"
                        >
                          {block.body}
                        </h3>
                      );
                    }

                    if (block.kind === "ul") return <Bullets key={i} items={block.items} />;

                    return (
                      <p key={i} className="copy-luxe mt-5 text-pretty break-words first:mt-0">
                        {block.body}
                      </p>
                    );
                  })}
                </div>
              </motion.section>
            ))}
          </article>

          <nav aria-label={t.index.sectionsLabel} className="hidden xl:block">
            <div className="sticky top-28">
              <GlassCard accent="gold" interactive={false} className="p-5">
                <ul className="max-h-[calc(100vh-11rem)] space-y-0.5 overflow-y-auto">
                  {CLAUSES.map((clause) => (
                    <li key={clause.id}>
                      <a
                        href={`#${clause.id}`}
                        className={cn(
                          "group flex min-h-[44px] items-center gap-3 rounded-lg px-2 py-2.5",
                          "text-sm leading-snug text-orchid-dim transition-colors duration-300",
                          "hover:bg-white/[0.05] hover:text-white",
                          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold",
                        )}
                      >
                        <span
                          aria-hidden
                          className="h-px w-3 shrink-0 bg-gold/50 transition-all duration-300 group-hover:w-5 group-hover:bg-gold"
                        />
                        <span className="min-w-0">{clause.heading}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </GlassCard>
            </div>
          </nav>
        </div>
      </Section>
    </>
  );
}
