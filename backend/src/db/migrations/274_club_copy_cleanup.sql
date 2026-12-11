-- Club copy cleanup (owner approval, Gmail 2026-12-11 section 1: "update any outdated
-- information ... to reflect the current approved Club structure"; all previously
-- submitted Club email sequences approved). The Club is now self-paced The Boss Move
-- curriculum, 5.75 CE hours, lifetime educational access per the agreement and
-- 12 months of complimentary community (source of truth: /club and migration 262).
--
-- Ports the sequence/automation copy of staging migration 252 (club-email-review.md),
-- minus the parts main already shipped (499 pause = 264; Practice Prep 497 = 263),
-- and adds the Club community description/guidelines and lesson 253.
-- COPY ONLY: no subscription position, next_send_at, enabled flag, grant, order or
-- contract is touched. Every UPDATE is keyed by id and guarded on the old wording,
-- so it is idempotent and a no-op on an empty database (CI).
-- Rollback: ops backup file ~/boss-club-staging/ops/club-copy-cleanup-rollback.sql
-- (pre-change rows captured from production before release).

-- 1577: Removes the personal 15-minute Kickstart Call (no calls / no personalized feedback) and 'a coach'.
UPDATE sequence_emails
SET body_md = replace(replace(body_md,
    $q$<p><strong>Step 4: Book Your Kickstart Call</strong>
As a Club member, you get a personal 15-minute call with me before you dive in. <strong><a href="https://tidycal.com/profitwithyvette/boss-move-kickstart-call-15-minutes">Book it here</a></strong>. Come with your one biggest question. You'll leave knowing your first three moves.</p>$q$,
    $q$<p><strong>Step 4: Say Hello in the Club Community</strong>
Your 12 months of complimentary Club community access begins when your course access does, so it's open now. Introduce yourself and share the one thing you want to build first. You'll find clinicians working through the same roadmap right alongside you.</p>$q$),
    $q$There's no clock running against you here, just a roadmap, a coach, and a room full of clinicians building right alongside you.$q$,
    $q$There's no clock running against you here, just a roadmap you can come back to whenever you need it, and a room full of clinicians building right alongside you.$q$),
    updated_at = now()
WHERE id = 1577
  AND strpos(body_md, $q$<p><strong>Step 4: Book Your Kickstart Call</strong>
As a Club member, you get a personal 15-minute call with me before you dive in. <strong><a href="https://tidycal.com/profitwithyvette/boss-move-kickstart-call-15-minutes">Book it here</a></strong>. Come with your one biggest question. You'll leave knowing your first three moves.</p>$q$) > 0;

-- 1578: Removes implied results guarantee ('#4 Get results ... is inevitable'); makes the 6-12 week estimate non-binding.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(body_md,
    $q$The transformation you’re about to experience during our time together will be incredibly impactful for you and your practice as long as you commit to doing the work and asking for help when you need it.$q$,
    $q$The work you’re about to do inside The Boss Move can make a real difference for you and your practice, especially when you commit to doing the work and asking for help in the community when you need it.$q$),
    $q$<p>4. Get results.</p>$q$,
    $q$<p>4. Keep building.</p>$q$),
    $q$(Remember, #4 is inevitable as long as you’re doing the first three.)$q$,
    $q$(Remember, #4 gets easier every time you do the first three.)$q$),
    $q$From Working For Someone Else to Legally Set-Up Practice Owner should take about 6-12 weeks to complete.$q$,
    $q$From Working For Someone Else to Legally Set-Up Practice Owner is designed to take about 6-12 weeks, but there’s no deadline. Move at your own pace.$q$),
    updated_at = now()
WHERE id = 1578
  AND strpos(body_md, $q$The transformation you’re about to experience during our time together will be incredibly impactful for you and your practice as long as you commit to doing the work and asking for help when you need it.$q$) > 0;

-- 1579: Removes office hours, live Q&As, live calls and guaranteed answers from Yvette; adds 12-month community term.
UPDATE sequence_emails
SET body_md = replace(replace(replace(body_md,
    $q$<p><strong>2. Office Hours</strong></p>
<p><strong>3. Live Q&amp;As with Yvette</strong></p>$q$,
    $q$<p><strong>2. How Questions Work</strong></p>$q$),
    $q$You can also post your questions so that we can answer them during the next office hours.$q$,
    $q$Your complimentary Club community access lasts 12 months from the day your course access began. Post your questions there so fellow members can weigh in.$q$),
    $q$<p><strong>OFFICE HOURS</strong></p>
<p>Here’s How Office Hours Work:</p>
<ol>
<li>Post your question(s) inside the Leap community.</li>
<li>All questions posted inside the community will be answered back by Yvette during regularly scheduled Office Hours.</li>
<li>If you post a question in the group outside of those Office Hours, Yvette will respond at the next scheduled session or during the live Calls</li>
</ol>
<p><em><strong>All office hours and Q &amp;As will be recorded and can be found inside the Leap community.</strong></em></p>$q$,
    $q$<p><strong>HOW QUESTIONS WORK</strong></p>
<p>Here’s How It Works:</p>
<ol>
<li>Post your question(s) inside the Leap community using #ASK.</li>
<li>Fellow members share what has worked for them, and I pop into the conversation from time to time.</li>
<li>The Club doesn’t include live calls, office hours, or personalized feedback, so The Boss Move lessons, templates, and resources are your home base for step-by-step answers.</li>
</ol>$q$),
    updated_at = now()
WHERE id = 1579
  AND strpos(body_md, $q$<p><strong>2. Office Hours</strong></p>
<p><strong>3. Live Q&amp;As with Yvette</strong></p>$q$) > 0;

-- 1581: Adds one framing paragraph: self-paced implementation companion, no calls.
UPDATE sequence_emails
SET body_md = replace(body_md,
    $q$<p>Hey {{firstName}},</p>
<p>Desmond Tutu once wisely said$q$,
    $q$<p>Hey {{firstName}},</p>
<p>Over the next 24 weeks, I’ll check in with a short note like this one. Think of these as a companion while you work through The Boss Move at your own pace. There are no calls to attend and no deadline to beat. Read, reflect, and take the next step that fits where you are.</p>
<p>Desmond Tutu once wisely said$q$),
    updated_at = now()
WHERE id = 1581
  AND strpos(body_md, $q$<p>Hey {{firstName}},</p>
<p>Desmond Tutu once wisely said$q$) > 0;

-- 1589: Removes cohort/phase pacing.
UPDATE sequence_emails
SET body_md = replace(replace(body_md,
    $q$During this point in the **Boss Clinician Club**, we’re focusing on building habits that *actually* sustain client attraction.$q$,
    $q$Wherever you are in the **Boss Clinician Club**, this is a good moment to focus on building habits that *actually* sustain client attraction.$q$),
    $q$This is the rhythm we’re creating during this phase — one that helps you stay *seen*, *booked*, and *sustainable.*$q$,
    $q$This is the rhythm worth creating, at whatever pace fits your season — one that helps you stay *seen*, *booked*, and *sustainable.*$q$),
    updated_at = now()
WHERE id = 1589
  AND strpos(body_md, $q$During this point in the **Boss Clinician Club**, we’re focusing on building habits that *actually* sustain client attraction.$q$) > 0;

-- 1590: Removes cohort phase and implied ongoing coaching.
UPDATE sequence_emails
SET body_md = replace(replace(body_md,
    $q$Here in **this Phase**, you’ve already laid the foundation, clarified your authority, and begun building strong marketing systems.$q$,
    $q$By now, you may have laid the foundation, clarified your authority, and begun building strong marketing systems. If you’re not there yet, that’s okay. There’s no deadline here.$q$),
    $q$You’ve got this — and we’re walking with you every step of the way.$q$,
    $q$You’ve got this — and the Club community is here as you keep building.$q$),
    updated_at = now()
WHERE id = 1590
  AND strpos(body_md, $q$Here in **this Phase**, you’ve already laid the foundation, clarified your authority, and begun building strong marketing systems.$q$) > 0;

-- 1591: Removes cohort timing.
UPDATE sequence_emails
SET body_md = replace(replace(body_md,
    $q$One of the biggest game-changers we’ve seen at this point in the Boss Clinician Club journey (around Week 20) is when members$q$,
    $q$One of the biggest game-changers we’ve seen in the Boss Clinician Club journey is when members$q$),
    $q$At this stage, we focus heavily on building *authority* and staying *visible* to keep that client pipeline full$q$,
    $q$Once your foundation is in place, building *authority* and staying *visible* helps keep that client pipeline full$q$),
    updated_at = now()
WHERE id = 1591
  AND strpos(body_md, $q$One of the biggest game-changers we’ve seen at this point in the Boss Clinician Club journey (around Week 20) is when members$q$) > 0;

-- 1538: Old 6-month coaching program, 2 live calls/month, 6 months community, 4 CEUs only.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(replace(replace(body_md,
    $q$It is a structured 6-month coaching program for therapists who are done guessing$q$,
    $q$It is a self-paced educational program for therapists who are done guessing$q$),
    $q$**5-Module Program with 4 Core NBCC Approved CEUs** on-demand video training you can move through at your own pace and earn continuing education credits while you build$q$,
    $q$**The Boss Move: 5-Module Program with 4.0 NBCC-Approved CE Hours** on-demand video training you can move through at your own pace, earning continuing education credit when you complete the course requirements

**Credential with Confidence** with 1.75 more NBCC-approved CE hours, for 5.75 CE hours in total when you complete each course's requirements, including the exam and evaluation$q$),
    $q$**2 Live Coaching Calls Per Month** with me so you always have a space to bring your real questions and get real answers$q$,
    $q$**Lifetime Access to the Educational Materials** for as long as Boss Clinician maintains and makes them available, so you can come back to any lesson whenever you need it

**The Ramp-Up Rate Formula** included with every enrollment, to help you work out your rates from your very first client$q$),
    $q$**Prepare to Profit Guided Meditation Journal** to build and strengthen your CEO mindset while you build your practice$q$,
    $q$**Prepare to Profit Guided Meditation Journal** to build and strengthen your CEO mindset while you build your practice

**Not Everyone's Therapist** included with your enrollment$q$),
    $q$**Community and Support for 6 Months** so you are never building alone$q$,
    $q$**12 Months of Complimentary Club Community Access** so you are never building alone$q$),
    $q$It is a full program with coaching, tools, templates, and community$q$,
    $q$It is a full program with training, tools, templates, and community$q$),
    updated_at = now()
WHERE id = 1538
  AND strpos(body_md, $q$It is a structured 6-month coaching program for therapists who are done guessing$q$) > 0;

-- 1546: Same as 1538.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(replace(replace(body_md,
    $q$It is a structured 6-month coaching program for therapists who are done guessing$q$,
    $q$It is a self-paced educational program for therapists who are done guessing$q$),
    $q$**5-Module Program with 4 Core NBCC Approved CEUs** on-demand video training you can move through at your own pace and earn continuing education credits while you build$q$,
    $q$**The Boss Move: 5-Module Program with 4.0 NBCC-Approved CE Hours** on-demand video training you can move through at your own pace, earning continuing education credit when you complete the course requirements

**Credential with Confidence** with 1.75 more NBCC-approved CE hours, for 5.75 CE hours in total when you complete each course's requirements, including the exam and evaluation$q$),
    $q$**2 Live Coaching Calls Per Month** with me so you always have a space to bring your real questions and get real answers$q$,
    $q$**Lifetime Access to the Educational Materials** for as long as Boss Clinician maintains and makes them available, so you can come back to any lesson whenever you need it

**The Ramp-Up Rate Formula** included with every enrollment, to help you work out your rates from your very first client$q$),
    $q$**Prepare to Profit Guided Meditation Journal** to build and strengthen your CEO mindset while you build your practice$q$,
    $q$**Prepare to Profit Guided Meditation Journal** to build and strengthen your CEO mindset while you build your practice

**Not Everyone's Therapist** included with your enrollment$q$),
    $q$**Community and Support for 6 Months** so you are never building alone$q$,
    $q$**12 Months of Complimentary Club Community Access** so you are never building alone$q$),
    $q$It is a full program with coaching, tools, templates, and community$q$,
    $q$It is a full program with training, tools, templates, and community$q$),
    updated_at = now()
