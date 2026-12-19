-- Home city availability. Do not apply with supabase db push.
-- Production apply is scripts/apply-home-local-availability.ps1.
--
-- Adds local_post_count and local_upcoming_event_count to the existing
-- get_feed_with_related_data JSON. Both count the eligible geographic
-- candidate set only. The followed-author branch stays out of them.
-- A followed post that is already in that set is counted once.
-- Tag, type, search, friends, and date filters return null instead of a
-- city total. discovery_point and discovery_pool stay out of the JSON.
-- Signature, grants, ranking, and pagination stay as installed.

DO $patch$
DECLARE
  fn oid;
  def text;
  hits integer;
  geo_old_n text;
  geo_new_n text;
  total_old_n text;
  total_new_n text;
  select_old_n text;
  select_new_n text;
  into_old_n text;
  into_new_n text;
  json_old_n text;
  json_new_n text;
  declare_old_n text;
  declare_new_n text;
  geo_old constant text := $geo_old$
  geo_candidates AS (
    SELECT discovery_geo.id
    FROM public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) AS discovery_geo
    UNION
$geo_old$;
  geo_new constant text := $geo_new$
  local_candidates AS MATERIALIZED (
    SELECT discovery_geo.id
    FROM public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) AS discovery_geo
  ),
  geo_candidates AS (
    SELECT local_candidates.id
    FROM local_candidates
    UNION
$geo_new$;
  total_old constant text := $total_old$
  true_total_cte AS (
    SELECT COUNT(*)::INTEGER AS cnt FROM eligible_base
  ),
$total_old$;
  total_new constant text := $total_new$
  true_total_cte AS (
    SELECT COUNT(*)::INTEGER AS cnt FROM eligible_base
  ),
  local_availability AS (
    SELECT
      CASE
        WHEN v_default_all AND v_excluded IS NULL AND v_include_untagged THEN
          COUNT(*) FILTER (WHERE eb.post_type IS DISTINCT FROM 'hangout'::public.post_type)
        ELSE NULL
      END::integer AS local_post_count,
      CASE
        WHEN v_default_all AND v_excluded IS NULL AND v_include_untagged THEN
          COUNT(*) FILTER (WHERE eb.post_type = 'hangout'::public.post_type)
        ELSE NULL
      END::integer AS local_upcoming_event_count
    FROM eligible_base eb
    INNER JOIN local_candidates lc ON lc.id = eb.id
  ),
$total_new$;
  select_old constant text := $select_old$
  SELECT
    (SELECT cnt FROM true_total_cte),
    (SELECT jsonb_agg(
$select_old$;
  select_new constant text := $select_new$
  SELECT
    (SELECT cnt FROM true_total_cte),
    (SELECT local_post_count FROM local_availability),
    (SELECT local_upcoming_event_count FROM local_availability),
    (SELECT jsonb_agg(
$select_new$;
  into_old constant text := 'INTO v_true_total, v_posts';
  into_new constant text := 'INTO v_true_total, v_local_post_count, v_local_upcoming_event_count, v_posts';
  json_old constant text := $json_old$
  v_result := jsonb_build_object(
    'posts', COALESCE(v_posts, '[]'::jsonb),
    'count', COALESCE(v_true_total, 0)
  );
$json_old$;
  json_new constant text := $json_new$
  v_result := jsonb_build_object(
    'posts', COALESCE(v_posts, '[]'::jsonb),
    'count', COALESCE(v_true_total, 0),
    'local_post_count', v_local_post_count,
    'local_upcoming_event_count', v_local_upcoming_event_count
  );
$json_new$;
  declare_old constant text := '  v_true_total INTEGER;';
  declare_new constant text := $declare_new$
  v_true_total INTEGER;
  v_local_post_count INTEGER;
  v_local_upcoming_event_count INTEGER;
$declare_new$;
BEGIN
  SELECT count(*) INTO hits
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_feed_with_related_data';
  IF hits <> 1 THEN
    RAISE EXCEPTION 'home local availability: get_feed_with_related_data has % signatures', hits;
  END IF;

  SELECT p.oid INTO fn
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_feed_with_related_data';

  IF (SELECT prosecdef FROM pg_proc WHERE oid = fn) IS NOT TRUE THEN
    RAISE EXCEPTION 'home local availability: feed function is not SECURITY DEFINER';
  END IF;

  -- The installed body is LF. A CRLF migration file must not change the anchor bytes.
  def := replace(pg_get_functiondef(fn), E'\r\n', E'\n');
  geo_old_n := replace(geo_old, E'\r\n', E'\n');
  geo_new_n := replace(geo_new, E'\r\n', E'\n');
  total_old_n := replace(total_old, E'\r\n', E'\n');
  total_new_n := replace(total_new, E'\r\n', E'\n');
  select_old_n := replace(select_old, E'\r\n', E'\n');
  select_new_n := replace(select_new, E'\r\n', E'\n');
  into_old_n := replace(into_old, E'\r\n', E'\n');
  into_new_n := replace(into_new, E'\r\n', E'\n');
  json_old_n := replace(json_old, E'\r\n', E'\n');
  json_new_n := replace(json_new, E'\r\n', E'\n');
  declare_old_n := replace(declare_old, E'\r\n', E'\n');
  declare_new_n := replace(declare_new, E'\r\n', E'\n');
  IF position('local_post_count' IN def) > 0 THEN
    RAISE EXCEPTION 'home local availability: counts are already installed';
  END IF;
  IF position('fp.discovery_place_id' IN def) = 0 THEN
    RAISE EXCEPTION 'home local availability: geographic projection is not installed';
  END IF;
  IF position('discovery_point' IN def) > 0 THEN
    RAISE EXCEPTION 'home local availability: feed body already mentions discovery_point';
  END IF;
  hits := (length(def) - length(replace(def, geo_old_n, ''))) / length(geo_old_n);
  IF hits <> 1 THEN
    RAISE EXCEPTION 'home local availability: geographic candidate anchor matched % times', hits;
  END IF;
  hits := (length(def) - length(replace(def, total_old_n, ''))) / length(total_old_n);
  IF hits <> 1 THEN
    RAISE EXCEPTION 'home local availability: total anchor matched % times', hits;
  END IF;
  hits := (length(def) - length(replace(def, select_old_n, ''))) / length(select_old_n);
  IF hits <> 1 THEN
    RAISE EXCEPTION 'home local availability: select anchor matched % times', hits;
  END IF;
  hits := (length(def) - length(replace(def, into_old_n, ''))) / length(into_old_n);
  IF hits <> 1 THEN
    RAISE EXCEPTION 'home local availability: into anchor matched % times', hits;
  END IF;
  hits := (length(def) - length(replace(def, json_old_n, ''))) / length(json_old_n);
  IF hits <> 1 THEN
    RAISE EXCEPTION 'home local availability: result anchor matched % times', hits;
  END IF;
  hits := (length(def) - length(replace(def, declare_old_n, ''))) / length(declare_old_n);
  IF hits <> 1 THEN
    RAISE EXCEPTION 'home local availability: declare anchor matched % times', hits;
  END IF;

  def := replace(def, declare_old_n, declare_new_n);
  def := replace(def, geo_old_n, geo_new_n);
  def := replace(def, total_old_n, total_new_n);
  def := replace(def, select_old_n, select_new_n);
  def := replace(def, into_old_n, into_new_n);
  def := replace(def, json_old_n, json_new_n);

  IF position('local_candidates AS MATERIALIZED' IN def) = 0
     OR position('local_post_count' IN def) = 0
     OR position('local_upcoming_event_count' IN def) = 0
     OR position('discovery_point' IN def) > 0 THEN
    RAISE EXCEPTION 'home local availability: patched body failed its own check';
  END IF;

  EXECUTE def;
END
$patch$;
