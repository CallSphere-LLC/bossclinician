-- Keep the original price for historical orders while letting owners remove
-- it from new checkout sessions in favor of the active payment options.
ALTER TABLE offers ADD COLUMN IF NOT EXISTS base_price_active BOOLEAN NOT NULL DEFAULT TRUE;
