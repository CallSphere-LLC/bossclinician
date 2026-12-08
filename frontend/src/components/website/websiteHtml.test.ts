import { describe, expect, it } from "vitest";
import { sanitizeWebsiteHtml } from "./websiteHtml";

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
});
