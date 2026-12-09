ALTER TABLE email_sequences
  ADD COLUMN import_key TEXT UNIQUE,
  ADD COLUMN import_instructions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT sequence_import_requires_draft CHECK (import_key IS NULL OR status = 'draft');

ALTER TABLE sequence_emails
  ADD COLUMN import_key TEXT,
  ADD COLUMN import_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN import_send_instruction TEXT NOT NULL DEFAULT '',
  ADD CONSTRAINT sequence_import_message_key UNIQUE (sequence_id, import_key);
