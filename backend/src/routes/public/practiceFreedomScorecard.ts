import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { pool } from "../../db/pool";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, notFound } from "../../utils/httpError";
import { leadsLimiter } from "../../middleware/rateLimit";
import { validateCollectedEmail } from "../../email/sesValidation";
import { recordActivity, upsertContactWithStatus } from "../../services/contacts";
import { publishDomainEvent } from "../../services/domainEvents";
import { applyBossAssessmentConsent } from "../../services/bossAssessment";
import {
  SCORECARD_CONSENT_TEXT,
  SCORECARD_CONSENT_VERSION,
  SCORECARD_FORM_SLUG,
  SCORECARD_VERSION,
  completionData,
  enrollScorecardFollowup,
  enrollScorecardResource,
  hashToken,
  newToken,
  readScorecardCompletion,
  readScorecardLead,
  scorecardMergeFields,
  sendScorecardResults,
  type AssessmentPath,
  type CeoPriority,
  type ScorecardStage,
  type SupportChoice,
} from "../../services/practiceFreedomScorecard";
import { afterSubmission, isAutomatedSubmission } from "./growthPublic";

/**
 * The Practice Freedom Scorecard (v5) on /practice-freedom-audit.
 *
 *   POST /api/practice-freedom-scorecard/lead      name + email + optional consent, before the questions
 *   POST /api/practice-freedom-scorecard/complete  answers; scored here; results emailed (transactional)
 *   GET  /api/practice-freedom-scorecard/results/:token  the saved results page (secure, no PII in the URL)
 *
 * Everything lands on one `form_submissions` row under the
 * `practice-freedom-scorecard` form (migration 290), so it shows in the admin
 * form submissions view; the contact gets an activity line. The form's
 * `published` flag is the on/off switch for the whole Scorecard backend.
 */
export const practiceFreedomScorecardRouter = Router();

const scorecardIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});

const envelopeSchema = z.object({
  data: z.record(z.string(), z.unknown()),
  company: z.string().max(200).optional(),
  elapsedMs: z.number().int().nonnegative().optional(),
});

async function scorecardForm(): Promise<{ id: number; name: string }> {
  const form = (
    await pool.query<{ id: number; name: string }>(`SELECT id, name FROM forms WHERE slug = $1 AND published = true`, [SCORECARD_FORM_SLUG])
  ).rows[0];
  if (!form) throw notFound("The Scorecard is not available right now.");
  return form;
}

