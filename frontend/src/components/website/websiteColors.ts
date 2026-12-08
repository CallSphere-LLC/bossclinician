import type { CSSProperties } from "react";

const sectionColors = {
  background: "--website-background",
  text: "--website-text",
  heading: "--website-heading",
  buttonBackground: "--website-button-background",
  buttonText: "--website-button-text",
  border: "--website-border",
} as const;

const colorProperties = {
  ...sectionColors,
  titleBackground: "--website-title-background",
  titleText: "--website-title-text",
} as const;

export type WebsiteColor = keyof typeof colorProperties;
export type WebsiteColors = Partial<Record<WebsiteColor, string>>;
export const websiteColorPattern = /^#[0-9a-f]{6}$/i;

export function websiteColorStyles(colors: WebsiteColors | undefined): CSSProperties | undefined {
  if (!colors) return undefined;
  return Object.fromEntries(
    (Object.keys(colorProperties) as WebsiteColor[]).flatMap((key) => {
      const value = colors[key];
      return typeof value === "string" && websiteColorPattern.test(value)
        ? [[colorProperties[key], value]]
        : [];
    }),
  );
}
