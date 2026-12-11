-- The Club launch (owner approval 10 Dec 2026, thread MSG 21 item 1):
-- the revised 17-email Practice Prep campaign replaces the copy of the live
-- sequence practice-prep-to-the-club IN PLACE, position by position.
--
-- Subscriber progress is sequence_subscriptions.position + next_send_at on the
-- live sequence; neither is touched, so every subscriber continues at the same
-- step on the same schedule with no resend and no skip. The content is the
-- approved review draft (admin sequence 508, imported 10 Dec), embedded here
-- with an md5 so a later edit of that draft cannot change what ships.
--
-- skip_rules come from the draft: ownsOfferIds [the-club] on every email and
-- [the-club, starter offer] on 15-17; the clubBonus* keys are gone (bonus
-- window retired, see 264). Emails 15-17 (Starter Suite promotions) stay
-- DISABLED here; 265 adds the course-ownership exclusion, 266 turns them on.
-- No-op on a database without the sequence (CI); RAISE on unexpected shape.
DO $mig$
DECLARE
  seq_id integer;
  n integer;
BEGIN
  SELECT id INTO seq_id FROM email_sequences WHERE slug = 'practice-prep-to-the-club';
  IF seq_id IS NULL THEN RAISE NOTICE 'practice-prep-to-the-club absent; skipping'; RETURN; END IF;
  SELECT count(DISTINCT position) INTO n FROM sequence_emails
   WHERE sequence_id = seq_id AND position BETWEEN 1 AND 17;
  IF n <> 17 OR EXISTS (SELECT 1 FROM sequence_emails WHERE sequence_id = seq_id AND position NOT BETWEEN 1 AND 17) THEN
    RAISE EXCEPTION 'practice-prep-to-the-club must hold exactly positions 1..17, found %', n;
  END IF;

  CREATE TEMP TABLE club_pp_new (position int PRIMARY KEY, subject text, preview_text text,
    body_md text, delay_minutes int, skip_rules jsonb, enabled boolean, digest text) ON COMMIT DROP;
  INSERT INTO club_pp_new VALUES
