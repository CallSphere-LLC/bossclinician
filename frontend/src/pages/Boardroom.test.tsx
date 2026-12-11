import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import Boardroom from "./Boardroom";
import { boardroom, BOARDROOM_HOW_TO_JOIN, BOARDROOM_QUARTERLY_OPTION } from "@/content/boardroom";
import { SsrProvider } from "@/ssr/context";
import type { HeadDescriptor } from "@/seo/types";

/**
 * /boardroom is server-rendered, and this suite runs in Node with no `window`
 * and no `document` — so rendering it here at all is the proof that nothing on
 * the page reaches for the browser while it renders. The rest pins what the
 * server's HTML must already say before a line of script runs.
 */
function render(): { html: string; head: HeadDescriptor[] } {
  const head: HeadDescriptor[] = [];
  const html = renderToString(
    <SsrProvider
      runtime={{ payload: { origin: "https://example.com", indexable: true, data: {} }, headSink: head }}
    >
      <StaticRouter location="/boardroom">
        <Boardroom />
      </StaticRouter>
    </SsrProvider>,
  );
  return { html, head };
}

describe("the Boardroom page, server-rendered", () => {
  const { html, head } = render();

  it("describes itself with her title and description", () => {
    expect(head.at(-1)?.title).toBe("Group Practice Coaching & Leadership | The Boardroom");
    expect(head.at(-1)?.description).toBe(boardroom.seo.description);
  });

  it("carries the three in-page destinations her bar linked to", () => {
    for (const id of ["inside", "fit", "apply"]) {
      expect(html).toContain(`id="${id}"`);
      expect(html).toContain(`href="#${id}"`);
    }
  });

  it("says everything before any script runs, and hides none of it", () => {
    expect(html).toContain("$500,000.");
    expect(html).toContain("The Boardroom is where we work on the business underneath the revenue.");
    expect(html).toContain("An Intimate Group of Six.");
    expect(html).toContain("There are six seats in The Boardroom.");
    expect(html).not.toContain("There are no more than eight chairs in this room.");
    expect(html).toContain("An intimate group of exactly six practice owners.");
    // Owner brief, 1 Nov 2026: group benefits only, and no fixed price on the public page.
    // Owner, 10 Dec 2026: the $18,000 investment is disclosed only inside the application.
    const [pageCopy, application] = html.split('id="boardroom-application"');
    expect(application).toBeDefined();
    expect(pageCopy).not.toMatch(/\$12,000|\$18,000|\$20,000|\$5,000|\$3,000|6[–-]8|six to eight|capped at eight|private consulting|full-day/i);
    expect(application).toContain("$18,000 USD — Pay in full.");
    // Owner, 11 Dec 2026: both investment options are approved, inside the application only.
    expect(application).toContain(BOARDROOM_QUARTERLY_OPTION);
    expect(pageCopy).not.toContain(BOARDROOM_QUARTERLY_OPTION);
    // Owner, 11 Dec 2026: the CEO Resource Hub is uploaded (91 files, 8 categories), so nothing
    // is described as still being added, and no resource is named that the hub does not contain.
    expect(pageCopy).not.toMatch(/being added|as they are added|as each one is uploaded/i);
    expect(pageCopy).toContain("CEO Resource Hub");
    expect(pageCopy).toContain("<strong>91</strong> editable templates");
    expect(pageCopy).not.toMatch(/Clinician Pay Planner|interview guide/i);
    expect(html).toContain("Done-for-you operations and payer credentialing are not included.");
    // The reveal is armed in the browser, never in the server's markup.
    expect(html).not.toContain("br-reveal-armed");
    expect(html).not.toContain("br-visible");
  });

  // Owner, 11 Dec 2026: the Boardroom VSL replaces the old 4K overview, with her
  // thumbnail as the poster, and the CEO Resource Hub shows its mockup.
  it("plays the Boardroom VSL, not the old overview or the sneak peek", () => {
    expect(html).toContain('poster="/images/boardroom/boardroom-vsl-poster.webp"');
    expect(html).toContain('aria-label="Play The Boardroom, presented by Yvette Howard, LCSW"');
    expect(html).not.toContain("boardroom-overview-20261130");
    expect(html).not.toContain("boardroom-sneak-peek");
    // Nothing but the poster loads until a visitor presses play.
    expect(html).toMatch(/<video[^>]*preload="none"/);
  });

  it("shows the CEO Resource Hub mockup in the hub section", () => {
    expect(html).toContain('src="/images/boardroom/ceo-resource-hub.webp"');
  });

  it("sends the Lounge link to this site's own page", () => {
    expect(html).toContain('href="/lounge"');
    expect(html).not.toContain("bossclinician.com/lounge");
  });

  it("opens the application on its first step, with no preview notice", () => {
    expect(html).toContain('class="br-step is-active"');
    expect(html.match(/class="br-step is-active"/g)).toHaveLength(1);
    expect(html).not.toMatch(/form is a preview/i);
  });

  it("carries the row 245 copy (21 Nov 2026) for both audiences", () => {
    const text = (s: string) => s.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");
    expect(html).toContain(text("You Didn't Hire a Team to Become Its Full-Time Help Desk"));
    expect(html).toContain(text(boardroom.pathways.paths[0].body));
    expect(html).toContain(text(boardroom.pictureThis.body));
    expect(html).toContain(text(boardroom.fit.iHelp));
    expect(html).toContain(text(boardroom.finalCta.identity));
    // The picture block sits before the benefits.
    expect(html.indexOf(text(boardroom.pictureThis.body))).toBeLessThan(html.indexOf('id="inside"'));
    expect(html).not.toMatch(/within 24 hours/i);
  });

  it("promises no sales call, discovery call or calendar booking (10 Dec 2026)", () => {
    expect(html).not.toMatch(/fit conversation|discovery call|sales call is required|calendly|book a call|schedule a call/i);
    expect(html).toContain(BOARDROOM_HOW_TO_JOIN);
    expect(boardroom.six.process).not.toContain("Discovery Call");
  });

  it("publishes the FAQ as structured data, without any price", () => {
    const last = head.at(-1);
    const ld = JSON.stringify(last?.jsonLd ?? []);
    expect(ld).toContain("FAQPage");
    expect(ld).toContain("A sales call is not required.");
    const publicMeta = [last?.title, last?.description, ld].join(" ");
    expect(publicMeta).not.toMatch(/\$\d|"price|"Offer|18,000|quarterly/i);
  });
});

