import { describe, expect, it } from "vitest";
import { websiteColorStyles } from "./websiteColors";

describe("website palette rendering", () => {
  it("only emits recognized hex colors as style properties", () => {
    expect(websiteColorStyles({
      text: "#123aBC",
      heading: "var(--outside-control)",
      border: "#123",
      titleText: "#FFFFFF",
    })).toEqual({
      "--website-text": "#123aBC",
      "--website-title-text": "#FFFFFF",
    });
  });

  it("preserves the previous defaults for legacy drafts", () => {
    expect(websiteColorStyles(undefined)).toBeUndefined();
  });
});