(1,$c$Your private practice training is ready$c$,$c$Start planning your practice before you change your paycheck.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You signed up because something about owning your practice keeps coming back to mind.</p>
<p>Maybe you want to stop asking for permission to adjust your schedule. Maybe you want to know what happens to the money you earn from each session. Or maybe you're wondering how to build a practice without giving up the paycheck you rely on.</p>
<p>I created this free training to help you see what needs to be in place before you make your next move. You don't have to have a website, a full caseload or a resignation date to begin.</p>
<p>Set aside some time to watch. Bring the question that's been sitting in the back of your mind.</p>
<p><a href="https://bossclinician.com/preparing-for-pp-video">Watch your free Practice Prep training</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,0,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$2c8582d8118baf06fa617033f2a4dcf3$c$),
(2,$c$Your last client left. The training is still open.$c$,$c$You can prepare for private practice without quitting your job first.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You've finished your last session. The notes are still waiting, and that private practice training you saved is one more tab you haven't had time to open.</p>
<p>I understand how a full clinical week can consume the time you planned to spend building something for yourself.</p>
<p>But you don't have to wait for a lighter caseload to start thinking about your future. You can begin preparing while you're employed.</p>
<p>If the thought of replacing your paycheck, finding clients or figuring out benefits keeps you up at night, bring that question to the training. Let's start there.</p>
<p><a href="https://bossclinician.com/preparing-for-pp-video">Watch the training when you can give yourself that time</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,1440,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$3b478c6082ce5c30aa606709073ee1d0$c$),
(3,$c$That Friday deposit means something$c$,$c$You don’t need to choose a resignation date before you understand your numbers.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You can picture your own practice until you remember what that Friday deposit pays for: the mortgage, groceries, childcare, maybe the insurance you depend on.</p>
<p>Wanting freedom doesn't erase those responsibilities. And a resignation letter isn't a financial transition plan.</p>
<p>Kristan L., LCSW, was working full-time when I helped her launch her private practice. She shared that seeing clients and bringing in practice income helped her feel confident about leaving her 9-to-5. That was her experience with my previous coaching services; the current Club is self-paced education, not individual coaching.</p>
<p>Inside The Club, the Boss Move Exit Dashboard helps you work through the income, benefits and reserves your transition needs to account for.</p>
<p>Imagine being able to look at your numbers and identify what needs to happen before you consider reducing an agency day. That's a different conversation from simply hoping your practice will work out.</p>
<p><a href="https://www.bossclinician.com/club">Explore the Club and your financial transition plan</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,2880,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$7de230b499c4d6dc0efe1ebb2f7aa637$c$),
(4,$c$What could you build before you leave your job?$c$,$c$You don’t need to tackle your website, rates and paperwork all at once.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>When I started my private practice in 2018, I was still working in dialysis and maintaining other clinical work. I wanted independence, but security mattered to me, too.</p>
<p>If you're opening your laptop after work and switching between website designs, insurance applications and business checklists, I want you to know that you don't have to solve all of it tonight.</p>
<p>The Boss Move, the signature curriculum inside The Club, gives you an order for those decisions: your goals and financial transition, your business foundation, client acquisition and the systems you'll need to launch.</p>
<p>Joanne Tran described my guidance as a vital part of her journey toward starting her private practice. Her experience was with my previous services. I created the current self-paced Club so you can work through structured business education on your own schedule.</p>
<p>Imagine closing your laptop knowing which decision comes next, instead of reopening the same ten tabs tomorrow.</p>
<p><a href="https://www.bossclinician.com/club">Take a look at the Club curriculum and resources</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,1440,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$02135806ba22f262bf4b98ca26187f9e$c$),
(5,$c$What if everyone congratulates you, but nobody books?$c$,$c$A launch announcement is not a client acquisition plan.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You finally post the announcement. Your practice name is official. Friends congratulate you, colleagues share the post, and you keep checking your inbox.</p>
<p>What happens if no prospective client has reached out?</p>
<p>Being a great clinician and knowing how the right clients will find your practice are two different things. A beautiful launch announcement cannot do the work of an entire client acquisition strategy.</p>
<p>Inside The Boss Move, you'll work on who you want to serve, how you describe your services and where those clients may already be looking. The included profile, outreach and referral resources help you turn those decisions into actions.</p>
<p>I want you to have a plan for what happens after you press publish, not just a post you're proud of.</p>
<p><a href="https://www.bossclinician.com/club">Build your client acquisition plan inside The Club</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,2880,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$fcdfa6859efdb4d50b45990212fc9892$c$),
(6,$c$You changed the website again. What happens when someone inquires?$c$,$c$The website is only one part of welcoming your first client.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>Have you ever looked at another therapist's website and left with five more things you thought yours needed?</p>
<p>A video. Another specialty page. Different photos.</p>
<p>I've done that, too. I called it market research, but I kept feeling like my website wasn't good enough. I still needed to get clear about who I wanted it to reach.</p>
<p>Here's the part I want you to consider before another redesign: what happens when someone actually contacts you?</p>
<p>Inside The Club, The Boss Move helps you work through your service description and the business systems behind the website. The plug-and-play resources give you a starting point for putting those decisions into practice.</p>
<p>Imagine receiving an inquiry and knowing how to respond, what paperwork comes next and how to explain billing. That is the kind of readiness I want you to work toward.</p>
<p><a href="https://www.bossclinician.com/club">Explore the Club’s practice launch resources</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,1440,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$fc338e108f03712e817bb0e95eab0345$c$),
(7,$c$What happens to my family’s health insurance?$c$,$c$The numbers that matter go beyond your session rate.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You might be excited about setting your own hours until you remember the appointments, prescriptions or family coverage you rely on through your job.</p>
<p>That's a business decision, not a reason to dismiss your dream of private practice.</p>
<p>Replacing your salary and replacing the benefits that come with it are not the same calculation.</p>
<p>The Boss Move Exit Dashboard inside The Club helps you organize the income, benefits and reserves you need to research before making an employment change.</p>
<p>Imagine being able to sit down with your household and discuss actual numbers and options instead of guessing what leaving your job might cost. Keeping your current job while you build may be the right decision for now.</p>
<p><a href="https://www.bossclinician.com/club">Explore the financial planning resources inside The Club</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,1440,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$9f8024bf33cc197acc34f9a5d19c4494$c$),
(8,$c$We need to talk about your agency—not just grad school$c$,$c$You learned the productivity target. Did anyone teach you how it was calculated?$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>“Grad school didn’t teach me how to run a private practice.”</p>
<p>We say this all the time. And I get it. But what about the agency we work for—or spent years working for?</p>
<p>You were already inside a business that attracted clients, scheduled appointments, billed for services and paid staff. How much of that were you invited to learn?</p>
<p>You may have been told how many clients to see without learning how that number was calculated. You may have submitted your notes without seeing what happened between a claim and a payment.</p>
<p>Being good at your clinical role and understanding the business behind it are two different skill sets.</p>
<p>Inside The Club, The Boss Move brings financial planning, client acquisition and practice systems into one self-paced business curriculum.</p>
<p>You've spent years helping someone else's organization serve clients. When you're ready to build your own, let's help you understand the business behind it.</p>
<p><a href="https://www.bossclinician.com/club">Explore The Club’s self-paced business education</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,1440,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$bc12d6fa127379b7b8ca79c61beeac05$c$),
(9,$c$Insurance, private pay, directories… which advice actually fits your practice?$c$,$c$A saved folder full of advice isn’t the same as a business plan.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>One person says take insurance. Another says go private pay. Someone else says get on every directory.</p>
<p>You save all of it, then sit down to work on your practice and feel less certain about what to do.</p>
<p>Christina Mason, LCSW, CADC, already had a vision for her practice. Through the Private Practice Blueprint and our one-on-one sessions, she received information, insight and encouragement that she said gave her clarity, confidence and direction. She went on to establish North Star Wellness LLC.</p>
<p>Christina's experience was with my previous coaching services, not the current self-paced Club. What I want to carry into The Boss Move is the structure to work through business decisions in a way that fits your circumstances.</p>
<p>Imagine opening your business plan and knowing which model you're building toward, who you want to reach and why. The Club gives you education and practical resources to work toward that.</p>
<p><a href="https://www.bossclinician.com/club">Explore The Club’s curriculum and included resources</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,1440,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$0937c0fb2e26bb521e8973e97b8a1be6$c$),
(10,$c$Starting over doesn’t mean starting from scratch$c$,$c$Your first attempt can help inform your next practice plan.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>If you've tried private practice before, you may remember the excitement of announcing it—and the disappointment when the calendar didn't fill the way you hoped.</p>
<p>Maybe you returned to a job or paused the practice. Now you're considering trying again, but you don't want to repeat the same experience.</p>
<p>Your previous attempt holds information that matters. Was it the referral flow? The rates and expenses? The process between an inquiry and a first appointment?</p>
<p>The Boss Move inside The Club helps you revisit the business foundations, client acquisition and operating systems with that experience in mind.</p>
<p>This time, imagine working from a written plan that reflects what you already know, rather than starting another website and hoping the rest falls into place.</p>
<p><a href="https://www.bossclinician.com/club">Explore the Club’s support for starting again</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,1440,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$c92bc9af861fc72557ad9b3af31b7e8d$c$),
(11,$c$Let’s build the practice you keep thinking about$c$,$c$Three ways to enroll, one self-paced educational program.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>Picture knowing what your practice needs to earn before you reduce your agency hours. Knowing who you plan to contact for referrals. Knowing what to do when your first inquiry arrives.</p>
<p>That's the work The Boss Clinician Club was designed to help you prepare for.</p>
<p>Sharon S., LPC, described feeling in control of her business after receiving business guidance and encouragement through my previous coaching services. The current Club is different: it is self-paced education, not an individualized coaching arrangement.</p>
<p>Your enrollment includes The Boss Move, the Boss Move Exit Dashboard, designated supplemental courses and bonuses, and practical templates and resources—including the Ramp-Up Rate Formula and First 30 Days Success Planner. There is no training-registration requirement or countdown for those included bonuses.</p>
<p>Choose the enrollment option that fits your circumstances:</p>
<p>• $997 paid in full (recommended)<br />• Three monthly payments of $366 ($1,098 total)<br />• Six monthly payments of $199 ($1,194 total)</p>
<p>All three are options for the same educational purchase. Installments are fixed payment obligations, not cancel-anytime subscriptions; the first installment is due at enrollment.</p>
<p>You'll receive lifetime educational access for as long as the purchased materials are maintained and available, subject to the enrollment agreement, plus 12 months of complimentary peer community access. Optional renewal is $197 annually, subject to availability and separate authorization; it does not renew automatically. There are no required live calls or educational completion deadlines.</p>
<p>The designated CE courses total 5.75 hours, subject to course-specific completion and approval requirements. Check acceptance with your licensing board. Review the enrollment agreement and refund terms before choosing your payment option.</p>
<p><a href="https://www.bossclinician.com/club">Review the enrollment options and make your Boss Move</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,2880,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$9f044cbc85ff7b3aab6f78bd81f74d19$c$),
(12,$c$Before you give up an agency day, know what it pays for$c$,$c$Build financial milestones around the life you’re responsible for.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>Imagine sitting down to decide whether you can reduce your agency schedule and having more than a rough guess about the income you need to replace.</p>
<p>That's why the Boss Move Exit Dashboard is included in The Club. It helps you organize your income needs, benefits, reserves and practice revenue assumptions so you can identify milestones worth reviewing.</p>
<p>The goal isn't to choose a resignation date because a spreadsheet says so. It's to make an informed decision with your real circumstances in view.</p>
<p>You can begin that work before you change a single hour of employment.</p>
<p><a href="https://www.bossclinician.com/club">Start working on your transition plan</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,2880,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$e79739631b0de2b81a97bc03690f7fad$c$),
(13,$c$Your website is ready. Who knows your practice exists?$c$,$c$Give the right people a way to find and refer to your practice.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You finally finish your website. The photos are in place, the bio feels like you, and the contact form is ready.</p>
<p>Now who knows it's there?</p>
<p>Inside The Boss Move, you work through the client attraction decisions behind the website: who you serve, what to communicate and which potential referral relationships make sense for your practice.</p>
<p>Imagine having a list of relevant organizations and professionals you want to introduce yourself to, instead of waiting for your website to generate inquiries on its own.</p>
<p>The Club's education and practical resources give you a way to build that plan.</p>
<p><a href="https://www.bossclinician.com/club">Build your client acquisition strategy in The Club</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,2880,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$5c83833672d0a4016714556ac924b299$c$),
(14,$c$Your first inquiry just arrived. What do you send?$c$,$c$Prepare the steps behind a first appointment before opening your doors.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You see an email from someone interested in therapy. You're excited, but now you have to figure out what to send, how they'll schedule and how to explain your billing process.</p>
<p>What if you'd already worked through those decisions before the inquiry arrived?</p>
<p>The Boss Move helps you examine practice technology, administrative systems and onboarding. The included resources give you a place to start building a process that fits your practice.</p>
<p>Alongside your financial and referral planning, that's how a practice idea begins to become an actual business you can prepare to operate.</p>
<p><a href="https://www.bossclinician.com/club">Explore the Club’s launch systems</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,2880,$c${"ownsOfferIds": [39]}$c$::jsonb,true,$c$8f891bf404eb9157da5074bdf4e43061$c$),
(15,$c$Not ready for the full Club? Start here.$c$,$c$A smaller self-paced step toward your private practice plan.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>Maybe the full Club isn't the step you want to take right now. You can still make room for private practice planning.</p>
<p>The Private Practice Starter Suite includes three short video lessons on business-owner thinking, choosing your niche and business model, and planning how to attract your first three clients.</p>
<p>Its worksheets and checklists help you put those early decisions on paper.</p>
<p>Imagine finishing a planning session knowing who you want to serve and what you want to explore next, instead of feeling like you need to figure out the entire business at once.</p>
<p>If a smaller educational step fits your current capacity, review the current price and inclusions below.</p>
<p><a href="https://www.bossclinician.com/startersuitecourse">Explore the Private Practice Starter Suite</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,4320,$c${"ownsOfferIds": [39, 20]}$c$::jsonb,false,$c$43df45bf345c835e52153278a45f6b74$c$),
(16,$c$Does choosing a niche mean turning away everyone else?$c$,$c$Get clearer about who your practice is designed to reach.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>You start writing your bio, then worry that getting specific means leaving someone out. So you add another specialty. And another.</p>
<p>A prospective client is trying to work out whether you understand what's bringing them to therapy. A list of every issue you can treat may not help them make that decision.</p>
<p>Inside the Private Practice Starter Suite, you can explore your niche and business model using short lessons and practical exercises.</p>
<p>The goal is to work toward a service description you can actually use when you introduce your practice to potential clients and referral partners.</p>
<p><a href="https://www.bossclinician.com/startersuitecourse">See the Starter Suite</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,4320,$c${"ownsOfferIds": [39, 20]}$c$::jsonb,false,$c$8f37e54dc168aefefabe03cc9876b943$c$),
(17,$c$What would you like to have decided by next week?$c$,$c$One concrete decision can make your next planning session more useful.$c$,$c$<!--bc:rich-email--><p>Hey {{firstName}},</p>
<p>Maybe you want to have a first draft of who your practice serves. Or a list of potential referral partners you can research.</p>
<p>You don't need to have the entire business built to make one useful decision.</p>
<p>The Private Practice Starter Suite combines short video lessons, worksheets and checklists to help you work through those early business and client attraction decisions on your own schedule.</p>
<p>If you'd like a focused place to begin, you can review the current offer and decide whether it fits your needs.</p>
<p><a href="https://www.bossclinician.com/startersuitecourse">Explore the Starter Suite</a></p>
<p>To your success,</p>
<p>Yvette Howard, LCSW<br />Private Practice Strategist | Boss Clinician, LLC</p>$c$,4320,$c${"ownsOfferIds": [39, 20]}$c$::jsonb,false,$c$6fe5459528e284eab7714d3c25443625$c$);
  IF EXISTS (SELECT 1 FROM club_pp_new WHERE md5(subject||preview_text||body_md) <> digest) THEN
    RAISE EXCEPTION 'embedded Practice Prep copy failed its checksum';
  END IF;

  UPDATE sequence_emails e
     SET subject = n.subject, preview_text = n.preview_text, body_md = n.body_md,
         delay_minutes = n.delay_minutes, skip_rules = n.skip_rules,
         enabled = n.enabled, updated_at = now()
    FROM club_pp_new n
   WHERE e.sequence_id = seq_id AND e.position = n.position;

  -- Club purchasers leave the sequence when they buy (exitContactOnPurchase).
  INSERT INTO sequence_exclude_offers (sequence_id, offer_id)
  SELECT seq_id, o.id FROM offers o WHERE o.slug = 'the-club'
     AND NOT EXISTS (SELECT 1 FROM sequence_exclude_offers x WHERE x.sequence_id = seq_id AND x.offer_id = o.id);
END
$mig$;
