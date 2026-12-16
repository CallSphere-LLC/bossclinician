-- Practice Freedom Scorecard v5 (Yvette, 15 Dec 2026) replaces the Practice
-- Freedom Audit on /practice-freedom-audit.
--
-- 1. The `practice-freedom-scorecard` form: every lead and completion is one
--    row in form_submissions (admin > Forms > submissions). Published: its flag
--    switches the Scorecard backend, including the requested-results email
--    (PFS-00A / PFS-00B), which is transactional and needs no marketing consent.
-- 2. Five promotional sequences, ALL created as status 'draft'. Nothing
--    enrolls into a draft (services/practiceFreedomScorecard.ts checks 'active').
--    The Club bridge is NOT connected to Practice Prep (497) or the Club
--    campaign (508). The resource email (PFS-R01) and the incomplete reminder
--    (PFS-01) also have their email disabled.
--
-- The old audit form (practice-freedom-audit) and its paused follow-up (507)
-- are left exactly as they are: history is kept and nothing is re-activated.
-- Idempotent: rows are matched by slug; running it again changes nothing.

INSERT INTO forms (slug, name, description, fields, submit_label, success_message, create_lead, published, notify_on_submit)
VALUES ('practice-freedom-scorecard', 'Practice Freedom Scorecard', 'Leads and results from the Practice Freedom Scorecard (v5) on /practice-freedom-audit. Written by the page, not a form builder form.', $f$[{"key": "first_name", "type": "hidden", "label": "First name", "required": false}, {"key": "email", "type": "hidden", "label": "Email", "required": false}, {"key": "status", "type": "hidden", "label": "Status (started / completed)", "required": false}, {"key": "assessment_version", "type": "hidden", "label": "Scorecard version", "required": false}, {"key": "stage", "type": "hidden", "label": "Practice stage", "required": false}, {"key": "ceo_priority", "type": "hidden", "label": "CEO priority (group stages)", "required": false}, {"key": "assessment_path", "type": "hidden", "label": "Path (launch_readiness / practice_freedom)", "required": false}, {"key": "suggested_journey", "type": "hidden", "label": "Journey (practice_prep / lounge / boardroom_application)", "required": false}, {"key": "recommended_programs", "type": "hidden", "label": "Recommended programs", "required": false}, {"key": "total", "type": "hidden", "label": "Total (out of 32)", "required": false}, {"key": "scores", "type": "hidden", "label": "Category scores (out of 8)", "required": false}, {"key": "priority", "type": "hidden", "label": "Priority", "required": false}, {"key": "priority_areas", "type": "hidden", "label": "Lowest area(s)", "required": false}, {"key": "chosen_priority", "type": "hidden", "label": "Priority chosen among tied areas", "required": false}, {"key": "strong", "type": "hidden", "label": "All areas 7 or 8", "required": false}, {"key": "uncertain", "type": "hidden", "label": "Answered I don't know (Q3/Q8)", "required": false}, {"key": "support", "type": "hidden", "label": "Support preference (unscored)", "required": false}, {"key": "product", "type": "hidden", "label": "Matched paid resource", "required": false}, {"key": "marketing_consent", "type": "hidden", "label": "Optional marketing box ticked", "required": false}, {"key": "consent_at", "type": "hidden", "label": "Marketing consent time", "required": false}, {"key": "consent_version", "type": "hidden", "label": "Consent wording version", "required": false}, {"key": "results_emailed", "type": "hidden", "label": "Results email sent", "required": false}, {"key": "followup", "type": "hidden", "label": "Promotional follow-up outcome", "required": false}, {"key": "started_at", "type": "hidden", "label": "Started", "required": false}, {"key": "completed_at", "type": "hidden", "label": "Completed", "required": false}, {"key": "q1", "type": "hidden", "label": "Q1 answer (1-5)", "required": false}, {"key": "q2", "type": "hidden", "label": "Q2 answer (1-5)", "required": false}, {"key": "q3", "type": "hidden", "label": "Q3 answer (1-5)", "required": false}, {"key": "q4", "type": "hidden", "label": "Q4 answer (1-5)", "required": false}, {"key": "q5", "type": "hidden", "label": "Q5 answer (1-5)", "required": false}, {"key": "q6", "type": "hidden", "label": "Q6 answer (1-5)", "required": false}, {"key": "q7", "type": "hidden", "label": "Q7 answer (1-5)", "required": false}, {"key": "q8", "type": "hidden", "label": "Q8 answer (1-5)", "required": false}]$f$::jsonb, 'Start My Free Scorecard', 'Thanks!', true, true, false)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO email_sequences (name, slug, description, status, topic, skip_weekends, use_contact_timezone, timezone, send_at_minute, exit_on_purchase, allow_reentry, sales_family, sales_start_position, completion_anchored, folder)
VALUES ($s$Practice Freedom Scorecard: Club bridge (PFS-C01) — DRAFT$s$, 'practice-freedom-scorecard-club-bridge', $s$Opted-in launch/new completions. Day 1 bridge only; NOT connected to Practice Prep (497) or the Club campaign (508) until the client confirms the entry point.$s$, 'draft', 'marketing', false, false, 'America/Los_Angeles', 540, true, false, 'freedom_scorecard', 1, true, 'Practice Freedom Scorecard')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 1, 1440, $e$Before you hand in that resignation letter…$e$, $e$Your clinical experience is valuable. Take a sneak peek at The Boss Move.$e$, $e$Hey {{firstName}},

