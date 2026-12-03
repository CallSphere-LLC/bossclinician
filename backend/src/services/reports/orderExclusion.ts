/**
 * Orders flagged `excluded_from_reports` (e.g. the owner's own test purchases)
 * stay paid for fulfilment, access, receipts, refunds and billing, but are left
 * out of sales, revenue, LTV, conversion and attribution reporting.
 *
 * Use only in reporting reads. When `orders` is LEFT JOINed, put the predicate
 * in the JOIN's ON clause so the outer row is kept.
 */
export const REPORTABLE_ORDER = (alias = "o"): string =>
  `NOT COALESCE(${alias}.excluded_from_reports, false)`;

/**
 * The same rule for `traffic_conversions` rows: a purchase conversion recorded
 * for a report-excluded order (`source_table = 'orders'`, `source_id` = the
 * order id as text) is left out. Every other conversion passes.
 */
export const REPORTABLE_CONVERSION = (alias = "c"): string =>
  `NOT (${alias}.source_table = 'orders' AND EXISTS (SELECT 1 FROM orders xo
         WHERE xo.id::text = ${alias}.source_id AND xo.excluded_from_reports))`;
