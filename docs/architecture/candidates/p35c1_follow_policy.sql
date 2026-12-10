-- Rolled-back follow-policy probe. Does not leave policies changed.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.security_local_marker WHERE name = 'echotoo-security-local'
  ) THEN
    RAISE EXCEPTION 'refusing to run outside the isolated security database';
  END IF;
END $$;

-- p_follows_rw compares auth.uid() to follower_id. follower_id is a profile id.
BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  matched integer;
BEGIN
  SELECT count(*) INTO matched
  FROM public.follows
  WHERE follower_id = auth.uid();
  IF matched <> 0 THEN
    RAISE EXCEPTION 'p_follows_rw identity comparison matched % rows', matched;
  END IF;
END $$;
ROLLBACK;

BEGIN;
INSERT INTO public.follows (follower_id, following_id, status)
VALUES (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'pending'
)
ON CONFLICT (follower_id, following_id)
DO UPDATE SET status = 'pending';

SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  visible integer;
BEGIN
  SELECT count(*) INTO visible
  FROM public.follows
  WHERE follower_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    AND following_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    AND status = 'pending';
  IF visible <> 1 THEN
    RAISE EXCEPTION 'broad follow read did not expose the pending row: %', visible;
  END IF;
END $$;

RESET ROLE;
DROP POLICY follows_read_all ON public.follows;
DROP POLICY p_follows_read ON public.follows;

SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  visible integer;
BEGIN
  SELECT count(*) INTO visible
  FROM public.follows
  WHERE follower_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    AND following_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  IF visible <> 0 THEN
    RAISE EXCEPTION 'unrelated user still sees the pending follow: %', visible;
  END IF;
END $$;

RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  visible integer;
BEGIN
  SELECT count(*) INTO visible
  FROM public.follows
  WHERE follower_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    AND following_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    AND status = 'pending';
  IF visible <> 1 THEN
    RAISE EXCEPTION 'sender lost the outgoing pending follow: %', visible;
  END IF;
END $$;

RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  visible integer;
BEGIN
  SELECT count(*) INTO visible
  FROM public.follows
  WHERE follower_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    AND following_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    AND status = 'pending';
  IF visible <> 1 THEN
    RAISE EXCEPTION 'recipient lost the incoming pending follow: %', visible;
  END IF;
END $$;

RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $$
DECLARE
  visible integer;
BEGIN
  SELECT count(*) INTO visible FROM public.follows;
  IF visible <> 0 THEN
    RAISE EXCEPTION 'anonymous caller still reads follows: %', visible;
  END IF;
END $$;
ROLLBACK;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.follows'::regclass AND polname = 'follows_read_all'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.follows'::regclass AND polname = 'p_follows_read'
  ) THEN
    RAISE EXCEPTION 'follow read policies were not restored';
  END IF;
END $$;
