-- Match the three existing Starter Suite promotions without changing their copy or schedule.
UPDATE sequence_emails e
   SET skip_rules = e.skip_rules || jsonb_build_object('ownsCourseIds', jsonb_build_array(c.id)),
       updated_at = now()
  FROM offers o, courses c
 WHERE o.slug = 'private-practice-starter-suite'
   AND c.slug = o.slug
   AND e.skip_rules->'ownsOfferIds' @> jsonb_build_array(o.id)
   AND e.position IN (15, 16, 17)
   AND e.sequence_id IN (
     SELECT id FROM email_sequences WHERE slug = 'practice-prep-to-the-club'
   );
