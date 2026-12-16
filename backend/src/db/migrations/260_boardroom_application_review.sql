-- Update the Boardroom application without changing existing submissions.
UPDATE forms f
   SET fields = (
     SELECT jsonb_agg(
              CASE WHEN field->>'key' = 'payment_preference'
                THEN $field${"key": "payment_preference", "label": "If invited to join The Boardroom, which investment option are you prepared to move forward with?", "type": "select", "required": true, "options": ["$18,000 USD — Pay in full.", "Four quarterly payments of $5,000 USD — $20,000 total.", "I'm interested, but not financially ready to invest."]}$field$::jsonb
                ELSE field
              END ORDER BY position
            )
       FROM jsonb_array_elements(f.fields) WITH ORDINALITY AS fields(field, position)
      WHERE field->>'key' <> 'application_acknowledgment'
   ) || jsonb_build_array($field${"key": "application_acknowledgment", "label": "I understand that The Boardroom is a 12-month commitment and that submitting this application does not guarantee acceptance or obligate me to make a payment.", "type": "checkbox", "required": true}$field$::jsonb),
       success_message = $message$Your application has been received and will be personally reviewed by Yvette Howard. If your business goals and current stage of ownership align with the Boardroom experience, you will receive an invitation with your next steps for enrollment. If additional information is needed, we will contact you through your preferred communication method. Submitting an application does not guarantee acceptance or require an investment at this stage.$message$,
       post_action = 'message',
       redirect_url = ''
 WHERE f.slug = 'boardroom-application';
