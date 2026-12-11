-- Buyers see the contract title at checkout: drop the internal word 'draft'.
-- The signed PDF (sha256 d06096c3...) is unchanged.
UPDATE participant_contracts
   SET title = 'Boss Clinician Club — Educational Program Enrollment Agreement'
 WHERE pdf_sha256 = 'd06096c34be35c9823ab3a9c08ec593955a111d9d5016edd9a16c5785b162e20'
   AND title LIKE '%(revised pricing draft)%';
