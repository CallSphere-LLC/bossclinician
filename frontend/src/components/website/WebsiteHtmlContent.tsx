import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { publicSiteUrl } from "@/lib/siteOrigins";
import { ClubCurriculumCalculator } from "./ClubCurriculumCalculator";
import { sanitizeWebsiteHtml, websiteHtmlStyles } from "./websiteHtml";

export function WebsiteHtmlContent({ body, sectionId, page, preview }: {
  body: string; sectionId: string; page: string; preview: boolean;
}) {
  const scope = "boss-html-" + sectionId.replace(/[^a-z0-9-]/gi, "");
  const markup = useMemo(() => ({ __html: sanitizeWebsiteHtml(body, preview, scope, publicSiteUrl("")) }), [body, preview, scope]);
  const css = useMemo(() => websiteHtmlStyles(body, scope, publicSiteUrl("")), [body, scope]);
  const content = useRef<HTMLDivElement>(null);
  const [calculator, setCalculator] = useState<Element | null>(null);
  useEffect(() => {
    setCalculator(page === "club" ? content.current?.querySelector('[data-boss-component="club-calculator"]') ?? null : null);
  }, [page, markup]);
  return (
    <>
      {css && <style>{css}</style>}
      <div id={scope} ref={content} className="website-html-section" dangerouslySetInnerHTML={markup} />
      {calculator && createPortal(<ClubCurriculumCalculator />, calculator)}
    </>
  );
}
