-- 275_business_essentials.sql
-- Boss Clinician Business Essentials (Yvette 2026-12-08 / 2026-12-10).
--   Planner $37  -> product business-planner-2027   (download: protected Planner PDF)
--   Tracker $97  -> product business-tracker        (download: Quick-Start Guide PDF
--                    + buyer-only "make a copy" link held in products.instructions,
--                    which only the owner's library response returns)
--   Bundle  $117 -> product ceo-business-bundle-2027 (bundle of both; grantOfferAccess
--                    grants each child product, so the bundle buyer gets both)
-- Idempotent and keyed by slug (ids differ between staging and prod).
-- Publishes the three offers/products at the end: Yvette approved publication
-- in writing on 2026-12-10 10:33 PM PST.
-- The two PDFs must exist in protected media storage under these keys BEFORE this
-- runs (S3 media/protected/...): Planner v2 1527050 B sha256 652f83d9...08da,
-- Quick-Start 43007 B sha256 d158e2f5...9a69.

BEGIN;

INSERT INTO products (slug, title, description, kind, thumbnail_url)
VALUES
  ('business-planner-2027', 'Business Planner — 2027 Edition',
    'A 148-page downloadable practice planning PDF for January–December 2027. Future annual editions are sold separately.',
    'download', '/images/business-essentials/business-planner.webp'),
  ('business-tracker', 'Business Tracker',
    'A reusable Google Sheets companion for practice metrics, budgeting and deadlines, with the Business Tracker Quick-Start Guide.',
    'download', '/images/business-essentials/business-tracker.webp'),
  ('ceo-business-bundle-2027', 'CEO Business Bundle',
    'Includes the Business Planner 2027 Edition and the Business Tracker with its Quick-Start Guide.',
    'bundle', '/images/business-essentials/ceo-bundle.webp')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO offers (slug, title, description, pricing_type, amount_cents, currency, terms_url, require_terms)
VALUES
  ('business-planner-2027', 'Business Planner — 2027 Edition',
    'One-time digital purchase of the 2027 Planner Edition.', 'one_time', 3700, 'usd', '/terms-of-use', true),
  ('business-tracker', 'Business Tracker',
    'One-time digital purchase of the Boss Clinician Business Tracker.', 'one_time', 9700, 'usd', '/terms-of-use', true),
  ('ceo-business-bundle-2027', 'CEO Business Bundle',
    'One-time digital purchase of the Business Planner 2027 Edition and Business Tracker.', 'one_time', 11700, 'usd', '/terms-of-use', true)
ON CONFLICT (slug) DO NOTHING;

-- Copy shown at checkout and in the welcome email (Quick-Start Guide named on
-- Tracker + Bundle per Yvette 2026-12-10). No sheet link in any of these.
UPDATE products SET
  description = 'A 148-page downloadable practice planning PDF for January–December 2027. Future annual editions are sold separately.',
  thumbnail_url = '/images/business-essentials/business-planner.webp',
  instructions = E'Download your Business Planner — 2027 Edition below. Open it in a PDF reader, or import it into a PDF annotation app such as Goodnotes or Notability. Start with the index and use the month tabs to jump to a section.\n\nYour purchase covers the 2027 Edition. Future annual Planner editions are sold separately.'
 WHERE slug = 'business-planner-2027';

UPDATE products SET
  description = 'A reusable Google Sheets companion for practice metrics, budgeting and deadlines. Includes the Business Tracker Quick-Start Guide: a beginner-friendly guide that walks you through setting up your tracker, understanding your business numbers and establishing simple routines for managing your private practice.',
  thumbnail_url = '/images/business-essentials/business-tracker.webp',
  -- The /copy URL makes the buyer their own editable copy; the master stays
  -- read-only (Drive: owner yvette@, link role reader). Only GET
  -- /api/member/library/business-tracker returns this text, after the grant check.
  instructions = E'1. Make your own copy of the Business Tracker (you will need to be signed in to a Google account):\nhttps://docs.google.com/spreadsheets/d/1r8ufbbjXTZil7TedHPC2Z74QVXXhwbaKAfiHYvlEM4I/copy\n\n2. Open the Start Here tab and enter your practice name, year, annual revenue goal and reminder window. Add your information in the lavender cells so the formulas can do the calculations.\n\n3. Download the Business Tracker Quick-Start Guide below. It shows what to complete first and what can wait as your practice grows.\n\nYour copy is yours to edit. Please keep it for your own practice: the licence is for individual use, and the Tracker is for business information and aggregate numbers, not identifiable client records.'
 WHERE slug = 'business-tracker';

UPDATE products SET
  description = 'Includes the Business Planner 2027 Edition and the Business Tracker with its Quick-Start Guide.',
  thumbnail_url = '/images/business-essentials/ceo-bundle.webp'
 WHERE slug = 'ceo-business-bundle-2027';

UPDATE offers SET
  thumbnail_url = '/images/business-essentials/business-planner.webp',
  checkout_headline = 'Business Planner — 2027 Edition',
  welcome_next_steps = 'Open My Purchases to download your 148-page Business Planner — 2027 Edition. Future annual Planner editions are sold separately.'
 WHERE slug = 'business-planner-2027';

UPDATE offers SET
  thumbnail_url = '/images/business-essentials/business-tracker.webp',
  checkout_headline = 'Business Tracker + Quick-Start Guide',
  description = 'One-time digital purchase of the Boss Clinician Business Tracker. Includes the Business Tracker Quick-Start Guide — a beginner-friendly guide that walks you through setting up your tracker, understanding your business numbers and establishing simple routines for managing your private practice.',
  welcome_next_steps = 'Sign in and open My Purchases > Business Tracker. Follow the link there to make your own private copy in Google Drive, then download the Business Tracker Quick-Start Guide to get set up.'
 WHERE slug = 'business-tracker';

UPDATE offers SET
  thumbnail_url = '/images/business-essentials/ceo-bundle.webp',
  checkout_headline = 'CEO Business Bundle: Planner + Tracker',
  description = 'One-time digital purchase of the Business Planner 2027 Edition and the Business Tracker, including the Business Tracker Quick-Start Guide.',
  welcome_next_steps = 'Open My Purchases to download the Business Planner — 2027 Edition and, under Business Tracker, make your own private copy of the Tracker in Google Drive and download the Business Tracker Quick-Start Guide. Future annual Planner editions are sold separately.'
 WHERE slug = 'ceo-business-bundle-2027';

INSERT INTO offer_products (offer_id, product_id)
SELECT o.id, p.id FROM offers o JOIN products p USING (slug)
 WHERE o.slug IN ('business-planner-2027', 'business-tracker', 'ceo-business-bundle-2027')
ON CONFLICT DO NOTHING;

INSERT INTO offer_pricing_options (offer_id, label, pricing_type, amount_cents, currency)
SELECT o.id, 'One-time payment', o.pricing_type, o.amount_cents, o.currency
  FROM offers o
 WHERE o.slug IN ('business-planner-2027', 'business-tracker', 'ceo-business-bundle-2027')
   AND NOT EXISTS (SELECT 1 FROM offer_pricing_options op WHERE op.offer_id = o.id);

INSERT INTO product_bundle_items (bundle_product_id, product_id, sort)
SELECT b.id, c.id, CASE c.slug WHEN 'business-planner-2027' THEN 0 ELSE 1 END
  FROM products b CROSS JOIN products c
 WHERE b.slug = 'ceo-business-bundle-2027' AND b.kind = 'bundle'
   AND c.slug IN ('business-planner-2027', 'business-tracker')
ON CONFLICT DO NOTHING;

-- Protected deliverables. storage_path 'protected:<key>' resolves inside
-- /app/uploads-protected and is only ever served through a signed, per-member token.
INSERT INTO product_files (product_id, title, description, storage_path, filename, mime, size_bytes, sort)
SELECT p.id, f.title, f.description, f.storage_path, f.filename, 'application/pdf', f.size_bytes, f.sort
  FROM products p
  JOIN (VALUES
    ('business-planner-2027', 'Business Planner — 2027 Edition (PDF)',
      '148 hyperlinked pages, January–December 2027.',
      'protected:business-essentials-be-planner-2027.pdf',
      'Boss-Clinician-Business-Planner-2027.pdf', 1527050, 0),
    ('business-tracker', 'Business Tracker Quick-Start Guide (PDF)',
      'A beginner-friendly guide that walks you through setting up your tracker, understanding your business numbers and establishing simple routines for managing your private practice. Includes practical examples and guidance on what to complete first and what can wait as your practice grows.',
      'protected:business-essentials-be-tracker-quick-start.pdf',
      'Boss-Clinician-Business-Tracker-Quick-Start-Guide.pdf', 43007, 0)
  ) AS f(slug, title, description, storage_path, filename, size_bytes, sort) ON f.slug = p.slug
 WHERE NOT EXISTS (SELECT 1 FROM product_files x WHERE x.product_id = p.id AND x.storage_path = f.storage_path);

-- Corrected Planner v2 (size) where the row already existed with the v1 size.
UPDATE product_files SET size_bytes = 1527050
 WHERE storage_path = 'protected:business-essentials-be-planner-2027.pdf' AND size_bytes <> 1527050;

-- Publish (approved 2026-12-10).
UPDATE products SET status = 'published', updated_at = now()
 WHERE slug IN ('business-planner-2027', 'business-tracker', 'ceo-business-bundle-2027') AND status <> 'published';
UPDATE offers SET status = 'published', updated_at = now()
 WHERE slug IN ('business-planner-2027', 'business-tracker', 'ceo-business-bundle-2027') AND status <> 'published';

COMMIT;
