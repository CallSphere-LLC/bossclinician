-- Renumbered 2026-12-11 from staging-only 274 (main already has 274_club_copy_cleanup.sql). Already applied on staging as 274.
-- Starter Suite course structure (Yvette, 2026-12-11 email, section 2).
-- Three core lessons stay the core. Welcome videos, quizzes and the closing Q&A
-- become "Supporting materials". All resources are delivered as protected PDFs
-- in a "Your resources" module. Nothing is deleted; lesson ids and slugs are kept,
-- so progress, quiz attempts and URLs are preserved.
-- Keyed by course slug + Kajabi ids (identical on staging and prod). Idempotent.
-- New protected files (S3 media/protected/, create-only, uploaded 2026-12-11):
--   protected:starter-private-practice-checklist.pdf  440993 B  sha256 ae9a7931…d586
--   protected:starter-affirmation-cards.pdf            103742 B  sha256 01a62e02…0d12
BEGIN;

-- Modules ------------------------------------------------------------------
UPDATE course_modules m SET title = v.title, summary = v.summary, sort = v.sort, updated_at = now()
  FROM courses c, (VALUES
    ('2157566381', 'Supporting materials: Welcome & overview', 'Short welcome videos and an overview of how to use the Starter Suite.', 0),
    ('2157566382', 'Lesson 1: From Employee to Business Owner', 'Shift from an employee mindset into a business owner mindset.', 1),
    ('2157566383', 'Lesson 2: Choosing Your Niche & Business Model', 'Gain clarity on your niche and how to structure your practice.', 2),
    ('2157568393', 'Lesson 3: First 3 Clients Blueprint', 'Referral and visibility strategies to attract your first clients.', 3),
    ('2157568409', 'Supporting materials: Readiness quizzes & closing Q&A', 'Optional self-check quizzes, closing words and how to ask a question.', 5)
  ) AS v(kajabi_id, title, summary, sort)
 WHERE c.slug = 'private-practice-starter-suite' AND m.course_id = c.id AND m.kajabi_id = v.kajabi_id;

INSERT INTO course_modules (course_id, title, summary, sort)
SELECT c.id, 'Your resources (downloads)', 'Your complete workbook, the three lesson worksheets and both bonuses as protected PDF downloads.', 4
  FROM courses c
 WHERE c.slug = 'private-practice-starter-suite'
   AND NOT EXISTS (SELECT 1 FROM course_modules x WHERE x.course_id = c.id AND x.title = 'Your resources (downloads)');

-- Core lesson videos: titles match the confirmed curriculum ------------------
UPDATE course_lessons l SET title = v.title, updated_at = now()
  FROM (VALUES
    ('2187321747', 'From Employee to Business Owner'),
    ('2187308066', 'Choosing Your Niche & Business Model'),
    ('2187321972', 'First 3 Clients Blueprint')
  ) AS v(kajabi_id, title)
 WHERE l.kajabi_id = v.kajabi_id;

-- Lesson 1 linked an open, editable Google Doc for the affirmations. Point to the protected cards instead.
UPDATE course_lessons
   SET body_md = regexp_replace(body_md,
         '## \[CLICK HERE TO GET YOUR LIST OF AFFIRMATIONS\]\(https://docs\.google\.com/[^)]*\)',
         '## Your printable From Employee to CEO Mindset Affirmation Cards are in **Your resources (downloads)**.'),
       updated_at = now()
 WHERE kajabi_id = '2187321747' AND body_md ~ 'docs\.google\.com';

