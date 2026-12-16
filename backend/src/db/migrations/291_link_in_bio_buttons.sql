-- /link-in-bio v2 (Yvette, 16 Dec 2026): the Instagram link hub's buttons and
-- headline become admin-editable (Admin > Website > Link in bio).
--
--   link_in_bio_buttons  one row per button: label, one-line description, URL,
--                        display order, visible, featured. `key` is stable and
--                        travels with every click event, so renaming a button
--                        does not break its reporting.
--   link_in_bio_page     a single row: the headline under the headshot and the
--                        publish switch. While `published` is false the live
--                        /link-in-bio keeps the old page and the new design is
--                        only at /link-in-bio?preview=v2 (noindex).
--
-- Seeds use ON CONFLICT DO NOTHING, so a re-run never resets her edits or
-- un-publishes the page.

CREATE TABLE IF NOT EXISTS link_in_bio_buttons (
  id          SERIAL PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  label       TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 240),
  url         TEXT NOT NULL CHECK (url ~ '^(/($|[^/])|https://)' AND char_length(url) <= 500),
  sort        INTEGER NOT NULL DEFAULT 0,
  visible     BOOLEAN NOT NULL DEFAULT true,
  featured    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS link_in_bio_buttons_sort_idx ON link_in_bio_buttons (sort, id);

CREATE TABLE IF NOT EXISTS link_in_bio_page (
  id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  headline    TEXT NOT NULL CHECK (char_length(headline) BETWEEN 1 AND 300),
  published   BOOLEAN NOT NULL DEFAULT false,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT NOT NULL DEFAULT ''
);

INSERT INTO link_in_bio_page (id, headline, published)
VALUES (1, 'Build a private practice that gives you the power to decide how much you earn, when you work, and how you live.', false)
ON CONFLICT (id) DO NOTHING;

-- Descriptions are placeholders drawn from the site's existing copy until
-- Yvette sends her layout copy; every one is editable in the admin.
INSERT INTO link_in_bio_buttons (key, label, description, url, sort, visible, featured) VALUES
  ('lounge', 'The Boss Clinician Lounge', 'For busy practice owners who want more control over their hours and pay.', '/lounge', 10, true, true),
  ('bali-retreat', 'FlourisHealer Bali Retreat', 'A restorative retreat in Bali for mental health clinicians.', '/retreats', 20, true, true),
  ('scorecard', 'FREE: Practice Freedom Scorecard', '2 minutes. Find out what stage your practice is in and what to focus on next.', '/practice-freedom-audit', 30, false, false),
  ('masterclass', 'FREE: Practice Freedom Masterclass', 'Watch the free masterclass on taking back your time and income.', '/freedom-masterclass', 40, true, false),
  ('club', 'The Boss Clinician Club', 'Start or restart your private practice while you''re still employed.', '/club', 50, true, false),
  ('boardroom', 'The Boardroom', 'An application-only mastermind for group practice owners.', '/boardroom', 60, true, false),
  ('business-tools', 'Shop Business Tools', 'The Business Planner, Business Tracker and CEO Business Bundle.', '/business-essentials', 70, true, false),
  ('free-resources', 'Explore Free Resources', 'Free resources for every stage of practice: Build It, Sustain It, or Lead It.', '/resource-hub', 80, true, false)
ON CONFLICT (key) DO NOTHING;
