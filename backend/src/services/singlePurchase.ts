import type { PoolClient } from "pg";
import { pool } from "../db/pool";
import { PRODUCT_CONTENT_COURSE_ID } from "./access";

/**
 * Offers a buyer can hold only once (sheet row 266, owner approval 1 Dec 2026:
 * "Retain complimentary access for eligible Boardroom members and prevent
 * duplicate purchases").
 *
 * The checkout page has always said "you already have access to this" to a
 * signed-in owner, and then sold it to them again if they pressed the button.
 * For the offers named here the server refuses instead, before an order or a
 * charge exists, and the page shows where their copy is.
 *
 * By slug, like LOUNGE_INCLUDED_BUMP_SLUGS: a membership delivers its included
 * resources as lessons rather than as a grant on the product, so "already has
 * it" cannot be read from access_grants alone.
 */

type Queryable = Pick<PoolClient, "query">;

export const GROUP_PRACTICE_EDITION_OFFER_SLUG = "from-profile-to-profit-group-practice-edition";

interface SinglePurchaseRule {
  /** A course whose members receive the same files with their membership. */
  includedWithCourseSlug: string;
  /** Where those members open them. */
  includedPath: string;
  includedLabel: string;
}

export const SINGLE_PURCHASE_OFFERS: Readonly<Record<string, SinglePurchaseRule>> = {
  [GROUP_PRACTICE_EDITION_OFFER_SLUG]: {
    includedWithCourseSlug: "the-board-room",
    includedPath: "/library/the-board-room/lessons/executive-resources",
    includedLabel: "The Boardroom",
  },
};

export interface PurchaseBlock {
  /** `owned`: bought or granted before. `included`: comes with a membership they hold. */
  reason: "owned" | "included";
  message: string;
  /** Where their copy is. */
  href: string;
  linkLabel: string;
}

export function isSinglePurchaseOffer(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(SINGLE_PURCHASE_OFFERS, slug);
}

/**
 * Why this person cannot buy this offer again, or null when they can.
 *
 * The person is whoever would receive the access: the signed-in member, the
 * address typed at a guest checkout, or the recipient of a gift. An address
 * nobody has an account under can always buy. Costs no query for any offer not
 * named above.
 *
 * `included` asks the question the lesson player asks (an active grant on a
 * product that opens the course), so anyone refused here can open the files.
 */
export async function purchaseBlockFor(
  offer: { id: number; slug: string; title: string },
  buyer: { memberId?: number | null; email?: string | null },
  db: Queryable = pool,
): Promise<PurchaseBlock | null> {
  if (!isSinglePurchaseOffer(offer.slug)) return null;
  const rule = SINGLE_PURCHASE_OFFERS[offer.slug];

  let memberId = buyer.memberId ?? null;
  if (memberId === null) {
    const email = (buyer.email ?? "").trim();
    if (email === "") return null;
    const found = await db.query<{ id: number }>(
      `SELECT id FROM members WHERE lower(email::text) = lower($1::text) LIMIT 1`,
      [email],
    );
    memberId = found.rows[0]?.id ?? null;
    if (memberId === null) return null;
  }

  // Every product the offer delivers, bundles expanded one level, as
  // offerProductIds does: owning all of them is owning the offer.
  const products = await db.query<{ slug: string; held: boolean }>(
    `WITH delivered AS (
       SELECT op.product_id FROM offer_products op WHERE op.offer_id = $1
       UNION
       SELECT bi.product_id FROM offer_products op
         JOIN product_bundle_items bi ON bi.bundle_product_id = op.product_id
        WHERE op.offer_id = $1
     )
     SELECT p.slug,
            EXISTS (SELECT 1 FROM access_grants g
                     WHERE g.product_id = p.id AND g.member_id = $2 AND g.status = 'active'
                       AND (g.expires_at IS NULL OR g.expires_at > now())) AS held
       FROM delivered d JOIN products p ON p.id = d.product_id
      ORDER BY p.id`,
    [offer.id, memberId],
  );
  if (products.rows.length > 0 && products.rows.every((row) => row.held)) {
    return {
      reason: "owned",
      message: `You already have ${offer.title}. You do not need to buy it again.`,
      href: `/library/${encodeURIComponent(products.rows[0].slug)}`,
      linkLabel: "Open your files",
    };
  }

  const included = await db.query(
    `SELECT 1
       FROM access_grants g
       JOIN products p ON p.id = g.product_id
       JOIN courses c ON c.id = ${PRODUCT_CONTENT_COURSE_ID}
      WHERE g.member_id = $1 AND c.slug = $2 AND g.status = 'active'
        AND (g.expires_at IS NULL OR g.expires_at > now())
      LIMIT 1`,
    [memberId, rule.includedWithCourseSlug],
  );
  if (included.rows.length > 0) {
    return {
      reason: "included",
      message: `${offer.title} is included with ${rule.includedLabel}. You do not need to buy it.`,
      href: rule.includedPath,
      linkLabel: "Open your member resources",
    };
  }
  return null;
}