WHERE id = 1546
  AND strpos(body_md, $q$It is a structured 6-month coaching program for therapists who are done guessing$q$) > 0;

-- 1554: Same as 1538.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(replace(replace(body_md,
    $q$It is a structured 6-month coaching program for therapists who are done guessing$q$,
    $q$It is a self-paced educational program for therapists who are done guessing$q$),
    $q$**5-Module Program with 4 Core NBCC Approved CEUs** on-demand video training you can move through at your own pace and earn continuing education credits while you build$q$,
    $q$**The Boss Move: 5-Module Program with 4.0 NBCC-Approved CE Hours** on-demand video training you can move through at your own pace, earning continuing education credit when you complete the course requirements

**Credential with Confidence** with 1.75 more NBCC-approved CE hours, for 5.75 CE hours in total when you complete each course's requirements, including the exam and evaluation$q$),
    $q$**2 Live Coaching Calls Per Month** with me so you always have a space to bring your real questions and get real answers$q$,
    $q$**Lifetime Access to the Educational Materials** for as long as Boss Clinician maintains and makes them available, so you can come back to any lesson whenever you need it

**The Ramp-Up Rate Formula** included with every enrollment, to help you work out your rates from your very first client$q$),
    $q$**Prepare to Profit Guided Meditation Journal** to build and strengthen your CEO mindset while you build your practice$q$,
    $q$**Prepare to Profit Guided Meditation Journal** to build and strengthen your CEO mindset while you build your practice

**Not Everyone's Therapist** included with your enrollment$q$),
    $q$**Community and Support for 6 Months** so you are never building alone$q$,
    $q$**12 Months of Complimentary Club Community Access** so you are never building alone$q$),
    $q$It is a full program with coaching, tools, templates, and community$q$,
    $q$It is a full program with training, tools, templates, and community$q$),
    updated_at = now()
