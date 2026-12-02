import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { Seo } from "@/components/Seo";
import { useHashScroll } from "@/hooks/useHashScroll";
import { OfferClosedError, commerceApi, type PublicOffer } from "@/lib/commerceApi";
import { MemberApiError } from "@/lib/memberApi";
import source from "@/content/ownerPreviews/group-edition.html?raw";
import "@/content/ownerPreviews/group-edition.css";

/**
 * From Profile to Profit: Group Practice Edition, the sales page (sheet row 266).
 *
 * Published 1 Dec 2026 on the owner's approval of the $97 checkout and the
 * Internal Group Practice Team-Use License (version 1, at #license, which the
 * checkout's required box links to). Evergreen: no launch date, no deadline.
 *
 * The page is her supplied document. The one thing read live is whether this
 * visitor can buy: a Boardroom member or an earlier buyer is sent to their
 * files instead of the checkout, and the server refuses the order either way
 * (backend services/singlePurchase.ts).
 */
export const GPE_PUBLISHED = true;
export const GPE_PATH = "/profile-to-profit-group-practice-edition";
export const GPE_PREVIEW_PARAM = "gpe";
export const GPE_OFFER_SLUG = "from-profile-to-profit-group-practice-edition";
export const GPE_CHECKOUT_PATH = `/checkout/${GPE_OFFER_SLUG}`;

const CHECKOUT_BUTTON = `<a class="btn goldbtn" href="${GPE_CHECKOUT_PATH}">Get the Group Practice Edition</a>`;

/** What the offer box's button does for this visitor. */
export type GpePurchase =
  | { kind: "checkout" }
  | { kind: "access"; href: string; label: string }
  | { kind: "unavailable" };

/** From the live offer: a member who already has the files is never sent to pay. */
export function gpePurchaseFor(offer: Pick<PublicOffer, "slug" | "alreadyOwned" | "purchaseBlock">): GpePurchase {
  if (offer.purchaseBlock) return { kind: "access", href: offer.purchaseBlock.href, label: offer.purchaseBlock.linkLabel };
  if (offer.alreadyOwned) return { kind: "access", href: `/library/${offer.slug}`, label: "Open your files" };
  return { kind: "checkout" };
}

/**
 * When the offer cannot be read. Only an answer that says the checkout is shut
 * (not published, sale closed, files not deliverable) takes the button away; a
 * dropped connection or a server hiccup leaves it, and the checkout page then
 * speaks for itself.
 */
export function gpePurchaseAfterError(err: unknown): GpePurchase {
  const status = err instanceof OfferClosedError ? 410 : err instanceof MemberApiError ? err.status : null;
  return status === 404 || status === 410 || status === 503 ? { kind: "unavailable" } : { kind: "checkout" };
}

/** Her page with the offer box's button set for this visitor. Every other link is hers. */
export function gpePageHtml(purchase: GpePurchase): string {
  if (purchase.kind === "checkout") return source;
  return source.replace(
    CHECKOUT_BUTTON,
    purchase.kind === "access"
      ? `<a class="btn goldbtn" href="${purchase.href}">${purchase.label}</a>`
      : `<p><strong>Checkout is currently unavailable.</strong> Please email support@bossclinician.com.</p>`,
  );
}

export default function ProfileToProfitGroupEdition() {
  const [params] = useSearchParams();
  useHashScroll();
  const open = GPE_PUBLISHED || params.get("preview") === GPE_PREVIEW_PARAM;

  // The server render and the first paint link to the checkout, which is right
  // for nearly everyone and works with no script. Signed-in members are then
  // asked about, and a checkout that is shut says so.
  const [purchase, setPurchase] = useState<GpePurchase>({ kind: "checkout" });
  useEffect(() => {
    if (!GPE_PUBLISHED) return;
    let live = true;
    commerceApi
      .getOffer(GPE_OFFER_SLUG)
      .then((offer) => {
        if (live) setPurchase(gpePurchaseFor(offer));
      })
      .catch((err: unknown) => {
        if (live) setPurchase(gpePurchaseAfterError(err));
      });
    return () => {
      live = false;
    };
  }, []);

  if (!open) return <Navigate to="/courses/from-profile-to-profit" replace />;
  return (
    <>
      <Seo
        title="From Profile to Profit: Group Practice Edition | Boss Clinician"
        description="Build clearer clinician profiles and a repeatable team client acquisition process with two digital workbooks for group practice owners."
        canonicalPath={GPE_PATH}
        noindex={!GPE_PUBLISHED}
      />
      {!GPE_PUBLISHED && (
        <p role="status" className="bg-gold/10 px-5 py-3 text-center text-sm text-ink">
          Draft for owner and legal review. Checkout is closed.
        </p>
      )}
      <div
        className="group-edition-preview"
        dangerouslySetInnerHTML={{ __html: gpePageHtml(GPE_PUBLISHED ? purchase : { kind: "unavailable" }) }}
      />
    </>
  );
}
