-- Owner approval, December 1. Keep the same products, checkout URLs, and grants.
ALTER TABLE products ADD COLUMN IF NOT EXISTS legacy_downloads_cutoff_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM courses c JOIN course_modules m ON m.course_id=c.id
    JOIN course_lessons l ON l.module_id=m.id AND l.published
    JOIN lesson_files f ON f.lesson_id=l.id
    WHERE c.slug='private-practice-protection-pack-2027-review'
    GROUP BY c.id HAVING count(f.id)=57 AND count(DISTINCT m.id)=7
  ) OR NOT EXISTS (
    SELECT 1 FROM course_lessons l JOIN course_modules m ON m.id=l.module_id
    JOIN courses c ON c.id=m.course_id
    WHERE c.slug='not-everyones-therapist-review'
      AND l.slug='market-research-made-easy' AND l.video_url LIKE 'protected:%'
  ) THEN
    -- Fresh development DBs do not have the owner's uploaded video. Live
    -- deployment checks the full source data before applying this migration.
    RETURN;
  END IF;

  UPDATE products p SET course_id=c.id,title='Private Practice Protection Pack',
    subtitle='2027 Expanded Edition',thumbnail_url=c.image,updated_at=now(),
    legacy_downloads_cutoff_at=COALESCE(p.legacy_downloads_cutoff_at,now())
  FROM courses c WHERE c.slug='private-practice-protection-pack-2027-review'
    AND p.slug='private-practice-protection-pack' AND p.kind='download';

  UPDATE products p SET course_id=c.id,thumbnail_url=c.image,updated_at=now()
  FROM courses c WHERE c.slug='not-everyones-therapist-review'
    AND p.slug='therapist-niche-clarity-accelerator' AND p.kind='download';

  UPDATE courses c SET title='Private Practice Protection Pack',
    subtitle='2027 Expanded Edition',description=d.description,image=d.image,
    price_text='',price_cents=19700
  FROM courses d WHERE c.slug='private-practice-protection-pack'
    AND d.slug='private-practice-protection-pack-2027-review';
  UPDATE courses c SET image=d.image,price_text='$67',price_cents=6700,
    url='/not-everyones-therapist',
    subtitle='Four self-paced lessons with two implementation workbooks'
  FROM courses d WHERE c.slug='therapist-niche-clarity-accelerator'
    AND d.slug='not-everyones-therapist-review';

  UPDATE offers o SET title=d.title,amount_cents=d.amount_cents,thumbnail_url=d.thumbnail_url,
    checkout_headline=d.checkout_headline,sales_end_at=NULL,show_countdown=false,updated_at=now()
  FROM offers d WHERE o.slug='private-practice-protection-pack' AND o.status='published'
    AND d.slug='private-practice-protection-pack-2027-intro-review' AND d.amount_cents=19700;
  UPDATE offers o SET title=d.title,amount_cents=d.amount_cents,thumbnail_url=d.thumbnail_url,
    checkout_headline=d.checkout_headline,sales_end_at=NULL,show_countdown=false,updated_at=now()
  FROM offers d WHERE o.slug='therapist-niche-clarity-accelerator' AND o.status='published'
    AND d.slug='not-everyones-therapist-review' AND d.amount_cents=6700;

  INSERT INTO offer_checkout_requirements(offer_id,acknowledgments,program_term,included_benefits)
  SELECT o.id, jsonb_build_array(jsonb_build_object(
    'key','protection-pack-terms','version',1,'active',true,
    'text','I have read and agree to the Refund Policy, Legal Disclaimers & Terms of Use.',
    'linkLabel','Read the Refund Policy, Legal Disclaimers & Terms of Use',
    'linkUrl','/courses/private-practice-protection-pack#protection-pack-terms'
  )), 'One-time purchase','Private Practice Protection Pack - 2027 Expanded Edition'
  FROM offers o WHERE o.slug='private-practice-protection-pack'
  ON CONFLICT (offer_id) DO UPDATE SET acknowledgments=EXCLUDED.acknowledgments,
    program_term=EXCLUDED.program_term,included_benefits=EXCLUDED.included_benefits,updated_at=now();

  INSERT INTO offer_bumps(offer_id,product_id,title,description,amount_cents)
  SELECT live.id,b.product_id,b.title,b.description,b.amount_cents
  FROM offers live CROSS JOIN offers draft JOIN offer_bumps b ON b.offer_id=draft.id
  WHERE live.slug='therapist-niche-clarity-accelerator' AND draft.slug='not-everyones-therapist-review'
  ON CONFLICT (offer_id,product_id) DO UPDATE SET title=EXCLUDED.title,
    description=EXCLUDED.description,amount_cents=EXCLUDED.amount_cents;

  INSERT INTO coupon_offers(coupon_id,offer_id)
  SELECT c.id,o.id FROM coupons c CROSS JOIN offers o
  WHERE c.code='NET-MANYCHAT' AND o.slug='therapist-niche-clarity-accelerator'
  ON CONFLICT DO NOTHING;
  UPDATE coupons SET active=true,starts_at=NULL,expires_at=NULL
  WHERE code='NET-MANYCHAT' AND amount_off_cents=4000;

  UPDATE course_lessons l SET published=true,updated_at=now()
  FROM course_modules m JOIN courses c ON c.id=m.course_id
  WHERE l.module_id=m.id AND (
    (c.slug='not-everyones-therapist-review' AND l.slug='market-research-made-easy')
    OR (c.slug IN ('the-practice-elevation','the-board-room') AND l.slug IN (
      'not-everyones-therapist-the-generalist-trap','not-everyones-therapist-inside-your-ideal-clients-mind',
      'not-everyones-therapist-become-the-go-to-therapist','not-everyones-therapist-one-practice-multiple-passions'
    ))
  );

  -- Keep members' original lesson URLs and associated progress.
  UPDATE course_lessons l SET title='Not Everyone''s Therapist',updated_at=now(),
    body_md='The updated training and its two workbooks are in this module. Start with [The Generalist Trap](/library/'||
       c.slug||'/lessons/not-everyones-therapist-the-generalist-trap), then continue through the rest of the training.'
  FROM course_modules m JOIN courses c ON c.id=m.course_id
  WHERE l.module_id=m.id AND l.slug='niche-clarity-accelerator'
    AND c.slug IN ('the-practice-elevation','the-board-room');

  INSERT INTO course_lessons(module_id,title,slug,sort,content_type,video_url,video_duration_seconds,duration_minutes,published)
  SELECT m.id,bonus.title,'not-everyones-therapist-market-research-made-easy',105,
    bonus.content_type,bonus.video_url,bonus.video_duration_seconds,bonus.duration_minutes,true
  FROM course_modules m JOIN courses c ON c.id=m.course_id
  JOIN course_lessons original ON original.module_id=m.id AND original.slug='niche-clarity-accelerator'
  CROSS JOIN course_lessons bonus JOIN course_modules bm ON bm.id=bonus.module_id
   JOIN courses bc ON bc.id=bm.course_id
  WHERE c.slug IN ('the-practice-elevation','the-board-room') AND bc.slug='not-everyones-therapist-review'
    AND bonus.slug='market-research-made-easy'
    AND NOT EXISTS (SELECT 1 FROM course_lessons old WHERE old.module_id=m.id
      AND old.slug='not-everyones-therapist-market-research-made-easy');
END $$;
