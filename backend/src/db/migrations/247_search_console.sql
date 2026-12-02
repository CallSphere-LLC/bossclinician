-- Website Traffic → Organic search (SEO).
--
-- Google Search Console data stored by day so trends can be answered from our
-- own database (GSC revises the last ~3 days, so syncs re-pull a trailing
-- window and upsert). Index coverage is approximated from the URL Inspection
-- API, one URL at a time, inside a daily budget. Backlinks and directory
-- citations are a manual outreach tracker; AI citations record what an
-- answer engine (OpenAI with web search) cites for a set of tracked prompts.
--
-- Every table ships empty: no property ids, seeds or keys live in this file.

CREATE TABLE IF NOT EXISTS gsc_sync_runs (
  id             BIGSERIAL PRIMARY KEY,
  site_url       TEXT NOT NULL,
  kind           TEXT NOT NULL DEFAULT 'incremental',   -- incremental | backfill
  start_date     DATE,
  end_date       DATE,
  status         TEXT NOT NULL DEFAULT 'running',       -- running | success | partial | failed
  started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at   TIMESTAMPTZ,
  duration_ms    INT,
  rows_written   INT NOT NULL DEFAULT 0,
  error_message  TEXT,
  triggered_by   TEXT,
  report_counts  JSONB
);
CREATE INDEX IF NOT EXISTS idx_gsc_sync_runs_started ON gsc_sync_runs (started_at DESC);

