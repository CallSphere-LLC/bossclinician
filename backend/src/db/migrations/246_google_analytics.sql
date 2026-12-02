-- Website Traffic → Google Analytics 4 (agent C).
--
-- Cached GA4 Data API results, one row per day per dimension set, so the admin
-- dashboard reads Postgres rather than spending Data API quota on every view and
-- so history survives GA4's own retention limits. `date` is the GA4 report date
-- (the property's own time zone). Re-syncing a range is idempotent: every table
-- is upserted on (property_id, date, ...dimensions).
--
-- The property id comes from env TRAFFIC_GA4_PROPERTY_ID only; it is stored on
-- each row so that a property change never mixes two properties' numbers.

CREATE TABLE IF NOT EXISTS ga_sync_runs (
  id             BIGSERIAL PRIMARY KEY,
  property_id    TEXT NOT NULL,
  start_date     TEXT NOT NULL,
  end_date       TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'running'
                 CHECK (status IN ('running', 'success', 'partial', 'failed')),
  started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at   TIMESTAMPTZ,
  duration_ms    INT,
  rows_written   INT NOT NULL DEFAULT 0,
  error_message  TEXT,
  triggered_by   TEXT,
  report_counts  JSONB
);
CREATE INDEX IF NOT EXISTS idx_ga_sync_runs_started ON ga_sync_runs (property_id, started_at DESC);

CREATE TABLE IF NOT EXISTS ga_daily_overview (
  id                             BIGSERIAL PRIMARY KEY,
  property_id                    TEXT NOT NULL,
  date                           DATE NOT NULL,
  active_users                   INT NOT NULL DEFAULT 0,
  new_users                      INT NOT NULL DEFAULT 0,
  total_users                    INT NOT NULL DEFAULT 0,
  sessions                       INT NOT NULL DEFAULT 0,
  engaged_sessions               INT NOT NULL DEFAULT 0,
  screen_page_views              INT NOT NULL DEFAULT 0,
  event_count                    INT NOT NULL DEFAULT 0,
  conversions                    DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_revenue                  DOUBLE PRECISION NOT NULL DEFAULT 0,
  bounce_rate                    DOUBLE PRECISION NOT NULL DEFAULT 0,
  engagement_rate                DOUBLE PRECISION NOT NULL DEFAULT 0,
  average_session_duration       DOUBLE PRECISION NOT NULL DEFAULT 0,
  user_engagement_duration       DOUBLE PRECISION NOT NULL DEFAULT 0,
  screen_page_views_per_session  DOUBLE PRECISION NOT NULL DEFAULT 0,
  sessions_per_user              DOUBLE PRECISION NOT NULL DEFAULT 0,
  event_count_per_user           DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date)
);

CREATE TABLE IF NOT EXISTS ga_daily_pages (
  id                        BIGSERIAL PRIMARY KEY,
  property_id               TEXT NOT NULL,
  date                      DATE NOT NULL,
  page_path                 TEXT NOT NULL,
  page_title                TEXT NOT NULL DEFAULT '',
  screen_page_views         INT NOT NULL DEFAULT 0,
  active_users              INT NOT NULL DEFAULT 0,
  sessions                  INT NOT NULL DEFAULT 0,
  average_session_duration  DOUBLE PRECISION NOT NULL DEFAULT 0,
  bounce_rate               DOUBLE PRECISION NOT NULL DEFAULT 0,
  engagement_rate           DOUBLE PRECISION NOT NULL DEFAULT 0,
  user_engagement_duration  DOUBLE PRECISION NOT NULL DEFAULT 0,
  event_count               INT NOT NULL DEFAULT 0,
  synced_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, page_path)
);
CREATE INDEX IF NOT EXISTS idx_ga_daily_pages_path ON ga_daily_pages (property_id, page_path);

