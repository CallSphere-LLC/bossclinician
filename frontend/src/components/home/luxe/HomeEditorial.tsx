import type { ReactNode } from "react";
import { Section, SectionTitle } from "@/components/luxe/Section";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { homePage } from "@/content/home";

function Editorial({ heading, aside, children, surface }: {
  heading: string;
  /** A conversational aside set directly beneath the heading. */
  aside?: ReactNode;
  children: ReactNode;
  surface: "base" | "deep" | "raised";
}) {
  return (
    <Section surface={surface} space="lg" aria-label={heading} containerClassName="max-w-4xl">
      <SectionTitle title={heading} body={aside} />
      <div className="copy-luxe mx-auto mt-8 max-w-2xl space-y-5 text-pretty">{children}</div>
    </Section>
  );
}

function Paragraphs({ items }: { items: readonly string[] }) {
  return <>{items.map((text, i) => <p key={i}>{text}</p>)}</>;
}

function List({ items }: { items: readonly string[] }) {
  return <ul className="list-disc space-y-2 pl-6 marker:text-gold">{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}

/**
 * The home page's problem-to-founder introduction, approved in the website
 * handoff of 21 Nov 2026 (sheet row 245). It replaces the earlier "You Didn’t
 * Decide to Build a Private Practice…" opening, which told the same story; the
 * longer personal history stays on the About page.
 */
export function HomeOpening() {
  const copy = homePage.opening;
  return (
    <Editorial
      heading={copy.heading}
      aside={<em className="italic">{copy.aside}</em>}
      surface="raised"
    >
      <Paragraphs items={copy.paragraphs} />
      <LuxeButton href={copy.href} variant="foil">{copy.cta}</LuxeButton>
    </Editorial>
  );
}

export function HomeCoreBelief() {
  const copy = homePage.coreBelief;
  return (
    <Editorial heading={copy.heading} surface="deep">
      <p>{copy.intro}</p>
      <List items={copy.list} />
      <Paragraphs items={copy.paragraphs} />
      <LuxeButton href={copy.href} variant="foil">{copy.cta}</LuxeButton>
    </Editorial>
  );
}

export function HomeTrust() {
  const copy = homePage.trust;
  return (
    <Editorial heading={copy.heading} surface="base">
      <p>{copy.intro}</p>
      <List items={copy.list} />
      <Paragraphs items={copy.paragraphs} />
    </Editorial>
  );
}

/**
 * "Picture this" — sits after the Club / Lounge / Boardroom cards (sheet row
 * 245). Everyday moments the reader is working toward, not a promised result.
 */
export function HomePictureThis() {
  const copy = homePage.pictureThis;
  return (
    <Editorial heading={copy.heading} surface="deep">
      <Paragraphs items={copy.paragraphs} />
    </Editorial>
  );
}

/**
 * A small retreat feature below the business offers — deliberately outside the
 * Build / Sustain / Lead progression, and not part of any membership.
 */
export function HomeRetreatFeature() {
  const copy = homePage.retreatFeature;
  return (
    <Section surface="base" space="sm" aria-label="FlourisHealer Retreats" containerClassName="max-w-3xl">
      <div className="text-center">
        <span className="eyebrow-luxe">{copy.eyebrow}</span>
        <p className="copy-luxe mx-auto mt-2 max-w-2xl text-pretty">
          {copy.body}
        </p>
        <LuxeButton to={copy.href} variant="outline" className="mt-7">{copy.cta}</LuxeButton>
      </div>
    </Section>
  );
}
