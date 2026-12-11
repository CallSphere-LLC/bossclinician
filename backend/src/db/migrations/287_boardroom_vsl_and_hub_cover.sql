-- Boardroom VSL + CEO Resource Hub cover (Yvette, 11 Dec 2026 2:27 PM PST email).
--
-- 1. Media library: the new Boardroom VSL encodes, its 4K original, its poster and
--    the CEO Resource Hub mockup, already in the media bucket under new keys
--    (media/public/boardroom/...). Listed so she can find them; the old
--    boardroom-overview-20261130.* rows stay untouched.
-- 2. Member area, course "The Board Room": the "CEO Resource Hub" module gets the
--    mockup as its image, the start-here lesson as its thumbnail, and the
--    start-here lesson body opens with the mockup as its cover.
--
-- Looked up by course slug, module title and lesson slug, never by id. Idempotent:
-- media rows only when the url is absent; image/thumbnail only while empty (an
-- admin's own choice is never overwritten); the cover line only when the body does
-- not already show the mockup. No-op where the course does not exist.

INSERT INTO media_assets (filename, original_name, url, mime, kind, size_bytes, title, folder, alt_text, tags)
SELECT v.filename, v.original_name, v.url, v.mime, v.kind, v.size_bytes, v.title, 'Boardroom', v.alt_text, ARRAY['boardroom']
  FROM (VALUES
    ('boardroom-vsl-1080.mp4', 'boardroom-vsl.mp4', '/uploads/boardroom/vsl-20261211/boardroom-vsl-1080.mp4', 'video/mp4', 'video', 72419876::bigint,
     'Boardroom VSL (1080p web)', ''),
    ('boardroom-vsl-540.mp4', 'boardroom-vsl.mp4', '/uploads/boardroom/vsl-20261211/boardroom-vsl-540.mp4', 'video/mp4', 'video', 17167785::bigint,
     'Boardroom VSL (540p phones)', ''),
    ('boardroom-vsl-original-4k.mp4', 'boardroom-vsl.mp4', '/uploads/boardroom/vsl-20261211/boardroom-vsl-original-4k.mp4', 'video/mp4', 'video', 932922044::bigint,
     'Boardroom VSL (4K original, not for the page)', ''),
    ('boardroom-vsl-poster.webp', 'boardroom-vsl-thumbnail.png', '/uploads/boardroom/vsl-20261211/boardroom-vsl-poster.webp', 'image/webp', 'image', 162846::bigint,
     'Boardroom VSL thumbnail', 'The Boardroom, presented by Yvette Howard, LCSW'),
    ('ceo-resource-hub-mockup.webp', 'ceo-resource-hub-mockup.png', '/uploads/boardroom/ceo-resource-hub-20261211/ceo-resource-hub-mockup.webp', 'image/webp', 'image', 223148::bigint,
     'CEO Resource Hub mockup', 'The Boardroom CEO Resource Hub: 91 resources in 8 categories')
  ) AS v(filename, original_name, url, mime, kind, size_bytes, title, alt_text)
 WHERE NOT EXISTS (SELECT 1 FROM media_assets a WHERE a.url = v.url);

UPDATE course_modules m
   SET image_url = '/uploads/boardroom/ceo-resource-hub-20261211/ceo-resource-hub-mockup.webp'
  FROM courses c
 WHERE m.course_id = c.id AND c.slug = 'the-board-room' AND m.title = 'CEO Resource Hub'
   AND m.image_url = '';

UPDATE course_lessons l
   SET thumbnail_url = '/uploads/boardroom/ceo-resource-hub-20261211/ceo-resource-hub-mockup.webp'
  FROM course_modules m JOIN courses c ON c.id = m.course_id
 WHERE l.module_id = m.id AND c.slug = 'the-board-room' AND m.title = 'CEO Resource Hub'
   AND l.slug = 'ceo-resource-hub-start-here' AND l.thumbnail_url = '';

UPDATE course_lessons l
   SET body_md = '![The Boardroom CEO Resource Hub: 91 resources in 8 categories](/uploads/boardroom/ceo-resource-hub-20261211/ceo-resource-hub-mockup.webp)'
                 || E'\n\n' || l.body_md
  FROM course_modules m JOIN courses c ON c.id = m.course_id
 WHERE l.module_id = m.id AND c.slug = 'the-board-room' AND m.title = 'CEO Resource Hub'
   AND l.slug = 'ceo-resource-hub-start-here'
   AND position('ceo-resource-hub-mockup' IN l.body_md) = 0;

