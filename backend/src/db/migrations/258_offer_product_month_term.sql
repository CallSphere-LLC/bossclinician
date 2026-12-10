-- A single offer can grant lifetime study materials and a time-limited community.
ALTER TABLE offer_products ADD COLUMN access_term_months integer CHECK (access_term_months > 0);