CREATE TABLE IF NOT EXISTS ga_daily_sources (
  id                        BIGSERIAL PRIMARY KEY,
  property_id               TEXT NOT NULL,
  date                      DATE NOT NULL,
  source                    TEXT NOT NULL,
  medium                    TEXT NOT NULL,
  sessions                  INT NOT NULL DEFAULT 0,
  active_users              INT NOT NULL DEFAULT 0,
  new_users                 INT NOT NULL DEFAULT 0,
  engaged_sessions          INT NOT NULL DEFAULT 0,
  engagement_rate           DOUBLE PRECISION NOT NULL DEFAULT 0,
  bounce_rate               DOUBLE PRECISION NOT NULL DEFAULT 0,
  average_session_duration  DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversions               DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_revenue             DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, source, medium)
);

CREATE TABLE IF NOT EXISTS ga_daily_campaigns (
  id                BIGSERIAL PRIMARY KEY,
  property_id       TEXT NOT NULL,
  date              DATE NOT NULL,
  campaign          TEXT NOT NULL,
  source            TEXT NOT NULL,
  medium            TEXT NOT NULL,
  sessions          INT NOT NULL DEFAULT 0,
  active_users      INT NOT NULL DEFAULT 0,
  new_users         INT NOT NULL DEFAULT 0,
  engaged_sessions  INT NOT NULL DEFAULT 0,
  engagement_rate   DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversions       DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_revenue     DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, campaign, source, medium)
);

CREATE TABLE IF NOT EXISTS ga_daily_channels (
  id                        BIGSERIAL PRIMARY KEY,
  property_id               TEXT NOT NULL,
  date                      DATE NOT NULL,
  channel                   TEXT NOT NULL,
  sessions                  INT NOT NULL DEFAULT 0,
  active_users              INT NOT NULL DEFAULT 0,
  new_users                 INT NOT NULL DEFAULT 0,
  engaged_sessions          INT NOT NULL DEFAULT 0,
  engagement_rate           DOUBLE PRECISION NOT NULL DEFAULT 0,
  average_session_duration  DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversions               DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_revenue             DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, channel)
);

CREATE TABLE IF NOT EXISTS ga_daily_landing_pages (
  id                        BIGSERIAL PRIMARY KEY,
  property_id               TEXT NOT NULL,
  date                      DATE NOT NULL,
  landing_page              TEXT NOT NULL,
  sessions                  INT NOT NULL DEFAULT 0,
  active_users              INT NOT NULL DEFAULT 0,
  engaged_sessions          INT NOT NULL DEFAULT 0,
  bounce_rate               DOUBLE PRECISION NOT NULL DEFAULT 0,
  engagement_rate           DOUBLE PRECISION NOT NULL DEFAULT 0,
  average_session_duration  DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversions               DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, landing_page)
);

CREATE TABLE IF NOT EXISTS ga_daily_countries (
  id                BIGSERIAL PRIMARY KEY,
  property_id       TEXT NOT NULL,
  date              DATE NOT NULL,
  country           TEXT NOT NULL,
  country_id        TEXT NOT NULL DEFAULT '',
  active_users      INT NOT NULL DEFAULT 0,
  new_users         INT NOT NULL DEFAULT 0,
  sessions          INT NOT NULL DEFAULT 0,
  engaged_sessions  INT NOT NULL DEFAULT 0,
  synced_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, country)
);

CREATE TABLE IF NOT EXISTS ga_daily_cities (
  id            BIGSERIAL PRIMARY KEY,
  property_id   TEXT NOT NULL,
  date          DATE NOT NULL,
  country       TEXT NOT NULL,
  region        TEXT NOT NULL DEFAULT '',
  city          TEXT NOT NULL,
  active_users  INT NOT NULL DEFAULT 0,
  sessions      INT NOT NULL DEFAULT 0,
  synced_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, country, region, city)
);

