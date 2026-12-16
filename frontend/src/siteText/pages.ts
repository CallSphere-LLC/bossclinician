import type { ComponentType } from "react";
import { getWebsitePublication } from "@/lib/api";
import {
  humanizeLocator,
  listHtmlFields,
  listObjectFields,
  type SiteTextField,
} from "./core";
import { HTML_SOURCES, OBJECT_SOURCES } from "./sources";
import { builderSourceIds, originalObject } from "./runtime";

/**
 * The pages "Website text" offers, in her words, and where each page's words
 * come from. Adding a page whose copy already lives in a content object is one
 * entry here plus one line in sources.ts.
 */
export interface SiteTextPage {
  key: string;
  label: string;
  path: string;
  blurb: string;
  /** The page-builder key, when builder sections can sit on (or replace) this page. */
  builderPage?: string;
  objects?: string[];
  html?: string[];
  component: () => Promise<{ default: ComponentType }>;
}

export const SITE_TEXT_PAGES: SiteTextPage[] = [
  {
    key: "club", label: "The Club", path: "/club", builderPage: "club",
    blurb: "The self-paced program's sales page.",
    objects: ["club"],
    component: () => import("@/pages/Club"),
  },
  {
    key: "lounge", label: "The Lounge", path: "/lounge", builderPage: "lounge",
    blurb: "The membership's sales page.",
    objects: ["lounge"],
    component: () => import("@/pages/Lounge"),
  },
  {
    key: "boardroom", label: "The Boardroom", path: "/boardroom", builderPage: "boardroom",
    blurb: "The CEO program's sales page and application.",
    html: [
      "html:boardroom-hero", "html:boardroom-next-hire", "html:boardroom-structure", "html:boardroom-decisions",
      "html:boardroom-dashboard", "html:boardroom-membership", "html:boardroom-council",
    ],
    objects: ["boardroom"],
    component: () => import("@/pages/Boardroom"),
  },
  {
    key: "retreats", label: "FlourisHealer Retreat", path: "/retreats", builderPage: "retreats",
    blurb: "The Bali retreat's sales page.",
    objects: ["retreat"],
    component: () => import("@/pages/Retreats"),
  },
  {
    key: "upcoming-retreats", label: "Upcoming Retreats", path: "/upcoming-retreats", builderPage: "upcoming-retreats",
    blurb: "The list of retreats people can join next.",
    objects: ["upcoming-retreats"],
    component: () => import("@/pages/UpcomingRetreats"),
  },
  {
    key: "retreat-interest", label: "Retreat interest form", path: "/retreat-interest", builderPage: "retreat-interest",
    blurb: "The page where people ask to hear about future retreats.",
    objects: ["retreat-interest"],
    component: () => import("@/pages/RetreatInterest"),
  },
  {
    key: "resource-hub", label: "Resource Hub", path: "/resource-hub", builderPage: "resource-hub",
    blurb: "Free and paid resources, grouped by where someone is in practice.",
    objects: ["hub-sections", "hub-strategist", "hub-final"],
    component: () => import("@/pages/ResourceHub"),
  },
  {
    key: "practice-prep", label: "Practice Prep Training", path: "/practicepreptraining",
    blurb: "The free training sign-up page.",
    objects: ["practice-prep", "practice-prep-video"],
    component: () => import("@/pages/kajabi/leadmagnets/PracticePrepTraining"),
  },
  {
    key: "freedom-masterclass", label: "Freedom Masterclass", path: "/freedom-masterclass", builderPage: "freedom-masterclass",
    blurb: "The free masterclass sign-up page.",
    objects: ["freedom-masterclass"],
    component: () => import("@/pages/FreedomMasterclass"),
  },
  {
    key: "contact", label: "Contact", path: "/contact", builderPage: "contact",
    blurb: "How people get in touch.",
    objects: ["contact"],
    component: () => import("@/pages/Contact"),
  },
  {
    key: "home", label: "Home", path: "/", builderPage: "home",
    blurb: "The front page of the website.",
    objects: ["home"],
    component: () => import("@/pages/Home"),
  },
  {
    key: "about", label: "About", path: "/about", builderPage: "about",
    blurb: "Yvette's story, credentials and press.",
    objects: ["about"],
    component: () => import("@/pages/About"),
  },
  {
    key: "site-chrome", label: "Header menu and footer", path: "/",
    blurb: "The menu, its dropdowns and buttons, and the footer, on every page.",
    objects: ["site-header", "site-footer"],
    component: () => import("@/pages/SiteChromePreview"),
  },
  {
    key: "business-essentials", label: "Business Essentials", path: "/business-essentials", builderPage: "business-essentials",
    blurb: "The Quick-Start Guide and toolkit sales page.",
    objects: ["business-essentials"],
    component: () => import("@/pages/BusinessEssentials"),
  },
  {
    key: "practice-reset-planner", label: "Practice Reset Planner", path: "/practice-reset-planner", builderPage: "practice-reset-planner",
    blurb: "The free planner sign-up page.",
    objects: ["practice-reset-planner", "reset-planner-form"],
    component: () => import("@/pages/PracticeResetPlanner"),
  },
  {
    key: "resources", label: "Resources", path: "/resources", builderPage: "resources",
    blurb: "The free resources page (the list itself is in Website › Resources).",
    objects: ["resources-page"],
    component: () => import("@/pages/Resources"),
  },
  {
    key: "blog", label: "Blog", path: "/blog", builderPage: "blog",
    blurb: "The blog's front page (posts are in Website › Blog).",
    objects: ["blog-page"],
    component: () => import("@/pages/Blog"),
  },
  {
    key: "store", label: "Store", path: "/store", builderPage: "store",
    blurb: "Services and downloads.",
    objects: ["store"],
    component: () => import("@/pages/Store"),
  },
  {
    key: "courses", label: "Courses", path: "/courses", builderPage: "courses",
    blurb: "The course library.",
    objects: ["courses"],
    component: () => import("@/pages/Courses"),
  },
  {
    key: "privacy-policy", label: "Privacy Policy", path: "/privacy-policy",
    blurb: "Legal page.",
    objects: ["privacy-policy"],
    component: () => import("@/pages/legal/PrivacyPolicy"),
  },
  {
    key: "disclaimer", label: "Disclaimer", path: "/disclaimer",
    blurb: "Legal page.",
    objects: ["disclaimer"],
    component: () => import("@/pages/legal/Disclaimer"),
  },
  {
    key: "financial-disclaimer", label: "Financial Disclaimer", path: "/financial-disclaimer",
    blurb: "Legal page.",
    objects: ["financial-disclaimer"],
    component: () => import("@/pages/legal/FinancialDisclaimer"),
  },
  {
    key: "cookie-policy", label: "Cookie Policy", path: "/cookie-policy",
    blurb: "Legal page.",
    objects: ["cookie-policy"],
    component: () => import("@/pages/legal/CookiePolicy"),
  },
  {
    key: "accessibility", label: "Accessibility Statement", path: "/accessibility",
    blurb: "Legal page.",
    objects: ["accessibility"],
    component: () => import("@/pages/legal/AccessibilityStatement"),
  },
  {
    key: "terms", label: "Terms of Use", path: "/terms",
    blurb: "Legal page.",
    objects: ["terms-of-use"],
    component: () => import("@/pages/kajabi/pages/TermsOfUse"),
  },
];

