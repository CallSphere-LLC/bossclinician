-- The Club launch: every enrollee now receives the Ramp-Up Rate Formula, so the
-- 14-day "training registration bonus" deadline reminders (C1-C3) are retired.
-- The reminder sender (services/clubBonus.ts) checks only that the SEQUENCE is
-- active, so the disabled rows alone would not stop it: pause the sequence and
-- end any open subscription. Rows are kept for history. No-op if absent.
UPDATE email_sequences SET status = 'paused', updated_at = now()
 WHERE slug = 'club-bonus-reminders' AND status <> 'paused';
UPDATE sequence_emails e SET enabled = false, updated_at = now()
  FROM email_sequences s
 WHERE s.id = e.sequence_id AND s.slug = 'club-bonus-reminders' AND e.enabled;
UPDATE sequence_subscriptions ss
   SET status = 'exited', exit_reason = 'Club bonus deadline retired', next_send_at = NULL, updated_at = now()
  FROM email_sequences s
 WHERE s.id = ss.sequence_id AND s.slug = 'club-bonus-reminders' AND ss.status IN ('active','paused');