CREATE TABLE IF NOT EXISTS ga_daily_devices (
  id                        BIGSERIAL PRIMARY KEY,
  property_id               TEXT NOT NULL,
  date                      DATE NOT NULL,
  device_category           TEXT NOT NULL,
  active_users              INT NOT NULL DEFAULT 0,
  new_users                 INT NOT NULL DEFAULT 0,
  sessions                  INT NOT NULL DEFAULT 0,
  bounce_rate               DOUBLE PRECISION NOT NULL DEFAULT 0,
  engagement_rate           DOUBLE PRECISION NOT NULL DEFAULT 0,
  average_session_duration  DOUBLE PRECISION NOT NULL DEFAULT 0,
  synced_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, device_category)
);

CREATE TABLE IF NOT EXISTS ga_daily_browsers (
  id            BIGSERIAL PRIMARY KEY,
  property_id   TEXT NOT NULL,
  date          DATE NOT NULL,
  browser       TEXT NOT NULL,
  active_users  INT NOT NULL DEFAULT 0,
  sessions      INT NOT NULL DEFAULT 0,
  synced_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, browser)
);

CREATE TABLE IF NOT EXISTS ga_daily_os (
  id                BIGSERIAL PRIMARY KEY,
  property_id       TEXT NOT NULL,
  date              DATE NOT NULL,
  operating_system  TEXT NOT NULL,
  active_users      INT NOT NULL DEFAULT 0,
  sessions          INT NOT NULL DEFAULT 0,
  synced_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, operating_system)
);

CREATE TABLE IF NOT EXISTS ga_daily_events (
  id                    BIGSERIAL PRIMARY KEY,
  property_id           TEXT NOT NULL,
  date                  DATE NOT NULL,
  event_name            TEXT NOT NULL,
  event_count           INT NOT NULL DEFAULT 0,
  event_count_per_user  DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_users           INT NOT NULL DEFAULT 0,
  synced_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, date, event_name)
);

-- One row per "Generate insights" click (or scheduled run): the AI growth
-- analyst's structured answer plus the exact data snapshot it was given.
CREATE TABLE IF NOT EXISTS ga_insights_runs (
  id               BIGSERIAL PRIMARY KEY,
  property_id      TEXT NOT NULL,
  start_date       TEXT NOT NULL,
  end_date         TEXT NOT NULL,
  model            TEXT NOT NULL,
  summary          TEXT NOT NULL,
  key_findings     JSONB NOT NULL DEFAULT '[]',
  recommendations  JSONB NOT NULL DEFAULT '[]',
  campaign_ideas   JSONB NOT NULL DEFAULT '[]',
  content_ideas    JSONB NOT NULL DEFAULT '[]',
  data_payload     JSONB NOT NULL DEFAULT '{}',
  tokens_used      INT,
  generated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  triggered_by     TEXT
);
CREATE INDEX IF NOT EXISTS idx_ga_insights_runs_generated ON ga_insights_runs (property_id, generated_at DESC);

-- Point-in-time "active in the last 30 minutes" snapshots (kept 7 days).
CREATE TABLE IF NOT EXISTS ga_realtime_snapshots (
  id            BIGSERIAL PRIMARY KEY,
  property_id   TEXT NOT NULL,
  active_users  INT NOT NULL DEFAULT 0,
  by_country    JSONB NOT NULL DEFAULT '[]',
  by_device     JSONB NOT NULL DEFAULT '[]',
  by_source     JSONB NOT NULL DEFAULT '[]',
  by_page       JSONB NOT NULL DEFAULT '[]',
  captured_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ga_realtime_captured ON ga_realtime_snapshots (property_id, captured_at DESC);

-- Daily at 04:30 in the site's time zone. The handler backfills 90 days on its
-- first run (no overview rows yet), then re-syncs a trailing window because GA4
-- keeps revising the last ~48 hours. It returns quietly while GA4 is not
-- configured, so the schedule is safe to seed before the Secret exists.
INSERT INTO job_schedules (name, kind, daily_at_minute, timezone)
VALUES (
  'ga4-daily-sync',
  'traffic.ga4Sync',
  270,
  COALESCE(
    (SELECT NULLIF(trim(value->>'timezone'), '') FROM settings WHERE key = 'site_timezone'),
    'America/Los_Angeles'
  )
)
ON CONFLICT (name) DO NOTHING;
