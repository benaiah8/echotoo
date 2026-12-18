-- Local only. Do not apply to production.
--
-- Adds the geographic values already stored on posts, and posts.updated_at,
-- to the content responses. No geo_places join. discovery_point and
-- discovery_pool stay out of the JSON. Signatures, grants, ranking, and
-- pagination stay as installed. People source rows are not post snapshots.

DO $patch$
DECLARE
  fn oid;
  def text;
  hits integer;
  names text[] := ARRAY[
    'get_feed_with_related_data',
    'get_post_detail_with_related_data',
    'get_user_posts_created_with_related_data',
    'get_user_posts_saved_with_related_data',
    'get_user_posts_liked_with_related_data',
    'list_combined_discover_candidates',
    'list_discover_pair_up_candidates',
    'list_open_plan_candidates',
    'list_group_up_candidates',
    'list_profile_social_opportunities'
  ];
  name text;
  feed_select constant text := E'p.selected_dates,\n      p.discovery_timezone,\n      p.tags,';
  feed_json constant text := E'''selected_dates'', fp.selected_dates,\n        ''discovery_timezone'', fp.discovery_timezone,';
  column_select constant text := E'p.selected_dates,\n      p.tags,';
  column_json constant text := E'''selected_dates'', selected_dates,';
  detail_json constant text := E'''selected_dates'', p.selected_dates,';
  geo_select constant text := E'p.selected_dates,\n      p.discovery_place_id,\n      p.discovery_country_code,\n      p.discovery_label,\n      p.discovery_timezone,\n      p.updated_at,\n      p.tags,';
  geo_columns constant text := E'p.selected_dates,\n      p.discovery_place_id,\n      p.discovery_country_code,\n      p.discovery_label,\n      p.discovery_timezone,\n      p.updated_at,\n      p.tags,';
  geo_json_after_tz constant text := E'''selected_dates'', fp.selected_dates,\n        ''discovery_timezone'', fp.discovery_timezone,\n        ''discovery_place_id'', fp.discovery_place_id,\n        ''discovery_country_code'', fp.discovery_country_code,\n        ''discovery_label'', fp.discovery_label,\n        ''updated_at'', fp.updated_at,';
  geo_json_columns constant text := E'''selected_dates'', selected_dates,\n      ''discovery_place_id'', discovery_place_id,\n      ''discovery_country_code'', discovery_country_code,\n      ''discovery_label'', discovery_label,\n      ''discovery_timezone'', discovery_timezone,\n      ''updated_at'', updated_at,';
  geo_json_detail constant text := E'''selected_dates'', p.selected_dates,\n    ''discovery_place_id'', p.discovery_place_id,\n    ''discovery_country_code'', p.discovery_country_code,\n    ''discovery_label'', p.discovery_label,\n    ''discovery_timezone'', p.discovery_timezone,\n    ''updated_at'', p.updated_at,';
  geo_select_without_stamp constant text := E'p.selected_dates,\n      p.discovery_place_id,\n      p.discovery_country_code,\n      p.discovery_label,\n      p.discovery_timezone,\n      p.tags,';
  geo_json_without_stamp constant text := E'''discovery_label'', fp.discovery_label,';
  geo_json_with_stamp constant text := E'''discovery_label'', fp.discovery_label,\n        ''updated_at'', fp.updated_at,';
  column_json_without_stamp constant text := E'''discovery_timezone'', discovery_timezone,';
  column_json_with_stamp constant text := E'''discovery_timezone'', discovery_timezone,\n      ''updated_at'', updated_at,';
  detail_json_without_stamp constant text := E'''discovery_timezone'', p.discovery_timezone,';
  detail_json_with_stamp constant text := E'''discovery_timezone'', p.discovery_timezone,\n    ''updated_at'', p.updated_at,';
  source_alias constant text := 'p.discovery_timezone AS source_timezone';
  source_alias_next constant text := 'p.discovery_timezone AS source_timezone, p.discovery_label AS source_label, p.discovery_country_code AS source_country_code';
  source_json constant text := E'''source_timezone'', t.source_timezone';
  source_json_next constant text := E'''source_timezone'', t.source_timezone,\n        ''source_label'', t.source_label,\n        ''source_country_code'', t.source_country_code';
  profile_caption constant text := 'p.caption AS source_caption,';
  profile_caption_next constant text := 'p.caption AS source_caption, p.discovery_timezone AS source_timezone, p.discovery_label AS source_label, p.discovery_country_code AS source_country_code,';
  profile_coalesce constant text := 'COALESCE(d.source_caption, g.source_caption) AS source_caption,';
  profile_coalesce_next constant text := 'COALESCE(d.source_caption, g.source_caption) AS source_caption, COALESCE(d.source_timezone, g.source_timezone) AS source_timezone, COALESCE(d.source_label, g.source_label) AS source_label, COALESCE(d.source_country_code, g.source_country_code) AS source_country_code,';
  profile_json constant text := E'''source_caption'', r.source_caption,';
  profile_json_next constant text := E'''source_caption'', r.source_caption,\n            ''source_timezone'', r.source_timezone,\n            ''source_label'', r.source_label,\n            ''source_country_code'', r.source_country_code,';
