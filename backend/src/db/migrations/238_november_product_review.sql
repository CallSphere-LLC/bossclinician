-- Owner-review material on production. Existing offer and entitlement IDs stay in use.
UPDATE products
   SET thumbnail_url = '/images/november-resources/' ||
       CASE slug
         WHEN 'from-profile-to-profit' THEN 'individual'
         WHEN 'from-profile-to-profit-group-practice-edition' THEN 'gpe'
         WHEN 'fully-booked-toolkit' THEN 'toolkit'
       END || '.webp'
 WHERE slug IN ('from-profile-to-profit', 'from-profile-to-profit-group-practice-edition', 'fully-booked-toolkit');

UPDATE courses SET image = '/images/november-resources/' ||
       CASE slug WHEN 'from-profile-to-profit' THEN 'individual' ELSE 'toolkit' END || '.webp'
 WHERE slug IN ('from-profile-to-profit', 'fully-booked-toolkit');

UPDATE offers SET thumbnail_url = '/images/november-resources/' ||
       CASE slug
         WHEN 'from-profile-to-profit' THEN 'individual'
         WHEN 'from-profile-to-profit-group-practice-edition' THEN 'gpe'
         WHEN 'fully-booked-toolkit' THEN 'toolkit'
       END || '.webp'
 WHERE slug IN ('from-profile-to-profit', 'from-profile-to-profit-group-practice-edition', 'fully-booked-toolkit');

UPDATE course_lessons l SET
  body_md = l.body_md || E'\n\n![From Profile to Profit: Individual Edition digital workbook](/images/november-resources/individual.webp)',
  updated_at = now()
FROM course_modules m JOIN courses c ON c.id = m.course_id
WHERE l.module_id = m.id AND c.slug = 'the-practice-elevation'
  AND l.id = 175 AND l.body_md NOT LIKE '%november-resources/individual.webp%';

INSERT INTO courses(slug, title, subtitle, description, price_text, image, url, published, price_cents)
VALUES ('not-everyones-therapist-review', 'Not Everyone’s Therapist',
        'Updated training for owner review',
        'Four self-paced lessons with the ALIGN Workbook and Ideal Client Identifier.',
        '$67', '/images/november-resources/niche-thumbnail.webp', '/not-everyones-therapist?preview=net', false, 6700)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO course_modules(course_id, title, sort)
SELECT c.id, 'Not Everyone’s Therapist', 0
  FROM courses c
 WHERE c.slug = 'not-everyones-therapist-review'
   AND NOT EXISTS (SELECT 1 FROM course_modules m WHERE m.course_id = c.id);

INSERT INTO media_assets(filename, original_name, url, mime, kind, size_bytes, title)
SELECT file, title || extension,
       CASE WHEN file LIKE 'boardroom-%' THEN '/uploads/' ELSE 'protected:' END || file,
       mime, kind, bytes, title
FROM (VALUES
  ('boardroom-overview-20261130.mp4', 'Inside The Boardroom', '.mp4', 'video/mp4', 'video', 932892541),
  ('boardroom-overview-20261130.webp', 'Inside The Boardroom poster', '.webp', 'image/webp', 'image', 30608),
  ('bc-net-20261130-niche-1.mp4', 'The Generalist Trap', '.mp4', 'video/mp4', 'video', 150192252),
  ('bc-net-20261130-niche-2.mp4', 'Inside Your Ideal Client’s Mind', '.mp4', 'video/mp4', 'video', 142274337),
  ('bc-net-20261130-niche-3.mp4', 'Become the Go-To Therapist', '.mp4', 'video/mp4', 'video', 163420163),
  ('bc-net-20261130-niche-4.mp4', 'One Practice, Multiple Passions', '.mp4', 'video/mp4', 'video', 139429333),
  ('bc-net-20261130-align.pdf', 'ALIGN Workbook', '.pdf', 'application/pdf', 'document', 211742),
  ('bc-net-20261130-ideal.pdf', 'Ideal Client Identifier', '.pdf', 'application/pdf', 'document', 170801)
) AS asset(file,title,extension,mime,kind,bytes)
WHERE NOT EXISTS (SELECT 1 FROM media_assets stored WHERE stored.filename = asset.file);

INSERT INTO course_lessons(module_id, title, slug, sort, content_type, video_url,
                           video_duration_seconds, duration_minutes, published)
