-- Keep reconciled attachments visible when the owner reviews the complete
-- draft library. Access remains gated by the detached product and course.
UPDATE course_lessons l SET published=true,updated_at=now()
FROM courses c JOIN course_modules m ON m.course_id=c.id
WHERE c.slug='private-practice-protection-pack-2027-review'
  AND NOT c.published AND l.module_id=m.id AND NOT l.published
  AND NOT EXISTS (SELECT 1 FROM products p WHERE p.course_id=c.id)
  AND EXISTS (
    SELECT 1 FROM lesson_files f WHERE f.lesson_id=l.id
      AND (f.storage_path LIKE 'protected:bc-protection-final-%'
           OR f.storage_path LIKE 'protected:bc-protection-20261201-%')
  );
