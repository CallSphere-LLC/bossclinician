import { createHash } from "node:crypto";
import { z } from "zod";
import { pool } from "../db/pool";
import { mergeTagsFor } from "../email/mergeValues";
import { isRichEmail, RICH_EMAIL, sanitizeRichEmail } from "../email/richEmail";
import { badRequest, conflict, notFound } from "../utils/httpError";

const key = z.string().trim().min(1).max(120).regex(/^[a-z0-9][a-z0-9_-]*$/);
const messageSchema = z.object({
  key,
  name: z.string().trim().max(200).default(""),
  order: z.number().int().positive().max(100_000),
  subject: z.string().trim().max(500),
  previewText: z.string().max(500).default(""),
  bodyHtml: z.string().max(200_000).optional(),
  bodyMarkdown: z.string().max(200_000).optional(),
  sendInstruction: z.string().max(2_000).default(""),
  delayMinutes: z.number().int().min(0).max(1_000_000).optional(),
  enabled: z.boolean().default(true),
  status: z.literal("draft").default("draft"),
}).refine(message => (message.bodyHtml !== undefined) !== (message.bodyMarkdown !== undefined), {
  message: "Provide exactly one of bodyHtml or bodyMarkdown",
});

const sourceSchema = z.object({
  format: z.literal("proposed-campaign-source-v1"),
  status: z.literal("draft"),
  campaignKey: key.optional(),
  sequenceName: z.string().trim().min(1).max(200),
  description: z.string().max(2_000).default(""),
  ownerInstructions: z.array(z.string().max(4_000)).max(100).default([]),
  messages: z.array(messageSchema).max(150),
});

const normalizeTokens = (value: string) => value.replace(/\{\{\s*first_name\s*\}\}/g, "{{firstName}}");
const allowedTokens = new Set(mergeTagsFor("sequence").map(({ token }) => token.slice(2, -2).trim()));

export function parseSequenceDraftSource(input: unknown) {
  const parsed = sourceSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw badRequest(`${issue.path.join(".") || "Sequence"}: ${issue.message}`);
  }
  const source = parsed.data;
  if (new Set(source.messages.map(message => message.key)).size !== source.messages.length) {
    throw badRequest("Give every message a unique key before importing.");
  }
  if (new Set(source.messages.map(message => message.order)).size !== source.messages.length) {
    throw badRequest("Give every message a unique order before importing.");
  }

  return {
    ...source,
    campaignKey: source.campaignKey ?? createHash("sha256").update(source.sequenceName.toLowerCase()).digest("hex"),
    messages: source.messages.sort((a, b) => a.order - b.order).map(message => {
      const subject = normalizeTokens(message.subject);
      const previewText = normalizeTokens(message.previewText);
      const content = normalizeTokens(message.bodyHtml ?? message.bodyMarkdown ?? "");
      const bodyMd = message.bodyHtml === undefined ? content : RICH_EMAIL + sanitizeRichEmail(content);
      if (content.trim() && bodyMd === RICH_EMAIL) {
        throw badRequest(`Message ${message.order} needs a supported email body.`);
      }
      for (const [, token] of `${subject}\n${previewText}\n${bodyMd}`.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
        if (!allowedTokens.has(token)) {
          throw badRequest(`Message ${message.order} uses an unknown personalization field: ${token}.`);
        }
      }
      return { ...message, subject, previewText, bodyMd };
    }),
  };
}

/** Imported source files are review copies. They never replace a sending sequence. */
export async function importSequenceDraft(input: unknown) {
  const source = parseSequenceDraftSource(input);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const slug = "import-" + createHash("sha256").update(source.campaignKey).digest("hex");
    await client.query(
      `INSERT INTO email_sequences (name, slug, status, import_key)
       VALUES ($1, $2, 'draft', $3)
       ON CONFLICT (import_key) DO NOTHING`,
      [source.sequenceName, slug, source.campaignKey],
    );
    const record = await client.query<{ id: number; has_subscribers: boolean; approved: boolean }>(
      `SELECT q.id, EXISTS (SELECT 1 FROM sequence_subscriptions WHERE sequence_id = q.id) AS has_subscribers,
              q.import_approved_at IS NOT NULL AS approved
         FROM email_sequences q WHERE q.import_key = $1 FOR UPDATE`,
      [source.campaignKey],
    );
    const { id, has_subscribers: hasSubscribers, approved } = record.rows[0];
    // Migration 288: once approved, the campaign may be sending. A re-import
    // would rewrite emails people are part-way through.
    if (approved) throw conflict("This campaign is approved. Import changes under a new campaign key, or edit the emails directly.");
    if (hasSubscribers) throw conflict("This draft has subscriber history. Import it under a new campaign key.");

    await client.query(
      `UPDATE email_sequences SET name = $2, description = $3, import_instructions = $4, updated_at = now()
       WHERE id = $1`,
      [id, source.sequenceName, source.description, JSON.stringify(source.ownerInstructions)],
    );
    // Vacate positive positions first so swapping two messages keeps both database IDs.
    await client.query("UPDATE sequence_emails SET position = -position WHERE sequence_id = $1", [id]);
    for (const [index, message] of source.messages.entries()) {
      await client.query(
        `INSERT INTO sequence_emails
           (sequence_id, position, import_key, import_name, subject, preview_text, body_md,
            import_send_instruction, delay_minutes, enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (sequence_id, import_key) DO UPDATE SET
           position = excluded.position, import_name = excluded.import_name, subject = excluded.subject,
           preview_text = excluded.preview_text, body_md = excluded.body_md,
           import_send_instruction = excluded.import_send_instruction, delay_minutes = excluded.delay_minutes,
           enabled = excluded.enabled, updated_at = now()`,
        [id, index + 1, message.key, message.name, message.subject, message.previewText,
          message.bodyMd, message.sendInstruction, message.delayMinutes ?? 0, message.enabled],
      );
    }
    await client.query("DELETE FROM sequence_emails WHERE sequence_id = $1 AND position < 0", [id]);
    await client.query("COMMIT");
    return { id, messageCount: source.messages.length };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function exportSequenceDraft(id: string) {
  const result = await pool.query<{
    name: string;
    description: string;
    import_key: string | null;
    import_instructions: string[];
    messages: Array<{
      id: number; position: number; import_key: string | null; import_name: string;
      subject: string; preview_text: string; body_md: string; import_send_instruction: string;
      delay_minutes: number; enabled: boolean;
    }>;
  }>(
    `SELECT q.name, q.description, q.import_key, q.import_instructions,
       COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.position)
                 FROM sequence_emails e WHERE e.sequence_id = q.id), '[]'::jsonb) AS messages
       FROM email_sequences q WHERE q.id = $1`,
    [id],
  );
  const source = result.rows[0];
  if (!source) throw notFound("Sequence not found");
  return {
    format: "proposed-campaign-source-v1",
    status: "draft",
    campaignKey: source.import_key ?? `sequence-${id}`,
    sequenceName: source.name,
    description: source.description,
    ownerInstructions: source.import_instructions,
    messages: source.messages.map(message => ({
      key: message.import_key ?? `email-${message.id}`,
      name: message.import_name,
      order: message.position,
      subject: message.subject,
      previewText: message.preview_text,
      ...(isRichEmail(message.body_md)
        ? { bodyHtml: message.body_md.slice(RICH_EMAIL.length) }
        : { bodyMarkdown: message.body_md }),
      sendInstruction: message.import_send_instruction,
      delayMinutes: message.delay_minutes,
      enabled: message.enabled,
      status: "draft",
    })),
  };
}