SELECT m.id, lesson.title, lesson.slug, lesson.position, 'video',
       CASE WHEN lesson.position < 5 THEN 'protected:bc-net-20261130-niche-' || lesson.position || '.mp4' ELSE '' END,
       lesson.seconds, ceil(lesson.seconds / 60.0)::integer, false
  FROM courses c JOIN course_modules m ON m.course_id = c.id
 CROSS JOIN (VALUES
   ('The Generalist Trap', 'the-generalist-trap', 1, 875),
   ('Inside Your Ideal Client’s Mind', 'inside-your-ideal-clients-mind', 2, 836),
   ('Become the Go-To Therapist', 'become-the-go-to-therapist', 3, 923),
   ('One Practice, Multiple Passions', 'one-practice-multiple-passions', 4, 846),
   ('Market Research Made Easy', 'market-research-made-easy', 5, 0)
 ) AS lesson(title,slug,position,seconds)
 WHERE c.slug = 'not-everyones-therapist-review'
   AND NOT EXISTS (SELECT 1 FROM course_lessons l WHERE l.module_id = m.id AND l.slug = lesson.slug);

INSERT INTO lesson_files(lesson_id, media_id, title, storage_path, filename, mime, size_bytes, sort)
SELECT l.id, a.id, a.title, a.url, a.original_name, a.mime, a.size_bytes,
       CASE WHEN a.filename LIKE '%align.pdf' THEN 0 ELSE 1 END
  FROM courses c JOIN course_modules m ON m.course_id = c.id JOIN course_lessons l ON l.module_id = m.id
 CROSS JOIN media_assets a
 WHERE c.slug = 'not-everyones-therapist-review' AND l.slug = 'the-generalist-trap'
   AND a.filename IN ('bc-net-20261130-align.pdf', 'bc-net-20261130-ideal.pdf')
   AND NOT EXISTS (SELECT 1 FROM lesson_files f WHERE f.lesson_id = l.id AND f.storage_path = a.url);

INSERT INTO offers(slug,title,status,pricing_type,amount_cents,currency,checkout_headline,collect_tax,require_terms,terms_url)
SELECT 'not-everyones-therapist-review', 'Not Everyone’s Therapist', 'draft',
       'one_time', 6700, live.currency, 'Four lessons and two downloadable workbooks',
       live.collect_tax, live.require_terms, live.terms_url
  FROM offers live WHERE live.slug = 'therapist-niche-clarity-accelerator'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO offer_products(offer_id,product_id)
SELECT o.id,p.id FROM offers o CROSS JOIN products p
 WHERE o.slug = 'not-everyones-therapist-review' AND p.slug = 'therapist-niche-clarity-accelerator'
ON CONFLICT DO NOTHING;

INSERT INTO offer_bumps(offer_id,product_id,title,description,amount_cents)
SELECT o.id,p.id,'From Profile to Profit: Individual Edition','Printable and fillable digital workbook.',2700
  FROM offers o CROSS JOIN products p
 WHERE o.slug = 'not-everyones-therapist-review' AND p.slug = 'from-profile-to-profit'
ON CONFLICT (offer_id,product_id) DO NOTHING;

INSERT INTO coupons(code,name,amount_off_cents,scope,active)
VALUES ('NET-AUDIT','Not Everyone’s Therapist / Practice Freedom Audit',4000,'offers',false),
       ('NET-EMAIL','Not Everyone’s Therapist / Approved email campaign',4000,'offers',false),
       ('NET-MANYCHAT','Not Everyone’s Therapist / NICHE ManyChat funnel',4000,'offers',false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO coupon_offers(coupon_id,offer_id)
SELECT c.id,o.id FROM coupons c CROSS JOIN offers o
 WHERE c.code IN ('NET-AUDIT','NET-EMAIL','NET-MANYCHAT')
   AND o.slug = 'not-everyones-therapist-review'
ON CONFLICT DO NOTHING;

INSERT INTO offer_checkout_requirements(offer_id,acknowledgments,program_term,included_benefits,obligations_note)
SELECT id, jsonb_build_array(jsonb_build_object(
  'key','internal-team-use-license','version',1,
  'text','I have read and agree to the Internal Group Practice Team-Use License.',
  'linkLabel','Read the Internal Group Practice Team-Use License',
  'linkUrl','/profile-to-profit-group-practice-edition?preview=gpe#license',
  'active',true
)), 'One-time digital purchase', 'Group Practice Edition and Clinician Implementation Pack, each printable and fillable.',
'Owner and legal review required before publication.'
FROM offers WHERE slug = 'from-profile-to-profit-group-practice-edition' AND status = 'draft'
ON CONFLICT (offer_id) DO NOTHING;