/** Pages whose words are already edited on another admin screen. */
export const EDITED_ELSEWHERE: { label: string; where: string; to: string }[] = [
  { label: "Blog posts", where: "Website › Blog", to: "/admin/blog" },
  { label: "Retreat detail pages (each retreat)", where: "Products › Retreats", to: "/admin/retreats" },
  { label: "Course and product pages", where: "Products", to: "/admin/products" },
  { label: "Testimonials", where: "Website › Testimonials", to: "/admin/testimonials" },
  { label: "Free resources list", where: "Website › Resources", to: "/admin/resources" },
  { label: "Forms and quizzes", where: "Marketing › Forms / Quizzes", to: "/admin/marketing/forms-v2" },
  { label: "Your own extra pages (/pages/…)", where: "Website Editing Studio › Custom pages", to: "/admin/pages?filter=custom" },
];

/** Public pages whose words are still written into the page's code. */
export const NOT_YET: { label: string; path: string }[] = [];

export function siteTextPage(key: string): SiteTextPage | undefined {
  return SITE_TEXT_PAGES.find((page) => page.key === key);
}

/** Section names for the top-level keys the content files share. */
const SECTION_NAMES: Record<string, string> = {
  seo: "Search engine listing",
  hero: "Top of the page",
  subnav: "Menu across the page",
  faq: "Questions and answers",
  faqs: "Questions and answers",
  finalCta: "Closing call to action",
  closing: "Closing call to action",
  pricing: "Prices and plans",
  testimonials: "Testimonials",
  general: "General",
};

