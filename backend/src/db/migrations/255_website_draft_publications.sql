ALTER TABLE website_drafts
  ADD COLUMN published_document jsonb,
  ADD COLUMN published_revision integer,
  ADD COLUMN published_at timestamptz,
  ADD CONSTRAINT website_drafts_publication_consistent CHECK (
    (published_document IS NULL AND published_revision IS NULL AND published_at IS NULL)
    OR (published_document IS NOT NULL AND published_revision IS NOT NULL AND published_at IS NOT NULL)
  );
