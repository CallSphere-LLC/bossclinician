-- Website Traffic → Google Ads (agent B).
--
-- Daily-grain spend tables synced from the Google Ads API (GAQL searchStream),
-- a sync run log, AI agent recommendation runs + their proposed actions
-- (applied only after an owner/admin approves each one), per-conversion
-- offline-upload attempts, and a gclid → keyword cache.
--
-- Every stats table is keyed on its natural key so re-pulling any date range
-- (Google restates recent days) is an idempotent upsert. Money is stored as
-- Google sends it (micros); the API turns it into cents.
--
-- No account ids live here: the customer id comes from env only.

CREATE TABLE IF NOT EXISTS google_ads_daily_campaign_stats (
  id                     BIGSERIAL PRIMARY KEY,
  date                   DATE NOT NULL,
  customer_id            TEXT NOT NULL,
  campaign_id            TEXT NOT NULL,
  campaign_name          TEXT NOT NULL DEFAULT '',
  campaign_status        TEXT,
  channel_type           TEXT,
  impressions            BIGINT NOT NULL DEFAULT 0,
  clicks                 BIGINT NOT NULL DEFAULT 0,
  interactions           BIGINT NOT NULL DEFAULT 0,
  cost_micros            BIGINT NOT NULL DEFAULT 0,
  conversions            DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversions_value      DOUBLE PRECISION NOT NULL DEFAULT 0,
  all_conversions        DOUBLE PRECISION NOT NULL DEFAULT 0,
  all_conversions_value  DOUBLE PRECISION NOT NULL DEFAULT 0,
  -- Fractions in [0,1]; null for non-search campaigns.
  search_impression_share DOUBLE PRECISION,
  search_budget_lost_is  DOUBLE PRECISION,
  search_rank_lost_is    DOUBLE PRECISION,
  search_top_is          DOUBLE PRECISION,
  search_abs_top_is      DOUBLE PRECISION,
  currency_code          TEXT,
  synced_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT google_ads_daily_campaign_stats_key UNIQUE (customer_id, campaign_id, date)
);
CREATE INDEX IF NOT EXISTS google_ads_daily_campaign_stats_date_idx
  ON google_ads_daily_campaign_stats (date DESC);

CREATE TABLE IF NOT EXISTS google_ads_daily_keyword_stats (
  id                     BIGSERIAL PRIMARY KEY,
  date                   DATE NOT NULL,
  customer_id            TEXT NOT NULL,
  campaign_id            TEXT NOT NULL,
  campaign_name          TEXT NOT NULL DEFAULT '',
  ad_group_id            TEXT NOT NULL,
  ad_group_name          TEXT NOT NULL DEFAULT '',
  criterion_id           TEXT NOT NULL,
  keyword_text           TEXT NOT NULL DEFAULT '',
  match_type             TEXT,
  quality_score          INT,
  impressions            BIGINT NOT NULL DEFAULT 0,
  clicks                 BIGINT NOT NULL DEFAULT 0,
  cost_micros            BIGINT NOT NULL DEFAULT 0,
  conversions            DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversions_value      DOUBLE PRECISION NOT NULL DEFAULT 0,
  all_conversions        DOUBLE PRECISION NOT NULL DEFAULT 0,
  all_conversions_value  DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- criterion ids are unique only within an ad group.
  CONSTRAINT google_ads_daily_keyword_stats_key UNIQUE (customer_id, ad_group_id, criterion_id, date)
);
CREATE INDEX IF NOT EXISTS google_ads_daily_keyword_stats_date_idx
  ON google_ads_daily_keyword_stats (date DESC);

CREATE TABLE IF NOT EXISTS google_ads_daily_search_term_stats (
  id                     BIGSERIAL PRIMARY KEY,
  date                   DATE NOT NULL,
  customer_id            TEXT NOT NULL,
  campaign_id            TEXT NOT NULL,
  campaign_name          TEXT NOT NULL DEFAULT '',
  ad_group_id            TEXT NOT NULL,
  ad_group_name          TEXT NOT NULL DEFAULT '',
  -- Truncated to 500 chars by the sync so the unique index stays small.
  search_term            TEXT NOT NULL,
  -- ADDED | EXCLUDED | ADDED_EXCLUDED | NONE
  status                 TEXT,
  impressions            BIGINT NOT NULL DEFAULT 0,
  clicks                 BIGINT NOT NULL DEFAULT 0,
  cost_micros            BIGINT NOT NULL DEFAULT 0,
  conversions            DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversions_value      DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT google_ads_daily_search_term_stats_key
    UNIQUE (customer_id, campaign_id, ad_group_id, date, search_term)
);
CREATE INDEX IF NOT EXISTS google_ads_daily_search_term_stats_date_idx
  ON google_ads_daily_search_term_stats (date DESC);

