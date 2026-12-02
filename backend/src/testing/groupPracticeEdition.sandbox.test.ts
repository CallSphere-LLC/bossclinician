import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, vi } from "vitest";
import { createTestDatabase, insertMember, insertOffer } from "./db";

/**
 * The isolated Stripe test-mode checkout the owner asked for before the Group
 * Practice Edition goes on sale (1 Dec 2026): a real PaymentIntent for $97 in a
 * throwaway Stripe sandbox, confirmed with Stripe's test card, settled by the
 * signed webhook Stripe sends back, against a scratch database built from every
 * migration. The same harness as the Protection Pack run of the same day.
 *
 * It never touches production: the database is created and dropped here, the
 * Stripe account is an unclaimed sandbox made by `stripe sandbox create`, the
 * key is refused unless it is a test-mode key, and every outgoing email is
 * captured instead of sent.
 *
 * Runs only when STRIPE_SANDBOX_RUN=1 (.github/workflows/stripe-sandbox.yml),
 * with `stripe listen` forwarding to SANDBOX_APP_PORT.
 */

const RUN = process.env.STRIPE_SANDBOX_RUN === "1";
const PORT = Number(process.env.SANDBOX_APP_PORT ?? 15510);

const captured = vi.hoisted(() => ({ messages: [] as Array<{ to?: string; topic?: string; subject?: string }>, replayReceipt: false }));
vi.mock("../config/env", async (load) => {
  const actual = await load<typeof import("../config/env")>();
  // Test mode suppresses customer email. To see the receipt the buyer would be
  // sent, delivery is replayed once with that switch off and the mailer captured.
  return { ...actual, stripeTestMode: () => (captured.replayReceipt ? false : actual.stripeTestMode()) };
});
vi.mock("../email/mailer", () => ({
  sendMail: vi.fn(async (mail: { to?: string; topic?: string; subject?: string }) => {
    captured.messages.push(mail);
    return { sent: true, messageId: "sandbox-mail" };
  }),
  sendMailStrict: vi.fn(async (mail: { to?: string; topic?: string; subject?: string }) => {
    captured.messages.push(mail);
    return { sent: true, messageId: "sandbox-mail" };
  }),
}));

const SLUG = "from-profile-to-profit-group-practice-edition";
const LICENSE_URL = "/profile-to-profit-group-practice-edition#license";
const LICENSE_BOX = { key: "internal-team-use-license", version: 1 };
const MIGRATION_243 = fs.readFileSync(
  path.join(__dirname, "..", "db", "migrations", "243_group_practice_edition_approval.sql"),
  "utf8",
);

const FILES = [
  { key: "ba6a0f6059600e944c13776927f92e05.pdf", title: "From Profile to Profit: Group Practice Edition (Fillable PDF)", filename: "from-profile-to-profit-group-practice-edition-fillable.pdf" },
  { key: "924b4b38d5b2b9e6a3525257cfd9732a.pdf", title: "From Profile to Profit: Group Practice Edition (Printable PDF)", filename: "from-profile-to-profit-group-practice-edition-printable.pdf" },
  { key: "dc78e29b450532441d3cd18ae558ef6a.pdf", title: "Clinician Implementation Pack (Fillable PDF)", filename: "from-profile-to-profit-clinician-implementation-pack-fillable.pdf" },
  { key: "9b5528aeeccf54d108fbfbe7fac705ea.pdf", title: "Clinician Implementation Pack (Printable PDF)", filename: "from-profile-to-profit-clinician-implementation-pack-printable.pdf" },
].map((file) => ({ ...file, bytes: `%PDF-1.7 sandbox copy of ${file.filename}` }));

