import { type ReactNode, useMemo } from "react";
import { usePageData } from "@/hooks/usePageData";
import { ssrKeys } from "@/ssr/keys";
import { getWebsitePublication } from "@/lib/api";
import { Seo } from "@/components/Seo";
import NotFound from "@/pages/NotFound";
import { isStandaloneWebsitePage, websitePath } from "./websitePages";
import { DomUtils, parseDocument } from "htmlparser2";
import { sanitizeWebsiteHtml } from "./websiteHtml";
import { WebsiteSections, type WebsiteDocument } from "./WebsiteSections";

function publicationDescription(document: WebsiteDocument): string {
  for (const section of document.sections) {
    const paragraphs = section.kind === "html"
      ? DomUtils.getElementsByTagName("p", parseDocument(sanitizeWebsiteHtml(section.body, false)).children)
          .map(node => DomUtils.textContent(node))
      : [section.body];
    const introduction = paragraphs.map(text => text.replace(/\s+/g, " ").trim()).find(text => text.length >= 60);
    if (introduction) return introduction;
  }
  return document.title;
}

export function PublishedWebsite({ page, children }: { page: string; children?: ReactNode }) {
  const publication = usePageData(ssrKeys.websitePublication(page), () => getWebsitePublication(page));
  const content = publication.data;
  const standalone = isStandaloneWebsitePage(page) || content?.placement === "replace";
  const description = useMemo(
    () => standalone && content ? publicationDescription(content) : undefined,
    [standalone, content],
  );
  if (standalone) {
    if (publication.status === "loading") return null;
    if (!content) return <NotFound />;
    return (
      <>
        <Seo title={content.title + " | Boss Clinician"} description={description} canonicalPath={websitePath(page)} />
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
