-- Local only. Not applied to production by this file.
-- One-time classification of posts that still have no geographic fields.
-- et_legacy records an Ethiopian discovery association. It does not store a
-- place, country, coordinate, label, timezone, or author residence.
--
-- Eligibility is evaluated when this statement runs, not at an earlier dry run.
-- A post created after the dry run is included only while every discovery field
-- is still null. A post that already has a verified place is not included.
-- This file does not install a trigger. A later insert that omits discovery
-- fields stays unclassified until a separate discovery change decides how to
-- read that null pool.
--
-- trg_posts_updated_at would rewrite updated_at on any update. Its previous
-- enabled state is restored in this same statement. ALTER TABLE takes an
-- ACCESS EXCLUSIVE lock, so a concurrent posts write waits until this
-- transaction ends and cannot run while the trigger is off.
-- The follower notification trigger listens for status changes and does not
-- fire. The recurrence trigger returns the old schedule when the schedule
-- columns are unchanged. The media trigger is INSERT only.
-- Rollback, before any other writer sets et_legacy: set discovery_pool back to
-- null where discovery_pool = 'et_legacy' and the other discovery fields are
-- null. Do not drop the columns. Do not change policies or ranking functions.

DO $classification$
DECLARE
  v_enabled "char";
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '15s', true);

  SELECT t.tgenabled
  INTO v_enabled
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'posts'
    AND t.tgname = 'trg_posts_updated_at'
    AND NOT t.tgisinternal;

  IF v_enabled IS NULL THEN
    RAISE EXCEPTION 'trg_posts_updated_at is missing';
  END IF;

  IF v_enabled <> 'D' THEN
    ALTER TABLE public.posts DISABLE TRIGGER trg_posts_updated_at;
  END IF;

  UPDATE public.posts
  SET discovery_pool = 'et_legacy'
  WHERE discovery_pool IS NULL
    AND discovery_place_id IS NULL
    AND discovery_country_code IS NULL
    AND discovery_point IS NULL
    AND discovery_label IS NULL
    AND discovery_timezone IS NULL;

  IF EXISTS (
    SELECT 1
    FROM public.posts
    WHERE discovery_pool = 'et_legacy'
      AND (
        discovery_place_id IS NOT NULL
        OR discovery_country_code IS NOT NULL
        OR discovery_point IS NOT NULL
        OR discovery_label IS NOT NULL
        OR discovery_timezone IS NOT NULL
      )
  ) THEN
    RAISE EXCEPTION 'legacy classification wrote a geographic value';
  END IF;

  IF v_enabled = 'O' THEN
    ALTER TABLE public.posts ENABLE TRIGGER trg_posts_updated_at;
  ELSIF v_enabled = 'R' THEN
    ALTER TABLE public.posts ENABLE REPLICA TRIGGER trg_posts_updated_at;
  ELSIF v_enabled = 'A' THEN
    ALTER TABLE public.posts ENABLE ALWAYS TRIGGER trg_posts_updated_at;
  END IF;
END
$classification$;
