-- Member library "Coaching" row for The Boss Boardroom still listed the retired $12,000 price.
-- Display-only legacy coaching offer (no Stripe price); align with the approved $18,000 (offer 44).
UPDATE coaching_offers SET price_cents = 1800000, updated_at = now()
 WHERE slug = 'boss-clinician-boardroom' AND price_cents = 1200000;
