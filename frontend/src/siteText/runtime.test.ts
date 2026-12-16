import { describe, expect, it } from "vitest";
import { retreatInterest } from "@/content/retreatInterest";
import { listObjectFields } from "./core";
import { applySiteText, siteHtml } from "./runtime";
import { SITE_TEXT_PAGES, loadPageFields } from "./pages";

describe("applySiteText on a real content object", () => {
  it("changes the words a page reads, and puts them back", async () => {
    const [field] = listObjectFields("retreat-interest", retreatInterest);
    const locator = field.key.split("::")[1].split(".");
    const read = () => locator.reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], retreatInterest);
    await applySiteText({ [field.key]: { value: "Edited words", base: field.original } });
    expect(read()).toBe("Edited words");
    await applySiteText({});
    expect(read()).toBe(field.original);
  });

  it("leaves HTML untouched with no edits", () => {
    expect(siteHtml("html:boardroom-hero", "<h1>Hi</h1>")).toBe("<h1>Hi</h1>");
  });

  it("finds editable words on every listed page without a builder", async () => {
    for (const page of SITE_TEXT_PAGES) {
      const { fields } = await loadPageFields({ ...page, builderPage: undefined });
      expect(fields.length, page.key).toBeGreaterThan(3);
    }
  });
});