You can spend years becoming a therapist and still find yourself staring at a blank spreadsheet, wondering what your private practice will actually cost to run.

When I started my practice in 2018, I was still working part-time in dialysis. I didn't have to quit everything on day one. I had to learn how to build a business that could eventually support the decision to leave.

Graduate school prepared me to work with clients. It didn't teach me how to run a business.

That's why I created the Boss Clinician Club.

Your readiness results highlighted **{{custom.scorecard_priority_name}}**. Rather than trying to solve everything at once, start with the foundation you need for your practice's next chapter.

I’ve recorded a sneak peek of The Boss Move, the curriculum inside the Club. Take a look before deciding what kind of support you need to build your practice.

[Watch The Boss Move Sneak Peek](https://drive.google.com/file/d/1zdrpQ3pq49d9eYMlcgYDHlXR932AAjCc/view?usp=drive_link "button")

If you’d rather begin with the free Practice Prep Training, that option is available too.

[Explore the Practice Prep Training](https://www.bossclinician.com/practicepreptraining "button")

To Your Success,

Yvette$e$, true, 'PFS-C01' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-club-bridge' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 1);

INSERT INTO sequence_exclude_offers (sequence_id, offer_id)
SELECT q.id, o.id FROM email_sequences q JOIN offers o ON o.slug IN ('the-club')
 WHERE q.slug = 'practice-freedom-scorecard-club-bridge' ON CONFLICT DO NOTHING;

INSERT INTO email_sequences (name, slug, description, status, topic, skip_weekends, use_contact_timezone, timezone, send_at_minute, exit_on_purchase, allow_reentry, sales_family, sales_start_position, completion_anchored, folder)
VALUES ($s$Practice Freedom Scorecard: Lounge journey (PFS-L01–L04) — DRAFT$s$, 'practice-freedom-scorecard-lounge', $s$Opted-in practice-freedom completions routed to the Lounge (solo; hire/team with revenue, operations or capacity priority).$s$, 'draft', 'marketing', false, false, 'America/Los_Angeles', 540, true, false, 'freedom_scorecard', 1, true, 'Practice Freedom Scorecard')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 1, 1440, $e$What would it take to work just 3–4 days a week in your practice?$e$, $e$Without cramming five days of clients into four.$e$, $e$Hey {{firstName}},

Picture closing your laptop on Thursday and knowing you’re done with work for the week.

No moving Friday’s clients into Thursday. No catching up on notes over the weekend. No counting the sessions you need to squeeze in next week to make up for the day off.

A three- or four-day workweek sounds wonderful until you realize you’re trying to fit five days of work into four.

The question isn’t simply how to work fewer days. It’s whether the way your practice currently operates could support that schedule.

Your Scorecard highlighted **{{custom.scorecard_priority_name}}** as an area to pay attention to.

Before you decide you need more clients, more hours or even another clinician, look at what your existing practice is asking of you.

Inside the Lounge, we work on the business underneath your calendar, so you can explore what a shorter, sustainable workweek would require in your actual practice—whether you work solo or lead a team.

[Explore the Lounge](https://www.bossclinician.com/lounge "button")

To Your Success,

Yvette$e$, true, 'PFS-L01' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-lounge' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 1);

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 2, 4320, $e$Being fully booked can hide a business problem$e$, $e$More appointments aren't always the answer.$e$, $e$Hey {{firstName}},

I want to challenge something we hear a lot in private practice: a full caseload means you're doing well.

A full calendar tells you you're busy.

It doesn't necessarily tell you what you kept after expenses, how many unpaid hours you worked, or whether your practice could handle a week away.

And if your calendar isn't full, adding more sessions isn't the only question to ask either. Where are your inquiries coming from? Which of those are turning into clients?

The point is to stop making decisions about your practice based on how full your calendar looks alone.

You don't have to hire a team to create a business that works better for you. I want you to have options whether you're an established solo owner or you already lead a team.

That's exactly why the Lounge exists.

[See how the Lounge can support my practice](https://www.bossclinician.com/lounge "button")

To Your Success,

Yvette$e$, true, 'PFS-L02' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-lounge' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 2);

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 3, 7200, $e$Those business notes aren't going to implement themselves$e$, $e$Take a look inside the Lounge and see what support looks like.$e$, $e$Hey {{firstName}},

Maybe you have a notebook full of business ideas. A spreadsheet you haven't opened since last quarter. A referral strategy you meant to start after you finished your documentation.

You already know your practice needs attention. But when the last client leaves, there's still a full list of responsibilities waiting.

That is why I wanted the Lounge to be more than another place to collect information.

Inside the Lounge, you'll work on the practice you've already built through structured business education, practical tools, ongoing strategy sessions and a community of practice owners.

The goal isn't for you to finish a lesson and feel productive for an afternoon. It's to help you turn the decisions that have been sitting in that notebook into work you can actually implement.

Start with what your Scorecard showed you: {{custom.scorecard_priority_name}}.

You don’t have to guess what the Lounge looks like from the outside. I’ve recorded a sneak peek so you can see it for yourself and decide whether this is the kind of support you’ve been looking for.

[Watch the Lounge Sneak Peek](https://drive.google.com/file/d/1QjdJGHHjZfF9s5h3l0fHEbfvXLicHrzz/view?usp=drive_link "button")

When you’ve watched it, you can explore the membership options.

[Take a look inside the Lounge](https://www.bossclinician.com/lounge "button")

To Your Success,

Yvette$e$, true, 'PFS-L03' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-lounge' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 3);

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 4, 11520, $e$What if your next goal isn't more clients?$e$, $e$Your practice is allowed to support a different season of life.$e$, $e$Hey {{firstName}},

When you first started your practice, getting clients and generating revenue might have been the biggest goals.

Now, the thing you want might be simpler: having a weekday to yourself without moving six appointments, feeling confident about the numbers before you take time off, or closing your laptop at the end of the workday.

That doesn't necessarily mean building a bigger practice. It might mean making the one you've already built work differently.

If you want support figuring out what that looks like for your business, I'd love for you to explore the Lounge.

It's designed for established practice owners who want to make intentional decisions about how they work, earn and operate.

[Explore Lounge membership](https://www.bossclinician.com/lounge "button")

You can also revisit your results whenever you're ready.

To Your Success,

Yvette$e$, true, 'PFS-L04' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-lounge' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 4);

INSERT INTO sequence_exclude_offers (sequence_id, offer_id)
SELECT q.id, o.id FROM email_sequences q JOIN offers o ON o.slug IN ('the-lounge','the-lounge-vip','the-lounge-vip-free','the-boss-boardroom')
 WHERE q.slug = 'practice-freedom-scorecard-lounge' ON CONFLICT DO NOTHING;

INSERT INTO sequence_exclude_forms (sequence_id, form_id)
SELECT q.id, f.id FROM email_sequences q JOIN forms f ON f.slug IN ('boardroom-application')
 WHERE q.slug = 'practice-freedom-scorecard-lounge' ON CONFLICT DO NOTHING;

INSERT INTO email_sequences (name, slug, description, status, topic, skip_weekends, use_contact_timezone, timezone, send_at_minute, exit_on_purchase, allow_reentry, sales_family, sales_start_position, completion_anchored, folder)
VALUES ($s$Practice Freedom Scorecard: Boardroom journey (PFS-B01–B04) — DRAFT$s$, 'practice-freedom-scorecard-boardroom', $s$Opted-in hire/team completions whose CEO priority is team or ceo. Application-only; exits on application submission.$s$, 'draft', 'marketing', false, false, 'America/Los_Angeles', 540, true, false, 'freedom_scorecard', 1, true, 'Practice Freedom Scorecard')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 1, 1440, $e$Your next decision isn't about filling another appointment slot$e$, $e$It might be your first hire, or the team you've already built.$e$, $e$Hey {{firstName}},

There comes a moment in practice ownership when the questions change.

You're no longer just thinking about getting your next client.

You're asking whether the practice could support another provider, how to decide what responsibilities to delegate, or why the team still needs you to answer everything.

Based on the answers you shared with the Scorecard, the decisions you're navigating may be shifting toward leadership.

And the skills that make you an excellent therapist aren't automatically the same skills you need to lead a business.

That is the work we focus on inside the Boardroom: the decisions around money, team, systems and growth that require you to think like the owner, not just the clinician.

[Explore the Boardroom](https://www.bossclinician.com/boardroom "button")

The Boardroom is application-only. Your Scorecard suggests a possible fit, but it's not an acceptance.

To Your Success,

Yvette$e$, true, 'PFS-B01' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-boardroom' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 1);

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 2, 4320, $e$Before your next hire, ask what you're actually trying to solve$e$, $e$A team changes the business. It doesn't automatically simplify it.$e$, $e$Hey {{firstName}},

When you're preparing for your first hire, it's easy to picture the relief of someone else handling the work.

When you already have a team, you know the other side: a staff question can turn into a meeting, a schedule change can become a bigger operational decision, and payroll arrives whether or not every appointment is filled.

I've experienced building a group practice, including changing how my team was structured over time.

What I learned is that a team is not a substitute for a well-run business.

Before deciding who you need next, it helps to know what you want that person to take ownership of and what the business can support.

Inside the Boardroom, those are the kinds of real decisions we work through.

[See whether the Boardroom fits my next season](https://www.bossclinician.com/boardroom "button")

To Your Success,

Yvette$e$, true, 'PFS-B02' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-boardroom' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 2);

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 3, 7200, $e$Who do you talk to when it's a CEO decision?$e$, $e$See the private mastermind before you decide whether to apply.$e$, $e$Hey {{firstName}},

Imagine having to decide whether to add a clinician, change a compensation structure or delegate a responsibility that's been yours for years.

You can Google a hundred different opinions.

But those opinions don't know your team, your numbers or what you're trying to build.

That's why the Boardroom is a private mastermind for practice owners actively preparing to build a team or already leading one.

It's a space for executive-level strategy, accountability and thoughtful conversations about the decisions shaping your practice.

It is intentionally application-only because I want to understand the business you're bringing into the room.

I’ve recorded a sneak peek of the Boardroom so you can get a closer look before deciding whether to apply. I want you to be able to evaluate this next step with intention, not just because you feel like you should be scaling.

[Watch the Boardroom Sneak Peek](https://drive.google.com/file/d/1j0iIrSgPWYd-gWi2G-Mgt8XHWHiYu7OA/view?usp=drive_link "button")

If it feels like the right next conversation, learn more about the application process.

[Learn about the Boardroom and its application](https://www.bossclinician.com/boardroom "button")

To Your Success,

Yvette$e$, true, 'PFS-B03' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-boardroom' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 3);

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 4, 11520, $e$Is this the season to scale, or to strengthen what you built?$e$, $e$Both are valid decisions. They need different kinds of support.$e$, $e$Hey {{firstName}},

You don't have to hire just because your calendar is full.

And if you already have a team, you don't have to keep growing simply because that was the original goal.

The question is what your practice needs from you now.

If you're actively navigating leadership, team growth or CEO-level business decisions, the Boardroom may be the right next step. I'd love to learn more about what you're building and the decisions you're facing.

[Apply for the Boardroom](https://www.bossclinician.com/boardroom "button")

If your priority is strengthening your current schedule, revenue model and day-to-day business operations rather than scaling a team, the Lounge is another option.

[Explore the Lounge instead](https://www.bossclinician.com/lounge "button")

Neither decision makes you more or less of a business owner. The right support is the one that fits your season.

To Your Success,

Yvette$e$, true, 'PFS-B04' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-boardroom' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 4);

INSERT INTO sequence_exclude_offers (sequence_id, offer_id)
SELECT q.id, o.id FROM email_sequences q JOIN offers o ON o.slug IN ('the-boss-boardroom')
 WHERE q.slug = 'practice-freedom-scorecard-boardroom' ON CONFLICT DO NOTHING;

INSERT INTO sequence_exclude_forms (sequence_id, form_id)
SELECT q.id, f.id FROM email_sequences q JOIN forms f ON f.slug IN ('boardroom-application')
 WHERE q.slug = 'practice-freedom-scorecard-boardroom' ON CONFLICT DO NOTHING;

INSERT INTO email_sequences (name, slug, description, status, topic, skip_weekends, use_contact_timezone, timezone, send_at_minute, exit_on_purchase, allow_reentry, sales_family, sales_start_position, completion_anchored, folder)
VALUES ($s$Practice Freedom Scorecard: paid resource (PFS-R01) — HELD$s$, 'practice-freedom-scorecard-resource', $s$Day 11 product email. Held (email disabled, nothing enrolls): needs ownership suppression, checkout verification and Club timing approval before use.$s$, 'draft', 'marketing', false, false, 'America/Los_Angeles', 540, true, false, 'freedom_scorecard', 1, true, 'Practice Freedom Scorecard')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 1, 15840, $e${{firstName}}, here's a smaller place to start$e$, $e$A resource matched to what you selected in the Scorecard.$e$, $e$Hey {{firstName}},

You told me that {{custom.scorecard_support_readable}} was an area where you would appreciate support.

You don't have to commit to an entire program to begin working on that one part of your practice.

{{custom.scorecard_product_paragraph}}

If that's the decision you want to focus on first, this is a resource worth exploring.

[Explore {{custom.scorecard_product_title}}]({{custom.scorecard_product_url}} "button")

No need to solve everything at once. Make the next decision that fits where you are.

To Your Success,

Yvette$e$, false, 'PFS-R01' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-resource' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 1);

INSERT INTO email_sequences (name, slug, description, status, topic, skip_weekends, use_contact_timezone, timezone, send_at_minute, exit_on_purchase, allow_reentry, sales_family, sales_start_position, completion_anchored, folder)
VALUES ($s$Practice Freedom Scorecard: incomplete reminder (PFS-01) — DISABLED$s$, 'practice-freedom-scorecard-reminder', $s$Disabled by default per v5. Needs approval plus secure resumable assessments; nothing in code enrolls into it.$s$, 'draft', 'marketing', false, false, 'America/Los_Angeles', 540, true, false, 'freedom_scorecard', 1, true, 'Practice Freedom Scorecard')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO sequence_emails (sequence_id, position, delay_minutes, subject, preview_text, body_md, enabled, import_name)
SELECT id, 1, 1440, $e${{firstName}}, want to finish your Scorecard?$e$, $e$Your assessment is waiting when you have a few minutes.$e$, $e$Hey {{firstName}},

You started the Practice Freedom Scorecard but haven't finished it yet.

I know how easy it is to open something between sessions and have the next client walk in before you get a chance to finish.

Whenever you have a few minutes, come back and see which part of your practice deserves your attention next.

[Start the Scorecard](https://www.bossclinician.com/practice-freedom-audit "button")

You'll need to restart from the beginning. There's no purchase required to receive your results.

To Your Success,

Yvette$e$, false, 'PFS-01' FROM email_sequences
 WHERE slug = 'practice-freedom-scorecard-reminder' AND NOT EXISTS (SELECT 1 FROM sequence_emails e WHERE e.sequence_id = email_sequences.id AND e.position = 1);