BEGIN
  FOREACH name IN ARRAY names LOOP
    SELECT count(*) INTO hits
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = name;
    IF hits <> 1 THEN
      RAISE EXCEPTION 'content geographic projection: % has % installed signatures', name, hits;
    END IF;

    SELECT p.oid INTO fn
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = name;

    IF (SELECT prosecdef FROM pg_proc WHERE oid = fn) IS NOT TRUE THEN
      RAISE EXCEPTION 'content geographic projection: % is not SECURITY DEFINER', name;
    END IF;

    def := pg_get_functiondef(fn);

    IF name = 'get_feed_with_related_data' AND position('fp.discovery_place_id' IN def) = 0 THEN
      IF (length(def) - length(replace(def, feed_select, ''))) / length(feed_select) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: feed select list changed';
      END IF;
      IF (length(def) - length(replace(def, feed_json, ''))) / length(feed_json) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: feed JSON changed';
      END IF;
      def := replace(def, feed_select, geo_select);
      def := replace(def, feed_json, geo_json_after_tz);
    ELSIF name = 'get_feed_with_related_data' AND position('fp.updated_at' IN def) = 0 THEN
      IF (length(def) - length(replace(def, geo_select_without_stamp, ''))) / length(geo_select_without_stamp) <> 1
         OR (length(def) - length(replace(def, geo_json_without_stamp, ''))) / length(geo_json_without_stamp) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: feed stamp insert changed';
      END IF;
      def := replace(def, geo_select_without_stamp, geo_select);
      def := replace(def, geo_json_without_stamp, geo_json_with_stamp);
    ELSIF name IN (
      'get_user_posts_created_with_related_data',
      'get_user_posts_saved_with_related_data',
      'get_user_posts_liked_with_related_data'
    ) AND position('discovery_place_id' IN def) = 0 THEN
      IF (length(def) - length(replace(def, column_select, ''))) / length(column_select) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: % select list changed', name;
      END IF;
      IF (length(def) - length(replace(def, column_json, ''))) / length(column_json) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: % JSON changed', name;
      END IF;
      def := replace(def, column_select, geo_columns);
      def := replace(def, column_json, geo_json_columns);
    ELSIF name IN (
      'get_user_posts_created_with_related_data',
      'get_user_posts_saved_with_related_data',
      'get_user_posts_liked_with_related_data'
    ) AND position('''updated_at'', updated_at' IN def) = 0 THEN
      IF (length(def) - length(replace(def, geo_select_without_stamp, ''))) / length(geo_select_without_stamp) <> 1
         OR (length(def) - length(replace(def, column_json_without_stamp, ''))) / length(column_json_without_stamp) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: % stamp insert changed', name;
      END IF;
      def := replace(def, geo_select_without_stamp, geo_columns);
      def := replace(def, column_json_without_stamp, column_json_with_stamp);
    ELSIF name = 'get_post_detail_with_related_data' AND position('p.discovery_place_id' IN def) = 0 THEN
      IF (length(def) - length(replace(def, detail_json, ''))) / length(detail_json) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: detail JSON changed';
      END IF;
      def := replace(def, detail_json, geo_json_detail);
    ELSIF name = 'get_post_detail_with_related_data' AND position('p.updated_at' IN def) = 0 THEN
      IF (length(def) - length(replace(def, detail_json_without_stamp, ''))) / length(detail_json_without_stamp) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: detail stamp insert changed';
      END IF;
      def := replace(def, detail_json_without_stamp, detail_json_with_stamp);
    ELSIF name IN (
      'list_combined_discover_candidates',
      'list_discover_pair_up_candidates',
      'list_open_plan_candidates',
      'list_group_up_candidates'
    ) AND position('AS source_label' IN def) = 0 THEN
      IF position(source_alias IN def) = 0 THEN
        RAISE EXCEPTION 'content geographic projection: % has no source timezone', name;
      END IF;
      def := replace(def, source_alias, source_alias_next);
      IF position(source_json IN def) > 0 THEN
        def := replace(def, source_json, source_json_next);
      END IF;
    ELSIF name = 'list_profile_social_opportunities' AND position('r.source_label' IN def) = 0 THEN
      IF (length(def) - length(replace(def, profile_caption, ''))) / length(profile_caption) <> 2 THEN
        RAISE EXCEPTION 'content geographic projection: profile caption list changed';
      END IF;
      IF (length(def) - length(replace(def, profile_coalesce, ''))) / length(profile_coalesce) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: profile aggregate changed';
      END IF;
      IF (length(def) - length(replace(def, profile_json, ''))) / length(profile_json) <> 1 THEN
        RAISE EXCEPTION 'content geographic projection: profile JSON changed';
      END IF;
      def := replace(def, profile_caption, profile_caption_next);
      def := replace(def, profile_coalesce, profile_coalesce_next);
      def := replace(def, profile_json, profile_json_next);
    END IF;

    IF position('''discovery_point''' IN def) > 0 OR position('''discovery_pool''' IN def) > 0 THEN
      RAISE EXCEPTION 'content geographic projection: % would publish a private geographic field', name;
    END IF;

    EXECUTE def;
  END LOOP;
END
$patch$;
