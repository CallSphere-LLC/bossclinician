-- Website Traffic: first-party visitor tracking (agent A, Visitor Intelligence).
--
-- Cookie-free, consent-gated, first-party. The browser keeps a random visitor
-- key in localStorage (`bc_vid`) and a 30-minute session key in sessionStorage
-- (`bc_sid`), and posts small beacons to POST /api/traffic/beacon only after the
-- visitor has allowed analytics (frontend/src/lib/consent.ts).
--
-- PRIVACY: no full IP address is ever stored. `ip_prefix` is the address
-- truncated to /24 (IPv4) or /48 (IPv6). The raw address lives in memory for the
-- few hundred milliseconds it takes to look up which network it belongs to
-- (reverse DNS + the public Team Cymru IP-to-ASN service), and only the derived
-- organisation fields are kept. Rows older than 13 months are deleted by the
-- `traffic.retention` job.
--
-- Everything is idempotent: the file may be re-run against a database that
-- already has it.

CREATE TABLE IF NOT EXISTS traffic_visitors (
  id               BIGSERIAL PRIMARY KEY,
  visitor_key      TEXT UNIQUE NOT NULL,
  first_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  contact_id       INT NULL REFERENCES contacts(id) ON DELETE SET NULL,
  identified_at    TIMESTAMPTZ,
  first_session_id BIGINT,
  sessions_count   INT NOT NULL DEFAULT 0,
  pageviews_count  INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_traffic_visitors_last_seen ON traffic_visitors (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_visitors_contact ON traffic_visitors (contact_id) WHERE contact_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS traffic_sessions (
  id               BIGSERIAL PRIMARY KEY,
  session_key      TEXT UNIQUE,
  visitor_id       BIGINT REFERENCES traffic_visitors(id) ON DELETE CASCADE,
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at         TIMESTAMPTZ,
  landing_path     TEXT,
  referrer         TEXT,
  referrer_host    TEXT,
  -- 'paid_search'|'organic_search'|'social'|'email'|'referral'|'direct'|'ai_assistant'|'other'
  channel          TEXT,
  utm_source       TEXT,
  utm_medium       TEXT,
  utm_campaign     TEXT,
  utm_term         TEXT,
  utm_content      TEXT,
  gclid            TEXT,
  gbraid           TEXT,
  wbraid           TEXT,
  fbclid           TEXT,
  msclkid          TEXT,
  device           TEXT,
  browser          TEXT,
  os               TEXT,
  country          TEXT,
  region           TEXT,
  city             TEXT,
  ip_prefix        TEXT,
  org_name         TEXT,
  org_domain       TEXT,
  org_type         TEXT,
  is_bot           BOOLEAN NOT NULL DEFAULT false,
  pageviews        INT NOT NULL DEFAULT 0,
  duration_seconds INT NOT NULL DEFAULT 0,
  converted        BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_traffic_sessions_started ON traffic_sessions (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_sessions_visitor ON traffic_sessions (visitor_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_sessions_open ON traffic_sessions (last_seen_at) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_traffic_sessions_channel ON traffic_sessions (channel, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_sessions_gclid ON traffic_sessions (gclid) WHERE gclid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_traffic_sessions_prefix ON traffic_sessions (ip_prefix) WHERE ip_prefix IS NOT NULL;

CREATE TABLE IF NOT EXISTS traffic_pageviews (
  id              BIGSERIAL PRIMARY KEY,
  session_id      BIGINT REFERENCES traffic_sessions(id) ON DELETE CASCADE,
  visitor_id      BIGINT,
  path            TEXT,
  title           TEXT,
  occurred_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  seconds_on_page INT,
  scroll_pct      INT
);

CREATE INDEX IF NOT EXISTS idx_traffic_pageviews_occurred ON traffic_pageviews (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_pageviews_session ON traffic_pageviews (session_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_traffic_pageviews_visitor ON traffic_pageviews (visitor_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_pageviews_path ON traffic_pageviews (path, occurred_at DESC);

CREATE TABLE IF NOT EXISTS traffic_events (
  id          BIGSERIAL PRIMARY KEY,
  session_id  BIGINT REFERENCES traffic_sessions(id) ON DELETE CASCADE,
  visitor_id  BIGINT,
  name        TEXT NOT NULL,
  path        TEXT,
  props       JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_traffic_events_occurred ON traffic_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_events_visitor ON traffic_events (visitor_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_events_name ON traffic_events (name, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_events_visitor_name ON traffic_events (visitor_id, name);
-- recordConversion finds the browser behind a webhook-paid order through the
-- checkout_start event written when the order was created.
CREATE INDEX IF NOT EXISTS idx_traffic_events_checkout_order
  ON traffic_events ((props->>'orderId')) WHERE name = 'checkout_start';

CREATE TABLE IF NOT EXISTS traffic_conversions (
  id                BIGSERIAL PRIMARY KEY,
  visitor_id        BIGINT REFERENCES traffic_visitors(id) ON DELETE SET NULL,
  session_id        BIGINT REFERENCES traffic_sessions(id) ON DELETE SET NULL,
  contact_id        INT REFERENCES contacts(id) ON DELETE SET NULL,
  -- 'lead'|'form'|'quiz'|'booking'|'signup'|'purchase'
  kind              TEXT NOT NULL,
  source_table      TEXT NOT NULL,
  source_id         TEXT NOT NULL,
  value_cents       INT,
  currency          TEXT,
  occurred_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_touch       JSONB,
  last_touch        JSONB,
  gclid             TEXT,
  ads_upload_status TEXT,
  ads_uploaded_at   TIMESTAMPTZ,
  UNIQUE (kind, source_table, source_id)
);

CREATE INDEX IF NOT EXISTS idx_traffic_conversions_occurred ON traffic_conversions (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_conversions_visitor ON traffic_conversions (visitor_id);
CREATE INDEX IF NOT EXISTS idx_traffic_conversions_contact ON traffic_conversions (contact_id);
CREATE INDEX IF NOT EXISTS idx_traffic_conversions_gclid ON traffic_conversions (gclid) WHERE gclid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_traffic_conversions_source ON traffic_conversions (source_table, source_id);
CREATE INDEX IF NOT EXISTS idx_traffic_conversions_session ON traffic_conversions (session_id);

-- Network → organisation cache, keyed by the truncated prefix (never a full IP).
-- The brief's columns plus the classifier's evidence (confidence, AS name,
-- reverse-DNS host, reasons), so the console can say WHY it named a company.
CREATE TABLE IF NOT EXISTS traffic_org_cache (
  ip_prefix   TEXT PRIMARY KEY,
  org_name    TEXT,
  org_domain  TEXT,
  org_type    TEXT,
  asn         TEXT,
  country     TEXT,
  resolved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE traffic_org_cache ADD COLUMN IF NOT EXISTS asn_org TEXT;
ALTER TABLE traffic_org_cache ADD COLUMN IF NOT EXISTS ptr_host TEXT;
ALTER TABLE traffic_org_cache ADD COLUMN IF NOT EXISTS confidence INT;
ALTER TABLE traffic_org_cache ADD COLUMN IF NOT EXISTS reasons JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_traffic_org_cache_type ON traffic_org_cache (org_type);

-- Recurring work (handlers in jobs/trafficJobs.ts, wired in jobs/handlers.ts):
--   traffic.closeSessions  every 15 min: stamp ended_at on sessions idle > 30 min
--                          and recompute their duration / visitor counters.
--   traffic.retention      daily 03:40 site time: delete tracking rows older than
--                          13 months and stale org-cache entries.
INSERT INTO job_schedules (name, kind, every_minutes, daily_at_minute, timezone) VALUES
  ('traffic-close-sessions', 'traffic.closeSessions', 15,   NULL, 'America/Los_Angeles'),
  ('traffic-retention',      'traffic.retention',     NULL, 220,  'America/Los_Angeles')
ON CONFLICT (name) DO NOTHING;
