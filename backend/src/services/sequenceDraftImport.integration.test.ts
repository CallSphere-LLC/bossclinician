import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase } from "../testing/db";

const describeDb = hasTestDatabase ? describe : describe.skip;

describeDb("sequence draft import with existing subscribers", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let appPool: typeof import("../db/pool").pool;
  let imports: typeof import("./sequenceDraftImport");

  beforeAll(async () => {
    db = await createTestDatabase("sequence_draft_import");
    process.env.DATABASE_URL = db.url;
    process.env.JWT_SECRET = "sequence-draft-import-test";
    appPool = (await import("../db/pool")).pool;
    imports = await import("./sequenceDraftImport");
  }, 60_000);

  afterAll(async () => {
    await appPool?.end();
    await db?.drop();
  });

  it("reuses draft and email IDs and keeps the active sequence and its next send in place", async () => {
    const active = await db.client.query<{ id: number }>(
      "INSERT INTO email_sequences (name, slug, status) VALUES ('Live', 'round-trip-live', 'active') RETURNING id",
    );
    const liveId = active.rows[0].id;
    const contact = await db.client.query<{ id: number }>(
      "INSERT INTO contacts (email) VALUES ('round-trip-test@example.org') RETURNING id",
    );
    await db.client.query(
      `INSERT INTO sequence_subscriptions (sequence_id, contact_id, position, next_send_at)
       VALUES ($1, $2, 2, '2030-01-01T00:00:00Z')`,
      [liveId, contact.rows[0].id],
    );
    const source = {
      format: "proposed-campaign-source-v1",
      status: "draft",
      campaignKey: `sequence-${liveId}`,
      sequenceName: "Revised copy",
      messages: [
        { key: "welcome", order: 1, subject: "Welcome", bodyHtml: "<p>Hello</p>" },
        { key: "follow-up", order: 2, subject: "Follow-up", bodyMarkdown: "Thanks" },
      ],
    };
    const draft = await imports.importSequenceDraft(source);
    const readMessages = async () => (await db.client.query(
      "SELECT id, import_key FROM sequence_emails WHERE sequence_id = $1 ORDER BY id", [draft.id],
    )).rows;
    const initialRows = await readMessages();
    expect(await imports.importSequenceDraft(source)).toEqual(draft);
    expect(initialRows).toHaveLength(2);

    const file = await imports.exportSequenceDraft(String(draft.id));
    [file.messages[0].order, file.messages[1].order] = [2, 1];
    expect(await imports.importSequenceDraft(file)).toEqual(draft);
    expect(await readMessages()).toEqual(initialRows);
    expect((await imports.exportSequenceDraft(String(draft.id))).messages.map(message => message.key))
      .toEqual(["follow-up", "welcome"]);

    const subscriptions = await db.client.query(
      `SELECT sequence_id, position, next_send_at FROM sequence_subscriptions
       WHERE sequence_id IN ($1, $2)`,
      [liveId, draft.id],
    );
    expect(subscriptions.rows).toEqual([
      { sequence_id: liveId, position: 2, next_send_at: new Date("2030-01-01T00:00:00Z") },
    ]);
    await expect(db.client.query("UPDATE email_sequences SET status = 'active' WHERE id = $1", [draft.id]))
      .rejects.toThrow("sequence_import_requires_draft");
  });
});
