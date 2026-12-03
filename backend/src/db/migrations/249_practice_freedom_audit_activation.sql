-- Owner approval, December 2 (sheet row 264): switch on the Practice Freedom
-- Audit follow-up. The form's `published` flag turns on the optional emailed
-- copy of the results (Email 1); the sequence's 'active' status lets new
-- consenting completions enrol in Emails 2-3. The public page and the Resource
-- Hub card are switched on in the same release (frontend flags).
--
-- Touches only the audit form and its own sequence, matched by slug. On a fresh
-- development or CI database neither row exists, so this changes nothing.
-- Running it again changes nothing.
UPDATE forms
   SET published = true, updated_at = now()
 WHERE slug = 'practice-freedom-audit'
   AND NOT published;

UPDATE email_sequences
   SET status = 'active', updated_at = now()
 WHERE slug = 'practice-freedom-audit-followup'
   AND status = 'draft';
