import { describe, expect, it } from "vitest";
import { sanitizeWebsiteHtml, websiteHtmlStyles } from "./websiteHtml";

describe("sanitizeWebsiteHtml", () => {
  it("keeps page content and safe formatting", () => {
    const html = '<section><h2 style="text-align:center">Welcome</h2><a href="/courses">Courses</a><img src="/images/cover.jpg" alt="Cover"></section>';

    expect(sanitizeWebsiteHtml(html, false)).toContain('<h2 style="text-align:center">Welcome</h2>');
    expect(sanitizeWebsiteHtml(html, false)).toContain('<a href="/courses">Courses</a>');
    expect(sanitizeWebsiteHtml(html, true)).toContain("<a>Courses</a>");
    expect(sanitizeWebsiteHtml(html, false)).toContain('src="/images/cover.jpg"');
  });

  it("drops executable markup, unsafe URLs and unsafe CSS", () => {
    const html = '<script>ignored</script><iframe src="/admin"></iframe><form><input></form><a href="javascript:void(0)">Link</a><img src="//example.org/a" onerror="ignored"><p style="position:fixed;color:red">Text</p>';

    expect(sanitizeWebsiteHtml(html, false)).toBe('<a>Link</a><img /><p style="color:red">Text</p>');
  });
  it("scopes generated page CSS and phone breakpoints to the rendered page", () => {
    const html = '<style>:root{--brand:#734850}body{color:var(--brand)}.cards{display:grid;gap:1rem}@media(max-width:600px){.cards{grid-template-columns:1fr}}</style><main class="cards">Cards</main>';
    expect(websiteHtmlStyles(html, "page")).toBe("#page{--page--brand:#734850}#page{color:var(--page--brand)}#page .page-cards{display:grid;gap:1rem}@container (max-width:600px){#page .page-cards{grid-template-columns:1fr}}");
    expect(sanitizeWebsiteHtml(html, true, "page")).toBe('<main class="page-cards">Cards</main>');
  });

  it("preserves approved component markers, internal anchors, and native media", () => {
    const html = '<div data-boss-component="club-calculator" id="pace"></div><a href="#pace">Pace</a><video src="/uploads/demo.mp4"></video>';
    const markup = sanitizeWebsiteHtml(html, false, "page", "https://www.bossclinician.com");
    expect(markup).toContain('data-boss-component="club-calculator"');
    expect(markup).toContain('id="page-pace"');
    expect(markup).toContain('href="#page-pace"');
    expect(markup).toContain('src="https://www.bossclinician.com/uploads/demo.mp4"');
  });

  it("excludes unsupported selectors, global rules, and resource fetches", () => {
    const css = '<style>@import "theme.css";body + main{display:none}.card{background:url(example);position:fixed;padding:1rem}</style>';
    expect(websiteHtmlStyles(css, "page")).toBe("#page .page-card{padding:1rem}");
  });
});
