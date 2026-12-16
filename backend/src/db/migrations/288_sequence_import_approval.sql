-- An imported campaign (257) could never leave draft: sequence_import_requires_draft
-- locked it for good, so an approved import had no way to start sending.
--
-- Approval is now a recorded step. import_key stays on the row, so the
-- campaign still exports and its message keys are kept. Once approved, the
-- sequence may be started, paused and resumed like any other. A re-import into
-- an approved campaign is refused in code (services/sequenceDraftImport.ts),
-- because a re-import rewrites the emails people are part-way through.
-- Nothing is approved here, so this is a no-op on every existing row.
ALTER TABLE email_sequences
  ADD COLUMN import_approved_at TIMESTAMPTZ,
  ADD COLUMN import_approved_by TEXT NOT NULL DEFAULT '',
  -- Set by a takeover (services/sequenceTakeover.ts): the sequence this one replaced.
  ADD COLUMN replaced_sequence_id INTEGER REFERENCES email_sequences(id) ON DELETE SET NULL;

ALTER TABLE email_sequences DROP CONSTRAINT sequence_import_requires_draft;
ALTER TABLE email_sequences ADD CONSTRAINT sequence_import_requires_draft
  CHECK (import_key IS NULL OR status = 'draft' OR import_approved_at IS NOT NULL);
