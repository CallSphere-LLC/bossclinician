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
import { exitContactOnFormSubmission } from "../../services/sequences";
import { applyBossAssessmentConsent } from "../../services/bossAssessment";
import {
  FREEDOM_AUDIT_EMAIL_TOPIC,
  FREEDOM_AUDIT_FORM_SLUG,
  enrollFreedomAuditFollowup,
  freedomAuditMergeFields,
  readFreedomAuditSubmission,
  sendFreedomAuditResults,
} from "../../services/practiceFreedomAudit";
import { afterSubmission, isAutomatedSubmission } from "./growthPublic";

/**
 * POST /api/practice-freedom-audit/results: "Email me a copy" on
 * /practice-freedom-audit (sheet row 264).
 *
 * Only called when a visitor asks for their results by email; completing the
 * audit on its own sends nothing to the server. The reply is filed under the
 * `practice-freedom-audit` form (created by data/264-freedom-audit.cjs, which
 * owns the on/off switch: the form's `published` flag), scored again here from
 * the eight answers, and deduplicated on the page's event id, so a double click
 * or a retry never sends twice. Emails 2-3 start only with the separate
 * marketing box ticked (services/practiceFreedomAudit.ts).
 *
 * Its own route rather than /forms/:slug/submit: first name is optional here
 * ("Hey!" when absent), the stage must not reach the contact's
 * `practice_stage` (which drives the quiz routing), and enrollment must never
 * exit another active sequence.
 */
export const practiceFreedomAuditRouter = Router();

/** Emails whatever address it is given, so a tight hourly ceiling per IP. */
const freedomAuditIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});

const envelopeSchema = z.object({
  data: z.record(z.string(), z.unknown()),
  company: z.string().max(200).optional(),
  elapsedMs: z.number().int().nonnegative().optional(),
});

