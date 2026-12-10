-- P3.5C isolated authorization. Rolls back fixtures and the enforcement policies.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.security_local_marker WHERE name = 'echotoo-security-local'
  ) THEN
    RAISE EXCEPTION 'refusing to run outside the isolated security database';
  END IF;
END $$;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.viewer_block_status(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous caller can execute viewer_block_status';
  END IF;
  IF NOT has_function_privilege('anon', 'public.users_are_blocked_pair(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'legacy block helper is no longer executable by anon';
  END IF;
  IF NOT has_function_privilege('anon', 'public.profile_social_links(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous profile social projection is not executable';
  END IF;
END $$;

BEGIN;
INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111')
ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING;

SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  status text;
BEGIN
  status := public.viewer_block_status('33333333-3333-4333-8333-333333333333');
  IF status IS DISTINCT FROM 'hidden' THEN
    RAISE EXCEPTION 'author-blocked viewer was %, expected hidden', status;
  END IF;
  status := public.viewer_block_status('22222222-2222-4222-8222-222222222222');
  IF status IS DISTINCT FROM 'visible' THEN
    RAISE EXCEPTION 'unrelated profile was %, expected visible', status;
  END IF;
END $$;
ROLLBACK;

BEGIN;
INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')
ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF public.viewer_block_status('22222222-2222-4222-8222-222222222222') IS DISTINCT FROM 'visible' THEN
    RAISE EXCEPTION 'a block the viewer created hid their own profile';
  END IF;
END $$;
ROLLBACK;

BEGIN;
INSERT INTO public.follows (follower_id, following_id, status)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'approved')
ON CONFLICT (follower_id, following_id) DO UPDATE SET status = 'approved';

SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $$
DECLARE
  listed jsonb;
BEGIN
  listed := public.get_follow_list_with_profiles(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'following',
    '11111111-1111-4111-8111-111111111111',
    20,
    0
  );
  IF COALESCE(jsonb_array_length(listed->'users'), 0) < 1 THEN
    RAISE EXCEPTION 'anonymous caller lost approved follow membership';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(listed->'users') person
    WHERE person->>'viewer_follow_status' IS DISTINCT FROM 'none'
  ) THEN
    RAISE EXCEPTION 'anonymous caller received personalized follow labels';
  END IF;
END $$;
ROLLBACK;

BEGIN;
INSERT INTO public.follows (follower_id, following_id, status)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'approved')
ON CONFLICT (follower_id, following_id) DO UPDATE SET status = 'approved';
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  matched jsonb;
  mismatched jsonb;
  row jsonb;
BEGIN
  matched := public.get_follow_list_with_profiles(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'following',
    '11111111-1111-4111-8111-111111111111',
    20,
    0
  );
  SELECT person INTO row
  FROM jsonb_array_elements(matched->'users') person
  WHERE person->>'id' = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  IF row IS NULL OR row->>'viewer_follow_status' NOT IN ('following', 'friends') THEN
    RAISE EXCEPTION 'matching viewer label was %', row;
  END IF;

  mismatched := public.get_follow_list_with_profiles(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'following',
    '33333333-3333-4333-8333-333333333333',
    20,
    0
  );
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(mismatched->'users') person
    WHERE person->>'viewer_follow_status' IS DISTINCT FROM 'none'
  ) THEN
    RAISE EXCEPTION 'mismatched viewer id produced another person''s labels';
  END IF;
  IF jsonb_array_length(mismatched->'users') IS DISTINCT FROM jsonb_array_length(matched->'users') THEN
    RAISE EXCEPTION 'mismatched viewer changed follow-list membership';
  END IF;
END $$;
ROLLBACK;

BEGIN;
UPDATE public.profiles
SET instagram_url = 'https://instagram.com/fixture-public',
    is_private = false
WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
UPDATE public.profiles
SET instagram_url = 'https://instagram.com/fixture-private',
    is_private = true,
    social_media_public = false
WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $$
DECLARE
  public_links jsonb;
  private_links jsonb;
