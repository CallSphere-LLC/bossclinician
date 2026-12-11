-- Boardroom community restricted to authorized Boardroom members (owner,
-- 11 Dec 2026, email section 3; QA defect 10 Dec: a $27 Starter Suite buyer
-- could open The Boardroom community, id 2 / slug the-boss, access 'free').
--
-- services/access.ts treats a room as sold when it is 'paid' or a community
-- product points at it; then only a live grant on that product, or a
-- manual/automation/plan membership, opens it. So:
--   1. A community product "the-boardroom-community" for room the-boss.
--   2. Offer 44 (the-boss-boardroom) grants it, for the 12-month term.
--   3. Existing legitimate members keep access (production read-only audit,
--      11 Dec 2026): everyone holding an active, unexpired grant on a
--      Boardroom product (the-boss-boardroom, the-board-room) gets the
--      community grant with the same expiry. In production that is members
--      40 and 80 (manual grants).
--   4. Staff stay: moderator/admin seats become source 'manual'. In production
--      that is member 60 (Yvette, already manual) and 61 (sagar@callsphere.tech,
--      moderator).
--   5. The room is marked 'paid'. Any other 'free' seat (production: member 64,
--      who holds no Boardroom product) no longer opens the room. Their
--      membership row, posts and points are kept, not deleted.
-- Course 65 (The Board Room) was already grant-gated (hasCourseAccess) and only
-- offer 44 grants product 76; nothing to change there.
-- Idempotent. No-op where the room does not exist (CI).
DO $mig$
DECLARE
  room integer;
  br integer;
  cp integer;
BEGIN
  SELECT id INTO room FROM communities WHERE slug = 'the-boss';
  IF room IS NULL THEN RAISE NOTICE 'community the-boss absent; skipping'; RETURN; END IF;
  SELECT id INTO br FROM offers WHERE slug = 'the-boss-boardroom';

  INSERT INTO products (slug, title, subtitle, description, kind, community_id, status, sort)
  SELECT 'the-boardroom-community', 'The Boardroom Community', 'Executive Circle access for your Boardroom term',
         'The private Boardroom community (Executive Circle) for authorized Boardroom members, for the length of their Boardroom term.',
         'community', room, 'published', 0
   WHERE NOT EXISTS (SELECT 1 FROM products WHERE slug = 'the-boardroom-community');
  SELECT id INTO cp FROM products WHERE slug = 'the-boardroom-community';

  IF br IS NOT NULL THEN
    INSERT INTO offer_products (offer_id, product_id, sort, access_term_months)
    VALUES (br, cp, 1, 12)
    ON CONFLICT (offer_id, product_id) DO UPDATE SET access_term_months = EXCLUDED.access_term_months;
  END IF;

  -- Preserve current Boardroom members (grant-backed).
  INSERT INTO access_grants (member_id, product_id, offer_id, source, status, granted_at, expires_at)
  SELECT DISTINCT ON (g.member_id) g.member_id, cp, br, 'manual', 'active', now(), g.expires_at
    FROM access_grants g JOIN products bp ON bp.id = g.product_id
   WHERE bp.slug IN ('the-boss-boardroom', 'the-board-room')
     AND g.status = 'active' AND (g.expires_at IS NULL OR g.expires_at > now())
   ORDER BY g.member_id, g.expires_at DESC NULLS FIRST
  ON CONFLICT (member_id, product_id) DO NOTHING;

  -- Preserve staff seats.
  UPDATE community_memberships SET source = 'manual'
   WHERE community_id = room AND role IN ('moderator', 'admin') AND source <> 'manual' AND banned_at IS NULL;

  UPDATE communities SET access = 'paid', updated_at = now() WHERE id = room;
END;
$mig$;
