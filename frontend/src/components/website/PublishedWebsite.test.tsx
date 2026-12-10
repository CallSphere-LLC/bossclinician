import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { expect, it } from "vitest";
import type { HeadDescriptor } from "@/seo/types";
import { SsrProvider } from "@/ssr/context";
import { ssrKeys } from "@/ssr/keys";
import { PublishedWebsite } from "./PublishedWebsite";

it("renders the published event and its visible booking answers on both retreat URLs", () => {
  const intro = "Visit a private villa in Bali with other women who work in helping professions.";
  const document = {
    title: "Bali Retreat", placement: "replace",
    sections: [{
      id: "retreat", kind: "html", heading: "", media: "", alt: "", label: "", destination: "",
      body: `<section itemscope itemtype="https://schema.org/Event"><h1 itemprop="name">Bali Retreat</h1>
        <time itemprop="startDate" datetime="2027-06-15">June 15</time><p>${intro}</p>
        <img itemprop="image" src="/images/villa.webp" alt="The villa">
        <details><summary>Can I come alone?</summary><p>Yes. Meet other guests on the pre-trip call.</p></details>
        <details><summary>Photo credits</summary><p>Retreat team</p></details></section>`,
    }],
  };
  for (const url of ["/retreats", "/retreats/bali-2027"]) {
    const head: HeadDescriptor[] = [];
    const html = renderToString(
      <SsrProvider runtime={{ payload: { origin: "https://example.com", indexable: true, data: {
        [ssrKeys.websitePublication("retreats")]: document,
      } }, headSink: head }}>
        <StaticRouter location={url}><PublishedWebsite page="retreats" /></StaticRouter>
      </SsrProvider>,
    );
    expect(html).toContain('itemscope itemtype="https://schema.org/Event"');
    expect(html).toContain('datetime="2027-06-15"');
    expect(head[0]).toMatchObject({
      description: intro, image: "/images/villa.webp", canonicalPath: "/retreats",
      jsonLd: [{ "@type": "FAQPage", mainEntity: [{
        name: "Can I come alone?", acceptedAnswer: { text: "Yes. Meet other guests on the pre-trip call." },
      }] }],
    });
  }
});