/**
 * The page draws its own version of the questions, and the server checks every
 * reply against the stored form migration 074 creates. If the two lists drift,
 * a question the page does not ask becomes a required answer nobody can give.
 */
describe("the Boardroom application and the form it posts to", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const migration = readFileSync(
    path.resolve(here, "../../../backend/src/db/migrations/074_boardroom_page.sql"),
    "utf8",
  );
  const created = JSON.parse(migration.split("$fields$")[1]) as {
    key: string;
    label: string;
    type: string;
    required: boolean;
    options?: string[];
    placeholder?: string;
    helpText?: string;
  }[];
  // Migrations 103 and 189 rewrote the payment choices and the commitment line in
  // the stored form; apply the same edit so the comparison is
  // with the form as the database now holds it.
  const stored = created.map((field) =>
    field.key === "payment_preference"
      ? {
          ...field,
          options: [
            "Pay in full",
            "Quarterly installments",
            "I'd like to discuss the options before deciding",
          ],
        }
      : field.key === "commitment"
        ? { ...field, label: field.label.replace("the 12-month investment is $18,000", "The Boardroom is a 12-month commitment") }
        : field,
  );
  // Migration 280 (staging 260) replaced the payment question with the investment dropdown and
  // added the application acknowledgment; 281 (262) took the then-inactive quarterly
  // option out, and 282 (272) restored it once approved. Apply them so this is the
  // form the database holds.
  const migrationsDir = path.resolve(here, "../../../backend/src/db/migrations");
  const review = readFileSync(path.join(migrationsDir, "280_boardroom_application_review.sql"), "utf8");
  const pricing = readFileSync(path.join(migrationsDir, "282_boardroom_pricing.sql"), "utf8");
  const investment = JSON.parse(review.split("$field$")[1]) as (typeof stored)[number];
  const acknowledgment = JSON.parse(review.split("$field$")[3]) as (typeof stored)[number];
  const activeOptions = JSON.parse(pricing.split("$opts$")[1]) as string[];
  const current = [
    ...stored.map((field) =>
      field.key === "payment_preference" ? { ...investment, options: activeOptions } : field,
    ),
    acknowledgment,
  ];
  const asked = boardroom.application.steps.flatMap((step) => step.fields);

  it("asks the same questions in the same order", () => {
    expect(asked.map((field) => field.key)).toEqual(current.map((field) => field.key));
  });

  it("agrees on every label, type, choice and required flag", () => {
    asked.forEach((field, index) => {
      const row = current[index];
      expect(
        {
          label: field.label,
          type: field.type,
          required: field.required,
          options: field.options,
          placeholder: field.placeholder,
          hint: field.hint,
        },
        field.key,
      ).toEqual({
        label: row.label,
        type: row.type,
        required: row.required,
        options: row.options,
        placeholder: row.placeholder,
        hint: row.helpText,
      });
    });
  });

  it("thanks the applicant in the same words the form is created with", () => {
    expect(review.split("$message$")[1]).toBe(boardroom.application.success.fallback);
  });
});
