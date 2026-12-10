-- P3.5B collection block visibility.
-- Must fail while saved and liked RPCs omit users_are_blocked_pair.
-- Rolls back every fixture. Runs only on the isolated security database.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.security_local_marker WHERE name = 'echotoo-security-local'
  ) THEN
    RAISE EXCEPTION 'refusing to run outside the isolated security database';
  END IF;
END $$;

BEGIN;

INSERT INTO public.posts (id, author_id, type, caption, visibility, status, like_count)
VALUES
  ('10000000-0000-4000-8000-000000000101', '33333333-3333-4333-8333-333333333333', 'hangout', 'blocked by author', 'public', 'published', 4),
  ('10000000-0000-4000-8000-000000000102', '22222222-2222-4222-8222-222222222222', 'hangout', 'blocked by owner', 'public', 'published', 7),
  ('10000000-0000-4000-8000-000000000103', '44444444-4444-4444-8444-444444444444', 'hangout', 'private author kept', 'public', 'published', 2),
  ('10000000-0000-4000-8000-000000000104', '22222222-2222-4222-8222-222222222222', 'experience', 'unblocked experience', 'public', 'published', 5),
  ('10000000-0000-4000-8000-000000000105', '33333333-3333-4333-8333-333333333333', 'experience', 'blocked experience', 'public', 'published', 3);

INSERT INTO public.post_demo_engagement (post_id, demo_like_count) VALUES
  ('10000000-0000-4000-8000-000000000104', 11),
  ('10000000-0000-4000-8000-000000000105', 9)
ON CONFLICT (post_id) DO UPDATE SET demo_like_count = EXCLUDED.demo_like_count;

INSERT INTO public.saved_posts (user_id, post_id, created_at) VALUES
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000101', now() + interval '3 minutes'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000102', now() + interval '2 minutes'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000103', now() + interval '1 minute'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000104', now() + interval '90 seconds'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000105', now() + interval '4 minutes');

INSERT INTO public.post_likes (user_id, post_id, created_at) VALUES
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000101', now() + interval '3 minutes'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000102', now() + interval '2 minutes'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000103', now() + interval '1 minute'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000104', now() + interval '90 seconds'),
  ('11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000105', now() + interval '4 minutes');

-- Author blocked the collection owner. The other direction is inserted inside the assertion.
INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111')
ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING;

INSERT INTO public.follows (follower_id, following_id, status)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'approved')
ON CONFLICT (follower_id, following_id) DO UPDATE SET status = 'approved';

SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  saved jsonb;
  liked jsonb;
  ids jsonb;
  experience jsonb;
  liked_experience jsonb;
  foreign_saved jsonb;
  foreign_liked jsonb;
