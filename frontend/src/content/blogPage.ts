/**
 * The blog index's own words on /blog (pages/Blog.tsx), so they can be edited
 * from "Website text". The articles themselves come from the admin Blog screen.
 * `{tag}`, `{count}` and `{total}` are filled in by the page.
 */
export const blogPage = {
  seo: {
    title: "Boss Clinician Blog | Business & Growth for Clinicians",
    description:
      "Practical strategies, tools, and insights to help clinicians grow profitable, sustainable practices without burnout.",
    topicTitle: "{tag} | Boss Clinician Blog",
    topicDescription:
      "Articles on {tag} for therapists and clinicians building profitable, sustainable private practices.",
  },
  hero: {
    ariaLabel: "Welcome to the Boss Clinician Journal",
    eyebrow: "Welcome to the",
    title: "Boss Clinician Journal",
    subtitle:
      "Your space for private practice strategy, sustainable growth, business clarity, and the kind of big-sister advice from a therapist who’s been where you are.",
    pauseVideo: "Pause background video",
    playVideo: "Play background video",
    pauseLabel: "Pause",
    playLabel: "Play",
  },
  archive: {
    ariaLabel: "Blog articles",
    topicEyebrow: "Topic",
    allArticles: "All articles",
    allArticlesHref: "/blog",
    loading: "Loading articles…",
    empty: "No articles found for that topic yet.",
    loadingMore: "Loading…",
    loadMore: "Load more articles",
    loadMoreError: "Those articles didn’t load. Please try again.",
    showing: "Showing {count} of {total} articles",
  },
  card: {
    readAria: "Read article: {title}",
    /** Follows the number of minutes, so it keeps its leading space. */
    minutesRead: " min read",
    readLabel: "Read article",
  },
  meetYvette: {
    ariaLabel: "About Yvette Howard",
    imageAlt: "Yvette Howard private practice consultant and therapist business strategist",
    title: "MEET YVETTE",
    /**
     * One entry per paragraph; an entry with two strings is a paragraph the
     * source breaks across two lines. The   escapes are the source's own
     * non-breaking spaces.
     */
    paragraphs: [
      [
        "I’m here to help therapists turn their clinical skills into sustainable, aligned businesses—without burning out or breaking their values.",
      ],
      [
        "Here, it’s not either/or.",
        "It’s impact and income. Ethics and ease. Purpose and profit.",
      ],
      [
        "I didn’t start out wanting to be an entrepreneur—I started out trying to survive a broken system. I worked underpaid agency jobs, chased licensure, juggled multiple roles, and learned the hard way what school never taught us: being a great therapist doesn’t automatically build a great business.",
      ],
      ["So I built my own."],
      [
        "I grew from solo practitioner to group practice owner, made every mistake imaginable, navigated insurance chaos, scaled into a W2 agency, and learned how to lead a practice that supports both clients and clinicians. Today, I run a thriving group practice, serve as a clinical supervisor, and build businesses that create freedom, flexibility, and stability—for me and for the therapists I support.",
      ],
      [
        "Now, through Boss Clinician, I teach therapists how to become CEOs of their clinical expertise and build practices that actually support their lives.",
      ],
    ],
    cta: "LEARN MORE ABOUT ME",
    ctaHref: "/about",
  },
  closing: {
    ariaLabel: "Find the right offer",
    title: "Ready to build a practice that actually works for your life?",
    body: "Find the right Boss Clinician offer in 2 minutes.",
    cta: "Take the Free Quiz →",
    /**
     * Internal on purpose. An absolute bossclinician.com link becomes a link to
     * this very app at cutover; the redirect map already sends /offer-quiz here.
     */
    ctaHref: "/practice-quiz",
  },
};

/** Fills `{name}` placeholders in a blog page string. */
export function fillBlogText(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}