WHERE id = 1554
  AND strpos(body_md, $q$It is a structured 6-month coaching program for therapists who are done guessing$q$) > 0;

-- 1540: Old 6-month coaching program and live calls.
UPDATE sequence_emails
SET body_md = replace(replace(body_md,
    $q$The Boss Clinician Club is a 6-month coaching program for clinicians building their private practice foundation. Two live coaching calls with me every month. On-demand video training with 4 core NBCC approved CEUs.$q$,
    $q$The Boss Clinician Club is a self-paced educational program for clinicians building their private practice foundation. On-demand video training with 5.75 NBCC-approved CE hours across The Boss Move and Credential with Confidence, earned when you complete each course's requirements. Lifetime access to the educational materials for as long as Boss Clinician maintains and makes them available.$q$),
    $q$A community of clinicians navigating the same season.$q$,
    $q$12 months of complimentary Club community access with clinicians navigating the same season.$q$),
    updated_at = now()
WHERE id = 1540
  AND strpos(body_md, $q$The Boss Clinician Club is a 6-month coaching program for clinicians building their private practice foundation. Two live coaching calls with me every month. On-demand video training with 4 core NBCC approved CEUs.$q$) > 0;

-- 1548: Same as 1540.
UPDATE sequence_emails
SET body_md = replace(replace(body_md,
    $q$The Boss Clinician Club is a 6-month coaching program for clinicians building their private practice foundation. Two live coaching calls with me every month. On-demand video training with 4 core NBCC approved CEUs.$q$,
    $q$The Boss Clinician Club is a self-paced educational program for clinicians building their private practice foundation. On-demand video training with 5.75 NBCC-approved CE hours across The Boss Move and Credential with Confidence, earned when you complete each course's requirements. Lifetime access to the educational materials for as long as Boss Clinician maintains and makes them available.$q$),
    $q$A community of clinicians navigating the same season.$q$,
    $q$12 months of complimentary Club community access with clinicians navigating the same season.$q$),
    updated_at = now()
WHERE id = 1548
  AND strpos(body_md, $q$The Boss Clinician Club is a 6-month coaching program for clinicians building their private practice foundation. Two live coaching calls with me every month. On-demand video training with 4 core NBCC approved CEUs.$q$) > 0;

-- 1556: Same as 1540.
UPDATE sequence_emails
SET body_md = replace(replace(body_md,
    $q$The Boss Clinician Club is a 6-month coaching program for clinicians building their private practice foundation. Two live coaching calls with me every month. On-demand video training with 4 core NBCC approved CEUs.$q$,
    $q$The Boss Clinician Club is a self-paced educational program for clinicians building their private practice foundation. On-demand video training with 5.75 NBCC-approved CE hours across The Boss Move and Credential with Confidence, earned when you complete each course's requirements. Lifetime access to the educational materials for as long as Boss Clinician maintains and makes them available.$q$),
    $q$A community of clinicians navigating the same season.$q$,
    $q$12 months of complimentary Club community access with clinicians navigating the same season.$q$),
    updated_at = now()
WHERE id = 1556
  AND strpos(body_md, $q$The Boss Clinician Club is a 6-month coaching program for clinicians building their private practice foundation. Two live coaching calls with me every month. On-demand video training with 4 core NBCC approved CEUs.$q$) > 0;

-- 1541: Old 6-month commitment / coaching-call contrast.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(body_md,
    $q$what the Boss Clinician Club offers clinicians who are ready to build their practice with full support.$q$,
    $q$what the Boss Clinician Club offers clinicians who are ready to build their practice with the full roadmap.$q$),
    $q$But I also know that a 6-month program is a real commitment.$q$,
    $q$But I also know that the full program is a real commitment.$q$),
    $q$No 6-month commitment. No coaching calls to schedule. Just the essential foundation$q$,
    $q$A smaller commitment. Just the essential foundation$q$),
    $q$see how I teach before committing to six months together$q$,
    $q$see how I teach before committing to the full program$q$),
    updated_at = now()
