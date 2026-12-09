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

describe("sales-page backgrounds", () => {
  it("resolves local background images in CSS and inline styles", () => {
    const origin = "https://www.bossclinician.com";
    const style = "background:linear-gradient(black,transparent), url('/images/club/sunrise.jpg') center/cover;position:relative";
    const html = '<style>.photo{' + style + '}</style><section style="' + style + '"></section>';
    expect(websiteHtmlStyles(html, "draft", origin)).toContain('url("' + origin + '/images/club/sunrise.jpg")');
    expect(sanitizeWebsiteHtml(html, true, "draft", origin)).toContain(origin + "/images/club/sunrise.jpg");
    expect(websiteHtmlStyles('<style>.bad{background:url(https://other.example/photo.jpg);background-image:url(/images/../account/a.jpg);position:fixed}</style>', "draft", origin)).toBe("");
  });
  it("keeps silent looping backgrounds distinct from playable content", () => {
    for (const preview of [true, false]) {
      const background = sanitizeWebsiteHtml('<video autoplay muted loop src="/videos/quote.mp4"></video>', preview);
      for (const attr of ["autoplay", "muted", "loop", "playsinline"]) expect(background).toContain(attr);
      expect(background).not.toContain("controls");
      const normal = sanitizeWebsiteHtml('<video autoplay src="/videos/lesson.mp4"></video>', preview);
      expect(normal).toContain("controls");
      expect(normal).not.toContain("autoplay");
    }
  });
});
