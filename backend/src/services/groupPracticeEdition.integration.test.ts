import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import type { Client } from "pg";
import type { Server } from "http";
import type { AddressInfo } from "net";
import { createTestDatabase, hasTestDatabase, insertMember, insertOffer, insertOrder } from "../testing/db";

/**
 * From Profile to Profit: Group Practice Edition goes on sale (sheet row 266,
 * owner approval 1 Dec 2026). What she asked for, each as its own test:
 *
 *  - the $97 one-time offer is active and open-ended;
 *  - the license box at checkout is required, and the complete license is
 *    linked before purchase and delivered with the files;
 *  - the accepted license version and the time it was accepted are recorded;
 *  - a purchase delivers all four PDFs (both workbooks, fillable and printable);
 *  - Boardroom members keep their complimentary copy and are not sold another;
 *  - nobody buys it twice.
 *
 * The offer, its product and its files were made on production from the admin,
 * so a fresh database has none of them and migration 243 does nothing there.
 * This suite seeds rows shaped like production's and then runs the migration
 * file itself: what is tested is what ships.
 *
 * Nothing here reaches Stripe. Every refusal below happens before an order
 * exists, and the paid order is settled through fulfillPayment, the function
 * the webhook calls. The real PaymentIntent and the signed webhook are the
 * Stripe sandbox run's job.
 *
 * Skipped when TEST_DATABASE_URL is unset, like every other suite here.
 */

const describeDb = hasTestDatabase ? describe : describe.skip;

const captured = vi.hoisted(() => ({ messages: [] as unknown[] }));
vi.mock("../email/mailer", () => ({
  sendMail: vi.fn(async (mail: unknown) => {
    captured.messages.push(mail);
    return { sent: true, messageId: "test-mail" };
  }),
  sendMailStrict: vi.fn(async (mail: unknown) => {
    captured.messages.push(mail);
    return { sent: true, messageId: "test-mail" };
  }),
}));

const MIGRATION_243 = fs.readFileSync(
  path.join(__dirname, "..", "db", "migrations", "243_group_practice_edition_approval.sql"),
  "utf8",
);

const SLUG = "from-profile-to-profit-group-practice-edition";
const LICENSE_URL = "/profile-to-profit-group-practice-edition#license";
const LICENSE_BOX_TEXT = "I have read and agree to the Internal Group Practice Team-Use License.";

/** The four files as production stores them: both workbooks, fillable and printable. */
const FILES = [
  { key: "ba6a0f6059600e944c13776927f92e05.pdf", title: "From Profile to Profit: Group Practice Edition (Fillable PDF)", filename: "from-profile-to-profit-group-practice-edition-fillable.pdf" },
  { key: "924b4b38d5b2b9e6a3525257cfd9732a.pdf", title: "From Profile to Profit: Group Practice Edition (Printable PDF)", filename: "from-profile-to-profit-group-practice-edition-printable.pdf" },
  { key: "dc78e29b450532441d3cd18ae558ef6a.pdf", title: "Clinician Implementation Pack (Fillable PDF)", filename: "from-profile-to-profit-clinician-implementation-pack-fillable.pdf" },
  { key: "9b5528aeeccf54d108fbfbe7fac705ea.pdf", title: "Clinician Implementation Pack (Printable PDF)", filename: "from-profile-to-profit-clinician-implementation-pack-printable.pdf" },
].map((file) => ({ ...file, bytes: `%PDF-1.7 test copy of ${file.filename}` }));