-- Quizzes move to supporting materials (after the closing items' current order).
UPDATE course_lessons l SET module_id = m.id, sort = v.sort, updated_at = now()
  FROM course_modules m, courses c, (VALUES ('2187370557', 10), ('2187370670', 11), ('2187370683', 12)) AS v(kajabi_id, sort)
 WHERE c.slug = 'private-practice-starter-suite' AND m.course_id = c.id AND m.kajabi_id = '2157568409'
   AND l.kajabi_id = v.kajabi_id;
-- Quizzes first in that module, then closing words / previews / Q&A.
UPDATE course_lessons SET sort = sort - 10 WHERE kajabi_id IN ('2187370557','2187370670','2187370683') AND sort >= 10;
UPDATE course_lessons SET sort = v.sort, updated_at = now()
  FROM (VALUES ('2187322002', 3), ('2187344382', 4), ('2187322345', 5), ('2187322350', 6)) AS v(kajabi_id, sort)
 WHERE course_lessons.kajabi_id = v.kajabi_id;

-- Resources module ---------------------------------------------------------
-- Workbook and checklist lessons move in; the checklist's open Google Doc link is replaced.
UPDATE course_lessons l
   SET module_id = r.id, sort = v.sort, title = v.title, body_md = v.body, updated_at = now()
  FROM (SELECT m.id FROM course_modules m JOIN courses c ON c.id = m.course_id
         WHERE c.slug = 'private-practice-starter-suite' AND m.title = 'Your resources (downloads)') r,
       (VALUES
         ('2187309722', 0, 'Complete Private Practice Starter Suite Resource Workbook',
          'Download your complete Resource Workbook (PDF) below. It contains every worksheet from all three lessons in one file.'),
         ('2187372713', 2, 'Private Practice Starter Checklist',
          'Download your Private Practice Starter Checklist (PDF) below.')
       ) AS v(kajabi_id, sort, title, body)
 WHERE l.kajabi_id = v.kajabi_id;

INSERT INTO course_lessons (module_id, title, slug, content_type, body_md, published, sort)
SELECT r.id, v.title, v.slug, 'text', v.body, true, v.sort
  FROM (SELECT m.id FROM course_modules m JOIN courses c ON c.id = m.course_id
         WHERE c.slug = 'private-practice-starter-suite' AND m.title = 'Your resources (downloads)') r,
       (VALUES
         ('Individual lesson worksheets', 'individual-lesson-worksheets', 1,
          'The three lesson worksheets as separate PDFs, so you can work through one lesson at a time: the Mindset Shift Worksheet, the Niche Clarity & Business Model Worksheet and the Client Attraction Quick-Start Checklist.'),
         ('From Employee to CEO Mindset Affirmation Cards', 'from-employee-to-ceo-mindset-affirmation-cards', 3,
          'Ten printable affirmation cards. Print at actual size (100%) on letter paper or cardstock, then cut along the outer card edges.')
       ) AS v(title, slug, sort, body)
 WHERE NOT EXISTS (SELECT 1 FROM course_lessons x WHERE x.module_id = r.id AND x.slug = v.slug);

-- Name the existing protected lesson PDFs after the confirmed resources (they stay on their lesson videos too).
UPDATE lesson_files SET title = v.title, filename = v.filename
  FROM (VALUES
    ('2160735952', 'Complete Private Practice Starter Suite Resource Workbook (PDF)', 'Private-Practice-Starter-Suite-Resource-Workbook.pdf'),
    ('2164910928', 'Mindset Shift Worksheet (PDF)', 'Mindset-Shift-Worksheet.pdf'),
    ('2164910905', 'Niche Clarity & Business Model Worksheet (PDF)', 'Niche-Clarity-and-Business-Model-Worksheet.pdf'),
    ('2164910909', 'Client Attraction Quick-Start Checklist (PDF)', 'Client-Attraction-Quick-Start-Checklist.pdf')
  ) AS v(kajabi_id, title, filename)
 WHERE lesson_files.kajabi_id = v.kajabi_id;

-- Files for the resources lessons (protected: references are only served via signed, per-member links).
INSERT INTO lesson_files (lesson_id, title, storage_path, filename, mime, size_bytes, sort)
SELECT l.id, v.title, v.path, v.filename, 'application/pdf', v.size, v.sort
  FROM course_lessons l
  JOIN course_modules m ON m.id = l.module_id
  JOIN courses c ON c.id = m.course_id AND c.slug = 'private-practice-starter-suite'
  JOIN (VALUES
    ('individual-lesson-worksheets', 'Mindset Shift Worksheet (PDF)', 'protected:kajabi-48fecb9c4e44b2fe078f.pdf', 'Mindset-Shift-Worksheet.pdf', 2301571, 0),
    ('individual-lesson-worksheets', 'Niche Clarity & Business Model Worksheet (PDF)', 'protected:kajabi-de406ca80bc765d66d43.pdf', 'Niche-Clarity-and-Business-Model-Worksheet.pdf', 2399503, 1),
    ('individual-lesson-worksheets', 'Client Attraction Quick-Start Checklist (PDF)', 'protected:kajabi-5180186a44316e703414.pdf', 'Client-Attraction-Quick-Start-Checklist.pdf', 2289945, 2),
    ('bonus-private-practice-starter-checklist', 'Private Practice Starter Checklist (PDF)', 'protected:starter-private-practice-checklist.pdf', 'Private-Practice-Starter-Checklist.pdf', 440993, 0),
    ('from-employee-to-ceo-mindset-affirmation-cards', 'From Employee to CEO Mindset Affirmation Cards (PDF)', 'protected:starter-affirmation-cards.pdf', 'From-Employee-to-CEO-Mindset-Affirmation-Cards.pdf', 103742, 0)
  ) AS v(slug, title, path, filename, size, sort) ON v.slug = l.slug
 WHERE m.title = 'Your resources (downloads)'
   AND NOT EXISTS (SELECT 1 FROM lesson_files x WHERE x.lesson_id = l.id AND x.storage_path = v.path);

-- No CE: the Starter offer does not include a certificate (the course template is already disabled, 0 hours).
-- Remove the Starter-specific testimonial outcome line from the offer description.
UPDATE offers
   SET includes_certificate = false,
       description = regexp_replace(description, '\nSharon S\. LPC\nI loved how practical[^\n]*$', ''),
       updated_at = now()
 WHERE slug = 'private-practice-starter-suite';

COMMIT;