WHERE id = 1541
  AND strpos(body_md, $q$what the Boss Clinician Club offers clinicians who are ready to build their practice with full support.$q$) > 0;

-- 1549: Same as 1541.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(body_md,
    $q$what the Boss Clinician Club offers clinicians who are ready to build their practice with full support.$q$,
    $q$what the Boss Clinician Club offers clinicians who are ready to build their practice with the full roadmap.$q$),
    $q$But I also know that a 6-month program is a real commitment.$q$,
    $q$But I also know that the full program is a real commitment.$q$),
    $q$No 6-month commitment. No coaching calls to schedule. Just the essential foundation$q$,
    $q$A smaller commitment. Just the essential foundation$q$),
    $q$see how I teach before committing to six months together$q$,
    $q$see how I teach before committing to the full program$q$),
    updated_at = now()
WHERE id = 1549
  AND strpos(body_md, $q$what the Boss Clinician Club offers clinicians who are ready to build their practice with full support.$q$) > 0;

-- 1543: No coaching in the Club.
UPDATE sequence_emails
SET body_md = replace(body_md,
    $q$The Club supports implementation through The Boss Move curriculum, tools, and coaching.$q$,
    $q$The Club supports implementation through The Boss Move curriculum, tools, and community.$q$),
    updated_at = now()
