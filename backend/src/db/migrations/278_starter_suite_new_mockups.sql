-- Starter Suite artwork (Yvette, 2026-12-11 email, section 5).
-- Her new bundle mockup (laptop + tablet + Resource Workbook + 3 worksheets, trademark-free) becomes the one
-- Starter image for the course thumbnail, catalog, product listing, member library, checkout and og:image.
-- Files ship in the frontend build: /images/starter-suite/starter-suite-bundle-v2-{800,1448}.webp.
-- Deploy the frontend with or before this migration. Keyed by slug / kajabi_id. Idempotent.
BEGIN;

UPDATE courses
   SET image = '/images/starter-suite/starter-suite-bundle-v2-1448.webp', updated_at = now()
 WHERE slug = 'private-practice-starter-suite'
   AND image IS DISTINCT FROM '/images/starter-suite/starter-suite-bundle-v2-1448.webp';

-- Legacy sales_page JSON hero (Kajabi import) still pointed at the old mockup.
UPDATE courses
   SET sales_page = jsonb_set(sales_page, '{hero,image}',
         '{"src": "/images/starter-suite/starter-suite-bundle-v2-1448.webp", "alt": "Private Practice Starter Suite: course on a laptop and tablet with the Resource Workbook and three implementation worksheets"}'::jsonb),
       updated_at = now()
 WHERE slug = 'private-practice-starter-suite'
   AND jsonb_typeof(sales_page -> 'hero' -> 'image') = 'object'
   AND sales_page -> 'hero' -> 'image' ->> 'src' IS DISTINCT FROM '/images/starter-suite/starter-suite-bundle-v2-1448.webp';

UPDATE products
   SET thumbnail_url = '/images/starter-suite/starter-suite-bundle-v2-1448.webp', updated_at = now()
 WHERE slug = 'private-practice-starter-suite'
   AND thumbnail_url IS DISTINCT FROM '/images/starter-suite/starter-suite-bundle-v2-1448.webp';

UPDATE offers
   SET thumbnail_url = '/images/starter-suite/starter-suite-bundle-v2-1448.webp', updated_at = now()
 WHERE slug = 'private-practice-starter-suite'
   AND thumbnail_url IS DISTINCT FROM '/images/starter-suite/starter-suite-bundle-v2-1448.webp';

-- Kajabi module art (old "Private Practice" logo mockup). Not rendered today; replaced so no old art remains.
UPDATE course_modules m
   SET image_url = '/images/starter-suite/starter-suite-bundle-v2-1448.webp', updated_at = now()
  FROM courses c
 WHERE c.slug = 'private-practice-starter-suite' AND m.course_id = c.id
   AND m.image_url = '/uploads/kajabi-4fd85b99c06cc04aa8d1.png';

COMMIT;
