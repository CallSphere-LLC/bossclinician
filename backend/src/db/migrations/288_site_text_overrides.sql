-- Website text: the owner's word edits laid over the site's shipped copy.
--
-- Admin > Website > Website text lets her pick a page, click a sentence and
-- change it. The words a page ships with stay in the code (content/*.ts, the
-- Boardroom HTML sections, the page-builder publications); these tables only
-- hold her changes, keyed `source::locator`, each with the original wording it
-- replaced (`base`) so an edit is never laid over a sentence that has since
-- changed in code.
--
--   site_text_drafts    one working copy per page; saving never touches the site
--   site_text_versions  every publish, append-only; the live words of a page are
--                       its newest row; "undo" publishes an older row again
--
-- Purely additive: nothing reads these tables until a version exists, and a page
-- with no version renders exactly as before.

CREATE TABLE IF NOT EXISTS site_text_drafts (
  page_key    TEXT PRIMARY KEY CHECK (page_key ~ '^[a-z0-9][a-z0-9:_-]{0,80}$'),
  overrides   JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(overrides) = 'object'),
  revision    INTEGER NOT NULL DEFAULT 1,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS site_text_versions (
  id            BIGSERIAL PRIMARY KEY,
  page_key      TEXT NOT NULL CHECK (page_key ~ '^[a-z0-9][a-z0-9:_-]{0,80}$'),
  overrides     JSONB NOT NULL CHECK (jsonb_typeof(overrides) = 'object'),
  change_count  INTEGER NOT NULL DEFAULT 0,
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_by  TEXT NOT NULL DEFAULT '',
  restored_from BIGINT REFERENCES site_text_versions(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS site_text_versions_page_idx ON site_text_versions (page_key, id DESC);