describeDb("Group Practice Edition publication (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: Client;
  let server: Server;
  let baseUrl: string;
  let storage: string;
  let offerId: number;
  let productId: number;
  let lessonId: number;
  let otherOfferId: number;
  let token: (id: number, email: string) => string;

  const buyerEmail = "gpe-buyer@test.invalid";
  const boardroomEmail = "gpe-boardroom@test.invalid";
  const strangerEmail = "gpe-stranger@test.invalid";
  let buyerId: number;
  let boardroomId: number;
  let strangerId: number;

  async function api(
    pathname: string,
    options: { member?: { id: number; email: string }; body?: object } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {};
    if (options.member) headers.Authorization = `Bearer ${token(options.member.id, options.member.email)}`;
    if (options.body) headers["Content-Type"] = "application/json";
    return fetch(`${baseUrl}${pathname}`, {
      method: options.body ? "POST" : "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  }

  async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
    return (await client.query(sql, params)).rows[0] as T;
  }

  /** Everything the migration may write, to compare before and after a run. */
  async function snapshot() {
    return {
      offer: await one<Record<string, unknown>>(`SELECT to_jsonb(o) AS row FROM offers o WHERE id = $1`, [offerId]),
      product: await one<Record<string, unknown>>(`SELECT to_jsonb(p) AS row FROM products p WHERE id = $1`, [productId]),
      requirements: await one<Record<string, unknown>>(`SELECT to_jsonb(r) AS row FROM offer_checkout_requirements r WHERE offer_id = $1`, [offerId]),
      lesson: await one<Record<string, unknown>>(`SELECT to_jsonb(l) AS row FROM course_lessons l WHERE id = $1`, [lessonId]),
    };
  }

  /** Everything it must leave alone: every other offer, and every coupon. */
  async function bystanders() {
    return one<{ offers: unknown; coupons: unknown; links: unknown }>(
      `SELECT (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM offers o WHERE o.id <> $1) AS offers,
              (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM coupons c) AS coupons,
              (SELECT jsonb_agg(to_jsonb(co) ORDER BY co.coupon_id, co.offer_id) FROM coupon_offers co) AS links`,
      [offerId],
    );
  }

  beforeAll(async () => {
    db = await createTestDatabase("gpe");
    client = db.client;

    storage = fs.mkdtempSync(path.join(os.tmpdir(), "bc-gpe-"));
    process.env.DATABASE_URL = db.url;
    process.env.JWT_SECRET ??= "integration-test-secret";
    process.env.UPLOAD_DIR = path.join(storage, "public");
    process.env.PROTECTED_UPLOAD_DIR = path.join(storage, "protected");
    fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });
    fs.mkdirSync(process.env.PROTECTED_UPLOAD_DIR, { recursive: true });
    for (const file of FILES) fs.writeFileSync(path.join(process.env.PROTECTED_UPLOAD_DIR, file.key), file.bytes);

    // The product and its draft offer, as the admin made them on production.
    productId = (
      await one<{ id: number }>(
        `INSERT INTO products (slug, title, kind, status, description)
         VALUES ($1, 'From Profile to Profit: Group Practice Edition', 'download', 'draft',
                 'Both workbooks as printable and fillable PDFs.')
         RETURNING id`,
        [SLUG],
      )
    ).id;
    for (const [sort, file] of FILES.entries()) {
      await client.query(
        `INSERT INTO product_files (product_id, title, storage_path, filename, mime, size_bytes, sort)
         VALUES ($1, $2, $3, $4, 'application/pdf', $5, $6)`,
        [productId, file.title, `protected:${file.key}`, file.filename, file.bytes.length, sort],
      );
    }
    offerId = await insertOffer(client, SLUG, [productId], { amountCents: 9700 });
    await client.query(
      `UPDATE offers SET status = 'draft', title = 'From Profile to Profit: Group Practice Edition',
              currency = 'usd', require_terms = false, terms_url = '', show_countdown = true
        WHERE id = $1`,
      [offerId],
    );
    // Migration 238's row: the license box, linked to the owner preview.
    await client.query(
      `INSERT INTO offer_checkout_requirements (offer_id, acknowledgments, program_term, included_benefits, obligations_note)
       VALUES ($1, $2::jsonb, 'One-time digital purchase',
               'Group Practice Edition and Clinician Implementation Pack, each printable and fillable.',
               'Owner and legal review required before publication.')`,
      [
        offerId,
        JSON.stringify([
          {
            key: "internal-team-use-license",
            version: 1,
            text: LICENSE_BOX_TEXT,
            linkLabel: "Read the Internal Group Practice Team-Use License",
            linkUrl: "/profile-to-profit-group-practice-edition?preview=gpe#license",
            active: true,
          },
        ]),
      ],
    );

    // The Boardroom's course and its Executive Resources lesson, carrying the
    // same four files. Earlier migrations may or may not have made them here.
    const courseId =
      (await one<{ id: number } | undefined>(`SELECT id FROM courses WHERE slug = 'the-board-room'`))?.id ??
      (await one<{ id: number }>(`INSERT INTO courses (slug, title, published) VALUES ('the-board-room', 'The Board Room', false) RETURNING id`)).id;
    const existingLesson = await one<{ id: number } | undefined>(
      `SELECT l.id FROM course_lessons l JOIN course_modules m ON m.id = l.module_id
        WHERE m.course_id = $1 AND l.slug = 'executive-resources'`,
      [courseId],
    );
    if (existingLesson) {
      lessonId = existingLesson.id;
      await client.query(`UPDATE course_lessons SET published = true WHERE id = $1`, [lessonId]);
      await client.query(`DELETE FROM lesson_files WHERE lesson_id = $1`, [lessonId]);
    } else {
      const moduleId = (
        await one<{ id: number }>(`INSERT INTO course_modules (course_id, title, sort) VALUES ($1, 'Boardroom CEO Dashboard', 0) RETURNING id`, [courseId])
      ).id;
      lessonId = (
        await one<{ id: number }>(
          `INSERT INTO course_lessons (module_id, slug, title, content_type, body_md, published, sort)
           VALUES ($1, 'executive-resources', 'Executive Resources', 'text', 'Executive Resources downloads are attached to this lesson.', true, 3)
           RETURNING id`,
          [moduleId],
        )
      ).id;
    }
    for (const [sort, file] of FILES.entries()) {
      await client.query(
        `INSERT INTO lesson_files (lesson_id, title, storage_path, filename, mime, sort)
         VALUES ($1, $2, $3, $4, 'application/pdf', $5)`,
        [lessonId, file.title, `protected:${file.key}`, file.filename, sort],
      );
    }
    const boardroomProductId =
      (await one<{ id: number } | undefined>(`SELECT id FROM products WHERE slug = 'the-board-room'`))?.id ??
      (
        await one<{ id: number }>(
          `INSERT INTO products (slug, title, kind, course_id, status) VALUES ('the-board-room', 'The Board Room', 'course', $1, 'published') RETURNING id`,
          [courseId],
        )
      ).id;

    buyerId = await insertMember(client, buyerEmail);
    boardroomId = await insertMember(client, boardroomEmail);
    strangerId = await insertMember(client, strangerEmail);
    await client.query(
      `INSERT INTO access_grants (member_id, product_id, source, status) VALUES ($1, $2, 'manual', 'active')`,
      [boardroomId, boardroomProductId],
    );

    // Another product on sale with a promotion code, to prove neither moves.
    const otherProductId = (
      await one<{ id: number }>(
        `INSERT INTO products (slug, title, kind, status) VALUES ('gpe-test-bystander', 'Another training', 'download', 'published') RETURNING id`,
      )
    ).id;
    await client.query(
      `INSERT INTO product_files (product_id, title, storage_path, filename, mime, size_bytes, sort)
       VALUES ($1, 'Another file', $2, 'another.pdf', 'application/pdf', $3, 0)`,
      [otherProductId, `protected:${FILES[0].key}`, FILES[0].bytes.length],
    );
    otherOfferId = await insertOffer(client, "gpe-test-bystander", [otherProductId], { amountCents: 6700 });
    const couponId = (
      await one<{ id: number }>(
        `INSERT INTO coupons (code, name, amount_off_cents, scope, active)
         VALUES ('GPE-TEST-PROMO', 'A designated promotion', 4000, 'offers', true) RETURNING id`,
      )
    ).id;
    await client.query(`INSERT INTO coupon_offers (coupon_id, offer_id) VALUES ($1, $2)`, [couponId, otherOfferId]);

    const { createApp } = await import("../app");
    const { signMemberAccessToken } = await import("../auth/memberSession");
    token = (id, email) => signMemberAccessToken({ sub: id, email });
    server = createApp().listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await new Promise((resolve) => server?.close(resolve));
    const { pool } = await import("../db/pool");
    await pool.end().catch(() => undefined);
    await db?.drop();
    if (storage) fs.rmSync(storage, { recursive: true, force: true });
  });

  it("is not for sale while it is a draft", async () => {
    expect((await api(`/api/offers/${SLUG}`)).status).toBe(404);
    const res = await api(`/api/checkout/offer/${SLUG}`, {
      body: { email: "gpe-early@test.invalid", name: "Early Buyer", acceptedTerms: true },
    });
    expect(res.status).toBe(404);
  });

  it("refuses to publish anything but the approved $97 one-time offer, and changes nothing", async () => {
    const before = await snapshot();
    for (const change of [
      `UPDATE offers SET amount_cents = 9900 WHERE id = ${offerId}`,
      `UPDATE offers SET pricing_type = 'subscription', interval = 'month' WHERE id = ${offerId}`,
      `DELETE FROM product_files WHERE product_id = ${productId} AND sort = 3`,
      `UPDATE offer_checkout_requirements SET acknowledgments = '[]'::jsonb WHERE offer_id = ${offerId}`,
      `DELETE FROM lesson_files WHERE lesson_id = ${lessonId} AND sort = 0`,
    ]) {
      await client.query("BEGIN");
      await client.query(change);
      await expect(client.query(MIGRATION_243), change).rejects.toThrow();
      await client.query("ROLLBACK");
    }
    expect(await snapshot()).toEqual(before);
  });

  it("publishes the offer, the product, the license link and nothing else", async () => {
    const others = await bystanders();
    await client.query(MIGRATION_243);

    const offer = await one<Record<string, unknown>>(
      `SELECT status, pricing_type, amount_cents, currency, require_terms, terms_url, sales_end_at, show_countdown
         FROM offers WHERE id = $1`,
      [offerId],
    );
    expect(offer).toEqual({
      status: "published",
      pricing_type: "one_time",
      amount_cents: 9700,
      currency: "usd",
      require_terms: true,
      terms_url: "/terms",
      sales_end_at: null,
      show_countdown: false,
    });

    const product = await one<{ status: string; instructions: string }>(`SELECT status, instructions FROM products WHERE id = $1`, [productId]);
    expect(product.status).toBe("published");

    const requirements = await one<{ acknowledgments: Array<Record<string, unknown>>; obligations_note: string; program_term: string }>(
      `SELECT acknowledgments, obligations_note, program_term FROM offer_checkout_requirements WHERE offer_id = $1`,
      [offerId],
    );
    expect(requirements.acknowledgments).toEqual([
      {
        key: "internal-team-use-license",
        version: 1,
        text: LICENSE_BOX_TEXT,
        linkLabel: "Read the Internal Group Practice Team-Use License",
        linkUrl: LICENSE_URL,
        active: true,
      },
    ]);
    expect(requirements.obligations_note).toBe("");
    expect(requirements.program_term).toBe("One-time digital purchase");

    expect(await bystanders()).toEqual(others);
  });

  it("changes nothing when it runs again", async () => {
    const before = await snapshot();
    await client.query(MIGRATION_243);
    expect(await snapshot()).toEqual(before);
    const lesson = await one<{ body_md: string }>(`SELECT body_md FROM course_lessons WHERE id = $1`, [lessonId]);
    expect(lesson.body_md.split(LICENSE_URL)).toHaveLength(2);
  });

  it("offers it at $97, one time, with no end date", async () => {
    const res = await api(`/api/offers/${SLUG}`);
    expect(res.status).toBe(200);
    const view = (await res.json()) as {
      amountCents: number;
      currency: string;
      billing: { pricingType: string };
      orderForm: { requireTerms: boolean; termsUrl: string };
      deadline: unknown;
      alreadyOwned: boolean;
      purchaseBlock: unknown;
      products: Array<{ slug: string }>;
      quote: { totalCents: number };
    };
    expect(view.amountCents).toBe(9700);
    expect(view.currency).toBe("usd");
    expect(view.billing.pricingType).toBe("one_time");
    expect(view.quote.totalCents).toBe(9700);
    expect(view.products.map((p) => p.slug)).toEqual([SLUG]);
    expect(view.deadline ?? null).toBeNull();
    expect(view.orderForm.requireTerms).toBe(true);
    expect(view.alreadyOwned).toBe(false);
    expect(view.purchaseBlock).toBeNull();
  });

  it("shows the required license box with a link to the complete license before purchase", async () => {
    const view = (await (await api(`/api/offers/${SLUG}`)).json()) as {
      checkoutRequirements: {
        acknowledgments: Array<{ key: string; version: number; text: string; linkUrl: string }>;
        enrollment: Array<{ terms: { obligationsNote: string } }>;
      };
    };
    expect(view.checkoutRequirements.acknowledgments).toHaveLength(1);
    expect(view.checkoutRequirements.acknowledgments[0]).toMatchObject({
      key: "internal-team-use-license",
      version: 1,
      text: LICENSE_BOX_TEXT,
      linkUrl: LICENSE_URL,
    });
    // The review note the draft carried is gone from what buyers are shown.
    for (const entry of view.checkoutRequirements.enrollment) expect(entry.terms.obligationsNote).toBe("");
  });

  it("refuses the order until the license box is ticked", async () => {
    const draft = { email: "gpe-new@test.invalid", name: "New Buyer", acceptedTerms: true };
    const untouched = await api(`/api/checkout/offer/${SLUG}`, { body: draft });
    expect(untouched.status).toBe(400);
    expect(((await untouched.json()) as { error: string }).error).toBe("Please tick each required box to continue.");

    // A box ticked against other wording is not this box.
    const stale = await api(`/api/checkout/offer/${SLUG}`, {
      body: { ...draft, checkoutAcknowledgments: [{ key: "internal-team-use-license", version: 2 }] },
    });
    expect(stale.status).toBe(400);

    const noTerms = await api(`/api/checkout/offer/${SLUG}`, {
      body: { ...draft, acceptedTerms: false, checkoutAcknowledgments: [{ key: "internal-team-use-license", version: 1 }] },
    });
    expect(noTerms.status).toBe(400);

    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM orders WHERE offer_id = $1`, [offerId])).n).toBe(0);
  });

  it("records the license version accepted and when, on the order", async () => {
    const { loadPublishedOffer, toPricedOffer } = await import("../routes/public/offers");
    const { enforceCheckoutRequirements, recordAcceptedRequirements } = await import("./checkoutRequirements");
    const { computeOrderTotal } = await import("./pricing");
    const offer = await loadPublishedOffer(SLUG);
    if (!offer) throw new Error("the offer is not published");

    const started = Date.now();
    const accepted = await enforceCheckoutRequirements({
      offer,
      email: buyerEmail,
      memberId: buyerId,
      acceptedTerms: true,
      acknowledgments: [{ key: "internal-team-use-license", version: 1 }],
      ip: "203.0.113.7",
      userAgent: "integration-test",
    });
    if (!accepted) throw new Error("the offer asked for nothing");
    const orderId = await insertOrder(client, { offerId, email: buyerEmail, totalCents: 9700, memberId: buyerId });
    await recordAcceptedRequirements({ orderId, accepted, total: computeOrderTotal({ offer: toPricedOffer(offer) }) });

    const order = await one<{ checkout_acknowledgments: Array<Record<string, string | number>> }>(
      `SELECT checkout_acknowledgments FROM orders WHERE id = $1`,
      [orderId],
    );
    const license = order.checkout_acknowledgments.find((item) => item.key === "internal-team-use-license");
    expect(license).toMatchObject({ version: 1, text: LICENSE_BOX_TEXT, linkUrl: LICENSE_URL, ip: "203.0.113.7" });
    const acceptedAt = Date.parse(String(license?.acceptedAt));
    expect(acceptedAt).toBeGreaterThanOrEqual(started - 1000);
    expect(acceptedAt).toBeLessThanOrEqual(Date.now() + 1000);
    // The site's own terms box is kept beside it.
    expect(order.checkout_acknowledgments.some((item) => item.key === "offer-terms")).toBe(true);
  });

  it("delivers all four PDFs and the complete license to the buyer once the payment lands", async () => {
    const library = `/api/member/library/${SLUG}`;
    expect((await api(library, { member: { id: buyerId, email: buyerEmail } })).status).toBe(404);

    const { fulfillPayment } = await import("./fulfillment");
    const order = await one<{ id: number }>(`SELECT id FROM orders WHERE offer_id = $1 AND member_id = $2`, [offerId, buyerId]);
    const result = await fulfillPayment({ orderId: order.id, paymentIntentId: "pi_gpe_integration", amountCents: 9700, currency: "usd", email: buyerEmail });
    expect(result.fulfilled).toBe(true);
    expect(result.grantedProductIds).toEqual([productId]);

    const res = await api(library, { member: { id: buyerId, email: buyerEmail } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { instructions: string; files: Array<{ title: string; filename: string; downloadUrl: string }> };
    expect(body.files.map((file) => file.filename)).toEqual(FILES.map((file) => file.filename));
    expect(body.files.filter((file) => /fillable/i.test(file.filename))).toHaveLength(2);
    expect(body.files.filter((file) => /printable/i.test(file.filename))).toHaveLength(2);
    expect(body.instructions).toContain("Internal Group Practice Team-Use License, version 1");
    expect(body.instructions).toContain("Copyright © 2026 Boss Clinician, LLC. All rights reserved.");
    expect(body.instructions).toContain("Questions or additional organizational licensing: support@bossclinician.com.");

    for (const [index, file] of body.files.entries()) {
      const link = await api(file.downloadUrl, { member: { id: buyerId, email: buyerEmail }, body: {} });
      expect(link.status, file.filename).toBe(200);
      const { url } = (await link.json()) as { url: string };
      const bytes = await fetch(new URL(url, baseUrl));
      expect(bytes.status, file.filename).toBe(200);
      await expect(bytes.text()).resolves.toBe(FILES[index].bytes);
      // Somebody who has not bought it cannot mint the same link.
      expect((await api(file.downloadUrl, { member: { id: strangerId, email: strangerEmail }, body: {} })).status).toBe(404);
    }
    expect((await api(library, { member: { id: strangerId, email: strangerEmail } })).status).toBe(404);
  });

  it("does not sell it to the same buyer twice", async () => {
    const view = (await (await api(`/api/offers/${SLUG}`, { member: { id: buyerId, email: buyerEmail } })).json()) as {
      alreadyOwned: boolean;
      purchaseBlock: { reason: string; href: string } | null;
    };
    expect(view.alreadyOwned).toBe(true);
    expect(view.purchaseBlock).toMatchObject({ reason: "owned", href: `/library/${SLUG}` });

    const ticked = { name: "Buyer", acceptedTerms: true, checkoutAcknowledgments: [{ key: "internal-team-use-license", version: 1 }] };
    const ordersBefore = (await one<{ n: number }>(`SELECT count(*)::int AS n FROM orders WHERE offer_id = $1`, [offerId])).n;

    const signedIn = await api(`/api/checkout/offer/${SLUG}`, { member: { id: buyerId, email: buyerEmail }, body: { ...ticked, email: buyerEmail } });
    expect(signedIn.status).toBe(409);
    expect(((await signedIn.json()) as { error: string }).error).toContain("You already have From Profile to Profit: Group Practice Edition");

    // Signed out, with the address the first purchase was made under.
    const guest = await api(`/api/checkout/offer/${SLUG}`, { body: { ...ticked, email: buyerEmail.toUpperCase() } });
    expect(guest.status).toBe(409);

    // As a gift from somebody else to the person who already has it.
    const gift = await api(`/api/checkout/offer/${SLUG}`, {
      member: { id: strangerId, email: strangerEmail },
      body: { ...ticked, email: strangerEmail, giftRecipientEmail: buyerEmail },
    });
    expect(gift.status).toBe(409);

    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM orders WHERE offer_id = $1`, [offerId])).n).toBe(ordersBefore);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM access_grants WHERE product_id = $1`, [productId])).n).toBe(1);
  });

  it("gives a Boardroom member the four files without a purchase, and never sells them a second copy", async () => {
    const member = { id: boardroomId, email: boardroomEmail };

    const lesson = await api(`/api/member/library/the-board-room/lessons/executive-resources`, { member });
    expect(lesson.status).toBe(200);
    const detail = (await lesson.json()) as { lesson: { bodyMd?: string; body?: string; files: Array<{ filename: string; downloadUrl: string }> } };
    expect(detail.lesson.files.map((file) => file.filename)).toEqual(FILES.map((file) => file.filename));
    expect(JSON.stringify(detail.lesson)).toContain(LICENSE_URL);
    const link = await api(detail.lesson.files[0].downloadUrl, { member, body: {} });
    expect(link.status).toBe(200);
    const bytes = await fetch(new URL(((await link.json()) as { url: string }).url, baseUrl));
    await expect(bytes.text()).resolves.toBe(FILES[0].bytes);

    // No grant on the product itself: the membership is what delivers it.
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM access_grants WHERE product_id = $1 AND member_id = $2`, [productId, boardroomId])).n).toBe(0);

    const view = (await (await api(`/api/offers/${SLUG}`, { member })).json()) as { purchaseBlock: { reason: string; href: string; message: string } | null };
    expect(view.purchaseBlock).toMatchObject({ reason: "included", href: "/library/the-board-room/lessons/executive-resources" });
    expect(view.purchaseBlock?.message).toContain("included with The Boardroom");

    const attempt = await api(`/api/checkout/offer/${SLUG}`, {
      member,
      body: { email: boardroomEmail, name: "Member", acceptedTerms: true, checkoutAcknowledgments: [{ key: "internal-team-use-license", version: 1 }] },
    });
    expect(attempt.status).toBe(409);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM orders WHERE offer_id = $1 AND email = $2`, [offerId, boardroomEmail])).n).toBe(0);
  });

  it("still sells it to someone who has neither", async () => {
    const { purchaseBlockFor } = await import("./singlePurchase");
    const offer = { id: offerId, slug: SLUG, title: "From Profile to Profit: Group Practice Edition" };
    expect(await purchaseBlockFor(offer, { memberId: strangerId })).toBeNull();
    expect(await purchaseBlockFor(offer, { email: "nobody-yet@test.invalid" })).toBeNull();
    // A lapsed Boardroom membership no longer includes it, so it can be bought.
    await client.query(`UPDATE access_grants SET status = 'revoked' WHERE member_id = $1`, [boardroomId]);
    expect(await purchaseBlockFor(offer, { memberId: boardroomId })).toBeNull();
  });

  it("leaves every other offer open to repeat checkout as before", async () => {
    const { purchaseBlockFor } = await import("./singlePurchase");
    expect(await purchaseBlockFor({ id: otherOfferId, slug: "gpe-test-bystander", title: "Another training" }, { memberId: buyerId })).toBeNull();
    const view = (await (await api(`/api/offers/gpe-test-bystander`, { member: { id: buyerId, email: buyerEmail } })).json()) as { purchaseBlock: unknown };
    expect(view.purchaseBlock).toBeNull();
  });

  it("sends no email from any of this", () => {
    expect(captured.messages).toHaveLength(0);
  });
});
