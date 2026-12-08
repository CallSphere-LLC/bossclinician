import type { ReactNode } from "react";
import { usePageData } from "@/hooks/usePageData";
import { ssrKeys } from "@/ssr/keys";
import { getWebsitePublication } from "@/lib/api";
import { Seo } from "@/components/Seo";
import NotFound from "@/pages/NotFound";
import { isStandaloneWebsitePage, websitePath } from "./websitePages";
import { WebsiteSections } from "./WebsiteSections";

export function PublishedWebsite({ page, children }: { page: string; children?: ReactNode }) {
  const publication = usePageData(ssrKeys.websitePublication(page), () => getWebsitePublication(page));
  const content = publication.data;
  if (isStandaloneWebsitePage(page) || content?.placement === "replace") {
    if (publication.status === "loading") return null;
    if (!content) return <NotFound />;
    return (
      <>
        <Seo title={content.title + " | Boss Clinician"} canonicalPath={websitePath(page)} />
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