(RUN ? describe : describe.skip)("Group Practice Edition Stripe sandbox", () => {
  it("takes a $97 test payment and delivers the four files, once", async () => {
    expect(process.env.STRIPE_SECRET_KEY).toMatch(/^(sk|rk|rkcs)_test_/);
    expect(process.env.STRIPE_WEBHOOK_SECRET).toMatch(/^whsec_/);

    const db = await createTestDatabase("gpe_sandbox");
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), "bc-gpe-sandbox-"));
    process.env.DATABASE_URL = db.url;
    process.env.JWT_SECRET = "sandbox-local-test-secret";
    process.env.UPLOAD_DIR = path.join(storage, "public");
    process.env.PROTECTED_UPLOAD_DIR = path.join(storage, "protected");
    process.env.SMTP_HOST = "email-smtp.us-east-1.amazonaws.com";
    process.env.SMTP_USER = "sandbox-only";
    process.env.SMTP_PASS = "sandbox-only";
    process.env.SES_VERIFIED_DOMAINS = "bossclinician.com";
    fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });
    fs.mkdirSync(process.env.PROTECTED_UPLOAD_DIR, { recursive: true });
    for (const file of FILES) fs.writeFileSync(path.join(process.env.PROTECTED_UPLOAD_DIR, file.key), file.bytes);

    const { pool } = await import("../db/pool");
    const { stripe } = await import("../stripe/client");
    const { createApp } = await import("../app");
    const { signMemberAccessToken } = await import("../auth/memberSession");
    const server = createApp().listen(PORT, "127.0.0.1");
    const base = `http://127.0.0.1:${PORT}`;

    async function api(pathname: string, options: { member?: { id: number; email: string }; body?: object } = {}): Promise<Response> {
      const headers: Record<string, string> = {};
      if (options.member) headers.Authorization = `Bearer ${signMemberAccessToken({ sub: options.member.id, email: options.member.email })}`;
      if (options.body) headers["Content-Type"] = "application/json";
      return fetch(`${base}${pathname}`, { method: options.body ? "POST" : "GET", headers, body: options.body ? JSON.stringify(options.body) : undefined });
    }
    async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
      return (await db.client.query(sql, params)).rows[0] as T;
    }
    async function waitFor(label: string, predicate: () => Promise<boolean>): Promise<void> {
      for (let attempt = 0; attempt < 90; attempt++) {
        if (await predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      throw new Error(`Timed out waiting for ${label}`);
    }

    try {
      // Production's rows, as the admin made them: a draft $97 offer, its
      // download product with four files, the license box on the owner preview,
      // and the Boardroom lesson carrying the same files.
      const productId = (
        await one<{ id: number }>(
          `INSERT INTO products (slug, title, kind, status, description)
           VALUES ($1, 'From Profile to Profit: Group Practice Edition', 'download', 'draft', 'Both workbooks as printable and fillable PDFs.')
           RETURNING id`,
          [SLUG],
        )
      ).id;
      for (const [sort, file] of FILES.entries()) {
        await db.client.query(
          `INSERT INTO product_files (product_id, title, storage_path, filename, mime, size_bytes, sort)
           VALUES ($1, $2, $3, $4, 'application/pdf', $5, $6)`,
          [productId, file.title, `protected:${file.key}`, file.filename, file.bytes.length, sort],
        );
      }
      const offerId = await insertOffer(db.client, SLUG, [productId], { amountCents: 9700 });
      await db.client.query(
        `UPDATE offers SET status = 'draft', title = 'From Profile to Profit: Group Practice Edition',
                currency = 'usd', require_terms = false, terms_url = '', show_countdown = true
          WHERE id = $1`,
        [offerId],
      );
      await db.client.query(
        `INSERT INTO offer_checkout_requirements (offer_id, acknowledgments, program_term, included_benefits, obligations_note)
         VALUES ($1, $2::jsonb, 'One-time digital purchase',
                 'Group Practice Edition and Clinician Implementation Pack, each printable and fillable.',
                 'Owner and legal review required before publication.')`,
        [
          offerId,
          JSON.stringify([
            {
              ...LICENSE_BOX,
              text: "I have read and agree to the Internal Group Practice Team-Use License.",
              linkLabel: "Read the Internal Group Practice Team-Use License",
              linkUrl: "/profile-to-profit-group-practice-edition?preview=gpe#license",
              active: true,
            },
          ]),
        ],
      );
      const courseId =
        (await one<{ id: number } | undefined>(`SELECT id FROM courses WHERE slug = 'the-board-room'`))?.id ??
        (await one<{ id: number }>(`INSERT INTO courses (slug, title, published) VALUES ('the-board-room', 'The Board Room', false) RETURNING id`)).id;
      let lessonId = (
        await one<{ id: number } | undefined>(
          `SELECT l.id FROM course_lessons l JOIN course_modules m ON m.id = l.module_id
            WHERE m.course_id = $1 AND l.slug = 'executive-resources'`,
          [courseId],
        )
      )?.id;
      if (lessonId) {
        await db.client.query(`UPDATE course_lessons SET published = true WHERE id = $1`, [lessonId]);
        await db.client.query(`DELETE FROM lesson_files WHERE lesson_id = $1`, [lessonId]);
      } else {
        const moduleId = (await one<{ id: number }>(`INSERT INTO course_modules (course_id, title, sort) VALUES ($1, 'Boardroom CEO Dashboard', 0) RETURNING id`, [courseId])).id;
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
        await db.client.query(
          `INSERT INTO lesson_files (lesson_id, title, storage_path, filename, mime, sort) VALUES ($1, $2, $3, $4, 'application/pdf', $5)`,
          [lessonId, file.title, `protected:${file.key}`, file.filename, sort],
        );
      }
      const boardroomProductId =
        (await one<{ id: number } | undefined>(`SELECT id FROM products WHERE slug = 'the-board-room'`))?.id ??
        (await one<{ id: number }>(`INSERT INTO products (slug, title, kind, course_id, status) VALUES ('the-board-room', 'The Board Room', 'course', $1, 'published') RETURNING id`, [courseId])).id;
      const boardroomEmail = "gpe-sandbox-boardroom@example.com";
      const boardroomId = await insertMember(db.client, boardroomEmail);
      await db.client.query(`INSERT INTO access_grants (member_id, product_id, source, status) VALUES ($1, $2, 'manual', 'active')`, [boardroomId, boardroomProductId]);

      // Closed while it is a draft; the release's own migration opens it.
      expect((await api(`/api/offers/${SLUG}`)).status).toBe(404);
      await db.client.query(MIGRATION_243);

      const view = (await (await api(`/api/offers/${SLUG}`)).json()) as {
        amountCents: number;
        billing: { pricingType: string };
        checkoutRequirements: { acknowledgments: Array<{ key: string; version: number; linkUrl: string }> };
      };
      expect(view.amountCents).toBe(9700);
      expect(view.billing.pricingType).toBe("one_time");
      expect(view.checkoutRequirements.acknowledgments).toMatchObject([{ ...LICENSE_BOX, linkUrl: LICENSE_URL }]);

      // Order ids key Stripe's idempotency; start well clear of any earlier run.
      await db.client.query(`SELECT setval(pg_get_serial_sequence('orders','id'), $1)`, [Math.floor(Date.now() / 1000)]);

      // A new customer, signed out, as most buyers of a $97 download will be.
      const buyerEmail = "gpe-sandbox-buyer@example.com";
      const checkout = `/api/checkout/offer/${SLUG}`;
      const draft = { email: buyerEmail, name: "Sandbox Buyer", acceptedTerms: true, paymentProvider: "stripe" };
      const unticked = await api(checkout, { body: draft });
      expect(unticked.status).toBe(400);
      expect(((await unticked.json()) as { error: string }).error).toBe("Please tick each required box to continue.");
      expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM orders`)).n).toBe(0);

      const accepted = Date.now();
      const response = await api(checkout, { body: { ...draft, checkoutAcknowledgments: [LICENSE_BOX] } });
      const order = (await response.json()) as { clientSecret: string; error?: string; details?: unknown };
      expect(response.status, JSON.stringify({ error: order.error, details: order.details })).toBe(201);
      const intentId = order.clientSecret.split("_secret_")[0];

      const result = await stripe().paymentIntents.confirm(intentId, {
        payment_method: "pm_card_visa",
        return_url: "https://example.com/stripe-testing",
      });
      expect(result.livemode).toBe(false);
      expect(result.status).toBe("succeeded");
      expect(result.currency).toBe("usd");
      expect(result.amount_received).toBe(9700);

      // Stripe's own signed webhook, forwarded by `stripe listen`, settles it.
      await waitFor("the payment webhook", async () =>
        (await one<{ status: string } | undefined>(`SELECT status FROM orders WHERE stripe_payment_intent_id = $1`, [intentId]))?.status === "paid",
      );
      const paid = await one<{ id: number; member_id: number; total_cents: number; checkout_acknowledgments: Array<Record<string, string | number>> }>(
        `SELECT id, member_id, total_cents, checkout_acknowledgments FROM orders WHERE stripe_payment_intent_id = $1`,
        [intentId],
      );
      expect(paid.total_cents).toBe(9700);

      // The accepted license version and the time it was accepted, on the order.
      const license = paid.checkout_acknowledgments.find((item) => item.key === LICENSE_BOX.key);
      expect(license).toMatchObject({ version: 1, linkUrl: LICENSE_URL });
      const acceptedAt = Date.parse(String(license?.acceptedAt));
      expect(acceptedAt).toBeGreaterThanOrEqual(accepted - 2000);
      expect(acceptedAt).toBeLessThanOrEqual(Date.now() + 2000);

      // Automatic delivery: an account for the new buyer and a grant on the product.
      await waitFor("the buyer's access", async () =>
        (await one<{ n: number }>(`SELECT count(*)::int AS n FROM access_grants WHERE product_id = $1 AND status = 'active'`, [productId])).n === 1,
      );
      const grant = await one<{ member_id: number; order_id: number }>(`SELECT member_id, order_id FROM access_grants WHERE product_id = $1`, [productId]);
      expect(grant.order_id).toBe(paid.id);
      const buyer = { id: grant.member_id, email: buyerEmail };
      expect((await one<{ email: string }>(`SELECT email::text AS email FROM members WHERE id = $1`, [buyer.id])).email).toBe(buyerEmail);

      // Receipt: generated. Every email is captured by the mock above, so none
      // leaves; the buyer's receipt email is then replayed to see it is written.
      const { loadReceiptDocument } = await import("../services/receiptDocument");
      await waitFor("the receipt", async () => Boolean(await loadReceiptDocument({ orderId: paid.id }, { admin: true })));
      expect(captured.messages.some((mail) => mail.topic === "purchase_receipt")).toBe(false);
      const { deliverPurchase } = await import("../services/purchaseDelivery");
      try {
        captured.replayReceipt = true;
        await deliverPurchase({ orderId: paid.id, memberId: buyer.id, createdMember: false });
      } finally {
        captured.replayReceipt = false;
      }
      expect(captured.messages.some((mail) => mail.to === buyerEmail && mail.topic === "purchase_receipt")).toBe(true);

      // All four PDFs, byte for byte, with the complete license beside them.
      const library = await api(`/api/member/library/${SLUG}`, { member: buyer });
      expect(library.status).toBe(200);
      const delivered = (await library.json()) as { instructions: string; files: Array<{ filename: string; downloadUrl: string }> };
      expect(delivered.files.map((file) => file.filename)).toEqual(FILES.map((file) => file.filename));
      expect(delivered.instructions).toContain("Internal Group Practice Team-Use License, version 1");
      expect(delivered.instructions).toContain("Separate organizations require separate licenses unless expressly authorized in writing.");
      for (const [index, file] of delivered.files.entries()) {
        const link = await api(file.downloadUrl, { member: buyer, body: {} });
        expect(link.status, file.filename).toBe(200);
        const bytes = await fetch(new URL(((await link.json()) as { url: string }).url, base));
        expect(bytes.status, file.filename).toBe(200);
        expect(await bytes.text()).toBe(FILES[index].bytes);
        expect((await api(file.downloadUrl, { member: { id: boardroomId, email: boardroomEmail }, body: {} })).status).toBe(404);
      }

      // Nobody is charged twice: the buyer (signed in or not) and a Boardroom
      // member are refused before any order or PaymentIntent is made.
      const again = { ...draft, checkoutAcknowledgments: [LICENSE_BOX] };
      expect((await api(checkout, { member: buyer, body: again })).status).toBe(409);
      expect((await api(checkout, { body: again })).status).toBe(409);
      expect((await api(checkout, { member: { id: boardroomId, email: boardroomEmail }, body: { ...again, email: boardroomEmail } })).status).toBe(409);
      expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM orders`)).n).toBe(1);
      const lesson = await api(`/api/member/library/the-board-room/lessons/executive-resources`, { member: { id: boardroomId, email: boardroomEmail } });
      expect(lesson.status).toBe(200);
      expect(((await lesson.json()) as { lesson: { files: unknown[] } }).lesson.files).toHaveLength(4);

      // And Stripe agrees: one $97 test-mode payment, nothing live.
      const settled = await stripe().paymentIntents.retrieve(intentId);
      expect(settled).toMatchObject({ livemode: false, status: "succeeded", amount: 9700, amount_received: 9700, currency: "usd" });

      console.log(
        "Group Practice Edition sandbox: $97.00 Stripe test payment succeeded (livemode false), signed webhook marked the order paid, " +
          "license version 1 and acceptance time recorded, account and access granted automatically, receipt generated and its email captured, " +
          "all four PDFs downloaded byte for byte with the license, and repeat purchases by the buyer and a Boardroom member refused.",
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end().catch(() => undefined);
      await db.drop();
      fs.rmSync(storage, { recursive: true, force: true });
    }
  }, 240_000);
});