practiceFreedomAuditRouter.post(
  "/practice-freedom-audit/results",
  leadsLimiter,
  freedomAuditIpLimiter,
  asyncHandler(async (req, res) => {
    const envelope = envelopeSchema.safeParse(req.body);
    if (!envelope.success) throw badRequest("Invalid submission");

    // A script gets the answer a person gets, and nothing is written or sent.
    if (isAutomatedSubmission(envelope.data)) {
      res.status(201).json({ ok: true, resultsEmailed: true });
      return;
    }

    const form = (
      await pool.query<{ id: number; name: string }>(`SELECT id, name FROM forms WHERE slug = $1 AND published = true`, [
        FREEDOM_AUDIT_FORM_SLUG,
      ])
    ).rows[0];
    if (!form) throw notFound("Emailed results are not available right now.");

    const checked = readFreedomAuditSubmission(envelope.data.data);
    if ("problem" in checked) throw badRequest(checked.problem);

    const validation = await validateCollectedEmail(checked.email);
    if (!validation.accepted) throw badRequest(validation.reason || "Please check your email address.");

    // Stored first and on its own, once per event id. A repeat of the same
    // event reports what happened the first time instead of sending again.
    const inserted = await pool.query<{ id: number }>(
      `INSERT INTO form_submissions (form_id, data, email, ip, user_agent)
       SELECT $1, $2::jsonb, $3, $4, $5
        WHERE NOT EXISTS (SELECT 1 FROM form_submissions WHERE form_id = $1 AND data->>'event_id' = $6)
       RETURNING id`,
      [
        form.id,
        JSON.stringify(checked.data),
        checked.email,
        (req.ip ?? "").slice(0, 64),
        String(req.get("user-agent") ?? "").slice(0, 500),
        checked.eventId,
      ],
    );
    const submissionId = inserted.rows[0]?.id;
    if (!submissionId) {
      const prior = await pool.query(
        `SELECT 1 FROM email_messages m JOIN form_submissions s ON s.id = m.source_id
          WHERE m.topic = $1 AND s.form_id = $2 AND s.data->>'event_id' = $3 AND m.status IN ('sent', 'delivered') LIMIT 1`,
        [FREEDOM_AUDIT_EMAIL_TOPIC, form.id, checked.eventId],
      );
      res.status(200).json({ ok: true, duplicate: true, resultsEmailed: Boolean(prior.rows[0]) });
      return;
    }

    await afterSubmission(`the send counter on ${FREEDOM_AUDIT_FORM_SLUG}`, () =>
      pool.query(`UPDATE forms SET submit_count = submit_count + 1 WHERE id = $1`, [form.id]),
    );

    const origin = `form: ${FREEDOM_AUDIT_FORM_SLUG}`;
    const contact = await afterSubmission(`the contact record for ${FREEDOM_AUDIT_FORM_SLUG}`, () =>
      upsertContactWithStatus({
        email: checked.email,
        firstName: checked.firstName || undefined,
        source: origin,
        consentSource: origin,
        consentIp: req.ip ?? "",
      }),
    );
    const contactId = contact?.id ?? null;

    if (contact) {
      // Before anything that could start marketing: an unticked box leaves a
      // new contact `never_subscribed`; a tick never overrides an opt-out.
      await afterSubmission(`the marketing consent on ${FREEDOM_AUDIT_FORM_SLUG}`, () =>
        applyBossAssessmentConsent(contact.id, contact.created, checked.marketingConsent),
      );
      await afterSubmission(`attaching submission ${submissionId} to its contact`, async () => {
        await pool.query(`UPDATE form_submissions SET contact_id = $2 WHERE id = $1 AND contact_id IS NULL`, [
          submissionId,
          contact.id,
        ]);
        await recordActivity({
          contactId: contact.id,
          kind: "form.submitted",
          title: `Filled in ${form.name}`,
          subjectType: "form",
          subjectId: form.id,
        });
      });
      if (contact.created) {
        await afterSubmission(`the contact_created event for ${submissionId}`, () =>
          publishDomainEvent("contact_created", {
            eventKey: `contact-created:${contact.id}`,
            contactId: contact.id,
            email: checked.email,
            name: checked.firstName,
            source: origin,
          }),
        );
      }
    }

    await afterSubmission(`the form_submitted event for ${submissionId}`, () =>
      publishDomainEvent("form_submitted", {
        eventKey: `form-submitted:${submissionId}`,
        contactId,
        email: checked.email,
        name: checked.firstName,
        subjectId: form.id,
        source: `form:${FREEDOM_AUDIT_FORM_SLUG}`,
      }),
    );
    if (contactId !== null) {
      await afterSubmission(`sequence exclude rules for ${submissionId}`, () =>
        exitContactOnFormSubmission(contactId, form.id, `filled in ${form.name}`),
      );
    }

    // Email 1: the requested results, with or without marketing consent.
    const sent = await afterSubmission(`the results email for submission ${submissionId}`, () =>
      sendFreedomAuditResults({
        email: checked.email,
        firstName: checked.firstName,
        result: checked.result,
        submissionId,
        contactId,
      }),
    );

    // Emails 2-3: separate consent, and never over another pathway.
    if (contactId !== null) {
      const outcome = await afterSubmission(`the follow-up enrollment for submission ${submissionId}`, () =>
        enrollFreedomAuditFollowup({
          contactId,
          email: checked.email,
          consented: checked.marketingConsent,
          completedAt: new Date(),
          mergeFields: freedomAuditMergeFields(checked),
        }),
      );
      if (outcome) {
        await afterSubmission(`recording the follow-up outcome on ${submissionId}`, () =>
          pool.query(`UPDATE form_submissions SET data = data || jsonb_build_object('followup', $2::text) WHERE id = $1`, [
            submissionId,
            outcome,
          ]),
        );
      }
    }

    res.status(201).json({ ok: true, resultsEmailed: sent === true });
  }),
);
