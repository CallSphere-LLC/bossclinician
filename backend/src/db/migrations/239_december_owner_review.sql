-- Draft owner review. Product and offer IDs serving previous purchasers are unchanged.
INSERT INTO courses(slug,title,subtitle,description,price_text,image,url,published,price_cents)
VALUES ('private-practice-protection-pack-2027-review', 'Private Practice Protection Pack', '2027 Expanded Edition',
        'An eight-module resource library with editable Word forms and PDF references.',
        '$297 planned regular price', '/images/november-resources/protection-edition-product-mockup.webp',
        '/courses/private-practice-protection-pack?preview=2027', false, 29700)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO course_modules(course_id,title,sort)
SELECT c.id, module.title, module.sort
FROM courses c CROSS JOIN (VALUES
  ('Start Here', 0),
  ('Client Intake & Consent', 1),
  ('HIPAA & Records Access', 2),
  ('Clinical Documentation', 3),
  ('Financial & Practice Policies', 4),
  ('Specialty Consent & Technology', 5),
  ('Practice Operations', 6),
  ('Bonus Resource Library', 7)
) AS module(title,sort)
WHERE c.slug = 'private-practice-protection-pack-2027-review' AND NOT EXISTS (
  SELECT 1 FROM course_modules m WHERE m.course_id=c.id AND m.sort=module.sort
);