BEGIN
  public_links := public.profile_social_links('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  private_links := public.profile_social_links('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  IF public_links->>'instagram_url' IS DISTINCT FROM 'https://instagram.com/fixture-public' THEN
    RAISE EXCEPTION 'public profile links were hidden: %', public_links;
  END IF;
  IF private_links->>'instagram_url' IS NOT NULL THEN
    RAISE EXCEPTION 'private profile links were returned: %', private_links;
  END IF;
END $$;
ROLLBACK;

BEGIN;
UPDATE public.profiles
SET instagram_url = 'https://instagram.com/fixture-private',
    is_private = true,
    social_media_public = true
WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  links jsonb;
BEGIN
  links := public.profile_social_links('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  IF links->>'instagram_url' IS DISTINCT FROM 'https://instagram.com/fixture-private' THEN
    RAISE EXCEPTION 'private profile with public social links was hidden: %', links;
  END IF;
END $$;
ROLLBACK;

-- Owner of a private profile with sharing off still receives their own links.
-- An unrelated viewer does not. Profile id and auth user id are different.
BEGIN;
UPDATE public.profiles
SET instagram_url = 'https://instagram.com/fixture-owner',
    tiktok_url = 'https://tiktok.com/@fixture-owner',
    telegram_url = 'https://t.me/fixture-owner',
    is_private = true,
    social_media_public = false
WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
SELECT set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  links jsonb;
BEGIN
  links := public.profile_social_links('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  IF links->>'instagram_url' IS DISTINCT FROM 'https://instagram.com/fixture-owner'
     OR links->>'tiktok_url' IS DISTINCT FROM 'https://tiktok.com/@fixture-owner'
     OR links->>'telegram_url' IS DISTINCT FROM 'https://t.me/fixture-owner' THEN
    RAISE EXCEPTION 'private owner with sharing off did not receive own links: %', links;
  END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  links jsonb;
BEGIN
  links := public.profile_social_links('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  IF links->>'instagram_url' IS NOT NULL
     OR links->>'tiktok_url' IS NOT NULL
     OR links->>'telegram_url' IS NOT NULL THEN
    RAISE EXCEPTION 'unrelated viewer received private links: %', links;
  END IF;
END $$;
ROLLBACK;

-- Owner-created block hides links. Viewer-created block does not.
BEGIN;
UPDATE public.profiles
SET instagram_url = 'https://instagram.com/fixture-public',
    is_private = false
WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333')
ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING;
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  links jsonb;
BEGIN
  links := public.profile_social_links('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  IF links->>'instagram_url' IS NOT NULL THEN
    RAISE EXCEPTION 'profile owner block still exposed links: %', links;
  END IF;
END $$;
RESET ROLE;
UPDATE public.profiles
SET instagram_url = 'https://instagram.com/fixture-bbbb',
    is_private = false
WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')
ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  links jsonb;
BEGIN
  links := public.profile_social_links('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  IF links->>'instagram_url' IS DISTINCT FROM 'https://instagram.com/fixture-bbbb' THEN
    RAISE EXCEPTION 'viewer-created block hid the other profile links: %', links;
  END IF;
END $$;
ROLLBACK;

-- Current exposure, before the enforcement candidate.
BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  visible integer;
BEGIN
  SELECT count(*) INTO visible
  FROM public.post_likes
  WHERE user_id = '11111111-1111-4111-8111-111111111111';
  IF visible < 1 THEN
    RAISE EXCEPTION 'expected the current broad like read to see the owner row';
  END IF;
END $$;
ROLLBACK;

-- Enforcement candidate, rolled back.
BEGIN;
DROP POLICY IF EXISTS "Users can view all likes" ON public.post_likes;
CREATE POLICY post_likes_select_own
  ON public.post_likes
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS follows_read_all ON public.follows;
DROP POLICY IF EXISTS p_follows_read ON public.follows;

INSERT INTO public.follows (follower_id, following_id, status)
VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'pending')
ON CONFLICT (follower_id, following_id) DO UPDATE SET status = 'pending';

SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  likes integer;
  pending integer;
BEGIN
  SELECT count(*) INTO likes
  FROM public.post_likes
  WHERE user_id = '11111111-1111-4111-8111-111111111111';
  IF likes <> 0 THEN
    RAISE EXCEPTION 'stranger still read another liked collection: %', likes;
  END IF;
  SELECT count(*) INTO pending
  FROM public.follows
  WHERE follower_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    AND following_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    AND status = 'pending';
  IF pending <> 0 THEN
    RAISE EXCEPTION 'stranger still read a pending follow';
  END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  pending integer;
BEGIN
  SELECT count(*) INTO pending
  FROM public.follows
  WHERE follower_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    AND following_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    AND status = 'pending';
  IF pending <> 1 THEN
    RAISE EXCEPTION 'recipient lost the incoming pending follow';
  END IF;
END $$;
ROLLBACK;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    WHERE c.relname = 'post_likes' AND pol.polname = 'Users can view all likes'
  ) THEN
    RAISE EXCEPTION 'like read policy was not rolled back';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    WHERE c.relname = 'follows' AND pol.polname = 'follows_read_all'
  ) THEN
    RAISE EXCEPTION 'follows read policy was not rolled back';
  END IF;
END $$;