practiceFreedomScorecardRouter.post(
  "/practice-freedom-scorecard/lead",
  leadsLimiter,
  scorecardIpLimiter,
  asyncHandler(async (req, res) => {
    const envelope = envelopeSchema.safeParse(req.body);
    if (!envelope.success) throw badRequest("Invalid submission");
    if (isAutomatedSubmission(envelope.data)) {
      // A script gets a token-shaped answer and nothing is stored.
      res.status(201).json({ ok: true, leadToken: newToken() });
      return;
    }
    const form = await scorecardForm();
    const lead = readScorecardLead(envelope.data.data);
    if ("problem" in lead) throw badRequest(lead.problem);
    const validation = await validateCollectedEmail(lead.email);
    if (!validation.accepted) throw badRequest(validation.reason || "Please check your email address.");

    const leadToken = newToken();
    const now = new Date();
    const data = {
      event_id: lead.eventId,
      lead_token_hash: hashToken(leadToken),
      status: "started",
      assessment_version: SCORECARD_VERSION,
      first_name: lead.firstName,
      email: lead.email,
      marketing_consent: lead.marketingConsent,
      consent_at: lead.marketingConsent ? now.toISOString() : "",
      consent_version: SCORECARD_CONSENT_VERSION,
      consent_text: lead.marketingConsent ? SCORECARD_CONSENT_TEXT : "",
      started_at: now.toISOString(),
      source: JSON.stringify(lead.source),
    };
    const inserted = await pool.query<{ id: number }>(
      `INSERT INTO form_submissions (form_id, data, email, ip, user_agent)
       SELECT $1, $2::jsonb, $3, $4, $5
        WHERE NOT EXISTS (SELECT 1 FROM form_submissions WHERE form_id = $1 AND data->>'event_id' = $6)
       RETURNING id`,
      [form.id, JSON.stringify(data), lead.email, (req.ip ?? "").slice(0, 64), String(req.get("user-agent") ?? "").slice(0, 500), lead.eventId],
    );
    const submissionId = inserted.rows[0]?.id;
    if (!submissionId) {
      // The same click twice: a fresh token for the same row would leak nothing, but keep one row.
      await pool.query(`UPDATE form_submissions SET data = data || jsonb_build_object('lead_token_hash', $3::text) WHERE form_id = $1 AND data->>'event_id' = $2 AND data->>'status' = 'started'`, [
        form.id,
        lead.eventId,
        hashToken(leadToken),
      ]);
      res.status(200).json({ ok: true, leadToken });
      return;
    }

    const origin = `form: ${SCORECARD_FORM_SLUG}`;
    const contact = await afterSubmission(`the contact record for ${SCORECARD_FORM_SLUG}`, () =>
      upsertContactWithStatus({ email: lead.email, firstName: lead.firstName, source: origin, consentSource: origin, consentIp: req.ip ?? "" }),
    );
    if (contact) {
      // The real box value: an unticked box never subscribes; a tick never overrides an opt-out.
      await afterSubmission(`the marketing consent on ${SCORECARD_FORM_SLUG}`, () =>
        applyBossAssessmentConsent(contact.id, contact.created, lead.marketingConsent),
      );
      await afterSubmission(`attaching scorecard lead ${submissionId}`, async () => {
        await pool.query(`UPDATE form_submissions SET contact_id = $2 WHERE id = $1 AND contact_id IS NULL`, [submissionId, contact.id]);
        await recordActivity({ contactId: contact.id, kind: "form.submitted", title: `Started ${form.name}`, subjectType: "form", subjectId: form.id });
      });
      if (contact.created) {
        await afterSubmission(`the contact_created event for ${submissionId}`, () =>
          publishDomainEvent("contact_created", {
            eventKey: `contact-created:${contact.id}`,
            contactId: contact.id,
            email: lead.email,
            name: lead.firstName,
            source: origin,
          }),
        );
      }
    }
    res.status(201).json({ ok: true, leadToken });
  }),
);

