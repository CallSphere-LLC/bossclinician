-- Order-level exclusion from sales, revenue and conversion reports.
--
-- Some paid orders are not real sales (for example the site owner buying her
-- own offer to test checkout). They must stay paid for fulfilment, access,
-- receipts, refunds and billing, but must not count in reporting aggregates.
-- Reporting queries filter on NOT COALESCE(o.excluded_from_reports, false);
-- see services/reports/orderExclusion.ts.
--
-- This is per order, not per contact: the buyer may have real purchases too.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS excluded_from_reports        BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS excluded_from_reports_reason TEXT;

-- The two $2 owner test purchases of 2026-11-07 (Pacific). The guards make this a no-op
-- on any database where those ids are other orders (fresh CI databases).
UPDATE orders
   SET excluded_from_reports = true,
       excluded_from_reports_reason = 'owner test purchase'
 WHERE id IN (200, 201)
   AND total_cents = 200
   AND status = 'paid'
   AND created_at >= '2026-11-07 00:00:00+00'
   AND created_at <  '2026-11-09 00:00:00+00'
   AND NOT excluded_from_reports;

-- Their child orders (order bumps / upsells), only when the parent was marked.
UPDATE orders c
   SET excluded_from_reports = true,
       excluded_from_reports_reason = 'owner test purchase'
  FROM orders p
 WHERE c.parent_order_id = p.id
   AND p.id IN (200, 201)
   AND p.excluded_from_reports
   AND p.excluded_from_reports_reason = 'owner test purchase'
   AND NOT c.excluded_from_reports;
