import { type ReactNode, useMemo } from "react";
import { usePageData } from "@/hooks/usePageData";
import { ssrKeys } from "@/ssr/keys";
import { getWebsitePublication } from "@/lib/api";
import { Seo } from "@/components/Seo";
import { faqPageNode } from "@/seo/schema";
import { useHeadContext } from "@/ssr/context";
import NotFound from "@/pages/NotFound";
import { isStandaloneWebsitePage, websitePath } from "./websitePages";
import { DomUtils, parseDocument } from "htmlparser2";
import { sanitizeWebsiteHtml } from "./websiteHtml";
import { WebsiteSections, type WebsiteDocument } from "./WebsiteSections";

function publicationMetadata(document: WebsiteDocument) {
  let description: string | undefined;
  let image: string | undefined;
  const questions: Array<{ q: string; a: string }> = [];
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
    for (const details of DomUtils.getElementsByTagName("details", nodes)) {
      const summary = DomUtils.getElementsByTagName("summary", details.children, false)[0];
      if (!summary) continue;
      const q = clean(DomUtils.textContent(summary));
      const a = clean(details.children.filter(child => child !== summary)
        .map(child => DomUtils.textContent(child)).join(" "));
      if (q.endsWith("?") && a) questions.push({ q, a });
    }
  }
  return { description: description ?? document.title, image, questions };
}

export function PublishedWebsite({ page, children }: { page: string; children?: ReactNode }) {
  const publication = usePageData(ssrKeys.websitePublication(page), () => getWebsitePublication(page));
  const content = publication.data;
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
          jsonLd={metadata.questions.length ? [faqPageNode(origin, path, metadata.questions)] : undefined}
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
