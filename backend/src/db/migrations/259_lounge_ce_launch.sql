-- Owner-approved Lounge benefits. Keep each tier's course grants distinct from
-- standalone purchases so subscription expiry cannot revoke an independent order.
DO $$
DECLARE
  tier record;
  benefit record;
  target_product integer;
  target_offer integer;
  old_checkout text;
  welcome record;
  anchor text;
  section text;
  heading constant text := 'Your Included Trainings and Client Growth Resources';
  intro constant text := 'Your active Lounge membership includes Audit Proof Your Practice and Credentialing with Confidence. You can earn a combined 3.25 NBCC continuing education hours upon successfully completing both trainings and their individual post-test and evaluation requirements. Access both trainings through your member library and confirm credit acceptance with your licensing board.';
  resources constant text := 'Inside the Practice Elevation curriculum, you''ll also find:';
  closing constant text := 'Use these resources to strengthen your professional profile, clarify whom you serve and prepare for conversations with prospective clients.';
  checkout constant text := $copy$
- **From Profile to Profit Guide — Individual Edition.** Refine your directory profile with the fillable or printable guide.
- **Ideal Client Identifier and Client Consultation Call Script.** Clarify whom you serve and prepare for prospective client conversations.
- **Audit Proof Your Practice — 1.5 NBCC CE hours.** Watch the full training, pass the post-test with at least 75%, and submit the evaluation. Confirm acceptance toward ethics requirements with your licensing board.
- **Credentialing with Confidence — 1.75 NBCC clock hours.** Watch both videos in full, score at least 80% on the 15-question post-test, and submit the evaluation.

Complete both trainings and their requirements to earn a combined 3.25 NBCC continuing education hours. Confirm credit acceptance with your licensing board.

![NBCC Approved Continuing Education Provider logo](/images/nbcc/acep-logo.png)

Boss Clinician, LLC has been approved by NBCC as an Approved Continuing Education Provider, ACEP No. 7998. Programs that do not qualify for NBCC credit are clearly identified. Boss Clinician, LLC is solely responsible for all aspects of the programs.
$copy$;
BEGIN
  -- CI and fresh installations run migrations before importing the catalog.
  -- Only activate the coordinated release when both imported courses exist.
  IF (SELECT count(*) FROM courses
       WHERE slug IN ('audit-proof-your-practice-on-demand', 'credential-with-confidence')) <> 2 THEN
    RETURN;
  END IF;

  FOR tier IN
    SELECT * FROM (VALUES
      ('the-lounge', 'member', 'the-lounge-purchase'),
      ('the-lounge-vip', 'vip', 'the-lounge-vip')
    ) AS t(offer_slug, tier_slug, sequence_slug)
  LOOP
    SELECT id, description INTO target_offer, old_checkout
      FROM offers WHERE slug = tier.offer_slug FOR UPDATE;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;
    FOR benefit IN
      SELECT * FROM (VALUES
        ('audit-proof-ce', 'audit-proof-your-practice-on-demand'),
        ('credentialing-ce', 'credential-with-confidence')
      ) AS b(product_suffix, course_slug)
    LOOP
      INSERT INTO products (slug, title, kind, course_id, status)
      SELECT 'lounge-' || tier.tier_slug || '-' || benefit.product_suffix,
             c.title, 'course', c.id, 'draft'
        FROM courses c WHERE c.slug = benefit.course_slug
      ON CONFLICT (slug) DO NOTHING;

      SELECT p.id INTO STRICT target_product
        FROM products p JOIN courses c ON c.id = p.course_id
       WHERE p.slug = 'lounge-' || tier.tier_slug || '-' || benefit.product_suffix
         AND c.slug = benefit.course_slug AND p.kind = 'course';

      INSERT INTO offer_products(offer_id,product_id,sort)
      VALUES (target_offer, target_product, 90)
      ON CONFLICT (offer_id,product_id) DO NOTHING;

      -- The Practice Elevation grant carries the existing membership's order,
      -- subscription and expiry. Existing standalone grants are left intact.
      INSERT INTO access_grants
        (member_id,product_id,offer_id,order_id,subscription_id,source,status,granted_at,expires_at)
      SELECT g.member_id,target_product,g.offer_id,g.order_id,g.subscription_id,
             g.source,g.status,g.granted_at,g.expires_at
        FROM access_grants g JOIN products p ON p.id=g.product_id
       WHERE g.offer_id=target_offer AND p.slug='the-practice-elevation'
         AND g.status='active' AND (g.expires_at IS NULL OR g.expires_at > now())
      ON CONFLICT (member_id,product_id) DO NOTHING;
    END LOOP;
    DELETE FROM offer_products op USING products p
     WHERE op.offer_id = target_offer AND op.product_id = p.id
       AND p.slug = 'credential-with-confidence';

    IF position('Credentialing with Confidence' IN old_checkout) = 0 THEN
      UPDATE offers SET description = rtrim(description) || E'\n\n' || trim(checkout),
                        updated_at = now()
       WHERE id = target_offer;
    END IF;

    SELECT e.id, e.body_md INTO welcome
      FROM sequence_emails e JOIN email_sequences s ON s.id=e.sequence_id
     WHERE s.slug=tier.sequence_slug AND e.position=1 FOR UPDATE OF e;
    IF FOUND AND position(heading IN welcome.body_md) = 0 THEN
      IF welcome.body_md LIKE '<!--bc:rich-email-->%' THEN
        anchor := '<p>Excited to support you,</p>';
        section := '<p><strong>' || heading || '</strong></p><p>' || intro ||
          '</p><p>' || resources || '</p><ul><li>From Profile to Profit Guide — Individual Edition</li>' ||
          '<li>Ideal Client Identifier</li><li>Client Consultation Call Script</li></ul><p>' || closing || '</p>';
      ELSE
        anchor := 'Let’s grow your practice with intention.';
        section := '**' || heading || '**' || E'\n\n' || intro || E'\n\n' ||
          resources || E'\n\n- From Profile to Profit Guide — Individual Edition\n- Ideal Client Identifier\n- Client Consultation Call Script\n\n' ||
          closing || E'\n\n';
      END IF;
      IF position(anchor IN welcome.body_md) = 0 THEN
        RAISE EXCEPTION 'Expected Lounge welcome insertion point is missing for %', tier.sequence_slug;
      END IF;
      UPDATE sequence_emails SET body_md=replace(body_md,anchor,section || anchor),updated_at=now()
       WHERE id=welcome.id;
    END IF;
  END LOOP;
END $$;

UPDATE course_lessons l SET watch_rule='required', updated_at=now()
  FROM course_modules m JOIN courses c ON c.id=m.course_id
 WHERE l.module_id=m.id AND c.slug='credential-with-confidence'
   AND l.id IN (21,22) AND l.published AND l.content_type='video' AND l.watch_rule<>'required';
