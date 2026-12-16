-- /link-in-bio draft -> preview -> publish (Yvette, 16 Dec 2026).
--
--   link_in_bio_page.draft   JSONB, NULL when there are no unpublished changes:
--                            {design, headline, buttons:[{id,key,label,description,
--                            url,sort,visible,featured}]}. Admin edits write here;
--                            /link-in-bio?preview=v2 renders it; the live page never
--                            does. Publishing copies it into the live columns and
--                            link_in_bio_buttons in one transaction and clears it.
--   link_in_bio_page.design  'v2' or 'v3' (the refined design); the draft may carry
--                            a different one, so a new look is previewed first.
--
-- Seed: only when no draft exists yet, a draft with design v3 and Yvette's new
-- copy is built from the live buttons (same keys, order, ids). The live page is
-- untouched until she presses Publish. Re-runs never overwrite her draft.

ALTER TABLE link_in_bio_page ADD COLUMN IF NOT EXISTS draft JSONB NULL;
ALTER TABLE link_in_bio_page ADD COLUMN IF NOT EXISTS design TEXT NOT NULL DEFAULT 'v2';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'link_in_bio_page_design_check') THEN
    ALTER TABLE link_in_bio_page ADD CONSTRAINT link_in_bio_page_design_check CHECK (design IN ('v2', 'v3'));
  END IF;
END $$;

WITH copy (key, label, description, url) AS (
  VALUES
    ('lounge', 'The Lounge', 'Build a practice that pays you well without requiring you to see more clients.', NULL),
    ('bali-retreat', 'FlourisHealer Bali Retreat', 'Let someone else take care of you for a change.', NULL),
    ('scorecard', 'FREE: Practice Freedom Scorecard', 'Discover what’s keeping you from the practice and lifestyle you want.', '/practice-freedom-audit'),
    ('masterclass', 'FREE: Practice Freedom Masterclass', 'Explore how to work fewer days without sacrificing your financial stability.', NULL),
    ('club', 'The Boss Clinician Club', 'Start your private practice without giving up the paycheck you depend on before you’re ready.', NULL),
    ('boardroom', 'The Boardroom', 'Build and lead a team without becoming the person everyone needs for everything. For practice owners preparing to hire or already leading a team.', NULL),
    ('business-tools', 'Shop Business Tools', 'The Business Planner, Business Tracker and CEO Business Bundle.', '/resource-hub'),
    ('free-resources', 'Explore Free Resources', 'Free resources for every stage of practice: Build It, Sustain It, or Lead It.', NULL)
)
UPDATE link_in_bio_page p
   SET draft = jsonb_build_object(
         'design', 'v3',
         'headline', 'Build a private practice that gives you the power to decide *how much you earn, when you work, and how you live.*',
         'buttons', COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
                    'id', b.id,
                    'key', b.key,
                    'label', COALESCE(c.label, b.label),
                    'description', COALESCE(c.description, b.description),
                    'url', COALESCE(c.url, b.url),
                    'sort', b.sort,
                    'visible', CASE WHEN b.key = 'scorecard' THEN true ELSE b.visible END,
                    'featured', b.featured
                  ) ORDER BY b.sort, b.id)
             FROM link_in_bio_buttons b
             LEFT JOIN copy c ON c.key = b.key
         ), '[]'::jsonb)
       )
 WHERE p.id = 1 AND p.draft IS NULL;
