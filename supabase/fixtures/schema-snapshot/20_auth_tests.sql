-- Synthetic identities only. auth.uid() reads the JWT subject claim.
INSERT INTO public.discovery_write_guard (pid) VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();
INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, discovery_pool
) VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8',
  '44444444-4444-4444-4444-444444444444',
  'experience', 'US draft', 'draft', 'public', 'verified'
);
DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

DO $tests$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
  EXECUTE 'SET ROLE authenticated';

  BEGIN
    UPDATE public.posts SET discovery_country_code = 'US'
    WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
    RAISE NOTICE 'discovery_column_write allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'discovery_column_write %', SQLERRM;
  END;

  BEGIN
    UPDATE public.posts SET caption = 'Edited by author'
    WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
    RAISE NOTICE 'caption_edit allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'caption_edit %', SQLERRM;
  END;

  BEGIN
    UPDATE public.posts SET selected_dates = '["2026-12-11T16:00:00Z"]'::jsonb
    WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
    RAISE NOTICE 'verified_schedule_write allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'verified_schedule_write %', SQLERRM;
  END;

  BEGIN
    UPDATE public.posts SET status = 'published'
    WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
    RAISE NOTICE 'direct_publish allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'direct_publish %', SQLERRM;
  END;

  BEGIN
    INSERT INTO public.discovery_write_guard (pid) VALUES (pg_backend_pid());
    RAISE NOTICE 'guard_forge allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'guard_forge %', SQLERRM;
  END;

  BEGIN
    PERFORM public.set_managed_publishing_city(
      '44444444-4444-4444-4444-444444444444', 5506956);
    RAISE NOTICE 'author_managed_city allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'author_managed_city %', SQLERRM;
  END;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '88888888-8888-8888-8888-888888888888', true);
  EXECUTE 'SET ROLE authenticated';
  BEGIN
    PERFORM public.set_managed_publishing_city(
      '44444444-4444-4444-4444-444444444444', 5506956);
    RAISE NOTICE 'reviewer_managed_city allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'reviewer_managed_city %', SQLERRM;
  END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);
  EXECUTE 'SET ROLE authenticated';
  BEGIN
    PERFORM public.set_post_discovery_place(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8', 5506956, NULL, NULL);
    RAISE NOTICE 'non_author_place allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'non_author_place %', SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
END
$tests$;

SELECT 'author_sees_draft' AS name, count(*)::text AS detail
FROM public.posts
WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';

DO $visible$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);
  EXECUTE 'SET ROLE authenticated';
  PERFORM 1 FROM public.posts WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
  IF FOUND THEN
    RAISE NOTICE 'stranger_sees_draft yes';
  ELSE
    RAISE NOTICE 'stranger_sees_draft no';
  END IF;
  PERFORM 1 FROM public.posts WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';
  IF FOUND THEN
    RAISE NOTICE 'stranger_sees_published_post yes';
  ELSE
    RAISE NOTICE 'stranger_sees_published_post no';
  END IF;
  EXECUTE 'RESET ROLE';
END
$visible$;

SELECT public.set_my_discovery_preference(
  'manual', 'US', 5506956, -115.14, 36.17, 50000, 'America/Los_Angeles', 100, NULL
) AS viewer_preference
FROM (SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true)) AS claim;

SELECT 'other_account_preference' AS name, public.get_my_discovery_preference()::text AS detail
FROM (SELECT set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true)) AS claim;

SELECT 'owner_preference' AS name, public.get_my_discovery_preference()::text AS detail
FROM (SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true)) AS claim;

SELECT status, discovery_place_id IS NULL AS place_unchanged, caption
FROM public.posts
WHERE id IN (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8'
)
ORDER BY id;
