-- Boardroom checkout acknowledgments, FINAL (owner approval, 11 Dec 2026
-- 9:26 AM PST email, section 6). Supersedes the draft boxes in 272.
--
--   * Pay in full (pricing_type one_time) sees and must tick ONLY the $18,000
--     investment acknowledgment, plus the enrollment agreement signature
--     (contract 3) and the offer-terms box.
--   * Quarterly (pricing_type payment_plan, option 4 x $5,000, interval month
--     x 3) sees and must tick the approved combined investment
--     acknowledgment and the quarterly payment authorization.
--   The filter is `appliesTo` (services/checkoutRequirements.ts: server
--   enforcement; components/checkout/CheckoutRequirements.tsx: display).
--   Versions are bumped so any page opened on the draft wording must refresh.
--   Each accepted box (key, version, exact text, acceptedAt, ip) is stored on
--   orders.checkout_acknowledgments; the payment option, contract id/sha and
--   signed_at on order_agreement_signatures. No schema change is needed.
-- 12-month fixed term, not cancel-anytime: program_term, obligations_note and
-- refund_terms already say so and are not changed here.
-- Idempotent. No-op where the offer does not exist (CI).
DO $mig$
DECLARE
  br integer;
BEGIN
  SELECT id INTO br FROM offers WHERE slug = 'the-boss-boardroom';
  IF br IS NULL THEN RAISE NOTICE 'offer the-boss-boardroom absent; skipping'; RETURN; END IF;

  -- The quarterly option must bill every three months.
  IF NOT EXISTS (SELECT 1 FROM offer_pricing_options
                  WHERE offer_id = br AND active AND pricing_type = 'payment_plan'
                    AND amount_cents = 500000 AND installment_count = 4
                    AND interval = 'month' AND interval_count = 3) THEN
    -- Port order safety: the pricing migration (272, renumbered on main) sets
    -- this same final box set itself, so skipping here is harmless.
    RAISE NOTICE 'the-boss-boardroom has no active 4 x $5,000 every-3-months option yet; skipping (pricing migration sets the same boxes)';
    RETURN;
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
   WHERE offer_id = br
     AND acknowledgments IS DISTINCT FROM $ack2$[
        {"key": "boardroom-pricing-full-2026-12", "version": 1, "active": true, "appliesTo": "one_time", "linkLabel": "", "linkUrl": "",
         "text": "I understand my Boardroom investment for this 12-month term is $18,000 paid in full, and that this amount is part of my Enrollment Record under the Boardroom Enrollment Agreement."},
        {"key": "boardroom-pricing-2026-12", "version": 2, "active": true, "appliesTo": "payment_plan", "linkLabel": "", "linkUrl": "",
         "text": "I understand my Boardroom investment for this 12-month term is $18,000 paid in full, or four quarterly payments of $5,000 ($20,000 total), as selected at checkout, and that these amounts are part of my Enrollment Record under the Boardroom Enrollment Agreement."},
        {"key": "boardroom-installments-2026-12", "version": 2, "active": true, "appliesTo": "payment_plan", "linkLabel": "", "linkUrl": "",
         "text": "I authorize four quarterly payments of $5,000 ($20,000 total): the first today, then one every three months. This is a fixed-term tuition schedule, not a cancel-anytime subscription. Billing stops automatically after the fourth payment, and remaining payments stay payable if I stop participating, subject to applicable law."}
      ]$ack2$::jsonb;
END;
$mig$;
