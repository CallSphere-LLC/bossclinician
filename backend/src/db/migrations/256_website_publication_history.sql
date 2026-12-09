CREATE TABLE website_publication_history (
  draft_key text NOT NULL REFERENCES website_drafts(draft_key) ON DELETE CASCADE,
  revision integer NOT NULL,
  document jsonb NOT NULL,
  published_at timestamptz NOT NULL,
  PRIMARY KEY (draft_key, revision)
);

INSERT INTO website_publication_history (draft_key, revision, document, published_at)
SELECT draft_key, published_revision, published_document, published_at
FROM website_drafts WHERE published_revision IS NOT NULL;

CREATE FUNCTION archive_website_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_publication_history (draft_key, revision, document, published_at)
  VALUES (NEW.draft_key, NEW.published_revision, NEW.published_document, NEW.published_at)
  ON CONFLICT (draft_key, revision) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER archive_website_publication
AFTER INSERT OR UPDATE OF published_revision ON website_drafts
FOR EACH ROW WHEN (NEW.published_revision IS NOT NULL)
EXECUTE FUNCTION archive_website_publication();
