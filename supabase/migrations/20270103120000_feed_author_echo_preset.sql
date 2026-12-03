-- Local only. Do not apply until separately approved.
--
-- Adds the already-joined profiles.echo_preset to post-author JSON for:
--   get_feed_with_related_data(post_type, text[], text, integer, integer, uuid,
--     date, text, boolean, date, date, text[], text[], boolean)
--   get_post_detail_with_related_data(uuid, uuid)
--   get_user_posts_created_with_related_data(uuid, uuid, integer, integer, boolean, boolean)
--
-- Local and live-known bodies already include profiles author_profile and build
-- author JSON from that row. This patches the installed function text in place.
-- Signatures, SECURITY DEFINER, search_path, grants, filters, sorting, and
-- pagination stay whatever is installed. No new joins.

DO $patch$
DECLARE
  targets text[] := ARRAY[
    'public.get_feed_with_related_data(post_type,text[],text,integer,integer,uuid,date,text,boolean,date,date,text[],text[],boolean)',
    'public.get_post_detail_with_related_data(uuid,uuid)',
    'public.get_user_posts_created_with_related_data(uuid,uuid,integer,integer,boolean,boolean)'
  ];
  sig text;
  fn regprocedure;
  def text;
  needle constant text := '''avatar_url'', author_profile.avatar_url';
  insertion constant text := needle || ',' || E'\n        ' || '''echo_preset'', author_profile.echo_preset';
  hits integer;
BEGIN
  FOREACH sig IN ARRAY targets LOOP
    fn := to_regprocedure(sig);
    IF fn IS NULL THEN
      RAISE EXCEPTION 'feed author echo_preset: function % is not installed', sig;
    END IF;

    IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = fn) IS NOT TRUE THEN
      RAISE EXCEPTION 'feed author echo_preset: % is not SECURITY DEFINER', sig;
    END IF;

    def := pg_get_functiondef(fn);

    IF position('author_profile.echo_preset' IN def) > 0 THEN
      CONTINUE;
    END IF;

    hits := (length(def) - length(replace(def, needle, ''))) / length(needle);
    IF hits <> 1 THEN
      RAISE EXCEPTION 'feed author echo_preset: % has % author avatar fields, expected 1', sig, hits;
    END IF;

    EXECUTE replace(def, needle, insertion);
  END LOOP;
END
$patch$;