practiceFreedomScorecardRouter.post(
  "/practice-freedom-scorecard/complete",
  leadsLimiter,
  scorecardIpLimiter,
  asyncHandler(async (req, res) => {
    const envelope = envelopeSchema.safeParse(req.body);
    if (!envelope.success) throw badRequest("Invalid submission");
    if (isAutomatedSubmission(envelope.data)) {
      res.status(201).json({ ok: true, resultsToken: null, emailSent: false });
      return;
    }
    const form = await scorecardForm();
    const completion = readScorecardCompletion(envelope.data.data);
    if ("problem" in completion) throw badRequest(completion.problem);

    const row = (
      await pool.query<{ id: number; contact_id: number | null; data: Record<string, unknown> }>(
        `SELECT id, contact_id, data FROM form_submissions WHERE form_id = $1 AND data->>'lead_token_hash' = $2 LIMIT 1`,
        [form.id, hashToken(completion.leadToken)],
      )
    ).rows[0];
    if (!row) throw badRequest("Please start the Scorecard again.");

    // Already completed: report the first result, never send twice.
    if (row.data.status === "completed" && typeof row.data.results_token === "string") {
      res.status(200).json({ ok: true, duplicate: true, resultsToken: row.data.results_token, emailSent: row.data.results_emailed === true });
      return;
    }

    const now = new Date();
    const resultsToken = newToken();
    const data = { ...completionData(completion, now), results_token: resultsToken };
    const updated = await pool.query(
      `UPDATE form_submissions SET data = data || $2::jsonb WHERE id = $1 AND data->>'status' = 'started' RETURNING id`,
      [row.id, JSON.stringify(data)],
    );
    if (!updated.rows[0]) {
      const again = (await pool.query<{ data: Record<string, unknown> }>(`SELECT data FROM form_submissions WHERE id = $1`, [row.id])).rows[0];
      res.status(200).json({ ok: true, duplicate: true, resultsToken: again?.data.results_token ?? null, emailSent: again?.data.results_emailed === true });
      return;
    }
    await afterSubmission(`the counter on ${SCORECARD_FORM_SLUG}`, () => pool.query(`UPDATE forms SET submit_count = submit_count + 1 WHERE id = $1`, [form.id]));

    const email = String(row.data.email ?? "");
    const firstName = String(row.data.first_name ?? "");
    const consented = row.data.marketing_consent === true;

    if (row.contact_id !== null) {
      const contactId = row.contact_id;
      await afterSubmission(`the activity for scorecard ${row.id}`, () =>
        recordActivity({ contactId, kind: "form.submitted", title: `Completed ${form.name}`, subjectType: "form", subjectId: form.id }),
      );
      await afterSubmission(`the scorecard fields on contact ${contactId}`, () =>
        pool.query(`UPDATE contacts SET custom_fields = custom_fields || $2::jsonb, updated_at = now() WHERE id = $1`, [
          contactId,
          JSON.stringify({
            scorecard_stage: completion.stage,
            scorecard_path: completion.path,
            scorecard_journey: completion.journey,
            scorecard_total: String(completion.result.total),
            scorecard_completed_at: now.toISOString(),
          }),
        ]),
      );
    }
    await afterSubmission(`the form_submitted event for ${row.id}`, () =>
      publishDomainEvent("form_submitted", {
        eventKey: `form-submitted:${row.id}`,
        contactId: row.contact_id,
        email,
        name: firstName,
        subjectId: form.id,
        source: `form:${SCORECARD_FORM_SLUG}`,
      }),
    );

    // PFS-00A / PFS-00B: the requested results, with or without marketing consent.
    const sent = await afterSubmission(`the results email for scorecard ${row.id}`, () =>
      sendScorecardResults({
        email,
        firstName,
        result: completion.result,
        chosenPriority: completion.chosenPriority,
        resultsToken,
        submissionId: row.id,
        contactId: row.contact_id,
      }),
    );

    let followup: string | null = consented ? null : "no_consent";
    let resourceFollowup: string | null = null;
    if (consented && row.contact_id !== null) {
      const contactId = row.contact_id;
      followup = await afterSubmission(`the follow-up enrollment for scorecard ${row.id}`, () =>
        enrollScorecardFollowup({
          contactId,
          journey: completion.journey,
          consented,
          completedAt: now,
          mergeFields: scorecardMergeFields(completion),
        }),
      );
      // PFS-R01: a separate track after the journey, so neither blocks the other.
      resourceFollowup = await afterSubmission(`the resource enrollment for scorecard ${row.id}`, () =>
        enrollScorecardResource({
          contactId,
          completion,
          consented,
          completedAt: now,
          mergeFields: scorecardMergeFields(completion),
        }),
      );
    }
    await afterSubmission(`recording the outcome on scorecard ${row.id}`, () =>
      pool.query(`UPDATE form_submissions SET data = data || $2::jsonb WHERE id = $1`, [
        row.id,
        JSON.stringify({ results_emailed: sent === true, followup: followup ?? "", resource_followup: resourceFollowup ?? "" }),
      ]),
    );

    res.status(201).json({ ok: true, resultsToken, emailSent: sent === true });
  }),
);

/** The saved results: everything the results page needs, nothing it does not (no email address). */
practiceFreedomScorecardRouter.get(
  "/practice-freedom-scorecard/results/:token",
  asyncHandler(async (req, res) => {
    const token = String(req.params.token ?? "");
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) throw notFound("Results not found");
    const row = (
      await pool.query<{ data: Record<string, unknown> }>(
        `SELECT s.data FROM form_submissions s JOIN forms f ON f.id = s.form_id
          WHERE f.slug = $1 AND s.data->>'results_token' = $2 AND s.data->>'status' = 'completed' LIMIT 1`,
        [SCORECARD_FORM_SLUG, token],
      )
    ).rows[0];
    if (!row) throw notFound("Results not found");
    const d = row.data;
    const answers = Array.from({ length: 8 }, (_, i) => Number(d[`q${i + 1}`]) - 1);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    res.json({
      firstName: String(d.first_name ?? ""),
      stage: String(d.stage ?? "") as ScorecardStage,
      ceoPriority: (String(d.ceo_priority ?? "") || null) as CeoPriority | null,
      path: String(d.assessment_path ?? "") as AssessmentPath,
      answers,
      support: (String(d.support ?? "") || "none") as SupportChoice,
      emailSent: d.results_emailed === true,
    });
  }),
);

