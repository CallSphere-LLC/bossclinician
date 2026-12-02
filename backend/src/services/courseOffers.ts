import { pool } from "../db/pool";
import { assertOfferDeliverable } from "./downloadReadiness";
import { HttpError } from "../utils/httpError";
import { offerDeadlinesByIds, type OfferDeadline } from "./offerDeadline";

/** One extra way to pay for an offer, as a sales page quotes it on a button. */
export interface PublicCoursePricingOption {
  id: number;
  label: string;
  recommended: boolean;
  pricingType: string;
  amountCents: number;
  depositCents?: number;
  currency: string;
  interval: string | null;
  intervalCount: number;
  installmentCount: number | null;
}

/**
 * The active extra pricing options of each offer — the same rows, in the same
 * order, that `GET /offers/:slug` lists at checkout. A long-form course sales
 * page prints one button per option ("Training + CE Credit", "Educational
 * Access") linking to `/checkout/<offer>?option=<id>`; reading them here keeps
 * those buttons in the server render rather than swapping in after hydration,
 * and keeps option ids out of page code.
 */
async function loadPricingOptions(offerIds: number[]): Promise<Map<number, PublicCoursePricingOption[]>> {
  const byOffer = new Map<number, PublicCoursePricingOption[]>();
  if (offerIds.length === 0) return byOffer;
  const result = await pool.query(
    `SELECT offer_id, id, label, recommended, pricing_type, amount_cents, deposit_cents, currency,
            interval, interval_count, installment_count
       FROM offer_pricing_options
      WHERE offer_id = ANY($1::int[]) AND active = true
        AND (sales_start_at IS NULL OR sales_start_at <= now())
        AND (sales_end_at IS NULL OR sales_end_at > now())
      ORDER BY sort, id`,
    [offerIds],
  );
  for (const row of result.rows) {
    const list = byOffer.get(row.offer_id) ?? [];
    list.push({
      id: row.id,
      label: row.label,
      recommended: row.recommended,
      pricingType: row.pricing_type,
      amountCents: row.amount_cents,
      depositCents: row.deposit_cents ?? 0,
      currency: row.currency,
      interval: row.interval,
      intervalCount: row.interval_count,
      installmentCount: row.installment_count,
    });
    byOffer.set(row.offer_id, list);
  }
  return byOffer;
}

/**
 * An offer's sale deadline as the course sales page reads it, or null when the
 * offer has none. `closed` and `afterCloseUrl` are here as well as the timer:
 * once the sale has ended the page's button for that offer leads to
 * `afterCloseUrl`, not to a checkout that will refuse the order. A closed
 * offer with nowhere to send people is not listed at all (see
 * `loadPublicCourseOffers`).
 */
export interface PublicCourseOfferDeadline {
  endsAt: string;
  endsLabel: string;
  serverNow: string;
  showCountdown: boolean;
  closed: boolean;
  afterCloseUrl: string;
}

function courseOfferDeadline(deadline: OfferDeadline | undefined): PublicCourseOfferDeadline | null {
  if (!deadline || deadline.endsAt === null) return null;
  return {
    endsAt: deadline.endsAt,
    endsLabel: deadline.endsLabel,
    serverNow: deadline.serverNow,
    showCountdown: deadline.showCountdown,
    closed: deadline.closed,
    afterCloseUrl: deadline.afterCloseUrl,
  };
}

/** One offer/readiness contract for direct SSR loads and client navigation. */
export async function loadPublicCourseOffers(courseId: number) {
  const offers = await pool.query(
    `SELECT DISTINCT o.id, o.slug, o.title, o.pricing_type, o.amount_cents, o.deposit_cents, o.currency,
                     o.interval, o.interval_count, o.installment_count, o.checkout_headline
       FROM offers o
       JOIN offer_products op ON op.offer_id = o.id
       JOIN products p ON p.id = op.product_id
      WHERE (p.course_id = $1 OR (p.legacy_course_id = $1 AND (p.course_id IS NULL OR p.kind = 'download'))) AND o.status = 'published'
      ORDER BY o.amount_cents`,
    [courseId],
  );
  const [deadlines, readiness, pricingOptions] = await Promise.all([
    // Sale deadline (migration 231): the sales page shows the timer above the
    // buy buttons, and once the sale has ended sends the buttons elsewhere.
    offerDeadlinesByIds(offers.rows.map((offer) => offer.id)),
    Promise.all(offers.rows.map(async (offer) => {
      try {
        await assertOfferDeliverable(offer.id);
        return { available: true, unavailableReason: "" };
      } catch (error) {
        if (error instanceof HttpError && error.status === 503) {
          return { available: false, unavailableReason: error.message };
        }
        throw error;
      }
    })),
    loadPricingOptions(offers.rows.map((offer) => offer.id)),
  ]);
  const listed = offers.rows.map((offer, index) => ({
    ...readiness[index],
    slug: offer.slug,
    title: offer.title,
    pricingType: offer.pricing_type,
    amountCents: offer.amount_cents,
    depositCents: offer.deposit_cents ?? 0,
    currency: offer.currency,
    interval: offer.interval,
    intervalCount: offer.interval_count,
    installmentCount: offer.installment_count,
    checkoutHeadline: offer.checkout_headline,
    pricingOptions: pricingOptions.get(offer.id) ?? [],
    deadline: courseOfferDeadline(deadlines.get(offer.id)),
  }));
  // A sale that has ended and names nowhere to go has nothing to offer: its
  // price can no longer be paid and its button would have no destination. One
  // that does name a destination stays, so the page can send visitors there.
  // Filtered after the map because `readiness` is lined up with `offers.rows`.
  return listed.filter((offer) => !(offer.deadline?.closed && offer.deadline.afterCloseUrl === ""));
}
