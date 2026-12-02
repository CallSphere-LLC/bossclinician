import { pool } from "../../db/pool";
import {
  adsConfigured,
  conversionActionId,
  errorMessage,
  formatConversionDateTime,
  getCustomerId,
  GoogleAdsError,
  missingAdsEnv,
  uploadClickConversions,
  type ClickConversion,
} from "./googleAds";

/**
 * Offline click-conversion upload: first-party conversions (traffic_conversions,
 * written by the tracker for leads, forms, quizzes, bookings, signups and
 * purchases) that carry a Google click id are sent back to Google Ads, so Smart
 * Bidding optimises toward real outcomes instead of clicks.
 *
 * - Conversion action: env TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID (an
 *   UPLOAD_CLICKS action created in the Ads UI). Unset → uploads are off and
 *   the job is a no-op. Never created automatically.
 * - Dedup: orderId = `kind:source_table:source_id`, the same unique key
 *   traffic_conversions has, so a re-send is de-duplicated by Google.
 * - Status is mirrored onto traffic_conversions.ads_upload_status:
 *     'uploaded' — Google returned a populated per-row result
 *     'failed'   — rejected after MAX_ATTEMPTS tries (row-level), given up
 *     'skipped'  — nothing uploadable (no plausible click id, too old)
 *     NULL       — not attempted yet / still retrying
 *   Retry bookkeeping lives in google_ads_conversion_uploads.
 * - An ACCOUNT-level rejection (e.g. the account is not allowlisted for
 *   UploadClickConversions) throws before any per-row result: every row stays
 *   pending, the attempt counter is not burned, and the error is shown on the card.
 */

const MAX_ATTEMPTS = 6;
/** Google's maximum click-through lookback. Older clicks are never accepted. */
const MAX_CLICK_AGE_DAYS = 90;
const BACKOFF_MINUTES = [0, 15, 60, 240, 720, 1440];

/* ============================== pure mapping ============================== */

/** A plausible Google click id: URL-safe token, no spaces, sane length. */
export function isPlausibleClickId(v: string | null | undefined): v is string {
  if (!v) return false;
  const t = v.trim();
  return t.length >= 10 && t.length <= 512 && /^[A-Za-z0-9_\-.~]+$/.test(t);
}

export interface ConversionCandidate {
  id: number;
  kind: string;
  sourceTable: string;
  sourceId: string;
  valueCents: number | null;
  currency: string | null;
  occurredAt: Date;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
}

export type UploadPlan =
  | { ok: true; orderId: string; match: "gclid" | "gbraid" | "wbraid"; conversion: ClickConversion }
  | { ok: false; orderId: string; reason: string };

export function orderIdFor(c: Pick<ConversionCandidate, "kind" | "sourceTable" | "sourceId">): string {
  return `${c.kind}:${c.sourceTable}:${c.sourceId}`.slice(0, 64);
}

/**
 * One first-party conversion → the exact row UploadClickConversions expects,
 * or an explained refusal. One click id per row (gclid > gbraid > wbraid);
 * money crosses from integer cents to whole currency units here and only here.
 */
export function buildClickConversion(
  c: ConversionCandidate,
  actionResourceName: string,
  now: Date = new Date(),
): UploadPlan {
  const orderId = orderIdFor(c);
  const ageDays = (now.getTime() - c.occurredAt.getTime()) / 86_400_000;
  if (!(ageDays <= MAX_CLICK_AGE_DAYS)) return { ok: false, orderId, reason: "older than the 90-day click window" };
  const gclid = isPlausibleClickId(c.gclid) ? c.gclid.trim() : null;
  const gbraid = isPlausibleClickId(c.gbraid) ? c.gbraid.trim() : null;
  const wbraid = isPlausibleClickId(c.wbraid) ? c.wbraid.trim() : null;
  const match = gclid ? "gclid" : gbraid ? "gbraid" : wbraid ? "wbraid" : null;
  if (!match) return { ok: false, orderId, reason: "no plausible Google click id" };
  const value = c.valueCents != null && c.valueCents > 0 ? Math.round(c.valueCents) / 100 : undefined;
  return {
    ok: true,
    orderId,
    match,
    conversion: {
      ...(match === "gclid" ? { gclid: gclid! } : match === "gbraid" ? { gbraid: gbraid! } : { wbraid: wbraid! }),
      conversionAction: actionResourceName,
      conversionDateTime: formatConversionDateTime(c.occurredAt),
      ...(value != null ? { conversionValue: value, currencyCode: (c.currency || "USD").toUpperCase() } : {}),
      orderId,
    },
  };
}