-- One row per property: how far back the first-run backfill has reached.
CREATE TABLE IF NOT EXISTS gsc_sync_state (
  site_url               TEXT PRIMARY KEY,
  backfill_target        DATE,
  backfill_cursor        DATE,      -- earliest day already requested
  backfill_completed_at  TIMESTAMPTZ,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Site totals from the no-dimension query. GSC's average position is
-- impression-weighted; never derive these by summing the breakdown tables.
CREATE TABLE IF NOT EXISTS gsc_daily_stats (
  site_url     TEXT NOT NULL,
  date         DATE NOT NULL,
  clicks       INT NOT NULL DEFAULT 0,
  impressions  INT NOT NULL DEFAULT 0,
  ctr          DOUBLE PRECISION NOT NULL DEFAULT 0,
  position     DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (site_url, date)
);

CREATE TABLE IF NOT EXISTS gsc_query_stats (
  site_url     TEXT NOT NULL,
  date         DATE NOT NULL,
  query        TEXT NOT NULL,
  clicks       INT NOT NULL DEFAULT 0,
  impressions  INT NOT NULL DEFAULT 0,
  ctr          DOUBLE PRECISION NOT NULL DEFAULT 0,
  position     DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (site_url, date, query)
);
CREATE INDEX IF NOT EXISTS idx_gsc_query_stats_date ON gsc_query_stats (site_url, date DESC);

CREATE TABLE IF NOT EXISTS gsc_page_stats (
  site_url     TEXT NOT NULL,
  date         DATE NOT NULL,
  page         TEXT NOT NULL,
  clicks       INT NOT NULL DEFAULT 0,
  impressions  INT NOT NULL DEFAULT 0,
  ctr          DOUBLE PRECISION NOT NULL DEFAULT 0,
  position     DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (site_url, date, page)
);
CREATE INDEX IF NOT EXISTS idx_gsc_page_stats_date ON gsc_page_stats (site_url, date DESC);

CREATE TABLE IF NOT EXISTS gsc_country_stats (
  site_url     TEXT NOT NULL,
  date         DATE NOT NULL,
  country      TEXT NOT NULL,            -- ISO 3166-1 alpha-3, lower case (as GSC returns it)
  clicks       INT NOT NULL DEFAULT 0,
  impressions  INT NOT NULL DEFAULT 0,
  ctr          DOUBLE PRECISION NOT NULL DEFAULT 0,
  position     DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (site_url, date, country)
);

CREATE TABLE IF NOT EXISTS gsc_device_stats (
  site_url     TEXT NOT NULL,
  date         DATE NOT NULL,
  device       TEXT NOT NULL,            -- DESKTOP | MOBILE | TABLET
  clicks       INT NOT NULL DEFAULT 0,
  impressions  INT NOT NULL DEFAULT 0,
  ctr          DOUBLE PRECISION NOT NULL DEFAULT 0,
  position     DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (site_url, date, device)
);

-- Per-URL index state from the URL Inspection API (~2,000 calls/day/property).
CREATE TABLE IF NOT EXISTS gsc_url_inspections (
  url               TEXT PRIMARY KEY,
  site_url          TEXT NOT NULL,
  verdict           TEXT NOT NULL,       -- PASS | NEUTRAL | FAIL | ERROR | UNKNOWN …
  coverage_state    TEXT NOT NULL,       -- "Submitted and indexed", "Crawled - currently not indexed", …
  indexing_state    TEXT NOT NULL,
  robots_txt_state  TEXT,
  page_fetch_state  TEXT,
  last_crawl_time   TIMESTAMPTZ,
  google_canonical  TEXT,
  user_canonical    TEXT,
  referring_urls    TEXT[] NOT NULL DEFAULT '{}',
  in_sitemap        BOOLEAN NOT NULL DEFAULT true,
  error             TEXT,
  inspected_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gsc_url_inspections_verdict ON gsc_url_inspections (verdict);
CREATE INDEX IF NOT EXISTS idx_gsc_url_inspections_coverage ON gsc_url_inspections (coverage_state);
CREATE INDEX IF NOT EXISTS idx_gsc_url_inspections_inspected ON gsc_url_inspections (inspected_at DESC);

CREATE TABLE IF NOT EXISTS gsc_coverage_crawls (
  id              BIGSERIAL PRIMARY KEY,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ,
  status          TEXT NOT NULL DEFAULT 'running',   -- running | completed | failed
  sitemap_urls    INT NOT NULL DEFAULT 0,
  budget          INT NOT NULL DEFAULT 0,
  inspected_urls  INT NOT NULL DEFAULT 0,
  error_urls      INT NOT NULL DEFAULT 0,
  quota_exhausted BOOLEAN NOT NULL DEFAULT false,
  triggered_by    TEXT NOT NULL DEFAULT 'schedule',
  stop_reason     TEXT,
  error_message   TEXT
);
CREATE INDEX IF NOT EXISTS idx_gsc_coverage_crawls_started ON gsc_coverage_crawls (started_at DESC);

-- Last known sitemap list from the Search Console API.
CREATE TABLE IF NOT EXISTS gsc_sitemaps (
  path               TEXT PRIMARY KEY,
  site_url           TEXT NOT NULL,
  type               TEXT,
  is_pending         BOOLEAN,
  is_sitemaps_index  BOOLEAN,
  last_submitted     TIMESTAMPTZ,
  last_downloaded    TIMESTAMPTZ,
  warnings           BIGINT,
  errors             BIGINT,
  contents           JSONB NOT NULL DEFAULT '[]',
  synced_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Backlink outreach tracker (manual). No paid data source.
CREATE TABLE IF NOT EXISTS seo_backlinks (
  id               BIGSERIAL PRIMARY KEY,
  name             TEXT NOT NULL,
  domain           TEXT NOT NULL,
  target_url       TEXT NOT NULL,
  live_url         TEXT,
  domain_rating    INT CHECK (domain_rating IS NULL OR domain_rating BETWEEN 0 AND 100),
  type             TEXT NOT NULL DEFAULT 'directory',
  priority         INT NOT NULL DEFAULT 50 CHECK (priority BETWEEN 0 AND 100),
  status           TEXT NOT NULL DEFAULT 'queued'
                     CHECK (status IN ('queued','in_progress','submitted','live','rejected','dead')),
  contact_url      TEXT,
  cost_cents       INT NOT NULL DEFAULT 0,
  submitted_at     TIMESTAMPTZ,
  live_at          TIMESTAMPTZ,
  last_checked_at  TIMESTAMPTZ,
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_seo_backlinks_status ON seo_backlinks (status);

-- Directory / NAP citation tracker (manual).
CREATE TABLE IF NOT EXISTS seo_citation_listings (
  id                 BIGSERIAL PRIMARY KEY,
  name               TEXT NOT NULL,
  category           TEXT NOT NULL DEFAULT 'general',
  importance         INT NOT NULL DEFAULT 50 CHECK (importance BETWEEN 0 AND 100),
  submission_url     TEXT,
  live_url           TEXT,
  status             TEXT NOT NULL DEFAULT 'not_started'
                       CHECK (status IN ('not_started','account_created','submitted','pending_verification',
                                         'claimed','live','rejected','not_applicable')),
  nap_shown_name     TEXT,
  nap_shown_address  TEXT,
  nap_shown_phone    TEXT,
  nap_mismatch       BOOLEAN NOT NULL DEFAULT false,
  mismatch_reason    TEXT,
  last_checked_at    TIMESTAMPTZ,
  submitted_at       TIMESTAMPTZ,
  live_at            TIMESTAMPTZ,
  notes              TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- AI answer-engine citations: tracked prompts and each check's result.
CREATE TABLE IF NOT EXISTS seo_ai_prompts (
  id          BIGSERIAL PRIMARY KEY,
  prompt      TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS seo_ai_citation_checks (
  id              BIGSERIAL PRIMARY KEY,
  prompt_id       BIGINT NOT NULL REFERENCES seo_ai_prompts(id) ON DELETE CASCADE,
  model           TEXT NOT NULL,
  checked_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  status          TEXT NOT NULL,              -- ok | error | no_search (excluded from rates)
  mentioned       BOOLEAN NOT NULL DEFAULT false,  -- brand named in the answer text
  cited           BOOLEAN NOT NULL DEFAULT false,  -- a returned source URL is on our host
  cited_urls      TEXT[] NOT NULL DEFAULT '{}',    -- our URLs among the sources
  source_hosts    TEXT[] NOT NULL DEFAULT '{}',    -- every host the answer cited
  answer_excerpt  TEXT,
  error           TEXT
);
CREATE INDEX IF NOT EXISTS idx_seo_ai_checks_prompt ON seo_ai_citation_checks (prompt_id, checked_at DESC);

-- Schedules (Pacific). Each handler is a no-op while its credentials are missing.
INSERT INTO job_schedules (name, kind, payload, every_minutes, daily_at_minute, timezone) VALUES
  ('seo-gsc-sync',       'seo.gscSync',       '{}'::jsonb,                              NULL, 330, 'America/Los_Angeles'),
  ('seo-coverage-crawl', 'seo.coverageCrawl', '{"budget":400,"minAgeDays":14}'::jsonb,  NULL, 390, 'America/Los_Angeles'),
  ('seo-ai-citations',   'seo.aiCitations',   '{}'::jsonb,                              10080, NULL, 'America/Los_Angeles')
ON CONFLICT (name) DO NOTHING;
