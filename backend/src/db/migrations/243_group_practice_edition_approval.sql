-- Owner approval, December 1 (5:18 PM Pacific): publish From Profile to Profit:
-- Group Practice Edition at $97, one-time, for ongoing purchase. Touches only
-- that offer, its product, its checkout requirements and the Boardroom lesson
-- that already delivers the same four files. No price is written here, and no
-- other offer, coupon or grant is read or changed.
--
-- One statement, so it is all or nothing wherever it is run. Running it again
-- changes nothing, including updated_at.
DO $migration$
DECLARE
  v_offer    offers%ROWTYPE;
  v_product  products%ROWTYPE;
  v_lesson   integer;
  v_license  CONSTANT text := '/profile-to-profit-group-practice-edition#license';
  v_notice   CONSTANT text := $gpe$Your use of these files is governed by the Internal Group Practice Team-Use License, version 1. The complete license follows and is also published at https://www.bossclinician.com/profile-to-profit-group-practice-edition#license

INTERNAL GROUP PRACTICE TEAM-USE LICENSE (VERSION 1)

Copyright © 2026 Boss Clinician, LLC. All rights reserved.

Upon lawful purchase or authorized Boardroom access, Boss Clinician, LLC grants the original purchasing practice owner a limited, non-exclusive, non-transferable license to use the materials within one group practice organization for its own internal business operations. No ownership of copyright or other intellectual property is transferred.

Permitted use: The owner may use the Group Practice Edition for internal planning and implementation. The owner may reproduce and distribute the designated Clinician Implementation Pack, including its worksheets, to clinicians and authorized staff working within that same organization for internal use. Team members may complete, customize their answers and reuse the worksheets for that practice. Preserve copyright and attribution notices. Internal use does not require individual clinician purchases.

Restrictions: Do not resell, sublicense, share with unrelated businesses, publish to public websites or external resource libraries, remove copyright notices, rebrand the source materials as your own educational products, or use the materials to provide paid external training or consulting without written permission. The complete owner guide is for the purchasing owner and authorized internal leadership, not for external distribution. Separate organizations require separate licenses unless expressly authorized in writing.

Duration: Standalone purchasers may continue to use lawfully downloaded materials within the original organization, subject to these restrictions. Boardroom portal access lasts while membership is active; previously lawfully downloaded copies may continue to be used internally by the original practice under this license, without ongoing portal access or entitlement to updates. Refund or other lawful revocation terminates the license to the extent permitted by applicable law; discontinue use and delete distributed copies where reasonably practicable. This license does not limit nonwaivable statutory rights.

