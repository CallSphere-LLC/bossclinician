import { describe, expect, it, vi } from "vitest";

// Importing the module must not open a pool; every call here passes its own.
vi.mock("../db/pool", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));

import {
  GROUP_PRACTICE_EDITION_OFFER_SLUG,
  SINGLE_PURCHASE_OFFERS,
  isSinglePurchaseOffer,
  purchaseBlockFor,
} from "./singlePurchase";

/**
 * Sheet row 266, owner approval 1 Dec 2026: "Retain complimentary access for
 * eligible Boardroom members and prevent duplicate purchases." The SQL itself
 * is exercised against Postgres in groupPracticeEdition.integration.test.ts;
 * this pins who is asked about, in what order, and what they are told.
 */
const GPE = { id: 130, slug: GROUP_PRACTICE_EDITION_OFFER_SLUG, title: "From Profile to Profit: Group Practice Edition" };

interface World {
  memberByEmail?: Record<string, number>;
  /** Product slug -> whether this member holds it. */
  products?: Array<{ slug: string; held: boolean }>;
  boardroom?: boolean;
}

function database(world: World) {
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes("FROM members")) {
      const id = world.memberByEmail?.[String(params[0]).toLowerCase()];
      return { rows: id ? [{ id }] : [] };
    }
    if (sql.includes("WITH delivered")) return { rows: world.products ?? [] };
    if (sql.includes("JOIN courses c")) {
      expect(params[1]).toBe("the-board-room");
      return { rows: world.boardroom ? [{ "?column?": 1 }] : [] };
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  return { db: { query } as unknown as NonNullable<Parameters<typeof purchaseBlockFor>[2]>, query };
}

const notHeld = [{ slug: GROUP_PRACTICE_EDITION_OFFER_SLUG, held: false }];
const held = [{ slug: GROUP_PRACTICE_EDITION_OFFER_SLUG, held: true }];

describe("purchaseBlockFor", () => {
  it("names only the Group Practice Edition, delivered to Boardroom members in Executive Resources", () => {
    expect(Object.keys(SINGLE_PURCHASE_OFFERS)).toEqual([GROUP_PRACTICE_EDITION_OFFER_SLUG]);
    expect(SINGLE_PURCHASE_OFFERS[GROUP_PRACTICE_EDITION_OFFER_SLUG].includedPath).toBe(
      "/library/the-board-room/lessons/executive-resources",
    );
    expect(isSinglePurchaseOffer("therapist-niche-clarity-accelerator")).toBe(false);
    expect(isSinglePurchaseOffer("constructor")).toBe(false);
  });

  it("asks nothing about any other offer", async () => {
    const { db, query } = database({});
    await expect(
      purchaseBlockFor({ id: 35, slug: "therapist-niche-clarity-accelerator", title: "Not Everyone's Therapist" }, { memberId: 9 }, db),
    ).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("lets a visitor with no account buy", async () => {
    const { db } = database({});
    await expect(purchaseBlockFor(GPE, {}, db)).resolves.toBeNull();
    await expect(purchaseBlockFor(GPE, { email: "new@example.com" }, db)).resolves.toBeNull();
  });

  it("lets a member who has neither bought it nor joined the Boardroom buy", async () => {
    await expect(purchaseBlockFor(GPE, { memberId: 9 }, database({ products: notHeld }).db)).resolves.toBeNull();
  });

  it("sends an earlier buyer to their files", async () => {
    const block = await purchaseBlockFor(GPE, { memberId: 9 }, database({ products: held, boardroom: true }).db);
    expect(block).toEqual({
      reason: "owned",
      message: "You already have From Profile to Profit: Group Practice Edition. You do not need to buy it again.",
      href: `/library/${GROUP_PRACTICE_EDITION_OFFER_SLUG}`,
      linkLabel: "Open your files",
    });
  });

  it("sends a Boardroom member to Executive Resources", async () => {
    const block = await purchaseBlockFor(GPE, { memberId: 9 }, database({ products: notHeld, boardroom: true }).db);
    expect(block).toEqual({
      reason: "included",
      message: "From Profile to Profit: Group Practice Edition is included with The Boardroom. You do not need to buy it.",
      href: "/library/the-board-room/lessons/executive-resources",
      linkLabel: "Open your member resources",
    });
  });

  it("recognises the buyer by the address typed at a signed-out checkout", async () => {
    const { db } = database({ memberByEmail: { "owner@example.com": 9 }, products: held });
    await expect(purchaseBlockFor(GPE, { email: "  Owner@Example.com " }, db)).resolves.toMatchObject({ reason: "owned" });
  });

  it("does not treat an offer with nothing to deliver as owned", async () => {
    await expect(purchaseBlockFor(GPE, { memberId: 9 }, database({ products: [] }).db)).resolves.toBeNull();
  });
});
