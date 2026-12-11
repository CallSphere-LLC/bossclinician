-- 270_retire_private_practice_planner.sql
-- PRODUCTION RELEASE ONLY, and only in the same release that publishes Business Essentials (269).
-- Yvette 2026-12-10 7:07 PM PST: "unpublish the older $39 Private Practice Planner
-- from public sale once the new Business Essentials collection goes live".
--
-- What it does:
--   * offer 'the-private-practice-planner' (prod id 116, $39) -> status 'archived':
--     no checkout, no store listing (public offer reads require status='published').
--   * product 'the-private-practice-planner' (prod id 67) and its product_files are
--     left untouched: the library and downloads queries exclude p.status='archived',
--     so archiving the product would cut existing buyers off. No public read lists
--     products by status (public sale goes through the offer), so nothing else is needed.
--   * orders, access_grants, offer_products rows are left as they are (history kept).
--   * 301s for the old public URLs -> /business-essentials (redirects table feeds
--     nginx/redirects.map; the same six lines are committed in nginx/redirects.map
--     in this release).
-- Prod check 2026-12-10 (read-only): 0 orders / 0 grants on offer 116, no bumps,
-- upsells or page/blog/email links to it in the DB. Idempotent.

BEGIN;

UPDATE offers SET status = 'archived', updated_at = now()
 WHERE slug = 'the-private-practice-planner' AND status <> 'archived';

INSERT INTO redirects (from_path, to_path, status_code, note)
SELECT v.from_path, '/business-essentials', 301, 'Retired $39 Private Practice Planner (migration 270)'
  FROM (VALUES
    ('/checkout/the-private-practice-planner'),
    ('/courses/the-private-practice-planner'),
    ('/downloads/the-private-practice-planner'),
    ('/store/the-private-practice-planner'),
    ('/the-private-practice-planner'),
    ('/private-practice-planner')
  ) AS v(from_path)
 WHERE NOT EXISTS (SELECT 1 FROM redirects r WHERE r.from_path = v.from_path);

COMMIT;

-- Rollback (if ever needed):
--   UPDATE offers   SET status='published' WHERE slug='the-private-practice-planner';
--   DELETE FROM redirects WHERE note = 'Retired $39 Private Practice Planner (migration 270)';
