-- Rolled-back final enforcement probe. Does not leave policies or triggers changed.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.security_local_marker WHERE name = 'echotoo-security-local'
  ) THEN
    RAISE EXCEPTION 'refusing to run outside the isolated security database';
  END IF;
END $$;

-- Column SELECT cannot hide social links while a table-level SELECT grant remains.
-- This transaction revokes table SELECT and grants every other profile column.
BEGIN;
UPDATE public.profiles
SET instagram_url = 'https://instagram.com/enforcement-private',
    is_private = true,
    social_media_public = false
WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

DO $$
DECLARE
  cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY column_name)
    INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'profiles'
    AND column_name NOT IN ('instagram_url', 'tiktok_url', 'telegram_url');
  EXECUTE 'REVOKE SELECT ON TABLE public.profiles FROM PUBLIC, anon, authenticated';
  EXECUTE format('GRANT SELECT (%s) ON TABLE public.profiles TO anon, authenticated', cols);
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM instagram_url
    FROM public.profiles
    WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    RAISE EXCEPTION 'direct social-link column read was still allowed';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;
  IF (SELECT username FROM public.profiles WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') IS NULL THEN
    RAISE EXCEPTION 'non-link profile columns were hidden from an authenticated viewer';
  END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  links jsonb;
BEGIN
  links := public.profile_social_links('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  IF links->>'instagram_url' IS DISTINCT FROM 'https://instagram.com/enforcement-private' THEN
    RAISE EXCEPTION 'owner lost social links through the projection: %', links;
  END IF;
END $$;
ROLLBACK;

DO $$
BEGIN
  IF NOT has_table_privilege('anon', 'public.profiles', 'SELECT') THEN
    RAISE EXCEPTION 'profile SELECT grant was not restored';
  END IF;
END $$;

-- The like-count trigger is absent on this fixture. The snapshot body recounts
-- post_likes and is not asserted to match production definition MD5 8a922908c8c60f948331c5b47444c3e8.
BEGIN;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trg_post_likes_refresh_count' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'isolated fixture unexpectedly has the production like-count trigger';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.refresh_post_like_count(p_post_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $fn$
BEGIN
  UPDATE public.posts
  SET like_count = (
    SELECT count(*)::int FROM public.post_likes WHERE post_id = p_post_id
  )
  WHERE id = p_post_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.trg_refresh_post_like_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_post_like_count(OLD.post_id);
    RETURN OLD;
  END IF;
  PERFORM public.refresh_post_like_count(NEW.post_id);
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_post_likes_refresh_count ON public.post_likes;
CREATE TRIGGER trg_post_likes_refresh_count
AFTER INSERT OR DELETE ON public.post_likes
FOR EACH ROW
EXECUTE FUNCTION public.trg_refresh_post_like_count();

DO $$
DECLARE
  pid uuid;
  liker uuid := '22222222-2222-4222-8222-222222222222';
  counted integer;
BEGIN
  SELECT id INTO pid FROM public.posts LIMIT 1;
  IF pid IS NULL THEN
    RAISE EXCEPTION 'fixture has no post for the like-count probe';
  END IF;
  DELETE FROM public.post_likes WHERE post_id = pid AND user_id = liker;
  INSERT INTO public.post_likes (user_id, post_id) VALUES (liker, pid);
  SELECT count(*) INTO counted FROM public.post_likes WHERE post_id = pid;
  IF (SELECT like_count FROM public.posts WHERE id = pid) IS DISTINCT FROM counted THEN
    RAISE EXCEPTION 'like-count trigger did not store the aggregate';
  END IF;
  DELETE FROM public.post_likes WHERE post_id = pid AND user_id = liker;
  SELECT count(*) INTO counted FROM public.post_likes WHERE post_id = pid;
  IF (SELECT like_count FROM public.posts WHERE id = pid) IS DISTINCT FROM counted THEN
    RAISE EXCEPTION 'unlike did not reverse the aggregate';
  END IF;
END $$;
ROLLBACK;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trg_post_likes_refresh_count' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'like-count trigger remained after rollback';
  END IF;
  IF has_function_privilege('anon', 'public.viewer_block_status(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous caller can execute viewer_block_status';
  END IF;
  IF NOT has_function_privilege('anon', 'public.users_are_blocked_pair(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'legacy helper execute changed during this probe';
  END IF;
END $$;
