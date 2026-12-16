import { type ReactNode, useMemo } from "react";
import { usePageData } from "@/hooks/usePageData";
import { ssrKeys } from "@/ssr/keys";
import { getWebsitePublication } from "@/lib/api";
import { Seo } from "@/components/Seo";
import { faqPageNode } from "@/seo/schema";
import type { JsonLdNode } from "@/seo/types";
import { useHeadContext } from "@/ssr/context";
import NotFound from "@/pages/NotFound";
import { isStandaloneWebsitePage, websitePath } from "./websitePages";
import { DomUtils, parseDocument } from "htmlparser2";
import { sanitizeWebsiteHtml } from "./websiteHtml";
import { WebsiteSections, type WebsiteDocument } from "./WebsiteSections";
import { siteTextDocument } from "@/siteText/runtime";

function publicationMetadata(document: WebsiteDocument) {
  let description: string | undefined;
  let image: string | undefined;
  const questions: Array<{ q: string; a: string }> = [];
  const videos: JsonLdNode[] = [];
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  for (const section of document.sections) {
    if (section.kind === "faq" && section.heading && section.body) {
      questions.push({ q: section.heading, a: section.body });
    }
    if (section.kind !== "html") {
      const body = clean(section.body);
      if (!description && body.length >= 60) description = body;
      continue;
    }
    const nodes = parseDocument(sanitizeWebsiteHtml(section.body, false)).children;
    description ??= DomUtils.getElementsByTagName("p", nodes)
      .map(node => clean(DomUtils.textContent(node))).find(text => text.length >= 60);
    image ??= DomUtils.getElementsByTagName("img", nodes)
      .find(node => node.attribs.itemprop === "image")?.attribs.src;
    // A <figure itemscope itemtype="https://schema.org/VideoObject"> around a
    // <video> becomes VideoObject structured data: name from the video
    // aria-label, thumbnail from its poster, file from its <source>, and
    // description / duration / uploadDate from itemprop children.
    for (const figure of DomUtils.getElementsByTagName("figure", nodes)) {
      if (!/schema\.org\/VideoObject$/.test(figure.attribs.itemtype ?? "")) continue;
      const video = DomUtils.getElementsByTagName("video", figure.children)[0];
      if (!video) continue;
      const prop = (name: string) => DomUtils.findOne(node => node.attribs.itemprop === name, figure.children);
      const source = DomUtils.getElementsByTagName("source", video.children)[0];
      const description = prop("description");
      const duration = prop("duration");
      const uploaded = prop("uploadDate");
      const name = video.attribs["aria-label"];
      if (!name || !video.attribs.poster) continue;
      videos.push({
        "@type": "VideoObject",
        name,
        description: description ? clean(DomUtils.textContent(description)) : name,
        thumbnailUrl: video.attribs.poster,
        ...(source?.attribs.src ? { contentUrl: source.attribs.src } : {}),
        ...(duration?.attribs.datetime ? { duration: duration.attribs.datetime } : {}),
        ...(uploaded?.attribs.datetime ? { uploadDate: uploaded.attribs.datetime } : {}),
      });
    }
    for (const details of DomUtils.getElementsByTagName("details", nodes)) {
      const summary = DomUtils.getElementsByTagName("summary", details.children, false)[0];
      if (!summary) continue;
      const q = clean(DomUtils.textContent(summary));
      const a = clean(details.children.filter(child => child !== summary)
        .map(child => DomUtils.textContent(child)).join(" "));
      if (q.endsWith("?") && a) questions.push({ q, a });
    }
  }
  return { description: description ?? document.title, image, questions, videos };
}

export function PublishedWebsite({ page, children }: { page: string; children?: ReactNode }) {
  const publication = usePageData(ssrKeys.websitePublication(page), () => getWebsitePublication(page));
  // The owner's "Website text" edits, laid over the builder's own words. The
  // same object comes back when she has none, so nothing else re-renders.
  const content = publication.data ? siteTextDocument(page, publication.data) : publication.data;
  const standalone = isStandaloneWebsitePage(page) || content?.placement === "replace";
  const { origin } = useHeadContext();
  const metadata = useMemo(
    () => standalone && content ? publicationMetadata(content) : undefined,
    [standalone, content],
  );
  if (standalone) {
    if (publication.status === "loading") return null;
    if (!content || !metadata) return <NotFound />;
    const path = websitePath(page);
    return (
      <>
        <Seo title={content.title + " | Boss Clinician"} description={metadata.description} canonicalPath={path}
          image={metadata.image}
          jsonLd={metadata.questions.length || metadata.videos.length
            ? [
              ...(metadata.questions.length ? [faqPageNode(origin, path, metadata.questions)] : []),
              ...metadata.videos,
            ]
            : undefined}
        />
        <WebsiteSections document={content} page={page} preview={false} standalone />
      </>
    );
  }

  if (!content) return children;
  const sections = <WebsiteSections document={content} page={page} preview={false} />;
  return content.placement === "before"
    ? <>{sections}{children}</>
    : <>{children}{sections}</>;
}