WHERE id = 1543
  AND strpos(body_md, $q$The Club supports implementation through The Boss Move curriculum, tools, and coaching.$q$) > 0;

-- 1551: No coaching in the Club.
UPDATE sequence_emails
SET body_md = replace(body_md,
    $q$The Club provides further structure and coaching when you’re ready to work through implementation.$q$,
    $q$The Club provides further structure, tools, and community when you’re ready to work through implementation.$q$),
    updated_at = now()
WHERE id = 1551
  AND strpos(body_md, $q$The Club provides further structure and coaching when you’re ready to work through implementation.$q$) > 0;

-- 1552: No coaching in the Club.
UPDATE sequence_emails
SET body_md = replace(body_md,
    $q$the Club’s roadmap and coaching support the financial planning$q$,
    $q$the Club’s roadmap and tools support the financial planning$q$),
    updated_at = now()
WHERE id = 1552
  AND strpos(body_md, $q$the Club’s roadmap and coaching support the financial planning$q$) > 0;

-- 1565: Six months of coaching, live calls, outcome promise, Ramp-Up as bonus.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(replace(replace(body_md,
    $q$<p>It takes a plan, coaching, and a community of clinicians doing the same thing you're doing.</p>$q$,
    $q$<p>It takes a plan, the right tools, and a community of clinicians doing the same thing you're doing.</p>$q$),
    $q$<p>Six months of coaching built around one outcome:</p>$q$,
    $q$<p>A self-paced program built around one goal:</p>$q$),
    $q$<li>You launch a private practice that replaces your salary, without losing your security to get there.</li>$q$,
    $q$<li>Building toward a private practice that can replace your salary, without losing your security to get there.</li>$q$),
    $q$<li>Two live coaching calls a month with me</li>$q$,
    $q$<li>The Boss Move and Credential with Confidence, with 5.75 NBCC-approved CE hours when you complete each course's requirements</li>$q$),
    $q$<li>A community built for your exact stage,$q$,
    $q$<li>12 months of complimentary community access, built for your exact stage,$q$),
    $q$<p>Enroll now and the <strong>Ramp-Up Rate Formula</strong>, the tool that shows you exactly what to charge from your very first client, comes with you as a bonus.</p>$q$,
    $q$<p>Every enrollment includes the <strong>Ramp-Up Rate Formula</strong>, the tool that helps you work out what to charge from your very first client.</p>$q$),
    updated_at = now()