BEGIN
  saved := public.get_user_posts_saved_with_related_data(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    20,
    0
  );
  liked := public.get_user_posts_liked_with_related_data(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    20,
    0
  );

  IF saved->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000101"}]'::jsonb
     OR liked->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000101"}]'::jsonb
     OR saved->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000105"}]'::jsonb
     OR liked->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000105"}]'::jsonb THEN
    RAISE EXCEPTION 'author-blocked post is still in the owner collection';
  END IF;

  SELECT value INTO experience FROM jsonb_array_elements(saved->'posts') value
  WHERE value->>'id' = '10000000-0000-4000-8000-000000000104';
  SELECT value INTO liked_experience FROM jsonb_array_elements(liked->'posts') value
  WHERE value->>'id' = '10000000-0000-4000-8000-000000000104';
  IF experience IS NULL OR liked_experience IS NULL THEN
    RAISE EXCEPTION 'unblocked experience is missing from saved or liked';
  END IF;
  IF (experience->>'like_count')::int <> 5
     OR (experience->>'effective_like_count')::int <> 16
     OR (liked_experience->>'like_count')::int <> 5
     OR (liked_experience->>'effective_like_count')::int <> 16 THEN
    RAISE EXCEPTION 'experience engagement changed: saved % liked %', experience, liked_experience;
  END IF;

  foreign_saved := public.get_user_posts_saved_with_related_data(
    '33333333-3333-4333-8333-333333333333', NULL, 20, 0
  );
  foreign_liked := public.get_user_posts_liked_with_related_data(
    '33333333-3333-4333-8333-333333333333', NULL, 20, 0
  );
  IF (foreign_saved->>'count')::int <> 0 OR (foreign_liked->>'count')::int <> 0 THEN
    RAISE EXCEPTION 'owner guard returned another account collection';
  END IF;

  IF NOT (saved->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000103"}]'::jsonb)
     OR NOT (liked->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000103"}]'::jsonb) THEN
    RAISE EXCEPTION 'approved follower lost a private author post';
  END IF;

  IF saved->'posts'->0->>'id' <> '10000000-0000-4000-8000-000000000102' THEN
    RAISE EXCEPTION 'saved order changed, first id %', saved->'posts'->0->>'id';
  END IF;

  SELECT jsonb_agg(post->>'id')
  INTO ids
  FROM jsonb_array_elements(saved->'posts') AS post
  WHERE post->>'id' = '10000000-0000-4000-8000-000000000001';
  IF ids IS NULL THEN
    RAISE EXCEPTION 'existing public saved post disappeared';
  END IF;

  IF (saved->'posts'->0->>'like_count')::int <> 7
     OR (saved->'posts'->0->>'effective_like_count')::int <> 7 THEN
    RAISE EXCEPTION 'engagement fields changed: %', saved->'posts'->0;
  END IF;
END $$;

RESET ROLE;
INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222');

SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  saved jsonb;
  liked jsonb;
  page jsonb;
  liked_page jsonb;
BEGIN
  saved := public.get_user_posts_saved_with_related_data(
    '11111111-1111-4111-8111-111111111111', NULL, 20, 0
  );
  liked := public.get_user_posts_liked_with_related_data(
    '11111111-1111-4111-8111-111111111111', NULL, 20, 0
  );
  IF saved->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000102"}]'::jsonb
     OR saved->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000104"}]'::jsonb
     OR liked->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000102"}]'::jsonb
     OR liked->'posts' @> '[{"id":"10000000-0000-4000-8000-000000000104"}]'::jsonb THEN
    RAISE EXCEPTION 'owner-blocked post is still in a collection';
  END IF;

  page := public.get_user_posts_saved_with_related_data(
    '11111111-1111-4111-8111-111111111111', NULL, 1, 0
  );
  liked_page := public.get_user_posts_liked_with_related_data(
    '11111111-1111-4111-8111-111111111111', NULL, 1, 0
  );
  IF page->'posts'->0->>'id' IN (
       '10000000-0000-4000-8000-000000000101',
       '10000000-0000-4000-8000-000000000102',
       '10000000-0000-4000-8000-000000000104',
       '10000000-0000-4000-8000-000000000105'
     )
     OR liked_page->'posts'->0->>'id' IN (
       '10000000-0000-4000-8000-000000000101',
       '10000000-0000-4000-8000-000000000102',
       '10000000-0000-4000-8000-000000000104',
       '10000000-0000-4000-8000-000000000105'
     ) THEN
    RAISE EXCEPTION 'pagination returned a blocked post saved % liked %', page->'posts'->0->>'id', liked_page->'posts'->0->>'id';
  END IF;
  IF (page->>'count')::int <> 1 OR (liked_page->>'count')::int <> 1 THEN
    RAISE EXCEPTION 'page count should be the eligible row, saved % liked %', page->>'count', liked_page->>'count';
  END IF;
END $$;

ROLLBACK;

BEGIN;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.get_user_posts_saved_with_related_data(uuid,uuid,integer,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_user_posts_liked_with_related_data(uuid,uuid,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous execute returned on a collection function';
  END IF;
  BEGIN
    PERFORM public.get_user_posts_saved_with_related_data(
      '11111111-1111-4111-8111-111111111111', NULL, 20, 0
    );
    RAISE EXCEPTION 'anonymous saved call succeeded';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;
END $$;
ROLLBACK;
