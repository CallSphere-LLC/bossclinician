-- Align the existing live checkout with the owner-approved 2027 edition.
-- Price is rendered from the offer/quote, not repeated in marketing copy.
-- Preserve offer/product IDs, prices, grants, and checkout requirements.
UPDATE offers
SET description = $copy$Private Practice Protection Pack — 2027 Expanded Edition

Editable templates and reference resources for mental health professionals.

Bring your clinical, financial, privacy and administrative paperwork together in one customizable resource.

What's included
• Eight resource modules
• Client intake and consent resources
• Privacy notices and records-access resources
• Clinical documentation templates
• Financial agreements and practice policies
• Specialty consent and technology resources
• Practice operations resources and implementation guidance

One-time purchase at the price shown in your order summary. Digital access is provided through My Library after purchase. Available formats include editable Word documents and reference PDFs.

These educational templates require customization and professional review. They are not legal advice, a compliance certification or a substitute for individualized legal review. Current and future-effective privacy notices are separately labeled; review the applicable effective date before use.

Please review the Refund Policy, Legal Disclaimers & Terms of Use linked below before purchasing.$copy$,
    updated_at = now()
WHERE slug = 'private-practice-protection-pack'
  AND status = 'published';

UPDATE products
SET description = 'Editable templates and reference resources to help mental health professionals organize clinical, financial, privacy and administrative paperwork. Includes eight resource modules. Templates require customization and professional review; they do not guarantee compliance.',
    updated_at = now()
WHERE slug = 'private-practice-protection-pack';