/**
 * Did Google refuse the whole batch for an account-level reason (not allowlisted,
 * wrong/removed conversion action, terms not accepted, no permission) rather than
 * row by row? Then no row's attempt counter should move.
 */
const ACCOUNT_LEVEL_PATTERN =
  /NOT_ALLOWLISTED|ALLOWLIST|CUSTOMER_NOT_ACCEPTED|TERMS|INVALID_CONVERSION_ACTION|CONVERSION_ACTION_NOT|NO_CONVERSION_ACTION|PERMISSION|NOT_AUTHORIZED|AUTHORIZATION|DEVELOPER_TOKEN/i;

export function isAccountLevelRejection(result: { uploaded: number; errors: string[] }, batchSize: number): boolean {
  if (result.uploaded > 0) return false;
  const msg = result.errors.join(" ");
  if (ACCOUNT_LEVEL_PATTERN.test(msg)) return true;
  // Several rows, every one rejected: far likelier one shared cause than N bad clicks.
  return batchSize >= 3 && msg.length > 0;
}

/** Is a retry of this row due, given attempts already made and when the last one was? */
export function retryDue(attempts: number, lastAttemptAt: Date | null, now: Date = new Date()): boolean {
  if (attempts >= MAX_ATTEMPTS) return false;
  if (!lastAttemptAt || attempts === 0) return true;
  const wait = BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length - 1)];
  return lastAttemptAt.getTime() + wait * 60_000 <= now.getTime();
}

/* ================================== I/O ================================== */

export interface UploadRunResult {
  status: "ok" | "skipped" | "error";
  reason?: string;
  considered: number;
  uploaded: number;
  failed: number;
  skipped: number;
  errors: string[];
}

async function loadCandidates(limit: number): Promise<Array<ConversionCandidate & { attempts: number; lastAttemptAt: Date | null }>> {
  const res = await pool.query(
    `SELECT c.id, c.kind, c.source_table AS "sourceTable", c.source_id AS "sourceId",
            c.value_cents AS "valueCents", c.currency, c.occurred_at AS "occurredAt",
            COALESCE(NULLIF(c.gclid, ''), NULLIF(s.gclid, '')) AS gclid,
            COALESCE(NULLIF(s.gbraid, ''), NULLIF(c.first_touch->>'gbraid', '')) AS gbraid,
            COALESCE(NULLIF(s.wbraid, ''), NULLIF(c.first_touch->>'wbraid', '')) AS wbraid,
            COALESCE(u.attempts, 0)::int AS attempts, u.last_attempt_at AS "lastAttemptAt"
       FROM traffic_conversions c
       LEFT JOIN traffic_sessions s ON s.id = c.session_id
       LEFT JOIN google_ads_conversion_uploads u ON u.conversion_id = c.id
      WHERE c.ads_upload_status IS NULL
        AND c.occurred_at >= now() - make_interval(days => $2)
        AND (COALESCE(c.gclid, '') <> '' OR COALESCE(s.gclid, '') <> ''
             OR COALESCE(s.gbraid, '') <> '' OR COALESCE(s.wbraid, '') <> ''
             OR COALESCE(c.first_touch->>'gbraid', '') <> '' OR COALESCE(c.first_touch->>'wbraid', '') <> '')
        AND COALESCE(u.attempts, 0) < $3
      ORDER BY c.occurred_at ASC
      LIMIT $1`,
    [limit, MAX_CLICK_AGE_DAYS, MAX_ATTEMPTS],
  );
  return res.rows.map((r) => ({
    ...r,
    id: Number(r.id),
    sourceId: String(r.sourceId),
    valueCents: r.valueCents == null ? null : Number(r.valueCents),
    occurredAt: new Date(r.occurredAt),
    lastAttemptAt: r.lastAttemptAt ? new Date(r.lastAttemptAt) : null,
  }));
}

