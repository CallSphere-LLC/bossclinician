import { describe, expect, it } from "vitest";
import {
  applyHtmlOverrides,
  applyObjectOverrides,
  cleanText,
  isSafeLink,
  listHtmlFields,
  listObjectFields,
  snapshotStrings,
} from "./core";
import { siteTextDocument, builderSourceIds } from "./runtime";

const fixture = () => ({
  hero: {
    eyebrow: "THE CLUB",
    title: "Build a Private Practice",
    lede: ["First paragraph.", "Second paragraph."],
    ctaHref: "/club/checkout",
    image: "/images/hero.webp",
    tone: "gold",
  },
  faqs: [{ q: "Is it self-paced?", a: "Yes." }],
});

describe("listObjectFields", () => {
  it("lists words and links, skips wiring", () => {
    const keys = listObjectFields("club", fixture()).map((field) => field.key);
    expect(keys).toEqual([
      "club::hero.eyebrow",
      "club::hero.title",
      "club::hero.lede.0",
      "club::hero.lede.1",
      "club::hero.ctaHref",
      "club::faqs.0.q",
      "club::faqs.0.a",
    ]);
  });

  it("labels fields in plain English", () => {
    const fields = listObjectFields("club", fixture());
    expect(fields.find((f) => f.key === "club::hero.title")?.label).toBe("Heading");
    expect(fields.find((f) => f.key === "club::hero.ctaHref")?.kind).toBe("link");
    expect(fields.find((f) => f.key === "club::hero.lede.1")?.kind).toBe("paragraph");
  });
});

describe("applyObjectOverrides", () => {
  it("changes only matching strings and can be undone", () => {
    const root = fixture();
    const pristine = snapshotStrings(root);
    applyObjectOverrides("club", root, pristine, {
      "club::hero.title": { value: "New heading", base: "Build a Private Practice" },
    });
    expect(root.hero.title).toBe("New heading");
    applyObjectOverrides("club", root, pristine, {});
    expect(root.hero.title).toBe("Build a Private Practice");
  });

  it("skips an edit whose original wording has since changed", () => {
    const root = fixture();
    const stale = applyObjectOverrides("club", root, snapshotStrings(root), {
      "club::hero.title": { value: "New", base: "An older heading" },
    });
    expect(root.hero.title).toBe("Build a Private Practice");
    expect(stale).toEqual(["club::hero.title"]);
  });

  it("never changes structure, prototypes or unsafe links", () => {
    const root = fixture();
    const pristine = snapshotStrings(root);
    applyObjectOverrides("club", root, pristine, {
      "club::__proto__.polluted": { value: "x", base: "" },
      "club::hero.newKey": { value: "x", base: "" },
      "club::hero.ctaHref": { value: "javascript:alert(1)", base: "/club/checkout" },
      "club::hero.lede": { value: "x", base: "" },
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect("newKey" in root.hero).toBe(false);
    expect(root.hero.ctaHref).toBe("/club/checkout");
    expect(Array.isArray(root.hero.lede)).toBe(true);
  });
});

describe("HTML sources", () => {
  const html = `<section aria-label="hero"><h2 class="x">Your next hire</h2>\n<p>Plan <strong>well</strong> &amp; grow.</p><a href="/apply">Apply now</a><script>var a="Hidden words";</script></section>`;

  it("lists visible text and link addresses", () => {
    const fields = listHtmlFields("html:test", html, "Block");
    expect(fields.map((f) => f.original)).toEqual(["Your next hire", "Plan", "well", "& grow.", "/apply", "Apply now"]);
    expect(fields.find((f) => f.original === "/apply")?.kind).toBe("link");
  });

  it("returns the very same string when nothing applies", () => {
    expect(applyHtmlOverrides("html:test", html, {})).toBe(html);
  });

  it("splices escaped text into place and keeps all markup", () => {
    const fields = listHtmlFields("html:test", html, "Block");
    const heading = fields.find((f) => f.original === "Your next hire")!;
    const link = fields.find((f) => f.original === "/apply")!;
    const out = applyHtmlOverrides("html:test", html, {
      [heading.key]: { value: "Hire <b>smart</b>", base: heading.original },
      [link.key]: { value: "https://example.com/go", base: "/apply" },
    });
    expect(out).toContain('<h2 class="x">Hire &lt;b&gt;smart&lt;/b&gt;</h2>');
    expect(out).toContain('href="https://example.com/go"');
    expect(out).toContain("<strong>well</strong>");
  });

  it("refuses a script link", () => {
    const link = listHtmlFields("html:test", html, "Block").find((f) => f.kind === "link")!;
    const out = applyHtmlOverrides("html:test", html, { [link.key]: { value: "javascript:alert(1)", base: "/apply" } });
    expect(out).toBe(html);
  });
});

describe("page-builder documents", () => {
  it("applies to html and plain sections, returns same object with no edits", () => {
    const doc = {
      title: "Club",
      sections: [
        { id: "a1", kind: "html", heading: "", body: "<h2>Old</h2>", label: "", destination: "" },
        { id: "b2", kind: "button", heading: "", body: "", label: "Join", destination: "/club" },
      ],
    };
    expect(siteTextDocument("club", doc, {})).toBe(doc);
    const [field] = listHtmlFields(builderSourceIds("club", "a1").html, "<h2>Old</h2>", "x");
    const out = siteTextDocument("club", doc, {
      [field.key]: { value: "New", base: "Old" },
      [builderSourceIds("club", "b2").text + "::label"]: { value: "Join today", base: "Join" },
    });
    expect(out.sections[0].body).toBe("<h2>New</h2>");
    expect(out.sections[1].label).toBe("Join today");
  });
});

describe("text rules", () => {
  it("strips control characters", () => {
    expect(cleanText("a\u0000b\r\nc")).toBe("ab\nc");
  });
  it("accepts only safe links", () => {
    expect(isSafeLink("/apply")).toBe(true);
    expect(isSafeLink("https://x.com")).toBe(true);
    expect(isSafeLink("mailto:a@b.com")).toBe(true);
    expect(isSafeLink("//evil.com")).toBe(false);
    expect(isSafeLink("javascript:alert(1)")).toBe(false);
    expect(isSafeLink("http://x.com")).toBe(false);
  });
});
