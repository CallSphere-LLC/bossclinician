import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import LinkInBio from "./LinkInBio";
import { SsrProvider } from "@/ssr/context";
import type { HeadDescriptor } from "@/seo/types";

function render() {
  const head: HeadDescriptor[] = [];
  const html = renderToString(<SsrProvider runtime={{ payload: { origin: "https://example.com", indexable: true, data: {} }, headSink: head }}><StaticRouter location="/link-in-bio"><LinkInBio /></StaticRouter></SsrProvider>);
  return { html, head };
}
describe("approved link-in-bio handoff", () => {
 const { html, head } = render();
 it("keeps the identity and introduces the approved audience", () => {
  expect(html).toContain("Build a private practice");
  expect(html).toContain("you can actually stay in.");
  expect(html).toContain("Hey, I’m Yvette Howard,");
  expect(html).toContain("@bossclinician");
  expect(html).toContain("I help mental health clinicians build and run a private practice");
  expect(head.at(-1)?.description).toContain("mental health clinicians");
  expect(html).not.toContain("Helping therapists");
 });
 it("orders four stage choices and their exact destinations once", () => {
  const routes = ["/practicepreptraining", "/private-practice-for-you", "/freedom-masterclass", "/hiring-quiz", "/boss-assessment", "/club", "/lounge", "/boardroom", "/retreats", "/replay-documentation", "/practice-quiz", "/resource-hub", "/about"];
  let previous = -1;
  for (const route of routes) { const tag=`href="${route}"`; expect(html.split(tag)).toHaveLength(2); const index=html.indexOf(tag); expect(index).toBeGreaterThan(previous); previous=index; }
  for (const label of ["Watch the Free Practice Prep Training", "Take the Free Quiz", "Watch the Free Lounge Masterclass", "Take the Hiring-Readiness Quiz", "Take the Group Practice Assessment", "Explore the Club", "Explore the Lounge", "Explore the Boardroom and Apply", "Explore the FlourisHealer Bali Retreat"]) expect(html).toContain(label);
 });
 it("keeps existing story, testimonials, social destinations and policies", () => {
  for(const text of ["Kristan L., LCSW", "Rosa M., LCSW", "Michael M., LPC", "Sharon S., LPC", "while working in dialysis", "LCSW", "Group Practice Owner", "Doctoral Candidate"]) expect(html).toContain(text);
  for(const href of ["https://instagram.com/bossclinician", "https://facebook.com/yvette.hwd", "https://threads.net/@bossclinician", "/privacy-policy", "/terms-of-use", "/financial-disclaimer", "/disclaimer"]) expect(html).toContain(`href="${href}"`);
  expect(html).not.toContain("Developer notes");expect(html).not.toContain("During a campaign");expect(html).not.toContain("Start Here");
 });
});

describe("link-in-bio v2 (migration 291)", () => {
  const headline = "Build a private practice that gives you the power to decide how much you earn, when you work, and how you live.";
  const buttons = [
    { id: 1, key: "lounge", label: "The Boss Clinician Lounge", description: "Lounge line", url: "/lounge", featured: true },
    { id: 2, key: "bali-retreat", label: "FlourisHealer Bali Retreat", description: "Bali line", url: "/retreats", featured: true },
    { id: 4, key: "masterclass", label: "FREE: Practice Freedom Masterclass", description: "", url: "/freedom-masterclass", featured: false },
    { id: 5, key: "club", label: "The Boss Clinician Club", description: "", url: "/club", featured: false },
    { id: 6, key: "boardroom", label: "The Boardroom", description: "", url: "/boardroom", featured: false },
    { id: 7, key: "business-tools", label: "Shop Business Tools", description: "", url: "/business-essentials", featured: false },
    { id: 8, key: "free-resources", label: "Explore Free Resources", description: "", url: "/resource-hub", featured: false },
  ];
  function renderAt(location: string, data: Record<string, unknown>) {
    const head: HeadDescriptor[] = [];
    const html = renderToString(<SsrProvider runtime={{ payload: { origin: "https://example.com", indexable: true, data }, headSink: head }}><StaticRouter location={location}><LinkInBio /></StaticRouter></SsrProvider>);
    return { html, head };
  }

  it("renders the new design at ?preview=v2, noindex, buttons in order with tracking", () => {
    const { html, head } = renderAt("/link-in-bio?preview=v2", { "link-in-bio:preview": { published: false, v2: { headline, buttons } } });
    expect(html).toContain(headline);
    expect(html).toContain("@bossclinician");
    expect(html).toContain("/images/link-in-bio/yvette.webp");
    let previous = -1;
    for (const b of buttons) {
      const index = html.indexOf(`href="${b.url}"`);
      expect(index).toBeGreaterThan(previous);
      previous = index;
      expect(html).toContain(`data-track="link-in-bio:${b.key}:${b.label}"`);
    }
    expect(html).not.toContain("Practice Freedom Scorecard");
    expect(html.match(/lib-v2-btn lib-v2-btn--featured/g)).toHaveLength(2);
    for (const gone of ["Kristan L., LCSW", "while working in dialysis", "Doctoral Candidate", "What are you working on right now?"]) expect(html).not.toContain(gone);
    for (const href of ["https://instagram.com/bossclinician", "/privacy-policy", "/terms-of-use", "/financial-disclaimer", "/disclaimer"]) expect(html).toContain(`href="${href}"`);
    expect(head.at(-1)?.noindex).toBe(true);
  });

  it("keeps the classic page live while unpublished", () => {
    const { html } = renderAt("/link-in-bio", { "link-in-bio:live": { published: false, v2: null } });
    expect(html).toContain("you can actually stay in.");
    expect(html).not.toContain("lib-v2");
  });

  it("serves the new design on the live address once published, indexable", () => {
    const { html, head } = renderAt("/link-in-bio", { "link-in-bio:live": { published: true, v2: { headline, buttons } } });
    expect(html).toContain(headline);
    expect(html).not.toContain("you can actually stay in.");
    expect(head.at(-1)?.noindex).toBeFalsy();
  });
});

describe("link-in-bio v3 design (migration 292)", () => {
  it("renders the v3 class and the starred phrase as a gold italic span in preview", () => {
    const head: HeadDescriptor[] = [];
    const headline = "Build a private practice that gives you the power to decide *how much you earn, when you work, and how you live.*";
    const v2 = { headline, design: "v3", buttons: [{ id: 1, key: "lounge", label: "The Lounge", description: "Pays you well", url: "/lounge", featured: true }] };
    const html = renderToString(<SsrProvider runtime={{ payload: { origin: "https://example.com", indexable: true, data: { "link-in-bio:preview": { published: true, v2 } } }, headSink: head }}><StaticRouter location="/link-in-bio?preview=v2"><LinkInBio /></StaticRouter></SsrProvider>);
    expect(html).toContain("lib-page lib-v2 lib-v3");
    expect(html).toContain('<em class="lib-v2-em">how much you earn, when you work, and how you live.</em>');
    expect(html).not.toContain("*how much");
    expect(head.at(-1)?.description).not.toContain("*");
  });

  it("keeps the v2 look without a design", () => {
    const html = renderToString(<SsrProvider runtime={{ payload: { origin: "https://example.com", indexable: true, data: { "link-in-bio:live": { published: true, v2: { headline: "Plain", buttons: [] } } } }, headSink: [] }}><StaticRouter location="/link-in-bio"><LinkInBio /></StaticRouter></SsrProvider>);
    expect(html).toContain("lib-page lib-v2");
    expect(html).not.toContain("lib-v3");
  });
});
