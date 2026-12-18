ALTER TABLE public.managed_publishing_cities
  ADD CONSTRAINT managed_publishing_cities_pkey PRIMARY KEY (user_id);

DO $tests$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '88888888-8888-8888-8888-888888888888', true);
  EXECUTE 'SET ROLE authenticated';
  BEGIN
    PERFORM public.set_managed_publishing_city(
      '44444444-4444-4444-4444-444444444444', 344979);
    RAISE NOTICE 'reviewer_managed_city allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'reviewer_managed_city %', SQLERRM;
  END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
  EXECUTE 'SET ROLE authenticated';
  BEGIN
    PERFORM public.set_post_discovery_place(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8', 5506956, NULL, NULL);
    RAISE NOTICE 'author_place allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'author_place %', SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
END
$tests$;

SELECT user_id, publishing_place_id FROM public.managed_publishing_cities;
SELECT id, discovery_country_code, discovery_timezone, status
FROM public.posts WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
SELECT count(*) AS moved_posts
FROM public.posts
WHERE author_id = '44444444-4444-4444-4444-444444444444'
  AND discovery_place_id = 344979;
