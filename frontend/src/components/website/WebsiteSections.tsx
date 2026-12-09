import { ClubCurriculumCalculator } from "./ClubCurriculumCalculator";
import { publicSiteUrl } from "@/lib/siteOrigins";
import { websiteColorStyles, type WebsiteColors } from "./websiteColors";
import { WebsiteHtmlContent } from "./WebsiteHtmlContent";
import "./websiteSections.css";

type SectionKind = "text" | "html" | "image" | "gallery" | "video" | "offer" | "roadmap" | "resources" | "faq" | "button" | "calculator";

export interface DraftSection {
  id: string;
  kind: SectionKind;
  heading: string;
  body: string;
  media: string;
  alt: string;
  label: string;
  destination: string;
  appearance?: "ivory" | "tinted" | "dark";
  colors?: WebsiteColors;
}
export interface WebsiteDocument {
  title: string;
  sections: DraftSection[];
  placement?: "before" | "after" | "replace";
  colors?: WebsiteColors;
}

export interface WebsiteDraft extends WebsiteDocument {
  revision: number;
  updatedAt?: string;
  publishedRevision?: number | null;
  publishedAt?: string | null;
}

function publicMedia(value: string, kind: "image" | "video") {
  const site = "https://www.bossclinician.com";
  const previewOrigin = publicSiteUrl("");
  try {
    const url = new URL(value, previewOrigin);
    const path = kind === "image" ? /^\/(images|uploads)\// : /^\/(videos|uploads)\//;
    if (![site, previewOrigin].includes(url.origin) || url.username || url.password || url.search || !path.test(url.pathname)) return null;
    return publicSiteUrl(url.pathname);
  } catch {
    return null;
  }
}

function publicDestination(value: string) {
  const href = value.trim();
  if (href.startsWith("#")) return href;
  if (href.startsWith("/") && !href.startsWith("//") && !href.includes("\\")) return publicSiteUrl(href);
  try {
    const url = new URL(href);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function WebsiteSection({ section, preview, page }: { section: DraftSection; preview: boolean; page: string }) {
  const { kind, heading, body, media, alt, label } = section;
  const items = body.split("\n").map((line) => line.trim()).filter(Boolean);
  const mediaUrls = media.split("\n").map((line) => publicMedia(line.trim(), kind === "video" ? "video" : "image"));
  const destination = publicDestination(section.destination);
  if (kind === "calculator") return <ClubCurriculumCalculator />;
  if (kind === "faq") {
    return <details data-appearance={section.appearance} style={websiteColorStyles(section.colors)}><summary>{heading || "Question"}</summary><p>{body}</p></details>;
  }
  return (
    <section data-appearance={section.appearance} style={websiteColorStyles(section.colors)}>
      {heading && <h2>{heading}</h2>}
      {kind === "html" ? (
        <WebsiteHtmlContent body={body} sectionId={section.id} page={page} preview={preview} />
      ) : ["roadmap", "resources"].includes(kind)
        ? <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
        : body && <p>{body}</p>}
      {(kind === "image" || kind === "gallery") && (
        <div className={kind === "gallery" ? "website-draft-media website-draft-gallery" : "website-draft-media"} tabIndex={kind === "gallery" ? 0 : undefined} aria-label={kind === "gallery" ? heading || "Photo gallery" : undefined}>
          {(kind === "image" ? mediaUrls.slice(0, 1) : mediaUrls).map((url, index) =>
            url && <img key={index} src={url} alt={alt.split("\n")[index] ?? ""} loading="lazy" referrerPolicy="no-referrer" />,
          )}
        </div>
      )}
      {kind === "video" && mediaUrls[0] && <video src={mediaUrls[0]} controls preload="none" aria-label={alt || heading || "Draft video"} />}
      {(kind === "button" || kind === "offer") && label && (
        !preview && destination
          ? <a className="website-draft-cta" href={destination}>{label}</a>
          : <button className="website-draft-cta" type="button" disabled>{label}</button>
      )}
    </section>
  );
}


export function WebsiteSections({ document, page, preview, standalone = false }: {
  document: WebsiteDocument;
  page: string;
  preview: boolean;
  standalone?: boolean;
}) {
  const customBody = standalone && document.sections[0]?.kind === "html";
  return (
    <div data-custom-body={customBody || undefined} className="website-draft-preview website-composed-content" data-page={page} style={websiteColorStyles(document.colors)}>
      {!customBody && <header>{standalone ? <h1>{document.title}</h1> : <h2>{document.title}</h2>}</header>}
      {document.sections.map((section) => <WebsiteSection key={section.id} section={section} preview={preview} page={page} />)}
    </div>
  );
}
