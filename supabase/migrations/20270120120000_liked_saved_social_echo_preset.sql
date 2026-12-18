-- Local only. Do not apply without explicit approval.
--
-- Arch-5B.2b — Additive echo_preset on authorized author / source-author identity
-- for:
--   get_user_posts_liked_with_related_data(uuid, uuid, integer, integer)
--   get_user_posts_saved_with_related_data(uuid, uuid, integer, integer)
--   list_profile_social_opportunities(...)
--
-- Starts from the currently installed Geographic-compatible bodies (patched by
-- 20270118120000_content_geographic_projection). Does not rewrite Geographic
-- migrations. Does not touch RSVP Echo (20270119120000).
--
-- Same pattern as 20270103120000_feed_author_echo_preset.sql:
-- patch installed function text in place. No new joins. Signatures, SECURITY
-- DEFINER, search_path, grants, filters, sorting, pagination, and geographic
-- fields stay whatever is installed.

DO $patch$
DECLARE
  liked_saved text[] := ARRAY[
    'public.get_user_posts_liked_with_related_data(uuid,uuid,integer,integer)',
    'public.get_user_posts_saved_with_related_data(uuid,uuid,integer,integer)'
  ];
  sig text;
  fn regprocedure;
  social_fn oid;
  def text;
  hits integer;
  author_needle constant text := '''avatar_url'', author_profile.avatar_url';
  author_insertion constant text :=
    author_needle || ',' || E'\n        ' || '''echo_preset'', author_profile.echo_preset';
  social_select_needle constant text :=
    'author_pr.avatar_url AS source_author_avatar_url';
  social_select_insertion constant text :=
    social_select_needle
    || E',\n      author_pr.echo_preset AS source_author_echo_preset';
  social_coalesce_needle constant text :=
    'COALESCE(d.source_author_avatar_url, g.source_author_avatar_url)'
    || E'\n        AS source_author_avatar_url';
  social_coalesce_insertion constant text :=
    social_coalesce_needle
    || E',\n      COALESCE(d.source_author_echo_preset, g.source_author_echo_preset)'
    || E'\n        AS source_author_echo_preset';
  social_json_needle constant text :=
    '''source_author_avatar_url'', r.source_author_avatar_url';
  social_json_insertion constant text :=
    social_json_needle
    || ','
    || E'\n            '
    || '''source_author_echo_preset'', r.source_author_echo_preset';
BEGIN
  FOREACH sig IN ARRAY liked_saved LOOP
    fn := to_regprocedure(sig);
    IF fn IS NULL THEN
      RAISE EXCEPTION 'liked/saved echo_preset: function % is not installed', sig;
    END IF;

    IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = fn) IS NOT TRUE THEN
      RAISE EXCEPTION 'liked/saved echo_preset: % is not SECURITY DEFINER', sig;
    END IF;

    def := pg_get_functiondef(fn);

    IF position('author_profile.echo_preset' IN def) > 0 THEN
      CONTINUE;
    END IF;

    hits := (length(def) - length(replace(def, author_needle, '')))
      / length(author_needle);
    IF hits <> 1 THEN
      RAISE EXCEPTION
        'liked/saved echo_preset: % has % author avatar fields, expected 1',
        sig,
        hits;
    END IF;

    IF position('''discovery_place_id''' IN def) = 0 THEN
      RAISE EXCEPTION
        'liked/saved echo_preset: % missing discovery_place_id (apply geographic projection first)',
        sig;
    END IF;

    EXECUTE replace(def, author_needle, author_insertion);
  END LOOP;

  -- list_profile_social_opportunities: resolve the single installed overload.
  SELECT count(*) INTO hits
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'list_profile_social_opportunities';
  IF hits <> 1 THEN
    RAISE EXCEPTION
      'social echo_preset: list_profile_social_opportunities has % signatures',
      hits;
  END IF;

  SELECT p.oid INTO social_fn
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'list_profile_social_opportunities';

  IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = social_fn) IS NOT TRUE THEN
    RAISE EXCEPTION
      'social echo_preset: list_profile_social_opportunities is not SECURITY DEFINER';
  END IF;

  def := pg_get_functiondef(social_fn);

  IF position('source_author_echo_preset' IN def) = 0 THEN
    hits := (length(def) - length(replace(def, social_select_needle, '')))
      / length(social_select_needle);
    IF hits <> 2 THEN
      RAISE EXCEPTION
        'social echo_preset: select list has % avatar projections, expected 2',
        hits;
    END IF;

    IF (length(def) - length(replace(def, social_coalesce_needle, '')))
         / length(social_coalesce_needle) <> 1 THEN
      RAISE EXCEPTION 'social echo_preset: aggregate avatar coalesce changed';
    END IF;

    IF (length(def) - length(replace(def, social_json_needle, '')))
         / length(social_json_needle) <> 1 THEN
      RAISE EXCEPTION 'social echo_preset: JSON avatar field changed';
    END IF;

    IF position('r.source_label' IN def) = 0
       AND position('source_label' IN def) = 0 THEN
      RAISE EXCEPTION
        'social echo_preset: missing source_label (apply geographic projection first)';
    END IF;

    def := replace(def, social_select_needle, social_select_insertion);
    def := replace(def, social_coalesce_needle, social_coalesce_insertion);
    def := replace(def, social_json_needle, social_json_insertion);
    EXECUTE def;
  END IF;
END
$patch$;