Questions or additional organizational licensing: support@bossclinician.com.$gpe$;
BEGIN
  SELECT * INTO v_offer FROM offers WHERE slug = 'from-profile-to-profit-group-practice-edition';
  IF NOT FOUND THEN
    -- A fresh development or CI database: the offer was created on production
    -- from the admin, never by a migration. Nothing to publish.
    RETURN;
  END IF;

  -- Everything below is what the owner approved. If production no longer looks
  -- like that, stop the release instead of publishing something else.
  IF v_offer.status NOT IN ('draft', 'published') OR v_offer.pricing_type <> 'one_time'
     OR v_offer.amount_cents <> 9700 OR lower(v_offer.currency) <> 'usd' THEN
    RAISE EXCEPTION 'Group Practice Edition offer is not the approved $97 one-time offer (status %, type %, amount %)',
      v_offer.status, v_offer.pricing_type, v_offer.amount_cents;
  END IF;
  IF (SELECT count(*) FROM offer_products WHERE offer_id = v_offer.id) <> 1 THEN
    RAISE EXCEPTION 'Group Practice Edition offer must deliver exactly one product';
  END IF;
  SELECT p.* INTO v_product FROM offer_products op JOIN products p ON p.id = op.product_id
   WHERE op.offer_id = v_offer.id;
  IF v_product.slug <> 'from-profile-to-profit-group-practice-edition' OR v_product.kind <> 'download'
     OR v_product.status NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'Group Practice Edition product is not the expected download (slug %, kind %, status %)',
      v_product.slug, v_product.kind, v_product.status;
  END IF;
  -- Both workbooks, each fillable and printable: four PDFs.
  IF (SELECT count(*) FROM product_files WHERE product_id = v_product.id) <> 4
     OR (SELECT count(*) FROM product_files WHERE product_id = v_product.id
          AND mime = 'application/pdf' AND filename LIKE '%-fillable.pdf') <> 2
     OR (SELECT count(*) FROM product_files WHERE product_id = v_product.id
          AND mime = 'application/pdf' AND filename LIKE '%-printable.pdf') <> 2 THEN
    RAISE EXCEPTION 'Group Practice Edition must deliver four PDFs: two fillable and two printable';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM offer_checkout_requirements r
     WHERE r.offer_id = v_offer.id
       AND r.acknowledgments @> '[{"key":"internal-team-use-license","version":1,"active":true}]'::jsonb
  ) THEN
    RAISE EXCEPTION 'Group Practice Edition checkout has no active version 1 license acknowledgment';
  END IF;
  -- Complimentary Boardroom access: the published Executive Resources lesson
  -- carries the same four files, so a member is never sent to buy them.
  SELECT l.id INTO v_lesson
    FROM courses c JOIN course_modules m ON m.course_id = c.id
    JOIN course_lessons l ON l.module_id = m.id
   WHERE c.slug = 'the-board-room' AND l.slug = 'executive-resources' AND l.published;
  IF v_lesson IS NULL OR (
    SELECT count(DISTINCT f.storage_path) FROM lesson_files f
      JOIN product_files pf ON pf.storage_path = f.storage_path AND pf.product_id = v_product.id
     WHERE f.lesson_id = v_lesson
  ) <> 4 THEN
    RAISE EXCEPTION 'Boardroom Executive Resources does not carry the four Group Practice Edition files';
  END IF;

  -- The delivered resources carry the complete license (the library shows a
  -- download product's instructions above its files, as plain text).
  UPDATE products SET status = 'published', instructions = v_notice, updated_at = now()
   WHERE id = v_product.id AND (status <> 'published' OR instructions IS DISTINCT FROM v_notice);

  -- Evergreen: no end date and no countdown. The site's standard terms box, as
  -- on every other published download offer, beside the license acknowledgment.
  UPDATE offers SET status = 'published', require_terms = true, terms_url = '/terms',
         sales_end_at = NULL, show_countdown = false, updated_at = now()
   WHERE id = v_offer.id
     AND (status <> 'published' OR NOT require_terms OR terms_url IS DISTINCT FROM '/terms'
          OR sales_end_at IS NOT NULL OR show_countdown);

  -- The license link leaves the owner preview for the public page, and the
  -- review note stops showing to buyers. The box's wording, version and
  -- required state stay exactly as approved.
  UPDATE offer_checkout_requirements r
     SET acknowledgments = (
           SELECT jsonb_agg(CASE WHEN item->>'key' = 'internal-team-use-license'
                                 THEN jsonb_set(item, '{linkUrl}', to_jsonb(v_license))
                                 ELSE item END ORDER BY ord)
             FROM jsonb_array_elements(r.acknowledgments) WITH ORDINALITY AS box(item, ord)),
         obligations_note = '', updated_at = now()
   WHERE r.offer_id = v_offer.id
     AND (r.obligations_note <> '' OR EXISTS (
           SELECT 1 FROM jsonb_array_elements(r.acknowledgments) AS item
            WHERE item->>'key' = 'internal-team-use-license' AND item->>'linkUrl' IS DISTINCT FROM v_license));

  -- Boardroom members receive the files under the same license.
  UPDATE course_lessons
     SET body_md = body_md || E'\n\n**License:** Your use of these files is governed by the '
           || '[Internal Group Practice Team-Use License](' || v_license || '), version 1.',
         updated_at = now()
   WHERE id = v_lesson AND position(v_license in body_md) = 0;
END
$migration$;
