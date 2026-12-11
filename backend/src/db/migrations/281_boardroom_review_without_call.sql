-- Boardroom: application-only enrollment with no sales call (owner, 10 Dec 2026).
--
-- 1. The quarterly option stays drafted in code (BOARDROOM_QUARTERLY_OPTION in
--    content/boardroom.ts) but is INACTIVE pending Yvette's final pricing
--    approval, so it is removed from the stored form's dropdown. Existing
--    submissions are not touched.
-- 2. The four quiz follow-up emails (migration 236) that promised "a fit
--    conversation before an invitation" now describe the personal review.
-- 3. Applicants receive an acknowledgment email on submission, in the owner's
--    wording. It accepts, charges and enrolls nobody.
-- Idempotent: safe to run on a database where 260 already ran.

UPDATE forms f
   SET fields = (
     SELECT jsonb_agg(
              CASE WHEN field->>'key' = 'payment_preference'
                THEN jsonb_set(field, '{options}',
                       $opts$["$18,000 USD — Pay in full.", "I'm interested, but not financially ready to invest."]$opts$::jsonb)
                ELSE field
              END ORDER BY position)
       FROM jsonb_array_elements(f.fields) WITH ORDINALITY AS fields(field, position)
   )
 WHERE f.slug = 'boardroom-application';

UPDATE sequence_emails
   SET body_md = replace(body_md,
         'The next step is an application, followed by a fit conversation before an invitation.',
         'The next step is the application. I personally review every application, and if accepted, you will receive a private invitation with your enrollment next steps. A sales call is not required.')
 WHERE body_md LIKE '%followed by a fit conversation before an invitation.%';

UPDATE sequence_emails
   SET body_md = replace(body_md,
         'The application and fit conversation help us explore that before an invitation.',
         'The application helps us explore that before an invitation. A sales call is not required.')
 WHERE body_md LIKE '%The application and fit conversation help us explore that%';

UPDATE sequence_emails
   SET body_md = replace(body_md,
         'From there, we have a fit conversation before an invitation, so we can understand what you’re working toward and whether this is the right support.',
         'I personally review every application to understand what you’re working toward and whether this is the right support. If accepted, you will receive a private invitation with your enrollment next steps. A sales call is not required.')
 WHERE body_md LIKE '%we have a fit conversation before an invitation%';

DO $migration$
DECLARE
  v_form integer;
  v_automation integer;
BEGIN
  SELECT id INTO v_form FROM forms WHERE slug = 'boardroom-application';
  IF v_form IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM automations WHERE name = 'Boardroom application - applicant acknowledgment (BR262)') THEN RETURN; END IF;

  INSERT INTO automations (name, description, trigger_type, trigger_config, conditions, status)
  VALUES ('Boardroom application - applicant acknowledgment (BR262)',
    'Confirms receipt of a Boardroom application to the applicant. Does not accept, charge or enroll anyone; Yvette reviews every application and sends a private enrollment invitation only to approved applicants.',
    'form_submitted', jsonb_build_object('formId', v_form),
    '{"match":"all","rules":[]}'::jsonb, 'active')
  RETURNING id INTO v_automation;

  INSERT INTO automation_actions (automation_id, action_type, config, sort)
  VALUES (v_automation, 'send_email', jsonb_build_object(
    'subject', 'Thank you for applying to The Boss Clinician Boardroom',
    'bodyMd', E'Hi {{firstName}},\n\nThank you for applying to The Boss Clinician Boardroom.\n\nYour application has been received and will be personally reviewed by Yvette Howard. If your business goals and current stage of ownership align with the Boardroom experience, you will receive an invitation with your next steps for enrollment.\n\nIf additional information is needed, we will contact you through your preferred communication method.\n\nSubmitting an application does not guarantee acceptance or require an investment at this stage. A sales call is not required.\n\nYvette Howard, LCSW\nBoss Clinician',
    'previewText', 'Your application has been received and will be personally reviewed by Yvette Howard.',
    'fromName', '', 'fromEmail', '',
    'topic', 'application_receipt'), 0);
END;
$migration$;
