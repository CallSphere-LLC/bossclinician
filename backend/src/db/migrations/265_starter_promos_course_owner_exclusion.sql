-- Practice Prep emails 15-17 invite people to buy the Private Practice Starter
-- Suite. They already skip buyers of the Starter offer (ownsOfferIds); this
-- also skips anyone holding the Starter course by ANY route - complimentary,
-- manual or a different offer (owner, MSG 21 item 1). services/sequences.ts
-- reads ownsCourseIds. Copy and schedule unchanged; enabling is 266.
-- Equivalent of staging 261 (shared with the Starter work), ordered after 263.
UPDATE sequence_emails e
   SET skip_rules = e.skip_rules || jsonb_build_object('ownsCourseIds', jsonb_build_array(c.id)),
       updated_at = now()
  FROM offers o, courses c
 WHERE o.slug = 'private-practice-starter-suite'
   AND c.slug = o.slug
   AND e.skip_rules->'ownsOfferIds' @> jsonb_build_array(o.id)
   AND e.position IN (15, 16, 17)
   AND e.sequence_id IN (SELECT id FROM email_sequences WHERE slug = 'practice-prep-to-the-club');