async function recordAttempt(
  conversionId: number,
  orderId: string,
  outcome: "uploaded" | "retry" | "failed" | "skipped",
  error: string | null,
  bumpAttempt: boolean,
): Promise<void> {
  const tableStatus = outcome === "retry" ? "pending" : outcome;
  await pool.query(
    `INSERT INTO google_ads_conversion_uploads (conversion_id, order_id, attempts, status, last_error, last_attempt_at, uploaded_at)
     VALUES ($1, $2, $3, $4, $5, now(), CASE WHEN $4 = 'uploaded' THEN now() END)
     ON CONFLICT (conversion_id) DO UPDATE SET
       attempts = google_ads_conversion_uploads.attempts + $3,
       status = EXCLUDED.status,
       last_error = EXCLUDED.last_error,
       last_attempt_at = now(),
       uploaded_at = COALESCE(EXCLUDED.uploaded_at, google_ads_conversion_uploads.uploaded_at)`,
    [conversionId, orderId, bumpAttempt ? 1 : 0, tableStatus, error ? error.slice(0, 500) : null],
  );
  if (outcome !== "retry") {
    await pool.query(
      `UPDATE traffic_conversions
          SET ads_upload_status = $2,
              ads_uploaded_at = CASE WHEN $2 = 'uploaded' THEN now() ELSE ads_uploaded_at END
        WHERE id = $1`,
      [conversionId, outcome],
    );
  }
}

/** Remember the last account-level error so the dashboard card can show it. */
let lastRunError: { at: string; message: string } | null = null;

export async function uploadPendingConversions(opts: { limit?: number } = {}): Promise<UploadRunResult> {
  const empty = { considered: 0, uploaded: 0, failed: 0, skipped: 0, errors: [] as string[] };
  if (!adsConfigured()) {
    return { status: "skipped", reason: `Google Ads is not connected (missing ${missingAdsEnv().join(", ")})`, ...empty };
  }
  const actionId = conversionActionId();
  if (!actionId) {
    return { status: "skipped", reason: "Uploads are off: TRAFFIC_GOOGLE_ADS_CONVERSION_ACTION_ID is not set", ...empty };
  }
  const limit = Math.min(500, Math.max(1, Math.floor(Number(opts.limit ?? 200)) || 200));
  const actionResourceName = `customers/${getCustomerId()}/conversionActions/${actionId}`;

  let candidates: Awaited<ReturnType<typeof loadCandidates>>;
  try {
    candidates = await loadCandidates(limit);
  } catch (err) {
    // traffic_conversions belongs to the first-party tracker (migration 244).
    return { status: "skipped", reason: `First-party conversions unavailable: ${errorMessage(err)}`, ...empty };
  }

  const now = new Date();
  const out: UploadRunResult = { status: "ok", ...empty, errors: [] };
  const batch: Array<{ id: number; orderId: string; conversion: ClickConversion }> = [];
  for (const c of candidates) {
    if (!retryDue(c.attempts, c.lastAttemptAt, now)) continue;
    out.considered++;
    const plan = buildClickConversion(c, actionResourceName, now);
    if (!plan.ok) {
      out.skipped++;
      await recordAttempt(c.id, plan.orderId, "skipped", plan.reason, false);
      continue;
    }
    batch.push({ id: c.id, orderId: plan.orderId, conversion: plan.conversion });
  }
  if (batch.length === 0) return out;

  // Google accepts up to 2,000 conversions per request; we stay well under.
  for (let i = 0; i < batch.length; i += 200) {
    const slice = batch.slice(i, i + 200);
    let result;
    try {
      result = await uploadClickConversions(slice.map((b) => b.conversion));
    } catch (err) {
      // Account-level rejection or transport failure: nothing was accepted row by
      // row, so leave every row pending without burning an attempt.
      const message = errorMessage(err);
      lastRunError = { at: new Date().toISOString(), message };
      out.status = "error";
      out.reason = message;
      out.errors.push(message);
      if (err instanceof GoogleAdsError && err.status >= 400 && err.status < 500) {
        console.warn("[google-ads] conversion upload rejected at account level:", message);
      }
      return out;
    }
    if (result.errors.length) out.errors.push(...result.errors.slice(0, 5));
    if (isAccountLevelRejection(result, slice.length)) {
      // With partialFailure Google answers 200 with every row empty when the
      // account (or the conversion action) cannot take uploads at all. Leave the
      // rows pending, don't burn attempts, and show the reason on the card.
      const message = result.errors[0] ?? "Google accepted none of the conversions";
      lastRunError = { at: new Date().toISOString(), message };
      out.status = "error";
      out.reason = message;
      return out;
    }
    for (let j = 0; j < slice.length; j++) {
      const row = slice[j];
      if (result.succeeded[j]) {
        out.uploaded++;
        await recordAttempt(row.id, row.orderId, "uploaded", null, true);
      } else {
        out.failed++;
        const cand = candidates.find((c) => c.id === row.id);
        const finalTry = (cand?.attempts ?? 0) + 1 >= MAX_ATTEMPTS;
        await recordAttempt(row.id, row.orderId, finalTry ? "failed" : "retry", result.errors[0] ?? "rejected", true);
      }
    }
  }
  if (out.uploaded > 0) lastRunError = null;
  return out;
}

