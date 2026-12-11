-- Audit Proof Your Practice: new branded mockup (Yvette, 2026-12-11 email, section 4).
-- Replaces the old Kajabi poster artwork (/uploads/landing-audit-proof-on-demand-poster.png)
-- wherever the training is shown: catalog card, sales page, member course player
-- (courses.image), module card, library/checkout product image (products), and the
-- checkout offer image (offers, only where none is set). Static files ship with the
-- frontend build: /images/audit-proof/audit-proof-mockup-20261211.webp (1448x1086)
-- and -800.webp (800x600). Keyed by slug / kajabi_id, never by id. Idempotent.
-- Lesson thumbnails (course_lessons.thumbnail_url) are not read by any member/public
-- route (admin curriculum/preview only, not the player poster); updated for consistency.
-- No content, CE, certificate, price or access columns are touched.
BEGIN;

UPDATE courses
   SET image = '/images/audit-proof/audit-proof-mockup-20261211.webp', updated_at = now()
 WHERE slug = 'audit-proof-your-practice-on-demand'
   AND image IS DISTINCT FROM '/images/audit-proof/audit-proof-mockup-20261211.webp';

UPDATE course_modules m
   SET image_url = '/images/audit-proof/audit-proof-mockup-20261211.webp', updated_at = now()
  FROM courses c
 WHERE c.id = m.course_id
   AND c.slug = 'audit-proof-your-practice-on-demand'
   AND m.kajabi_id = 'landing:on-demand-audit-your-private-practice:module'
   AND m.image_url IS DISTINCT FROM '/images/audit-proof/audit-proof-mockup-20261211.webp';

UPDATE products
   SET thumbnail_url = '/images/audit-proof/audit-proof-mockup-20261211-800.webp', updated_at = now()
 WHERE slug IN ('audit-proof-your-practice-on-demand', 'lounge-member-audit-proof-ce', 'lounge-vip-audit-proof-ce')
   AND (thumbnail_url IS NULL OR thumbnail_url IN ('', '/uploads/landing-audit-proof-on-demand-poster.png'));

UPDATE offers
   SET thumbnail_url = '/images/audit-proof/audit-proof-mockup-20261211-800.webp', updated_at = now()
 WHERE slug IN ('audit-proof-your-practice-on-demand-free', 'audit-proof-on-demand', 'audit-proof-on-demand-educational',
                'protect-your-practice-training', 'protect-your-practice-training-educational')
   AND (thumbnail_url IS NULL OR thumbnail_url IN ('', '/uploads/landing-audit-proof-on-demand-poster.png'));

UPDATE course_lessons l
   SET thumbnail_url = '/images/audit-proof/audit-proof-mockup-20261211-800.webp'
  FROM course_modules m, courses c
 WHERE l.module_id = m.id AND m.course_id = c.id
   AND c.slug = 'audit-proof-your-practice-on-demand'
   AND l.thumbnail_url = '/uploads/landing-audit-proof-on-demand-poster.png';

COMMIT;
