import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { readFileSync } from "node:fs";
import ImportedSalesPage from "./ImportedSalesPage";
import type { CourseDetailResponse } from "./CoursePriceLabel";
const slugs = ["provider-partnership-guide", "private-practice-protection-pack", "from-profile-to-profit"];
const fixture = (slug: string, available=true, owned=false, amountCents=9700) => ({
  slug, owned, priceText:"$97", offers:[{slug,available,amountCents,currency:"usd",pricingType:"one_time"}],
}) as CourseDetailResponse;
const render = (c: CourseDetailResponse) => renderToStaticMarkup(<MemoryRouter><ImportedSalesPage course={c}/></MemoryRouter>);
describe("imported sales page purchase boundaries", () => {
  for (const slug of slugs) {
    it(slug+" follows live pricing, ownership and availability", () => {
      const live=render(fixture(slug,true,false,4700));
      expect(live).toContain("$47");
      expect(live).not.toContain("$97");
      expect(live).toContain('href="/checkout/'+slug+'"');
      expect(live).not.toMatch(/__SOURCE_|resource_redirect\/offers|thrivecart.com/);
      expect(render(fixture(slug,true,true))).toContain('href="/library/'+slug+'"');
      const unavailable=render(fixture(slug,false));
      expect(unavailable).not.toContain('href="/checkout/');
      expect(unavailable).toContain('aria-disabled="true"');
    });
  }
  it("reroutes the buy buttons once the sale has ended, and stills them when there is nowhere to go", () => {
    const slug = slugs[0];
    const withDeadline = (closed: boolean, afterCloseUrl: string) => ({
      slug, owned: false, priceText: "$97",
      offers: [{ slug, available: true, amountCents: 9700, currency: "usd", pricingType: "one_time",
        deadline: { endsAt: "2026-12-05T07:59:00.000Z", endsLabel: "Friday, December 4 at 11:59 PM PST",
          serverNow: "2026-12-01T20:00:00.000Z", showCountdown: true, closed, afterCloseUrl } }],
    }) as CourseDetailResponse;
    const open = render(withDeadline(false, "/checkout/full-price"));
    expect(open).toContain('href="/checkout/' + slug + '"');
    expect(open).toContain("Friday, December 4 at 11:59 PM PST");
    const moved = render(withDeadline(true, "/checkout/full-price"));
    expect(moved).not.toContain('href="/checkout/' + slug + '"');
    expect(moved).toContain('href="/checkout/full-price"');
    expect(moved).toContain("See the current offer");
    expect(moved).not.toContain("Friday, December 4 at 11:59 PM PST");
    const over = render(withDeadline(true, ""));
    expect(over).not.toContain('href="/checkout/');
    expect(over).toContain('aria-disabled="true"');
    expect(over).toContain("This offer has ended");
  });
  it("offers Profile to Profit only as one payment", () => {
    const html=render(fixture(slugs[2]));
    expect(html).not.toContain("2 MONTHLY PAYMENTS");
    expect(html).not.toContain("$50");
    expect(html).toContain("ONE TIME PAYMENT");
  });
  it("starter suite follows live pricing and drops source-only compare-at lines", () => {
    const slug="private-practice-starter-suite";
    const source=render(fixture(slug,true,false,2700));
    expect(source).toContain("GET THE STARTER SUITE — $27");
    expect(source).toContain("One-time purchase");
    expect(source).not.toContain("USUALLY $197");
    expect(source).not.toContain("SAVING $170");
    expect(source).toContain('href="/checkout/'+slug+'"');
    expect(source).not.toMatch(/__SOURCE_|resource_redirect\/offers|thrivecart.com|bossclinician\.com\/offers/);
    const live=render(fixture(slug,true,false,3300));
    expect(live).toContain("GET THE STARTER SUITE — $33");
    expect(live).not.toContain("$27");
    expect(render(fixture(slug,true,true))).toContain('href="/library/'+slug+'"');
    const unavailable=render(fixture(slug,false));
    expect(unavailable).not.toContain('href="/checkout/');
    expect(unavailable).toContain('aria-disabled="true"');
    expect(unavailable).toContain("Your first business decisions start here.");
  });
  it("drops value and comparison claims and uses the current support address (22 Nov 2026, items 5-6)", () => {
    for (const slug of [...slugs, "private-practice-starter-suite"]) {
      const html=render(fixture(slug,true,false,2700));
      expect(html).not.toMatch(/\$[\d,]+\s?value|Value:\s?\$|Value at \$|Total\sValue|line-through|USUALLY \$|SAVING \$/i);
      expect(html).not.toContain("profitableprivatepractices.com");
    }
    expect(render(fixture("from-profile-to-profit"))).toContain("support@bossclinician.com");
  });
  it("starter suite carries the Dec 2026 owner package: checklist, mockups, portrait, testimonials", () => {
    const html=render(fixture("private-practice-starter-suite"));
    for(const text of ["Does this sound like you?","What you’ll work through","From Employee to Business Owner",
      "Choosing Your Niche &amp; Business Model","First 3 Clients Blueprint","Put what you learn into practice",
      "Two included bonuses","Meet your strategist","What Clinicians Say About Working With Yvette",
      "Sharon S LPC","Kristan L LCSW","Deanna H LCSW","Frequently asked questions",'href="/club"']) expect(html).toContain(text);
    // six independent checkboxes, unique ids, nothing submitted
    const boxes=html.match(/<input type="checkbox" id="ss-q\d"/g) ?? [];
    expect(boxes).toHaveLength(6);
    expect(new Set(boxes).size).toBe(6);
    expect(html).not.toMatch(/<form|data-track-answer/);
    // branded package artwork replaces the generic clipboard and clock icons
    for(const img of ["starter-suite-worksheets-v2-1448.webp","starter-suite-bonuses-v2-1448.webp","starter-suite-bundle-v2-1448.webp","yvette-howard.webp"]) expect(html).toContain(img);
    expect(html).not.toMatch(/8467adb4b077|c87ff2058488/);
    // 2026-12-11: Yvette's new bundle mockup is the one Starter image (hero + final section); old art retired
    expect(html.match(/src="\/images\/starter-suite\/starter-suite-bundle-v2-1448\.webp"/g) ?? []).toHaveLength(2);
    expect(html).not.toMatch(/starter-suite-course-art|b638c609d53c|starter-suite-(worksheets|bonuses)-1400/);
    for(const img of html.match(/<img[^>]*>/g) ?? []) expect(img).toMatch(/\salt="[^"]+"/);
    expect(html).not.toContain("Pricing Formula Cheat Sheet");
    expect(html).not.toMatch(/\bCEUs?\b|\bCE (credit|hour)|continuing education/i);
    expect(html).toContain("previous coaching clients of Yvette Howard");
    expect(html).toContain("not results of purchasing the Starter Suite alone");
    expect(html).not.toMatch(/®|&reg;|&#174;/);
    // light site theme paints sections white at (0,2,2); the page keeps its own bands above that
    const css=readFileSync(new URL("../../content/starter/source.css",import.meta.url),"utf8");
    for(const sel of [".bc-starter section.dark.dark",".bc-starter section.tint.tint",".bc-starter section.light.light"]) expect(css).toContain(sel);
    expect(html).not.toContain("<iframe");
  });
  it("bundles static local assets with scoped styling and preserved source sections", () => {
    for(const name of ["doctor","protection","profile","starter"]){
      const html=readFileSync(new URL("../../content/"+name+"/source.html",import.meta.url),"utf8");
      const css=readFileSync(new URL("../../content/"+name+"/source.css",import.meta.url),"utf8");
      expect(html).not.toMatch(/<script|<iframe|<form|\son[a-z]+=/i);
      expect(html).not.toMatch(/src=["']https?:/);
      expect(css).not.toMatch(/url\(["']?https?:/);
      expect(css).toContain(name==="starter" ? ".bc-starter" : "."+name+"-sales-page");
      expect(html).not.toContain('id="section-header"');
    }
    const doctor=readFileSync(new URL("../../content/doctor/source.css",import.meta.url),"utf8");
    expect(doctor).toContain("@keyframes doctor-sales-page-scroll");
    expect(doctor).toContain("prefers-reduced-motion");
  });
  it("carries the 21 Nov 2026 headlines and drops the named overpromises", () => {
    const copy: Record<string,{has:string[];not:string[]}> = {
      "provider-partnership-guide": {has:["Know What to Say When You Reach Out to Referral Partners."],not:["effortlessly","with ease","heavy lifting","your easiest"]},
      "private-practice-protection-pack": {has:["Editable Forms to Help You Organize Your Practice Paperwork."],not:["FULL COMPLIANCE","lawsuits","legally secure","legally sound","Legally-Sound","Stay Compliant","ensure compliance","for full compliance"]},
      "from-profile-to-profit": {has:["Write a Directory Profile That Helps the Right Client Recognize Your Support."],not:["autopilot","constant flow","should only do what they know","every single day"]},
      "private-practice-starter-suite": {has:["let’s figure out what you actually need to do first.","Access through your Boss Clinician library."],not:["next 2 minutes","risking their license","losing their income","signing your first paying client","land your first paying clients"]},
    };
    for (const [slug,{has,not}] of Object.entries(copy)) {
      const html=render(fixture(slug,true,false,slug==="private-practice-starter-suite"?2700:9700));
      for (const text of has) expect(html).toContain(text);
      for (const text of not) expect(html).not.toContain(text);
    }
  });
});
