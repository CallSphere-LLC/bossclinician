import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CheckoutRequirementsPanel, useCheckoutRequirements, type CheckoutRequirementsState } from "./CheckoutRequirements";
import type { PublicOffer } from "@/lib/commerceApi";

/**
 * The Group Practice Edition checkout (sheet row 266, owner approval 1 Dec
 * 2026): "Maintain the required, unchecked licensing acknowledgment at
 * checkout." The server refuses an order without the tick (backend
 * services/checkoutRequirements.ts); this pins what the buyer is shown first.
 */
const LICENSE_BOX = {
  key: "internal-team-use-license",
  version: 1,
  text: "I have read and agree to the Internal Group Practice Team-Use License.",
  linkLabel: "Read the Internal Group Practice Team-Use License",
  linkUrl: "/profile-to-profit-group-practice-edition#license",
};

const offer = {
  slug: "from-profile-to-profit-group-practice-edition",
  checkoutRequirements: {
    invitationRequired: false,
    acknowledgments: [LICENSE_BOX],
    agreements: [],
    enrollment: [],
    disclosure: "",
    intent: "",
  },
} as unknown as PublicOffer;

function render(): { html: string; state: CheckoutRequirementsState } {
  let captured: CheckoutRequirementsState | undefined;
  function Harness() {
    const state = useCheckoutRequirements({ offer, pricingOptionId: null, pricingType: "one_time", preview: false });
    captured = state;
    return <CheckoutRequirementsPanel state={state} offerSlug={offer.slug} disabled={false} />;
  }
  const html = renderToStaticMarkup(<Harness />);
  if (!captured) throw new Error("the panel did not render");
  return { html, state: captured };
}

describe("the license acknowledgment at checkout", () => {
  const { html, state } = render();
  const boxes = html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];

  it("shows one box, and it starts unchecked", () => {
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).not.toMatch(/\schecked/);
    expect(state.ticks[LICENSE_BOX.key]).toBeUndefined();
  });

  it("links the complete license beside the box, on the public page", () => {
    expect(html).toContain(LICENSE_BOX.text);
    expect(html).toContain(`href="${LICENSE_BOX.linkUrl}"`);
    expect(html).toContain(LICENSE_BOX.linkLabel);
    expect(html).not.toContain("preview=");
  });

  it("sends no acknowledgment until the buyer ticks it, so the server refuses the order", () => {
    expect(state.active).toBe(true);
    expect(state.payload.checkoutAcknowledgments).toEqual([]);
  });
});