INSERT INTO course_lessons(module_id,title,slug,sort,content_type,body_md,published,comments_enabled)
SELECT m.id, lesson.title, lesson.slug, lesson.position, 'text', lesson.body, false, false
FROM courses c JOIN course_modules m ON m.course_id=c.id
JOIN (VALUES
  (0, 0, 'Welcome to the resource library', 'welcome', 'Gain access to a customizable collection of clinical, administrative and practice management forms designed to support mental health professionals in establishing and maintaining organized practice operations.

These educational templates are intended to provide a practical starting point and should be customized to your practice, applicable laws, professional requirements and insurance payer agreements. Independent legal and compliance review is recommended before implementation.

Choose any module or resource. Download a copy before editing. The updated Start Here PDF and implementation guide are in this module.'),
  (0, 30, 'Refund Policy, Legal Disclaimers & Terms of Use', 'terms-of-use', '## Refund Policy, Legal Disclaimers & Terms of Use

## Refund Policy

Due to the digital nature of our products, all sales are final and non-refundable once purchased, except where otherwise required by applicable law. This includes digital downloads, templates, forms, guides, workbooks, and other digital educational resources offered by Boss Clinician.

Customers are encouraged to review product descriptions and ask any questions prior to completing their purchase.

## Legal and Professional Disclaimer

Yvette Howard, LCSW, founder of Boss Clinician, is a Licensed Clinical Social Worker, private practice owner, and business coach with experience in mental healthcare operations, business development, clinical documentation, and practice management.

While Boss Clinician provides educational resources and professional guidance regarding HIPAA regulations, ethical standards, insurance requirements, clinical documentation, and business operations, Yvette Howard is not an attorney, certified HIPAA compliance professional, accountant, or financial advisor.

All information, templates, forms, and resources provided by Boss Clinician are intended for educational and informational purposes only and should not be construed as legal, financial, tax, regulatory, or individualized compliance advice.

Customers are encouraged to consult with qualified legal counsel, certified compliance professionals, accountants, or other appropriate professionals regarding their specific business circumstances and regulatory obligations.

## Intellectual Property and Copyright

ALL RIGHTS RESERVED.

Unless otherwise indicated, all original forms, templates, guides, workbooks, educational materials, training content, and digital resources created by Boss Clinician are the intellectual property of Yvette Howard, LCSW, and Boss Clinician.

Purchasing these materials grants the customer a limited, non-exclusive, non-transferable license to use and customize the materials for their own professional or business operations, including their use within their own private or group practice.

Customers are prohibited from:

* Selling or reselling the materials.

* Sharing or distributing the materials outside their authorized business or practice.

* Republishing or reproducing the materials for unauthorized commercial distribution.

* Uploading the materials to public websites, resource libraries, or shared professional communities.

* Claiming authorship or ownership of the original materials.

* Incorporating the materials into paid courses, coaching programs, memberships, or products for resale without prior written authorization from Boss Clinician.

Purchasing any product does not transfer copyright or intellectual property ownership to the customer.

## Accuracy of Information and Professional Responsibility

All information provided by Boss Clinician reflects the professional knowledge, experience, research, and understanding of the author at the time of publication.

Although reasonable efforts are made to ensure the accuracy and relevance of the information provided, Boss Clinician makes no guarantees or warranties regarding its accuracy, completeness, or continued applicability.

Laws, regulations, licensing requirements, ethical standards, insurance policies, and professional guidelines may change over time. Boss Clinician reserves the right to revise, modify, update, or discontinue its materials at its discretion.

It is the customer’s responsibility to understand and comply with all applicable requirements, including but not limited to:

* Federal, state, and local laws and regulations.

* State professional licensing board requirements.

* HIPAA and applicable privacy and confidentiality regulations.

* Professional codes of ethics, including those established by NASW, ACA, APA, AAMFT, and other applicable professional organizations.

* Insurance payer requirements and contractual obligations.

* Employment, business, and tax regulations.

* Clinical documentation and recordkeeping requirements.

Customers are responsible for reviewing and adapting purchased materials to meet the specific needs, requirements, and circumstances of their individual practices and organizations.

The purchase or use of Boss Clinician resources does not guarantee regulatory compliance, successful credentialing, insurance reimbursement, audit outcomes, or protection from legal or professional liability.

## Business and Financial Results Disclaimer

Boss Clinician provides educational resources, business strategies, professional insights, and tools designed to support mental healthcare professionals in establishing, managing, and growing sustainable businesses.

However, individual results will vary based on numerous factors, including professional experience, implementation, market conditions, business decisions, financial resources, and individual circumstances.

Boss Clinician does not guarantee specific income, revenue, profitability, client acquisition, business growth, or other professional or financial outcomes.

Customers are responsible for conducting their own due diligence, independently verifying information, and making informed decisions regarding their businesses.

## Limitation of Liability

To the fullest extent permitted by applicable law, Yvette Howard, LCSW, Boss Clinician, and its employees, representatives, contractors, affiliates, and agents shall not be held liable for any losses, damages, expenses, penalties, insurance recoupments, regulatory violations, business interruptions, or other claims arising from the use, misuse, interpretation, or implementation of the information, resources, templates, or materials provided.

Customers acknowledge that they are solely responsible for their business decisions, professional judgment, clinical practices, and compliance with applicable laws, regulations, and ethical standards.

The purchase or use of Boss Clinician products does not establish a therapeutic, clinical supervision, attorney-client, or fiduciary relationship.

## Acknowledgment and Acceptance

By purchasing, downloading, accessing, or using any Boss Clinician product, resource, training material, or member-area content, the customer acknowledges that they have read, understood, and agreed to these terms.

For questions regarding these terms, licensing permissions, or authorized use of Boss Clinician materials, please contact:

Boss Clinician

Yvette Howard, LCSW

Founder & CEO

support@bossclinician.com

© 2026 Boss Clinician. All Rights Reserved.'),
  (0, 1, 'Start Here', 'start-here-b94953d', 'PDF. Download a copy from Resources.'),
  (7, 2, 'Client Feedback Forms', 'client-feedback-forms-d0b79b2', 'PDF. Download a copy from Resources.'),
  (7, 3, 'Paperwork Covers', 'paperwork-covers-2d38107', 'PDF. Download a copy from Resources.'),
  (6, 4, 'Professional Will', 'professional-will-25a3575', 'Editable Word document (.docx). Download a copy from Resources.'),
  (6, 5, 'Continuing Education and Training Tracker', 'continuing-education-and-training-tracker-46338f6', 'Editable Word document (.docx). Download a copy from Resources.'),
  (6, 6, 'Business Associate Agreement', 'business-associate-agreement-90bbb39', 'Editable Word document (.docx). Download a copy from Resources.'),
  (4, 7, 'Your Right to a Good Faith Estimate', 'your-right-to-a-good-faith-estimate-cb32c0d', 'Editable Word document (.docx). Download a copy from Resources.'),
  (6, 8, 'Ethical Decision Record', 'ethical-decision-record-1aeed5d', 'Editable Word document (.docx). Download a copy from Resources.'),
  (6, 9, 'Fax Cover Sheet', 'fax-cover-sheet-b34a290', 'Editable Word document (.docx). Download a copy from Resources.'),
  (6, 10, 'Email Confidentiality Template', 'email-confidentiality-template-9d36d8c', 'Editable Word document (.docx). Download a copy from Resources.'),
  (1, 11, 'Medication Tracking Record', 'medication-tracking-record-13eec89', 'Editable Word document (.docx). Download a copy from Resources.'),
  (2, 12, 'Authorization to Release Information — Child', 'authorization-to-release-information-child-8415ae2', 'Editable Word document (.docx). Download a copy from Resources.'),
  (2, 13, 'Authorization to Release Information — Adult', 'authorization-to-release-information-adult-50dae0e', 'Editable Word document (.docx). Download a copy from Resources.'),
  (1, 14, 'Self Care Plan', 'self-care-plan-4c41370', 'Editable Word document (.docx). Download a copy from Resources.'),
  (4, 15, 'Payment Record', 'payment-record-d1c9ce0', 'Editable Word document (.docx). Download a copy from Resources.'),
  (4, 16, 'Notice of Increased Fee', 'notice-of-increased-fee-0dd167d', 'Editable Word document (.docx). Download a copy from Resources.'),
  (4, 17, 'Sliding Scale Agreement', 'sliding-scale-agreement-6fbe341', 'Editable Word document (.docx). Download a copy from Resources.'),
  (4, 18, 'Reduced Fee Agreement', 'reduced-fee-agreement-ade90da', 'Editable Word document (.docx). Download a copy from Resources.'),
  (4, 19, 'Credit Card Payment Record With Authorization', 'credit-card-payment-record-with-authorization-8ce964c', 'Editable Word document (.docx). Download a copy from Resources.'),
  (2, 20, 'Notice of Privacy Practices and HIPAA Compliance Forms', 'notice-of-privacy-practices-and-hipaa-compliance-forms-81af167', 'Editable Word document (.docx). Download a copy from Resources.'),
  (1, 21, 'Informed Consent', 'informed-consent-f7ec5bc', 'Editable Word document (.docx). Download a copy from Resources.'),
  (4, 22, 'Cancellation Policy', 'cancellation-policy-9cd11f6', 'Editable Word document (.docx). Download a copy from Resources.'),
  (0, 23, 'Practice Protection Suite — Additional Templates & Implementation Guide', 'practice-protection-suite-additional-templates-implementation-guide-32bb0e0', 'Editable Word document (.docx). Download a copy from Resources.'),
  (5, 24, 'Waiver for Therapy Outside (2024)', 'waiver-for-therapy-outside-2024-c673323', 'Editable Word document (.docx). Download a copy from Resources.'),
  (5, 25, 'Collateral Informed Consent SOLO Practice', 'collateral-informed-consent-solo-practice-eb0206b', 'Editable Word document (.docx). Download a copy from Resources.'),
  (1, 26, 'Informed Consent Adolescent Addendum', 'informed-consent-adolescent-addendum-9b27d2f', 'Editable Word document (.docx). Download a copy from Resources.'),
  (3, 27, 'SOAP/DAP TEMPLATE', 'soap-dap-template-5990f17', 'Editable Word document (.docx). Download a copy from Resources.'),
  (3, 28, 'Initial Clinical Assessment Summary', 'initial-clinical-assessment-summary-ceab48f', 'Editable Word document (.docx). Download a copy from Resources.'),
  (1, 29, 'Child Intake and Client Information Form', 'child-intake-and-client-information-form-6764bb3', 'Editable Word document (.docx). Download a copy from Resources.'),
  (1, 30, 'Adult Intake and Client Information Form', 'adult-intake-and-client-information-form-80e55ce', 'Editable Word document (.docx). Download a copy from Resources.'),
  (3, 31, 'Case Closure and Termination Summary', 'case-closure-and-termination-summary-bba4ef6', 'Editable Word document (.docx). Download a copy from Resources.'),
  (3, 32, 'Treatment Plan', 'treatment-plan-8887c9e', 'Editable Word document (.docx). Download a copy from Resources.'),
  (3, 33, 'Client Waitlist', 'client-waitlist-fa42f61', 'PDF. Download a copy from Resources.'),
  (5, 34, 'Telehealth Consent', 'telehealth-consent-c58be58', 'Editable Word document (.docx). Download a copy from Resources.'),
  (6, 35, 'Boss Clinician Communication Templates A4', 'boss-clinician-communication-templates-a4-e36f5c1', 'Editable Word document (.docx). Download a copy from Resources.'),
  (6, 36, 'Email and Letter Templates — US Letter', 'email-and-letter-templates-us-letter-579836d', 'Editable Word document (.docx). Download a copy from Resources.'),
  (7, 37, 'New Years 2', 'new-years-2-2bda81b', 'PDF. Download a copy from Resources.'),
  (7, 38, 'New Years 1', 'new-years-1-96830e7', 'PDF. Download a copy from Resources.'),
  (7, 39, 'Holiday Season 2', 'holiday-season-2-75fa39c', 'PDF. Download a copy from Resources.'),
  (7, 40, 'Holiday Season 3', 'holiday-season-3-5103a53', 'PDF. Download a copy from Resources.'),
  (7, 41, 'Holiday Season 1', 'holiday-season-1-d5cb272', 'PDF. Download a copy from Resources.'),
  (7, 42, 'Thanksgiving 2', 'thanksgiving-2-b8af8b0', 'PDF. Download a copy from Resources.'),
  (7, 43, 'Thanksgiving 1', 'thanksgiving-1-eb1f042', 'PDF. Download a copy from Resources.'),
  (7, 44, 'Halloween 2', 'halloween-2-e337504', 'PDF. Download a copy from Resources.'),
  (7, 45, 'Halloween 1', 'halloween-1-e9d01a9', 'PDF. Download a copy from Resources.'),
  (0, 46, 'Customer Delivery Guide', 'customer-delivery-guide-e896a0a', 'PDF. Download a copy from Resources.'),
  (1, 0, 'About this module', 'about-1', 'The supervised clinician and intern disclosure is available in the Practice Protection Suite implementation guide.'),
  (2, 0, 'About this module', 'about-2', 'See the implementation guide for the patient records access request, records-copy fee notice, extension and denial notices, records access SOP, and Part 2 resources.'),
  (4, 0, 'About this module', 'about-4', 'See the implementation guide for the financial agreement. Insurance agreement and superbill updates are pending owner review.'),
  (5, 0, 'About this module', 'about-5', 'See the implementation guide for couples and family consent, group consent, electronic communication preferences, and AI-assisted documentation and recording preferences.')
) AS lesson(module_sort,position,title,slug,body) ON lesson.module_sort=m.sort
WHERE c.slug='private-practice-protection-pack-2027-review' AND NOT EXISTS (
  SELECT 1 FROM course_lessons l WHERE l.module_id=m.id AND l.slug=lesson.slug
);

INSERT INTO media_assets(filename,original_name,url,mime,kind,size_bytes,title)
SELECT asset.filename, asset.original_name,'protected:'||asset.filename,asset.mime,'document',asset.bytes,asset.title
FROM (VALUES
  ('bc-protection-20261201-b94953d828f9a4627bc9.pdf', 'Start Here.pdf', 'application/pdf', 4900, 'Start Here'),
  ('bc-protection-20261201-d0b79b2e7ae5a2f54daf.pdf', 'Client Feedback Forms.pdf', 'application/pdf', 539834, 'Client Feedback Forms'),
  ('bc-protection-20261201-2d381074549cdf3bb86a.pdf', 'Paperwork Covers.pdf', 'application/pdf', 25703040, 'Paperwork Covers'),
  ('bc-protection-20261201-25a3575710ae98f55fec.docx', 'Professional Will.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 8553, 'Professional Will'),
  ('bc-protection-20261201-46338f6a4f9e0c329535.docx', 'Continuing Education and Training Tracker.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37236, 'Continuing Education and Training Tracker'),
  ('bc-protection-20261201-90bbb3938ef294ba072a.docx', 'Business Associate Agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38484, 'Business Associate Agreement'),
  ('bc-protection-20261201-cb32c0ddd566d90fd517.docx', 'Your Right to a Good Faith Estimate.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37495, 'Your Right to a Good Faith Estimate'),
  ('bc-protection-20261201-1aeed5d6b0b70ca261b4.docx', 'Ethical Decision Record.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37314, 'Ethical Decision Record'),
  ('bc-protection-20261201-b34a290827c33b328310.docx', 'Fax Cover Sheet.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37245, 'Fax Cover Sheet'),
  ('bc-protection-20261201-9d36d8ca19758a6d378b.docx', 'Email Confidentiality Template.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37160, 'Email Confidentiality Template'),
  ('bc-protection-20261201-13eec89c4035116160e9.docx', 'Medication Tracking Record.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37316, 'Medication Tracking Record'),
  ('bc-protection-20261201-8415ae2775d89f6e0a1f.docx', 'Authorization to Release Information — Child.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38008, 'Authorization to Release Information — Child'),
  ('bc-protection-20261201-50dae0ee131ecf790d75.docx', 'Authorization to Release Information — Adult.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38003, 'Authorization to Release Information — Adult'),
  ('bc-protection-20261201-4c413704fbba188f5603.docx', 'Self Care Plan.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37928, 'Self Care Plan'),
  ('bc-protection-20261201-d1c9ce062fb797602970.docx', 'Payment Record.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37258, 'Payment Record'),
  ('bc-protection-20261201-0dd167da248db5f06d61.docx', 'Notice of Increased Fee.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37401, 'Notice of Increased Fee'),
  ('bc-protection-20261201-6fbe341ef2cd9c4f1ba2.docx', 'Sliding Scale Agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37543, 'Sliding Scale Agreement'),
  ('bc-protection-20261201-ade90da3a7da9212403e.docx', 'Reduced Fee Agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37532, 'Reduced Fee Agreement'),
  ('bc-protection-20261201-8ce964c5d6a195a17223.docx', 'Credit Card Payment Record With Authorization.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37792, 'Credit Card Payment Record With Authorization'),
  ('bc-protection-20261201-81af167a8a0bcc13225e.docx', 'Notice of Privacy Practices and HIPAA Compliance Forms.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 468996, 'Notice of Privacy Practices and HIPAA Compliance Forms'),
  ('bc-protection-20261201-f7ec5bc84fbb8dfd747c.docx', 'Informed Consent.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 465984, 'Informed Consent'),
  ('bc-protection-20261201-9cd11f686543207036c2.docx', 'Cancellation Policy.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 8268, 'Cancellation Policy'),
  ('bc-protection-20261201-32bb0e01fc7a2bc32330.docx', 'Practice Protection Suite — Additional Templates & Implementation Guide.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 17081, 'Practice Protection Suite — Additional Templates & Implementation Guide'),
  ('bc-protection-20261201-c673323dbce8e11a03ed.docx', 'Waiver for Therapy Outside (2024).docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37717, 'Waiver for Therapy Outside (2024)'),
  ('bc-protection-20261201-eb0206be0eedd1144f91.docx', 'Collateral Informed Consent SOLO Practice.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37795, 'Collateral Informed Consent SOLO Practice'),
  ('bc-protection-20261201-9b27d2fcf24ffcd3720d.docx', 'Informed Consent Adolescent Addendum.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37793, 'Informed Consent Adolescent Addendum'),
  ('bc-protection-20261201-5990f17a71b2ddcc1c94.docx', 'SOAP - DAP TEMPLATE.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 30750, 'SOAP/DAP TEMPLATE'),
  ('bc-protection-20261201-ceab48f5478ee40d31b9.docx', 'Initial Clinical Assessment Summary.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37395, 'Initial Clinical Assessment Summary'),
  ('bc-protection-20261201-6764bb348f035ca36372.docx', 'Child Intake and Client Information Form.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38836, 'Child Intake and Client Information Form'),
  ('bc-protection-20261201-80e55ce39cb2a9220ecd.docx', 'Adult Intake and Client Information Form.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 38740, 'Adult Intake and Client Information Form'),
  ('bc-protection-20261201-bba4ef607a51d30d470d.docx', 'Case Closure and Termination Summary.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37541, 'Case Closure and Termination Summary'),
  ('bc-protection-20261201-8887c9e0060b31dbf61d.docx', 'Treatment Plan.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 37662, 'Treatment Plan'),
  ('bc-protection-20261201-fa42f613b7cae8bf1e27.pdf', 'Client Waitlist.pdf', 'application/pdf', 527718, 'Client Waitlist'),
  ('bc-protection-20261201-c58be586c4f49f1def44.docx', 'Telehealth Consent.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 464501, 'Telehealth Consent'),
  ('bc-protection-20261201-e36f5c115fa32065858d.docx', 'Boss Clinician Communication Templates A4.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 35347, 'Boss Clinician Communication Templates A4'),
  ('bc-protection-20261201-579836d82cd014522299.docx', 'Email and Letter Templates — US Letter.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 35166, 'Email and Letter Templates — US Letter'),
  ('bc-protection-20261201-2bda81b6cf60c095150f.pdf', 'New Years 2.pdf', 'application/pdf', 2486516, 'New Years 2'),
  ('bc-protection-20261201-96830e70ffb716207109.pdf', 'New Years 1.pdf', 'application/pdf', 6188898, 'New Years 1'),
  ('bc-protection-20261201-75fa39c00e7f067eb1f2.pdf', 'Holiday Season 2.pdf', 'application/pdf', 337564, 'Holiday Season 2'),
  ('bc-protection-20261201-5103a5316ff3a712fff7.pdf', 'Holiday Season 3.pdf', 'application/pdf', 373314, 'Holiday Season 3'),
  ('bc-protection-20261201-d5cb2721895ff691b122.pdf', 'Holiday Season 1.pdf', 'application/pdf', 34047, 'Holiday Season 1'),
  ('bc-protection-20261201-b8af8b08711ed04e2026.pdf', 'Thanksgiving 2.pdf', 'application/pdf', 942324, 'Thanksgiving 2'),
  ('bc-protection-20261201-eb1f042c059bdcd710e7.pdf', 'Thanksgiving 1.pdf', 'application/pdf', 369817, 'Thanksgiving 1'),
  ('bc-protection-20261201-e337504237d73137aa13.pdf', 'Halloween 2.pdf', 'application/pdf', 643655, 'Halloween 2'),
  ('bc-protection-20261201-e9d01a95162c5f92568d.pdf', 'Halloween 1.pdf', 'application/pdf', 1283284, 'Halloween 1'),
  ('bc-protection-20261201-e896a0a5fe5384a2f00c.pdf', 'Customer Delivery Guide.pdf', 'application/pdf', 75259, 'Customer Delivery Guide')
) AS asset(filename,original_name,mime,bytes,title)
WHERE NOT EXISTS (SELECT 1 FROM media_assets a WHERE a.filename=asset.filename);

INSERT INTO lesson_files(lesson_id,media_id,title,storage_path,filename,mime,size_bytes,sort)
SELECT l.id,a.id,a.title,a.url,a.original_name,a.mime,a.size_bytes,0
FROM courses c JOIN course_modules m ON m.course_id=c.id
JOIN course_lessons l ON l.module_id=m.id
JOIN (VALUES
  ('start-here-b94953d', 'bc-protection-20261201-b94953d828f9a4627bc9.pdf'),
  ('client-feedback-forms-d0b79b2', 'bc-protection-20261201-d0b79b2e7ae5a2f54daf.pdf'),
  ('paperwork-covers-2d38107', 'bc-protection-20261201-2d381074549cdf3bb86a.pdf'),
  ('professional-will-25a3575', 'bc-protection-20261201-25a3575710ae98f55fec.docx'),
  ('continuing-education-and-training-tracker-46338f6', 'bc-protection-20261201-46338f6a4f9e0c329535.docx'),
  ('business-associate-agreement-90bbb39', 'bc-protection-20261201-90bbb3938ef294ba072a.docx'),
  ('your-right-to-a-good-faith-estimate-cb32c0d', 'bc-protection-20261201-cb32c0ddd566d90fd517.docx'),
  ('ethical-decision-record-1aeed5d', 'bc-protection-20261201-1aeed5d6b0b70ca261b4.docx'),
  ('fax-cover-sheet-b34a290', 'bc-protection-20261201-b34a290827c33b328310.docx'),
  ('email-confidentiality-template-9d36d8c', 'bc-protection-20261201-9d36d8ca19758a6d378b.docx'),
  ('medication-tracking-record-13eec89', 'bc-protection-20261201-13eec89c4035116160e9.docx'),
  ('authorization-to-release-information-child-8415ae2', 'bc-protection-20261201-8415ae2775d89f6e0a1f.docx'),
  ('authorization-to-release-information-adult-50dae0e', 'bc-protection-20261201-50dae0ee131ecf790d75.docx'),
  ('self-care-plan-4c41370', 'bc-protection-20261201-4c413704fbba188f5603.docx'),
  ('payment-record-d1c9ce0', 'bc-protection-20261201-d1c9ce062fb797602970.docx'),
  ('notice-of-increased-fee-0dd167d', 'bc-protection-20261201-0dd167da248db5f06d61.docx'),
  ('sliding-scale-agreement-6fbe341', 'bc-protection-20261201-6fbe341ef2cd9c4f1ba2.docx'),
  ('reduced-fee-agreement-ade90da', 'bc-protection-20261201-ade90da3a7da9212403e.docx'),
  ('credit-card-payment-record-with-authorization-8ce964c', 'bc-protection-20261201-8ce964c5d6a195a17223.docx'),
  ('notice-of-privacy-practices-and-hipaa-compliance-forms-81af167', 'bc-protection-20261201-81af167a8a0bcc13225e.docx'),
  ('informed-consent-f7ec5bc', 'bc-protection-20261201-f7ec5bc84fbb8dfd747c.docx'),
  ('cancellation-policy-9cd11f6', 'bc-protection-20261201-9cd11f686543207036c2.docx'),
  ('practice-protection-suite-additional-templates-implementation-guide-32bb0e0', 'bc-protection-20261201-32bb0e01fc7a2bc32330.docx'),
  ('waiver-for-therapy-outside-2024-c673323', 'bc-protection-20261201-c673323dbce8e11a03ed.docx'),
  ('collateral-informed-consent-solo-practice-eb0206b', 'bc-protection-20261201-eb0206be0eedd1144f91.docx'),
  ('informed-consent-adolescent-addendum-9b27d2f', 'bc-protection-20261201-9b27d2fcf24ffcd3720d.docx'),
  ('soap-dap-template-5990f17', 'bc-protection-20261201-5990f17a71b2ddcc1c94.docx'),
  ('initial-clinical-assessment-summary-ceab48f', 'bc-protection-20261201-ceab48f5478ee40d31b9.docx'),
  ('child-intake-and-client-information-form-6764bb3', 'bc-protection-20261201-6764bb348f035ca36372.docx'),
  ('adult-intake-and-client-information-form-80e55ce', 'bc-protection-20261201-80e55ce39cb2a9220ecd.docx'),
  ('case-closure-and-termination-summary-bba4ef6', 'bc-protection-20261201-bba4ef607a51d30d470d.docx'),
  ('treatment-plan-8887c9e', 'bc-protection-20261201-8887c9e0060b31dbf61d.docx'),
  ('client-waitlist-fa42f61', 'bc-protection-20261201-fa42f613b7cae8bf1e27.pdf'),
  ('telehealth-consent-c58be58', 'bc-protection-20261201-c58be586c4f49f1def44.docx'),
  ('boss-clinician-communication-templates-a4-e36f5c1', 'bc-protection-20261201-e36f5c115fa32065858d.docx'),
  ('email-and-letter-templates-us-letter-579836d', 'bc-protection-20261201-579836d82cd014522299.docx'),
  ('new-years-2-2bda81b', 'bc-protection-20261201-2bda81b6cf60c095150f.pdf'),
  ('new-years-1-96830e7', 'bc-protection-20261201-96830e70ffb716207109.pdf'),
  ('holiday-season-2-75fa39c', 'bc-protection-20261201-75fa39c00e7f067eb1f2.pdf'),
  ('holiday-season-3-5103a53', 'bc-protection-20261201-5103a5316ff3a712fff7.pdf'),
  ('holiday-season-1-d5cb272', 'bc-protection-20261201-d5cb2721895ff691b122.pdf'),
  ('thanksgiving-2-b8af8b0', 'bc-protection-20261201-b8af8b08711ed04e2026.pdf'),
  ('thanksgiving-1-eb1f042', 'bc-protection-20261201-eb1f042c059bdcd710e7.pdf'),
  ('halloween-2-e337504', 'bc-protection-20261201-e337504237d73137aa13.pdf'),
  ('halloween-1-e9d01a9', 'bc-protection-20261201-e9d01a95162c5f92568d.pdf'),
  ('customer-delivery-guide-e896a0a', 'bc-protection-20261201-e896a0a5fe5384a2f00c.pdf')
) AS asset(lesson_slug,filename) ON asset.lesson_slug=l.slug
JOIN media_assets a ON a.filename=asset.filename
WHERE c.slug='private-practice-protection-pack-2027-review' AND NOT EXISTS (
  SELECT 1 FROM lesson_files f WHERE f.lesson_id=l.id AND f.storage_path=a.url
);

UPDATE offers SET thumbnail_url='/images/november-resources/niche-thumbnail.webp'
WHERE slug='not-everyones-therapist-review' AND status='draft';

INSERT INTO offers(slug,title,status,pricing_type,amount_cents,currency,checkout_headline,collect_tax,require_terms,terms_url,thumbnail_url)
SELECT review.slug,'Private Practice Protection Pack — 2027 Expanded Edition','draft','one_time',
       review.price, live.currency,'Eight modules of practice resources',live.collect_tax,live.require_terms,
       live.terms_url,'/images/november-resources/protection-edition-product-mockup.webp'
FROM offers live CROSS JOIN (VALUES
  ('private-practice-protection-pack-2027-review',29700),
  ('private-practice-protection-pack-2027-intro-review',19700)
) AS review(slug,price) WHERE live.slug='private-practice-protection-pack' AND live.status='published'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO offer_products(offer_id,product_id)
SELECT o.id,p.id FROM offers o CROSS JOIN products p
WHERE o.slug IN ('private-practice-protection-pack-2027-review','private-practice-protection-pack-2027-intro-review')
  AND o.status='draft' AND p.slug='private-practice-protection-pack'
ON CONFLICT DO NOTHING;

INSERT INTO offer_checkout_requirements(offer_id,acknowledgments,program_term,included_benefits,obligations_note)
SELECT id,jsonb_build_array(jsonb_build_object(
  'key','protection-pack-terms','version',1,'active',true,
  'text','I have read and agree to the Refund Policy, Legal Disclaimers & Terms of Use.',
  'linkLabel','Read the Refund Policy, Legal Disclaimers & Terms of Use',
  'linkUrl','/courses/private-practice-protection-pack?preview=2027#protection-pack-terms'
)), 'One-time purchase', 'Private Practice Protection Pack — 2027 Expanded Edition',
'Owner and legal review required before publication.'
FROM offers WHERE slug IN ('private-practice-protection-pack-2027-review','private-practice-protection-pack-2027-intro-review') AND status='draft'
ON CONFLICT (offer_id) DO NOTHING;
