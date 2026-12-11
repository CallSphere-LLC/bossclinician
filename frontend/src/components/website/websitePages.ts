export const websitePages: Readonly<Record<string, string>> = {
  home: "Home",
  about: "About",
  contact: "Contact",
  courses: "Courses",
  resources: "Resources",
  "resource-hub": "Resource Hub",
  store: "Store",
  blog: "Blog",
  club: "The Club",
  retreats: "FlourisHealer",
  boardroom: "The Boardroom",
  lounge: "The Lounge",
  "business-essentials": "Business Essentials",
  "freedom-masterclass": "Freedom Masterclass",
  "practice-reset-planner": "Practice Reset Planner",
  "upcoming-retreats": "Upcoming Retreats",
  "retreat-interest": "Retreat Interest",
};

export function websitePath(page: string): string {
  if (page === "home") return "/";
  if (page.startsWith("custom:")) return "/pages/" + page.slice("custom:".length);
  return "/" + page;
}

export function isStandaloneWebsitePage(page: string): boolean {
  // /business-essentials is a coded sales page (pages/BusinessEssentials.tsx);
  // builder sections may still be placed before/after it, but never replace it.
  return page.startsWith("custom:");
}
