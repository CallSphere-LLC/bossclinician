-- The Club launch (owner approval 10 Dec 2026, thread MSG 21 item 1).
-- Turns the live offer `the-club` into the approved evergreen, self-paced Club,
-- exactly as reviewed in the private checkout preview (admin offer 138):
--   * $997 paid in full, 3 x $366 ($1,098) or 6 x $199 ($1,194). Equal
--     installments, so the ordinary installment_count plan applies and the
--     subscription ends after the final payment (no fixed-total machinery).
--   * Lifetime educational access to The Boss Move, Credential with Confidence,
--     Ramp-Up Rate Formula, Prepare to Profit Journal, Not Everyone's Therapist
--     and From Profile to Profit; certificates as before.
--   * 12 calendar months of Club community (migration 258's access_term_months).
--   * Enrollment agreement (revised pricing PDF, served from /downloads) accepted
--     before payment; installment acknowledgment on payment plans.
-- Replaces staging migrations 251 + 253 + ops/revised-pricing/stage-pricing.sql.
-- No-op where the offer does not exist (CI); old pricing rows kept for history.
DO $mig$
DECLARE
  club_id integer;
  club_room integer;
  community_product integer;
BEGIN
  SELECT id INTO club_id FROM offers WHERE slug = 'the-club' FOR UPDATE;
  IF club_id IS NULL THEN RAISE NOTICE 'offer the-club absent; skipping'; RETURN; END IF;
  SELECT id INTO club_room FROM communities WHERE slug = 'the-club';

  -- 1 . The offer itself (copy from the approved review offer).
  UPDATE offers SET
      title = 'The Boss Clinician Club',
      description = $c$Self-paced business education for clinicians building a private practice. Work through **The Boss Move** signature curriculum at your own pace, with lifetime educational access to the designated materials under the Enrollment Agreement and **12 months of complimentary peer community access**. Eligible alumni may renew community access for **$197 annually**, subject to availability and separate authorization.

## What’s included

- **Supplemental courses and tools** — Credential with Confidence, Not Everyone’s Therapist, Ramp-Up Rate Formula, Prepare to Profit Journal, From Profile to Profit Guide (Individual Edition), First 30 Days Success Planner, and Boss Move Exit Dashboard.
- **Club resource library** — Plug-and-play social media templates, website-building resources, referral outreach templates, and business-building workbooks and worksheets for planning, branding, finances, and credentialing.

Ramp-Up Rate Formula and all designated enrollment bonuses are included with every purchase. Collection artwork illustrates digital materials and community access.

## 5.75 continuing education hours

- **4.0 NBCC clock hours** — Profitable Private Practices: Training for Clinically-Aligned Private Practices (The Boss Move).
- **1.75 NBCC clock hours** — Credentialing with Confidence: Insurance Enrollment and Ethical Billing for Mental Health Therapists.

Complete each approved course’s training, assessment, and evaluation to receive its individual certificate. Boss Clinician, LLC is an NBCC Approved Continuing Education Provider (ACEP No. 7998) and is responsible for its programs. Check acceptance with your licensing board. [Continuing education policies](https://www.bossclinician.com/continuing-education-boss-clinician).$c$,
      checkout_headline = $c$The Boss Clinician Club$c$,
      thumbnail_url = $c$https://www.bossclinician.com/uploads/6d8e3a6b30819baf.png$c$,
      welcome_next_steps = $c$Start in The Boss Move with the First 30 Days Success Planner. Your Club educational materials are in My Library. Your complimentary peer community access runs for 12 months from enrollment.$c$,
      send_welcome_email = true,
      includes_certificate = true,
      pricing_type = 'one_time',
      amount_cents = 99700,
      access_expires_after_days = NULL,
      base_price_active = false,
      internal_title = 'Boss Clinician Club — Evergreen Self-Paced ($997 / 3 x $366 / 6 x $199)',
      updated_at = now()
   WHERE id = club_id;

  -- 2 . Pricing: retire every active option, then the three approved ones.
  UPDATE offer_pricing_options SET active = false, recommended = false, updated_at = now()
   WHERE offer_id = club_id AND active
     AND (amount_cents, pricing_type, coalesce(installment_count,0)) NOT IN
         ((99700,'one_time',0),(36600,'payment_plan',3),(19900,'payment_plan',6));
  INSERT INTO offer_pricing_options (offer_id,label,pricing_type,amount_cents,currency,interval,interval_count,
                                     installment_count,trial_days,recommended,active,sort,includes_certificate,deposit_cents)
  SELECT club_id, x.label, x.ptype, x.amount, 'usd', x.iv, 1, x.n, 0, x.rec, true, x.sort, true, 0
    FROM (VALUES ('Pay in Full','one_time',99700,NULL::text,NULL::int,true,0),
                 ('Three Monthly Payments','payment_plan',36600,'month',3,false,1),
                 ('Six Monthly Payments','payment_plan',19900,'month',6,false,2)) AS x(label,ptype,amount,iv,n,rec,sort)
   WHERE NOT EXISTS (SELECT 1 FROM offer_pricing_options p WHERE p.offer_id = club_id AND p.active
                        AND p.amount_cents = x.amount AND p.pricing_type = x.ptype
                        AND coalesce(p.installment_count,0) = coalesce(x.n,0));
  IF (SELECT count(*) FROM offer_pricing_options WHERE offer_id = club_id AND active) <> 3 THEN
    RAISE EXCEPTION 'the-club must end with exactly 3 active pricing options';
  END IF;

  -- 3 . The Club community as a 12-month entitlement.
  IF club_room IS NOT NULL THEN
    INSERT INTO products (slug, title, subtitle, description, kind, community_id, status, sort)
    SELECT 'the-club-community', 'The Club Community', '12 months of Club peer community access',
           'Peer interaction and educational discussion with other Club members for twelve consecutive months from enrollment. It does not include coaching, clinical supervision or individualized advice.',
           'community', club_room, 'published', 0
     WHERE NOT EXISTS (SELECT 1 FROM products WHERE slug = 'the-club-community');
    SELECT id INTO community_product FROM products WHERE slug = 'the-club-community';

    -- A community product makes the room "sold" (services/access.ts). Keep the
    -- people already inside: open 'free' seats become 'manual' (stand on their own),
    -- and current Boss Move holders get 12 months like a new enrollee.
    UPDATE community_memberships SET source = 'manual'
     WHERE community_id = club_room AND source = 'free';
    INSERT INTO access_grants (member_id, product_id, offer_id, source, status, granted_at, expires_at)
    SELECT DISTINCT ON (g.member_id) g.member_id, community_product, g.offer_id, 'manual', 'active', now(), now() + interval '12 months'
      FROM access_grants g JOIN products bm ON bm.id = g.product_id AND bm.slug = 'the-boss-move'
     WHERE g.status = 'active' AND (g.expires_at IS NULL OR g.expires_at > now())
    ON CONFLICT (member_id, product_id) DO NOTHING;
  END IF;

  -- 4 . What enrollment grants.
  INSERT INTO offer_products (offer_id, product_id, sort, access_term_months)
  SELECT club_id, p.id, x.sort, x.months
    FROM (VALUES ('the-boss-move',0,NULL::int),('credential-with-confidence',1,NULL),
                 ('ramp-up-rate-formula',2,NULL),('prepare-to-profit-journal',3,NULL),
                 ('therapist-niche-clarity-accelerator',4,NULL),('from-profile-to-profit',5,NULL),
                 ('the-club-community',6,12)) AS x(slug,sort,months)
    JOIN products p ON p.slug = x.slug
  ON CONFLICT (offer_id, product_id) DO UPDATE SET sort = EXCLUDED.sort, access_term_months = EXCLUDED.access_term_months;

  -- 4b . The enrollment agreement as a signed contract before payment, exactly as
  --      on the approved review offer: the revised-pricing PDF, matched by its
  --      sha256 (same file as /downloads/club-enrollment-agreement-revised-pricing.pdf).
  IF to_regclass('public.participant_contracts') IS NOT NULL THEN
    INSERT INTO offer_contracts (offer_id, contract_id, required_before_payment)
    SELECT club_id, pc.id, true
      FROM participant_contracts pc
     WHERE pc.pdf_sha256 = 'd06096c34be35c9823ab3a9c08ec593955a111d9d5016edd9a16c5785b162e20'
       AND NOT EXISTS (SELECT 1 FROM offer_contracts oc WHERE oc.offer_id = club_id AND oc.contract_id = pc.id)
     ORDER BY pc.id LIMIT 1;
    UPDATE offer_contracts oc SET required_before_payment = true
      FROM participant_contracts pc
     WHERE oc.offer_id = club_id AND oc.contract_id = pc.id
       AND pc.pdf_sha256 = 'd06096c34be35c9823ab3a9c08ec593955a111d9d5016edd9a16c5785b162e20';
  END IF;

  -- 5 . Checkout requirements: agreement accepted before payment.
  INSERT INTO offer_checkout_requirements (offer_id) VALUES (club_id) ON CONFLICT (offer_id) DO NOTHING;
  UPDATE offer_checkout_requirements SET
      program_term = $c$Self-paced education with lifetime access to designated materials for as long as Boss Clinician maintains and makes them available, subject to the Enrollment Agreement. Includes 12 months of complimentary peer community access from the date educational access is first granted.$c$,
      term_months = NULL,
      refund_terms = $c$Enrollment payments are nonrefundable except as required by applicable law or expressly authorized in writing by Boss Clinician, LLC.$c$,
      refund_window_days = NULL,
      refund_deadline_time_zone = NULL,
      obligations_note = $c$Installment options are fixed educational purchases. Remaining installments stay payable if you stop participating, subject to applicable law. Charges stop after your final scheduled payment. Eligible alumni may choose optional community renewal for $197 annually, subject to availability and separate authorization.$c$,
      acknowledgments = $c$[{"key": "club-agreement-2026-12", "text": "I have read and accept the Boss Clinician Club Educational Program Enrollment Agreement, including the nonrefundable enrollment policy, the 12-month community term, and the limits of lifetime educational access.", "active": true, "linkUrl": "/downloads/club-enrollment-agreement-revised-pricing.pdf", "version": 2, "linkLabel": "Educational Program Enrollment Agreement (PDF)"}, {"key": "club-installments-2026-12", "text": "I understand that the selected installment plan is a fixed educational purchase: three monthly payments of $366 ($1,098 total) or six monthly payments of $199 ($1,194 total). Remaining payments stay payable if I stop participating, subject to applicable law. Billing stops after the final scheduled payment.", "active": true, "linkUrl": "", "version": 2, "appliesTo": "payment_plan", "linkLabel": ""}]$c$::jsonb,
      updated_at = now()
   WHERE offer_id = club_id;
END
$mig$;