CREATE TABLE IF NOT EXISTS google_ads_sync_runs (
  id            BIGSERIAL PRIMARY KEY,
  customer_id   TEXT NOT NULL,
  start_date    DATE NOT NULL,
  end_date      DATE NOT NULL,
  status        TEXT NOT NULL DEFAULT 'running'
                CHECK (status IN ('running', 'success', 'failed', 'partial')),
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at  TIMESTAMPTZ,
  duration_ms   INT,
  rows_written  INT NOT NULL DEFAULT 0,
  error_message TEXT,
  -- job | admin | backfill
  triggered_by  TEXT,
  report_counts JSONB
);
CREATE INDEX IF NOT EXISTS google_ads_sync_runs_started_idx
  ON google_ads_sync_runs (started_at DESC);

-- One row per AI agent run: the verdict, findings and recommendations.
CREATE TABLE IF NOT EXISTS google_ads_recommendations (
  id               BIGSERIAL PRIMARY KEY,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       TEXT,
  range_days       INT NOT NULL,
  question         TEXT,
  verdict          TEXT NOT NULL,
  summary          TEXT NOT NULL DEFAULT '',
  answer           TEXT,
  key_findings     JSONB NOT NULL DEFAULT '[]',
  recommendations  JSONB NOT NULL DEFAULT '[]',
  model            TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS google_ads_recommendations_created_idx
  ON google_ads_recommendations (created_at DESC);

-- Proposed write actions (from the agent, or "Block this term" in the UI).
-- Nothing here touches Google until an owner/admin approves the row; the
-- approve route applies the STORED type/campaign/params, never request input.
CREATE TABLE IF NOT EXISTS google_ads_actions (
  id                 BIGSERIAL PRIMARY KEY,
  recommendation_id  BIGINT REFERENCES google_ads_recommendations(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by         TEXT,
  source             TEXT NOT NULL DEFAULT 'agent' CHECK (source IN ('agent', 'manual')),
  action_type        TEXT NOT NULL
                     CHECK (action_type IN ('add_negative_keyword', 'pause_campaign', 'enable_campaign', 'set_campaign_budget')),
  campaign_id        TEXT NOT NULL,
  campaign_name      TEXT NOT NULL DEFAULT '',
  params             JSONB NOT NULL DEFAULT '{}',
  rationale          TEXT NOT NULL DEFAULT '',
  estimated_impact   TEXT NOT NULL DEFAULT '',
  risk               TEXT NOT NULL DEFAULT 'medium' CHECK (risk IN ('low', 'medium', 'high')),
  status             TEXT NOT NULL DEFAULT 'proposed'
                     CHECK (status IN ('proposed', 'applying', 'applied', 'failed', 'dismissed')),
  decided_by         TEXT,
  decided_at         TIMESTAMPTZ,
  result             TEXT
);
CREATE INDEX IF NOT EXISTS google_ads_actions_status_idx
  ON google_ads_actions (status, created_at DESC);

-- Offline click-conversion upload attempts, one row per traffic_conversions id.
-- The outcome is mirrored onto traffic_conversions.ads_upload_status /
-- ads_uploaded_at; this table holds the retry bookkeeping.
CREATE TABLE IF NOT EXISTS google_ads_conversion_uploads (
  conversion_id    BIGINT PRIMARY KEY,
  order_id         TEXT NOT NULL,
  attempts         INT NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'uploaded', 'failed', 'skipped')),
  last_error       TEXT,
  last_attempt_at  TIMESTAMPTZ,
  uploaded_at      TIMESTAMPTZ
);

-- gclid → the keyword/campaign that drove the click (Ads click_view, ~90-day retention).
CREATE TABLE IF NOT EXISTS google_ads_click_keywords (
  gclid         TEXT PRIMARY KEY,
  click_date    DATE NOT NULL,
  keyword       TEXT,
  match_type    TEXT,
  campaign_name TEXT,
  ad_group_name TEXT,
  resolved_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Daily spend sync at 04:30 (rolling 30-day re-pull), hourly conversion upload,
-- daily gclid keyword resolution at 05:15. Each handler is a quiet no-op until
-- the Google Ads env vars are set.
INSERT INTO job_schedules (name, kind, payload, daily_at_minute, timezone)
VALUES ('google-ads-daily-sync', 'googleAds.sync', '{"lookbackDays":30}', 270, 'America/Los_Angeles')
ON CONFLICT (name) DO NOTHING;

INSERT INTO job_schedules (name, kind, payload, every_minutes, timezone)
VALUES ('google-ads-conversion-upload', 'googleAds.uploadConversions', '{"limit":200}', 60, 'America/Los_Angeles')
ON CONFLICT (name) DO NOTHING;

INSERT INTO job_schedules (name, kind, payload, daily_at_minute, timezone)
VALUES ('google-ads-resolve-keywords', 'googleAds.resolveKeywords', '{"lookbackDays":88}', 315, 'America/Los_Angeles')
ON CONFLICT (name) DO NOTHING;

-- Optional scheduled AI review (proposals only). Starts DISABLED; the Traffic
-- Settings "run the AI review automatically" switch enables it.
INSERT INTO job_schedules (name, kind, payload, daily_at_minute, timezone, enabled)
VALUES ('google-ads-ai-review', 'googleAds.agent', '{"days":30}', 360, 'America/Los_Angeles', false)
ON CONFLICT (name) DO NOTHING;