export interface ConversionImportStatus {
  configured: boolean;
  missing: string[];
  actionConfigured: boolean;
  uploaded: number;
  pending: number;
  failed: number;
  skipped: number;
  lastUploadedAt: string | null;
  lastError: { at: string; message: string } | null;
  firstPartyAvailable: boolean;
}

export async function getConversionImportStatus(): Promise<ConversionImportStatus> {
  const base = {
    configured: adsConfigured(),
    missing: missingAdsEnv(),
    actionConfigured: conversionActionId() !== null,
    lastError: lastRunError,
  };
  try {
    const res = await pool.query<{
      uploaded: number;
      pending: number;
      failed: number;
      skipped: number;
      last: Date | null;
    }>(
      `SELECT count(*) FILTER (WHERE c.ads_upload_status = 'uploaded')::int AS uploaded,
              count(*) FILTER (WHERE c.ads_upload_status IS NULL
                AND c.occurred_at >= now() - interval '90 days'
                AND (COALESCE(c.gclid,'') <> '' OR COALESCE(s.gclid,'') <> ''
                     OR COALESCE(s.gbraid,'') <> '' OR COALESCE(s.wbraid,'') <> ''
                     OR COALESCE(c.first_touch->>'gbraid','') <> '' OR COALESCE(c.first_touch->>'wbraid','') <> ''))::int AS pending,
              count(*) FILTER (WHERE c.ads_upload_status = 'failed')::int AS failed,
              count(*) FILTER (WHERE c.ads_upload_status = 'skipped')::int AS skipped,
              max(c.ads_uploaded_at) AS last
         FROM traffic_conversions c
         LEFT JOIN traffic_sessions s ON s.id = c.session_id`,
    );
    const r = res.rows[0];
    return {
      ...base,
      uploaded: r?.uploaded ?? 0,
      pending: r?.pending ?? 0,
      failed: r?.failed ?? 0,
      skipped: r?.skipped ?? 0,
      lastUploadedAt: r?.last ? new Date(r.last).toISOString() : null,
      firstPartyAvailable: true,
    };
  } catch {
    return { ...base, uploaded: 0, pending: 0, failed: 0, skipped: 0, lastUploadedAt: null, firstPartyAvailable: false };
  }
}