function sectionName(top: string): string {
  if (/^\d+$/.test(top)) return `Block ${Number(top) + 1}`;
  return SECTION_NAMES[top] ?? humanizeLocator(top);
}

export interface PageFields {
  fields: SiteTextField[];
  /** True when the page builder's version replaces the page's coded copy. */
  replacedByBuilder: boolean;
}

/**
 * Every field the page shows, in reading order, with the wording it ships with.
 * Sources a visitor cannot see (coded copy under a builder page that replaces
 * it) are left out, so she never edits words nobody reads.
 */
export async function loadPageFields(page: SiteTextPage): Promise<PageFields> {
  const fields: SiteTextField[] = [];
  let replacedByBuilder = false;
  const builderFields: SiteTextField[] = [];
  let placement: "before" | "after" | "replace" | undefined;

  if (page.builderPage) {
    // Not caught: a failed read must stop the editor, not pass for "no builder
    // page" — that would make her builder edits look stale and drop them.
    const document = await getWebsitePublication(page.builderPage);
    if (document) {
      placement = document.placement ?? "after";
      replacedByBuilder = placement === "replace";
      document.sections.forEach((section, index) => {
        const ids = builderSourceIds(page.builderPage!, section.id);
        const name = section.heading?.trim() || `Added section ${index + 1}`;
        if (section.kind === "html") {
          builderFields.push(...listHtmlFields(ids.html, section.body, name));
        }
        for (const field of ["heading", "body", "label", "destination"] as const) {
          if (field === "body" && section.kind === "html") continue;
          const value = section[field];
          if (!value || !value.trim()) continue;
          builderFields.push({
            key: `${ids.text}::${field}`,
            source: ids.text,
            section: name,
            label: { heading: "Heading", body: "Paragraph", label: "Button text", destination: "Button links to" }[field],
            kind: field === "destination" ? "link" : field === "body" ? "paragraph" : "line",
            original: value,
          });
        }
      });
    }
  }

  if (placement === "before") fields.push(...builderFields);
  if (!replacedByBuilder) {
    for (const id of page.html ?? []) {
      const source = HTML_SOURCES[id];
      if (!source) continue;
      const html = await source.load();
      fields.push(...listHtmlFields(id, html, source.section));
    }
    for (const id of page.objects ?? []) {
      const source = OBJECT_SOURCES[id];
      if (!source) continue;
      const [root, pristine] = await Promise.all([source.load(), originalObject(id)]);
      for (const field of listObjectFields(id, root, sectionName)) {
        const locator = field.key.slice(id.length + 2);
        if (source.skip?.includes(locator.split(".")[0])) continue;
        fields.push({ ...field, original: pristine?.get(locator) ?? field.original });
      }
    }
  }
  if (placement !== "before") fields.push(...builderFields);
  return { fields, replacedByBuilder };
}
