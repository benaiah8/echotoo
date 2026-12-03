-- Interest Discovery Phase 4D.2 — bounded public tag catalog (live aggregation).
-- LOCAL ONLY until approved deploy. Does not alter Feed/Create RPCs or write paths.
--
-- Returns popular normalized tags from eligible public posts, merged with the
-- Home/Create starter vocabulary (verified use_count, including 0).
-- No city/scope parameter in v1.

CREATE OR REPLACE FUNCTION public.get_bounded_tag_catalog(
  p_query text DEFAULT NULL,
  p_limit integer DEFAULT 48
)
RETURNS TABLE (
  tag text,
  use_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_limit integer;
  v_query_raw text;
  v_query text;
  -- Keep in sync with HOME_INTEREST_STATIC_TAG_VOCABULARY (homeInterestTagCatalog.ts).
  v_starters text[] := ARRAY[
    'food',
    'drinks',
    'coffee',
    'date',
    'friends',
    'family',
    'outdoors',
    'nightlife',
    'museum',
    'games',
    'walk',
    'weekend',
    'summer',
    'music',
    'art',
    'sports',
    'fitness',
    'travel',
    'beach',
    'park',
    'market',
    'brunch',
    'dinner',
    'party'
  ];
BEGIN
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 48), 1), 64);

  v_query_raw := btrim(COALESCE(p_query, ''));
  IF char_length(v_query_raw) > 64 THEN
    RAISE EXCEPTION 'Tag catalog query too long (max 64 characters)';
  END IF;

  -- Empty / whitespace-only → no filter (popular tags).
  -- Non-empty input that normalizes to NULL (e.g. "#") → empty result set.
  IF v_query_raw = '' THEN
    v_query := NULL;
  ELSE
    v_query := public.normalize_interest_tag_token(v_query_raw);
    IF v_query IS NULL THEN
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  WITH
  starters AS (
    SELECT DISTINCT public.normalize_interest_tag_token(s) AS tag
    FROM unnest(v_starters) AS s
    WHERE public.normalize_interest_tag_token(s) IS NOT NULL
  ),
  eligible AS (
    SELECT p.id, p.tags
    FROM public.posts p
    INNER JOIN public.profiles pr
      ON pr.user_id = p.author_id
     AND pr.deleted_at IS NULL
    WHERE COALESCE(p.status, 'published') = 'published'
      AND COALESCE(p.is_anonymous, false) = false
      AND (p.visibility IS NULL OR p.visibility = 'public')
      AND COALESCE(pr.is_private, false) = false
      AND p.tags IS NOT NULL
      AND cardinality(p.tags) > 0
  ),
  expanded AS (
    SELECT DISTINCT
      e.id,
      public.normalize_interest_tag_token(raw_tag) AS tag
    FROM eligible e
    CROSS JOIN LATERAL unnest(e.tags) AS raw_tag
  ),
  counted AS (
    SELECT
      x.tag,
      count(*)::integer AS use_count
    FROM expanded x
    WHERE x.tag IS NOT NULL
    GROUP BY x.tag
  ),
  merged AS (
    SELECT
      COALESCE(c.tag, s.tag) AS tag,
      COALESCE(c.use_count, 0)::integer AS use_count
    FROM starters s
    FULL OUTER JOIN counted c ON c.tag = s.tag
  ),
  filtered AS (
    SELECT
      m.tag,
      m.use_count
    FROM merged m
    WHERE m.tag IS NOT NULL
      AND (
        v_query IS NULL
        OR position(v_query IN m.tag) > 0
      )
  )
  SELECT
    f.tag,
    f.use_count
  FROM filtered f
  ORDER BY f.use_count DESC, f.tag ASC
  LIMIT v_limit;
END;
$function$;

COMMENT ON FUNCTION public.get_bounded_tag_catalog(text, integer) IS
  'Bounded public tag catalog: eligible published/public/non-anonymous posts from non-private active authors; once per tag per post; merges Home/Create starter vocabulary with verified counts (including 0). Optional normalized substring query. No post/author IDs. No city scope in v1. Privacy: counts only public vocabulary — friends-only/private-author/anonymous tags never appear. Small public use_count (including 1) can confirm a rare tag appears on some public post; that is accepted because the underlying posts are already public.';

REVOKE ALL ON FUNCTION public.get_bounded_tag_catalog(text, integer)
  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_bounded_tag_catalog(text, integer)
  TO anon, authenticated;
