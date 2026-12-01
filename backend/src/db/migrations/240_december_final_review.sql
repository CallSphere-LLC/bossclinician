-- Reconcile the existing unpublished Protection Pack review course.
CREATE TEMP TABLE bc_protection_final_files (
  module_sort int, position int, title text, slug text, body text,
  file_key text, filename text, mime text, bytes bigint
) ON COMMIT DROP;
INSERT INTO bc_protection_final_files VALUES
  (0, 1, 'Customer Delivery Guide', 'customer-delivery-guide-211f083', 'PDF reference. Download a copy from Downloads.', 'bc-protection-final-211f083750456921433b.pdf', 'Customer Delivery Guide.pdf', 'application/pdf', 68745),
  (0, 2, 'Official References and Release Controls (Provider Reference)', 'official-references-and-release-controls-provider-reference-60a1b4f', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-60a1b4f442b796ed649c.docx', 'Official References and Release Controls (Provider Reference).docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7418),
  (0, 3, 'Practice Protection Suite — Additional Templates & Implementation Guide', 'practice-protection-suite-additional-templates-implementation-guide-32bb0e0', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-32bb0e01fc7a2bc32330.docx', 'Practice Protection Suite — Additional Templates & Implementation Guide.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 17081),
  (0, 4, 'Provider implementation guide', 'provider-implementation-guide-1827a81', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-1827a81f0b1e3f113e84.docx', 'Provider implementation guide.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7633),
  (0, 5, 'Refund Policy, Legal Disclaimers & Terms of Use', 'refund-policy-legal-disclaimers-terms-of-use-5493c49', 'PDF reference. Download a copy from Downloads.', 'bc-protection-final-5493c497ff9fe3e09fff.pdf', 'Refund Policy, Legal Disclaimers & Terms of Use.pdf', 'application/pdf', 71353),
  (0, 6, 'Start Here Guide', 'start-here-guide-8c46f33', 'PDF reference. Download a copy from Downloads.', 'bc-protection-final-8c46f33e7d55ded82733.pdf', 'Start Here Guide.pdf', 'application/pdf', 68834),
  (1, 7, 'Adolescent Informed Consent Addendum', 'informed-consent-adolescent-addendum-9b27d2f', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-9b27d2fcf24ffcd3720d.docx', 'Adolescent Informed Consent Addendum.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37793),
  (1, 8, 'Adolescent and Collateral Addenda (Provider Insertions)', 'adolescent-and-collateral-addenda-provider-insertions-386c380', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-386c38061f2b3e778790.docx', 'Adolescent and Collateral Addenda (Provider Insertions).docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7479),
  (1, 9, 'Adult Intake Questionnaire', 'adult-intake-and-client-information-form-80e55ce', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-80e55ce39cb2a9220ecd.docx', 'Adult Intake Questionnaire.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38740),
  (1, 10, 'Child Intake Questionnaire', 'child-intake-and-client-information-form-6764bb3', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-6764bb348f035ca36372.docx', 'Child Intake Questionnaire.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38836),
  (1, 11, 'Informed Consent for Mental Health Services', 'informed-consent-for-mental-health-services-da14ef7', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-da14ef73441f410d23a3.docx', 'Informed Consent for Mental Health Services.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 465984),
  (1, 12, 'Supervised clinician / intern disclosure and consent', 'supervised-clinician-intern-disclosure-and-consent-3a0e201', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-3a0e201a4858706f749c.docx', 'Supervised clinician  -  intern disclosure and consent.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7335),
  (2, 13, 'Authorization to Release Health Information — General Alternative', 'authorization-to-release-health-information-general-alternative-f999cec', 'Editable Word document (.docx). Alternative version. Review the primary template when selecting a form. Download a copy from Downloads.', 'bc-protection-final-f999cec56fe928a4deee.docx', 'Authorization to Release Health Information — General Alternative.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7542),
  (2, 14, 'Authorization to Release Information — Adult', 'authorization-to-release-information-adult-50dae0e', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-50dae0ee131ecf790d75.docx', 'Authorization to Release Information — Adult.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38003),
  (2, 15, 'Authorization to Release Information — Child', 'authorization-to-release-information-child-8415ae2', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-8415ae2775d89f6e0a1f.docx', 'Authorization to Release Information — Child.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38008),
  (2, 16, 'Notice of Privacy Practices (Current Edition)', 'notice-of-privacy-practices-current-edition-98ed7b7', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-98ed7b7c477460e8d475.docx', 'Notice of Privacy Practices (Current Edition).docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 12383),
  (2, 17, 'Notice of Privacy Practices (Future-Effective 2027 Edition)', 'notice-of-privacy-practices-future-effective-2027-edition-774b904', 'Editable Word document (.docx). Confirm the effective date and approved wording before use. Download a copy from Downloads.', 'bc-protection-final-774b904ed1cf013444a8.docx', 'Notice of Privacy Practices (Future-Effective 2027 Edition).docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 12842),
  (2, 18, 'Part 2 Applicability and Notices (Provider Reference)', 'part-2-applicability-and-notices-provider-reference-5dffcfc', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-5dffcfcd73496a02d58f.docx', 'Part 2 Applicability and Notices (Provider Reference).docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7524),
  (2, 19, 'Patient records access request', 'patient-records-access-request-4005fb8', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-4005fb8289ebd3cc6c35.docx', 'Patient records access request.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7492),
  (2, 20, 'Records access SOP and readiness checklist', 'records-access-sop-and-readiness-checklist-9d143db', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-9d143db6afeaf2ed93e5.docx', 'Records access SOP and readiness checklist.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7901),
  (2, 21, 'Records access denial / partial denial notice', 'records-access-denial-partial-denial-notice-822b202', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-822b2020000f625bd8a7.docx', 'Records access denial  -  partial denial notice.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7345),
  (2, 22, 'Records request extension notification', 'records-request-extension-notification-6d7d664', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-6d7d6649b56277f59e3b.docx', 'Records request extension notification.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7198),
  (2, 23, 'Records-copy fee schedule and fee notice', 'records-copy-fee-schedule-and-fee-notice-648c23e', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-648c23e6500e5f931e45.docx', 'Records-copy fee schedule and fee notice.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7726),
  (3, 24, 'Case Closure and Termination Summary', 'case-closure-and-termination-summary-bba4ef6', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-bba4ef607a51d30d470d.docx', 'Case Closure and Termination Summary.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37541),
  (3, 25, 'Client Waitlist', 'client-waitlist-fa42f61', 'PDF reference. Download a copy from Downloads.', 'bc-protection-20261201-fa42f613b7cae8bf1e27.pdf', 'Client Waitlist.pdf', 'application/pdf', 527718),
  (3, 26, 'Initial Clinical Assessment Summary', 'initial-clinical-assessment-summary-ceab48f', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-ceab48f5478ee40d31b9.docx', 'Initial Clinical Assessment Summary.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37395),
  (3, 27, 'Medication Tracking Record', 'medication-tracking-record-13eec89', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-13eec89c4035116160e9.docx', 'Medication Tracking Record.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37316),
  (3, 28, 'SOAP and DAP Note Templates', 'soap-and-dap-note-templates-480990d', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-480990de47e8e4455ce4.docx', 'SOAP and DAP Note Templates.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 30750),
  (3, 29, 'Self-Care Plan', 'self-care-plan-4c41370', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-4c413704fbba188f5603.docx', 'Self-Care Plan.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37928),
  (3, 30, 'Treatment Plan', 'treatment-plan-8887c9e', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-8887c9e0060b31dbf61d.docx', 'Treatment Plan.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37662),
  (4, 31, 'Cancellation Policy', 'cancellation-policy-1ffa6b8', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-1ffa6b87f41ad2dcb33e.docx', 'Cancellation Policy.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 8268),
  (4, 32, 'Financial agreement and practice policies', 'financial-agreement-and-practice-policies-86b5860', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-86b5860eea9c7867dfd2.docx', 'Financial agreement and practice policies.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7710),
  (4, 33, 'Good Faith Estimate — Uninsured or Self-Pay', 'good-faith-estimate-uninsured-or-self-pay-b5efa0d', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-b5efa0d276343beb1ebe.docx', 'Good Faith Estimate — Uninsured or Self-Pay.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38321),
  (4, 34, 'Insurance and Financial Agreement', 'insurance-and-financial-agreement-df96e0c', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-df96e0cdddc519efa468.docx', 'Insurance and Financial Agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38137),
  (4, 35, 'Notice of Increased Fee', 'notice-of-increased-fee-0dd167d', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-0dd167da248db5f06d61.docx', 'Notice of Increased Fee.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37401),
  (4, 36, 'Payment Method Authorization', 'credit-card-payment-record-with-authorization-8ce964c', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-8ce964c5d6a195a17223.docx', 'Payment Method Authorization.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37792),
  (4, 37, 'Payment Record', 'payment-record-d1c9ce0', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-d1c9ce062fb797602970.docx', 'Payment Record.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37258),
  (4, 38, 'Reduced Fee Agreement', 'reduced-fee-agreement-ade90da', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-ade90da3a7da9212403e.docx', 'Reduced Fee Agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37532),
  (4, 39, 'Sliding Scale Agreement', 'sliding-scale-agreement-6fbe341', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-6fbe341ef2cd9c4f1ba2.docx', 'Sliding Scale Agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37543),
  (4, 40, 'Superbill', 'superbill-05b64c5', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-05b64c5140d78f84d24e.docx', 'Superbill.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37476),
  (4, 41, 'Your Right to a Good Faith Estimate', 'your-right-to-a-good-faith-estimate-cb32c0d', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-cb32c0ddd566d90fd517.docx', 'Your Right to a Good Faith Estimate.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37495),
  (5, 42, 'AI-assisted documentation and recording preferences', 'ai-assisted-documentation-and-recording-preferences-f3937f2', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-f3937f2ac16f7e6a5472.docx', 'AI-assisted documentation and recording preferences.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7638),
  (5, 43, 'Collateral Informed Consent — Solo Practice', 'collateral-informed-consent-solo-practice-eb0206b', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-eb0206be0eedd1144f91.docx', 'Collateral Informed Consent — Solo Practice.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37795),
  (5, 44, 'Couples and family therapy consent', 'couples-and-family-therapy-consent-281b934', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-281b9346e64c75be5fea.docx', 'Couples and family therapy consent.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7567),
  (5, 45, 'Electronic communication preferences', 'electronic-communication-preferences-938a02a', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-938a02a6870c5856cbca.docx', 'Electronic communication preferences.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7352),
  (5, 46, 'Group therapy consent', 'group-therapy-consent-084b29b', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-084b29be8942ba11986c.docx', 'Group therapy consent.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7357),
  (5, 47, 'Outdoor Therapy Informed Consent', 'waiver-for-therapy-outside-2024-c673323', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-c673323dbce8e11a03ed.docx', 'Outdoor Therapy Informed Consent.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37717),
  (5, 48, 'Telehealth Informed Consent — Comprehensive Version', 'telehealth-informed-consent-comprehensive-version-9838b85', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-9838b85dae6bd9291423.docx', 'Telehealth Informed Consent — Comprehensive Version.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 464501),
  (5, 49, 'Telehealth Informed Consent — Short Alternative', 'telehealth-informed-consent-short-alternative-5cc60eb', 'Editable Word document (.docx). Alternative version. Review the primary template when selecting a form. Download a copy from Downloads.', 'bc-protection-final-5cc60eb3f539aa65e9c9.docx', 'Telehealth Informed Consent — Short Alternative.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 7482),
  (6, 50, 'Business Associate Agreement', 'business-associate-agreement-90bbb39', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-90bbb3938ef294ba072a.docx', 'Business Associate Agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38484),
  (6, 51, 'Communication Templates — A4', 'boss-clinician-communication-templates-a4-e36f5c1', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-e36f5c115fa32065858d.docx', 'Communication Templates — A4.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 35347),
  (6, 52, 'Continuing Education and Training Tracker', 'continuing-education-and-training-tracker-46338f6', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-46338f6a4f9e0c329535.docx', 'Continuing Education and Training Tracker.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37236),
  (6, 53, 'Email Confidentiality Template', 'email-confidentiality-template-9d36d8c', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-9d36d8ca19758a6d378b.docx', 'Email Confidentiality Template.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37160),
  (6, 54, 'Email and Letter Templates — US Letter', 'email-and-letter-templates-us-letter-579836d', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-579836d82cd014522299.docx', 'Email and Letter Templates — US Letter.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 35166),
  (6, 55, 'Ethical Decision Record', 'ethical-decision-record-1aeed5d', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-1aeed5d6b0b70ca261b4.docx', 'Ethical Decision Record.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37314),
  (6, 56, 'Fax Cover Sheet', 'fax-cover-sheet-b34a290', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-20261201-b34a290827c33b328310.docx', 'Fax Cover Sheet.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37245),
  (6, 57, 'Professional Will', 'professional-will-575f5a2', 'Editable Word document (.docx). Download a copy from Downloads.', 'bc-protection-final-575f5a2a15fed592072d.docx', 'Professional Will.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 8553);

INSERT INTO media_assets(filename,original_name,url,mime,kind,size_bytes,title)
SELECT a.file_key,a.filename,'protected:'||a.file_key,a.mime,'document',a.bytes,a.title
  FROM bc_protection_final_files a
 WHERE NOT EXISTS (SELECT 1 FROM media_assets st WHERE st.filename=a.file_key);

-- Reuse the lesson and attachment where the supplied file is byte-identical.
UPDATE course_lessons l
   SET module_id=target.id,title=a.title,sort=a.position,body_md=a.body,updated_at=now()
  FROM courses c JOIN course_modules target ON target.course_id=c.id
  JOIN bc_protection_final_files a ON target.sort=a.module_sort
  JOIN course_modules original ON original.course_id=c.id
 WHERE c.slug='private-practice-protection-pack-2027-review' AND NOT c.published
   AND l.module_id=original.id AND l.slug=a.slug;

INSERT INTO course_lessons(module_id,title,slug,sort,content_type,body_md,published,comments_enabled)
SELECT m.id,a.title,a.slug,a.position,'text',a.body,true,false
 FROM courses c JOIN course_modules m ON m.course_id=c.id
 JOIN bc_protection_final_files a ON a.module_sort=m.sort
 WHERE c.slug='private-practice-protection-pack-2027-review' AND NOT c.published
   AND NOT EXISTS (SELECT 1 FROM course_lessons l WHERE l.module_id=m.id AND l.slug=a.slug);

INSERT INTO lesson_files(lesson_id,media_id,title,storage_path,filename,mime,size_bytes,sort)
SELECT l.id,asset.id,a.title,asset.url,a.filename,a.mime,a.bytes,0
  FROM courses c JOIN course_modules m ON m.course_id=c.id
  JOIN course_lessons l ON l.module_id=m.id
  JOIN bc_protection_final_files a ON a.slug=l.slug AND a.module_sort=m.sort
  JOIN media_assets asset ON asset.filename=a.file_key
 WHERE c.slug='private-practice-protection-pack-2027-review' AND NOT c.published
   AND NOT EXISTS (SELECT 1 FROM lesson_files f WHERE f.lesson_id=l.id AND f.storage_path=asset.url);

-- Retire obsolete draft lessons only. Existing purchasers use product 6 and
-- the original files; neither those rows nor any stored object is removed.
DELETE FROM course_lessons l
 USING courses c,course_modules m
 WHERE c.slug='private-practice-protection-pack-2027-review' AND NOT c.published
   AND m.course_id=c.id AND l.module_id=m.id
   AND (l.slug LIKE 'about-%' OR EXISTS (
     SELECT 1 FROM lesson_files f WHERE f.lesson_id=l.id
       AND f.storage_path LIKE 'protected:bc-protection-20261201-%'
   ))
   AND NOT EXISTS (SELECT 1 FROM bc_protection_final_files a WHERE a.slug=l.slug);

INSERT INTO course_lessons(module_id,title,slug,sort,content_type,body_md,published,comments_enabled)
SELECT m.id,'Bonus resources','bonus-resources',1,'text',
       'Additional resources will appear here when they are approved.',true,false
  FROM courses c JOIN course_modules m ON m.course_id=c.id AND m.sort=7
 WHERE c.slug='private-practice-protection-pack-2027-review' AND NOT c.published
   AND NOT EXISTS (SELECT 1 FROM course_lessons l WHERE l.module_id=m.id AND l.slug='bonus-resources');

-- The bonus video was uploaded by the owner. Keep this lesson in draft while
-- its playback and publication are reviewed.
UPDATE course_lessons l SET published=false,updated_at=now()
  FROM courses c JOIN course_modules m ON m.course_id=c.id
 WHERE c.slug='not-everyones-therapist-review' AND NOT c.published
   AND l.module_id=m.id AND l.slug='market-research-made-easy';

-- Stage the replacement curriculum within the existing member modules. The
-- original lesson, URL, progress and membership grants continue to serve members.
INSERT INTO course_lessons(module_id,title,slug,sort,content_type,video_url,
                           video_duration_seconds,duration_minutes,body_md,published)
SELECT target.id, source.title,'not-everyones-therapist-'||source.slug,
       100+source.sort,source.content_type,source.video_url,
       source.video_duration_seconds,source.duration_minutes,source.body_md,false
  FROM courses c JOIN course_modules m ON m.course_id=c.id
  JOIN course_lessons source ON source.module_id=m.id
 CROSS JOIN course_modules target
 WHERE c.slug='not-everyones-therapist-review' AND NOT c.published
   AND source.slug IN ('the-generalist-trap','inside-your-ideal-clients-mind',
                       'become-the-go-to-therapist','one-practice-multiple-passions')
   AND target.id IN (
     SELECT old.module_id FROM course_lessons old
     JOIN course_modules om ON om.id=old.module_id
     JOIN courses oc ON oc.id=om.course_id
     WHERE old.slug='niche-clarity-accelerator'
       AND oc.slug IN ('the-practice-elevation','the-board-room')
   )
   AND NOT EXISTS (SELECT 1 FROM course_lessons l
                   WHERE l.module_id=target.id AND l.slug='not-everyones-therapist-'||source.slug);

INSERT INTO lesson_files(lesson_id,media_id,title,storage_path,filename,mime,size_bytes,sort)
SELECT target.id,f.media_id,f.title,f.storage_path,f.filename,f.mime,f.size_bytes,f.sort
  FROM courses c JOIN course_modules m ON m.course_id=c.id
  JOIN course_lessons source ON source.module_id=m.id AND source.slug='the-generalist-trap'
  JOIN lesson_files f ON f.lesson_id=source.id
  JOIN course_lessons target ON target.slug='not-everyones-therapist-the-generalist-trap'
  JOIN course_modules tm ON tm.id=target.module_id
  JOIN courses tc ON tc.id=tm.course_id
 WHERE c.slug='not-everyones-therapist-review' AND NOT c.published
   AND tc.slug IN ('the-practice-elevation','the-board-room') AND NOT target.published
   AND NOT EXISTS (SELECT 1 FROM lesson_files tf WHERE tf.lesson_id=target.id AND tf.storage_path=f.storage_path);
