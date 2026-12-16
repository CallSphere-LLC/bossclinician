import type { ReactNode } from "react";
import { Link } from "react-router";
import { Seo } from "@/components/Seo";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { LuxePageHero } from "@/components/luxe/LuxePageHero";
import { Section } from "@/components/luxe/Section";
import { openCookiePreferences } from "@/lib/consent";
import { cn } from "@/lib/cn";
import { cookiePolicy as t, type CookieRow as Row } from "@/content/legal";

/**
 * /cookie-policy — what this site stores in a visitor's browser and why.
 *
 * Written for this site (QA sheet row 96, 15 Oct 2026); her Kajabi site had no
 * cookie policy of its own. It describes what the code actually sets — the
 * cookie names come from backend/src/auth, routes/public/affiliateTracking.ts
 * and services/voice, the categories from lib/consent.ts — so a change to any
 * of those should be reflected here.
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

/** A table on wide screens; on a phone each row reads as a small card. */
function CookieTable({ rows, caption }: { rows: Row[]; caption: string }) {
  return (
    <div className="mt-6 overflow-hidden rounded-2xl border border-white/10">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="hidden bg-white/[0.04] sm:table-header-group">
          <tr>
            <th scope="col" className="px-4 py-3 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-gold">
              {t.table.nameHeading}
            </th>
            <th scope="col" className="px-4 py-3 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-gold">
              {t.table.purposeHeading}
            </th>
            <th scope="col" className="px-4 py-3 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-gold">
              {t.table.lastsHeading}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} className="block border-t border-white/10 first:border-t-0 sm:table-row sm:first:border-t">
              <th scope="row" className="block px-4 pt-4 align-top font-semibold text-white sm:table-cell sm:py-4 [overflow-wrap:anywhere]">
                {row.name}
              </th>
              <td className="copy-luxe block px-4 pt-1.5 align-top text-pretty sm:table-cell sm:py-4">{row.purpose}</td>
              <td className="block px-4 pb-4 pt-1.5 align-top text-orchid-faint sm:table-cell sm:py-4">
                <span className="sm:hidden">{t.table.lastsPrefix}</span>
                {row.lasts}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CookiePolicy() {
  return (
    <>
      <Seo title={t.seo.title} description={t.seo.description} />

      <LuxePageHero eyebrow={t.hero.eyebrow} title={t.hero.title} lede={t.hero.lede} tone="gold" />

      <Section surface="base" space="md" aria-label={t.sectionLabel}>
        <article className="mx-auto max-w-[70ch]">
          <Heading>{t.whatCookiesAre.heading}</Heading>
          <P>{t.whatCookiesAre.body}</P>

          <Heading>{t.howWeUse.heading}</Heading>
          <P>{t.howWeUse.body}</P>

          <Heading>{t.essential.heading}</Heading>
          <P>{t.essential.body}</P>
          <CookieTable rows={t.essential.rows} caption={t.essential.caption} />

          <Heading>{t.optional.heading}</Heading>
          <P>{t.optional.body}</P>
          <CookieTable rows={t.optional.rows} caption={t.optional.caption} />

          <Heading>{t.analytics.heading}</Heading>
          {t.analytics.paragraphs.map((paragraph, i) => (
            <P key={i}>{paragraph}</P>
          ))}

          <Heading>{t.otherServices.heading}</Heading>
          <P>
            {t.otherServices.before}{" "}
            <Link to="/privacy-policy" className={LINK}>
              {t.otherServices.privacyLinkText}
            </Link>{" "}
            {t.otherServices.after}
          </P>

          <Heading>{t.changingChoice.heading}</Heading>
          <P>{t.changingChoice.body}</P>
          <LuxeButton type="button" variant="glass" size="md" onClick={openCookiePreferences} className="mt-6 min-h-[44px]">
            {t.changingChoice.button}
          </LuxeButton>

          <Heading>{t.changes.heading}</Heading>
          <P>{t.changes.body}</P>

          <Heading>{t.questions.heading}</Heading>
          <P>
            {t.questions.before}{" "}
            <a href={`mailto:${t.email}`} className={LINK}>
              {t.email}
            </a>
            {t.questions.after}
          </P>
        </article>
      </Section>
    </>
  );
}