WHERE id = 1565
  AND strpos(body_md, $q$<p>It takes a plan, coaching, and a community of clinicians doing the same thing you're doing.</p>$q$) > 0;

-- 1611: Live coaching calls / real deadlines.
UPDATE sequence_emails
SET body_md = replace(body_md,
    $q$A program with live coaching calls, real deadlines, and a community that expects you to show up and do the work.$q$,
    $q$A clear roadmap, milestones you set for yourself, and a community that expects you to show up and do the work.$q$),
    updated_at = now()
WHERE id = 1611
  AND strpos(body_md, $q$A program with live coaching calls, real deadlines, and a community that expects you to show up and do the work.$q$) > 0;

-- 1613: Six months / biweekly coaching / monthly growth kits.
UPDATE sequence_emails
SET body_md = replace(body_md,
    $q$The Boss Clinician Club. Six months. Biweekly coaching. Monthly growth kits. Full curriculum. Community. The roadmap I did not have.$q$,
    $q$The Boss Clinician Club. Self-paced. Full curriculum. Templates and tools. 12 months of community. The roadmap I did not have.$q$),
    updated_at = now()
WHERE id = 1613
  AND strpos(body_md, $q$The Boss Clinician Club. Six months. Biweekly coaching. Monthly growth kits. Full curriculum. Community. The roadmap I did not have.$q$) > 0;

-- 1617: 6-month coaching program, biweekly calls, monthly growth kits.
UPDATE sequence_emails
SET body_md = replace(replace(replace(body_md,
    $q$**It is the absence of a structured path and someone walking alongside you on it.**$q$,
    $q$**It is the absence of a structured path and a community walking alongside you on it.**$q$),
    $q$The Boss Clinician Club is a 6-month structured coaching program for clinicians who are done guessing$q$,
    $q$The Boss Clinician Club is a self-paced, structured educational program for clinicians who are done guessing$q$),
    $q$Biweekly group coaching calls with me. Monthly growth kits. The full B.O.S.S Blueprint curriculum so you build in the right order. A community of clinicians in your exact season.$q$,
    $q$The full Boss Move curriculum so you build in the right order. Templates, tools, and resources for every stage. 12 months of complimentary community access with clinicians in your exact season.$q$),
    updated_at = now()
WHERE id = 1617
  AND strpos(body_md, $q$**It is the absence of a structured path and someone walking alongside you on it.**$q$) > 0;

-- 1618: Biweekly calls, monthly kits, cohort pacing.
UPDATE sequence_emails
SET body_md = replace(replace(replace(replace(body_md,
    $q$**Biweekly group coaching calls** so you are never stuck or guessing alone$q$,
    $q$**Lifetime access to the educational materials** for as long as Boss Clinician maintains and makes them available, so you can revisit any lesson when you feel stuck$q$),
    $q$**Monthly growth kits** with templates, scripts, and tools built for your exact stage$q$,
    $q$**Templates, scripts, and tools** built for your exact stage$q$),
    $q$**The full B.O.S.S Blueprint curriculum** so you build in the right order$q$,
    $q$**The full Boss Move curriculum** so you build in the right order$q$),
    $q$**A community of clinicians** navigating the same season and building at the same pace$q$,
    $q$**12 months of complimentary community access** with clinicians navigating the same season$q$),
    updated_at = now()
WHERE id = 1618
  AND strpos(body_md, $q$**Biweekly group coaching calls** so you are never stuck or guessing alone$q$) > 0;

-- automation_actions 17: ACTIVE offer-quiz result email: 6-month coaching, biweekly calls, monthly kits.
UPDATE automation_actions
SET config = jsonb_set(config, '{bodyMd}', to_jsonb(replace(replace(replace(replace(config->>'bodyMd',
    $q$**6-Month Coaching Program**$q$,
    $q$**Self-Paced Educational Program**$q$),
    $q$The Boss Clinician Club is a 6-month coaching program designed specifically for clinicians$q$,
    $q$The Boss Clinician Club is a self-paced educational program designed specifically for clinicians$q$),
    $q$You'll move through a guided curriculum with biweekly coaching calls, monthly tools and kits, and a community of clinicians navigating the same season.$q$,
    $q$You'll move through a step-by-step curriculum at your own pace, with templates, tools, and 12 months of complimentary community access alongside clinicians navigating the same season.$q$),
    $q$- A step-by-step 6-month curriculum built around the B.O.S.S Blueprint
- Biweekly group coaching calls with Yvette
- Monthly growth kits — templates, scripts, and done-for-you resources
- Community access with clinicians at the same stage$q$,
    $q$- The Boss Move: a step-by-step 5-module curriculum (4.0 NBCC-approved CE hours)
- Credential with Confidence (1.75 NBCC-approved CE hours)
- CE hours are earned when you complete each course's requirements, including the exam and evaluation
- The Ramp-Up Rate Formula, Prepare to Profit Journal, First 30 Days Success Planner, and Not Everyone's Therapist
- Templates, scripts, and done-for-you resources
- Lifetime access to the educational materials for as long as Boss Clinician maintains and makes them available
- 12 months of complimentary community access with clinicians at the same stage$q$))),
    updated_at = now()
WHERE id = 17
  AND strpos(config->>'bodyMd', $q$**6-Month Coaching Program**$q$) > 0;

-- automation_actions 9: Paused quiz result email: same old promises.
UPDATE automation_actions
SET config = jsonb_set(config, '{bodyMd}', to_jsonb(replace(config->>'bodyMd',
    $q$A 6-month structured coaching program for clinicians who are done guessing and ready to build their foundation the right way. Biweekly coaching calls, monthly growth kits, and a community of clinicians navigating the same season.$q$,
    $q$A self-paced, structured educational program for clinicians who are done guessing and ready to build their foundation the right way. The full Boss Move curriculum, templates and tools, and 12 months of complimentary community access with clinicians navigating the same season.$q$))),
    updated_at = now()
WHERE id = 9
  AND strpos(config->>'bodyMd', $q$A 6-month structured coaching program for clinicians who are done guessing and ready to build their foundation the right way. Biweekly coaching calls, monthly growth kits, and a community of clinicians navigating the same season.$q$) > 0;

-- 1592: Week 24 no longer marks the end of a 6-month program; full replacement.
UPDATE sequence_emails
SET subject = $q$Week 24: Look how far you’ve come (and what’s next)$q$,
    body_md = $q$# 24 WEEKS OF BUILDING

Hey {{firstName}},

Can you believe it’s been **24 weeks** since you joined the **Boss Clinician Club**?

This is the last of these weekly notes, but it isn’t the end of anything. The Club is self-paced, so wherever you are in The Boss Move right now is right where you are. Some of you have laid the foundation, built your brand, and started attracting clients. Some of you are still working through the early modules. Both count.

Your access to the Club’s educational materials continues for as long as Boss Clinician maintains and makes them available, so you can keep coming back to the lessons, templates, and resources whenever you need them. Your complimentary Club community access continues through the end of your first 12 months.

If you haven’t finished yet, keep going. Your CE hours are issued once you complete each course’s requirements, including the exam and evaluation.

But here’s something we’ve seen time and time again…

**Momentum fades if you don’t nurture it.**

So pick one lesson to revisit this week, or one action you’ve been putting off, and do it.

And when your practice is established and you’re ready for ongoing strategy, the **Boss Clinician Lounge** is there as a separate next step.

Inside the Lounge, you’ll get:

✔️ Ongoing coaching and accountability
✔️ The Practice Elevation Curriculum
✔️ Full Resource Library
✔️ A powerful network of like-minded practice builders

👉 [Join The Lounge Here](https://www.bossclinician.com/lounge)

You’ve built the foundation — now keep building on it.

To your continued success,
Yvette
Founder, Boss Clinician$q$,
    updated_at = now()
WHERE id = 1592
  AND subject = $q$Week 24: What’s next after 6 months of building your dream practice?$q$
  AND strpos(body_md, 'the final week') > 0;

-- Community 16 (The Club): description promised two live coaching calls a month with replays.
UPDATE communities SET description = replace(description, $q$Live Coaching + Strategy Support with Yvette

You’ll have two live community coaching opportunities each month to get strategy, feedback, and support while you build.

Bring the decisions you’re stuck on.
Should you take that insurance?
Is your rate actually sustainable?
Are you financially ready to reduce your hours or leave your job?
Why aren’t your marketing efforts converting?
Are you relying too heavily on platforms?
What should you focus on next?

We’ll work through the strategy so you can make decisions based on your business, your numbers, and your goals — not what everybody else online says you should be doing.

Can’t attend live? Replays will be posted inside The Club so you can come back to the conversations that matter to you.

Any holiday or schedule changes will be announced in advance inside the community.$q$, $q$Bring Your Questions to the Community

Your complimentary Club community access lasts 12 months from enrollment. Post the decisions you’re working through:
Should you take that insurance?
Is your rate actually sustainable?
Are you financially ready to reduce your hours or leave your job?
Why aren’t your marketing efforts converting?
Are you relying too heavily on platforms?
What should you focus on next?

Fellow members share what has worked for them, and Yvette may occasionally take part in the conversation. The Club is self-paced: enrollment does not include live coaching, individual consultations, personalized feedback, or guaranteed response times.$q$), updated_at = now()
WHERE id = 16 AND slug = 'the-club' AND strpos(description, $q$Live Coaching + Strategy Support with Yvette

You’ll have two live community coaching opportunities each month to get strategy, feedback, and support while you build.

Bring the decisions you’re stuck on.
Should you take that insurance?
Is your rate actually sustainable?
Are you financially ready to reduce your hours or leave your job?
Why aren’t your marketing efforts converting?
Are you relying too heavily on platforms?
What should you focus on next?

We’ll work through the strategy so you can make decisions based on your business, your numbers, and your goals — not what everybody else online says you should be doing.

Can’t attend live? Replays will be posted inside The Club so you can come back to the conversations that matter to you.

Any holiday or schedule changes will be announced in advance inside the community.$q$) > 0;

-- Community 16 guidelines: questions are no longer answered on live coaching calls.
UPDATE communities SET guidelines_md = replace(guidelines_md, $q$Questions posted in the community may also be addressed during live coaching so everyone can learn from the conversation.$q$, $q$Fellow members can weigh in on questions posted here, and Yvette may occasionally join the conversation.$q$), updated_at = now()
WHERE id = 16 AND slug = 'the-club' AND strpos(guidelines_md, $q$Questions posted in the community may also be addressed during live coaching so everyone can learn from the conversation.$q$) > 0;

-- Lesson 253 (The Boss Move, Content Overview): module check-ins no longer include coaching feedback.
UPDATE course_lessons SET body_md = replace(body_md, $q$Allows you to reflect on progress and receive coaching feedback when needed.$q$, $q$Allows you to reflect on your progress and decide what to work on next.$q$)
WHERE id = 253 AND strpos(body_md, $q$Allows you to reflect on progress and receive coaching feedback when needed.$q$) > 0;
