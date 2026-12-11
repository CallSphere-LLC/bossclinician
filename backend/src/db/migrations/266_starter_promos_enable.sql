-- Turn on Practice Prep emails 15-17 (Starter Suite promotions) once the
-- ownership exclusion (265) is in place. Owner: content approved, activate once
-- the exclusion is verified, never delay the Club for it. FALLBACK: delete this
-- one file before release to ship the Club with the three emails OFF.
UPDATE sequence_emails e SET enabled = true, updated_at = now()
  FROM email_sequences s
 WHERE s.id = e.sequence_id AND s.slug = 'practice-prep-to-the-club'
   AND e.position IN (15, 16, 17)
   AND e.skip_rules ? 'ownsCourseIds'
   AND NOT e.enabled;
