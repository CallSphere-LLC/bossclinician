-- Boardroom pricing (owner approval, 11 Dec 2026, email section 3).
--
--   * $18,000 paid in full: the offer's own one-time price.
--   * Four quarterly payments of $5,000 ($20,000 total): first payment at
--     enrollment, then every three months. Equal installments, so the ordinary
--     installment_count plan applies: checkout sets cancel_at on the Stripe
--     subscription after the 4th charge, so billing ends automatically.
--   * The old 4 x $3,000 ($12,000) option is retired, kept for history.
--   * The application dropdown offers both options plus "not financially ready".
--     The price stays out of the public page, meta and JSON-LD (frontend).
--   * Enrollment Record acknowledgments: the existing agreement (contract 3)
--     has no dollar figures and defers to the Enrollment Record, so the approved
--     pricing is disclosed and accepted here, before payment. Wording approved
--     11 Dec 2026; 284_boardroom_checkout_final.sql makes the boxes option-specific (final).
-- Nothing here accepts, charges or enrolls anyone: offer 44 stays invitation-only.
-- Idempotent. No-op where the offer or form does not exist (CI).
DO $mig$
DECLARE
  br integer;
BEGIN
  SELECT id INTO br FROM offers WHERE slug = 'the-boss-boardroom' FOR UPDATE;
  IF br IS NULL THEN RAISE NOTICE 'offer the-boss-boardroom absent; skipping pricing'; RETURN; END IF;

  UPDATE offers SET
      pricing_type = 'one_time',
      amount_cents = 1800000,
      installment_count = NULL,
      internal_title = 'The Boardroom — 12-month mastermind ($18,000 pay in full / 4 x $5,000 quarterly)',
      updated_at = now()
   WHERE id = br;

  UPDATE offer_pricing_options SET active = false, recommended = false, updated_at = now()
   WHERE offer_id = br AND active
     AND NOT (pricing_type = 'payment_plan' AND amount_cents = 500000 AND installment_count = 4
              AND interval = 'month' AND interval_count = 3);

  INSERT INTO offer_pricing_options (offer_id, label, pricing_type, amount_cents, currency, interval, interval_count,
                                     installment_count, trial_days, recommended, active, sort, includes_certificate, deposit_cents)
  SELECT br, 'Four Quarterly Payments of $5,000 ($20,000 total)', 'payment_plan', 500000, 'usd', 'month', 3,
         4, 0, false, true, 1, true, 0
   WHERE NOT EXISTS (SELECT 1 FROM offer_pricing_options p
                      WHERE p.offer_id = br AND p.active AND p.pricing_type = 'payment_plan'
                        AND p.amount_cents = 500000 AND p.installment_count = 4
                        AND p.interval = 'month' AND p.interval_count = 3);

  IF (SELECT count(*) FROM offer_pricing_options WHERE offer_id = br AND active) <> 1 THEN
    RAISE EXCEPTION 'the-boss-boardroom must end with exactly 1 active plan option (plus its base price)';
  END IF;

  UPDATE offer_checkout_requirements SET
      acknowledgments = $ack$[
        {"key": "boardroom-pricing-full-2026-12", "version": 1, "active": true, "appliesTo": "one_time", "linkLabel": "", "linkUrl": "",
         "text": "I understand my Boardroom investment for this 12-month term is $18,000 paid in full, and that this amount is part of my Enrollment Record under the Boardroom Enrollment Agreement."},
        {"key": "boardroom-pricing-2026-12", "version": 2, "active": true, "appliesTo": "payment_plan", "linkLabel": "", "linkUrl": "",
         "text": "I understand my Boardroom investment for this 12-month term is $18,000 paid in full, or four quarterly payments of $5,000 ($20,000 total), as selected at checkout, and that these amounts are part of my Enrollment Record under the Boardroom Enrollment Agreement."},
        {"key": "boardroom-installments-2026-12", "version": 2, "active": true, "appliesTo": "payment_plan", "linkLabel": "", "linkUrl": "",
         "text": "I authorize four quarterly payments of $5,000 ($20,000 total): the first today, then one every three months. This is a fixed-term tuition schedule, not a cancel-anytime subscription. Billing stops automatically after the fourth payment, and remaining payments stay payable if I stop participating, subject to applicable law."}
      ]$ack$::jsonb,
      updated_at = now()
   WHERE offer_id = br;
END;
$mig$;

-- The application dropdown (form 22): both approved options and "not ready".
-- Same text and order as BOARDROOM_* in frontend/src/content/boardroom.ts.
UPDATE forms f
   SET fields = (
     SELECT jsonb_agg(
              CASE WHEN field->>'key' = 'payment_preference'
                THEN jsonb_set(field, '{options}',
                       $opts$["$18,000 USD — Pay in full.", "Four quarterly payments of $5,000 USD — $20,000 total.", "I'm interested, but not financially ready to invest."]$opts$::jsonb)
                ELSE field
              END ORDER BY position)
       FROM jsonb_array_elements(f.fields) WITH ORDINALITY AS fields(field, position)
   )
 WHERE f.slug = 'boardroom-application';
