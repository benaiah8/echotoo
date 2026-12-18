-- Local only. Do not apply to production in this pass.
--
-- posts.updated_at stays timestamptz. A posts-only BEFORE UPDATE trigger
-- advances it with clock_timestamp(), and never earlier than one microsecond
-- after the stored value. set_updated_at() is unchanged and no longer fires
-- for posts.
--
-- admin_republish_post and admin_transfer_post_ownership gain updated_at.
-- Argument lists, authorization, and the previous return columns stay.
-- Dropping those functions fails if another object depends on them.
--
-- Production PostgREST will not see the new return column until its schema
-- cache is reloaded after this migration is applied:
--   NOTIFY pgrst, 'reload schema';
-- That reload is not authorized here.

DO $guard$
DECLARE
  col_type text;
  col_not_null boolean;
  current_fn text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod), a.attnotnull
    INTO col_type, col_not_null
  FROM pg_attribute a
  WHERE a.attrelid = 'public.posts'::regclass
    AND a.attname = 'updated_at'
    AND NOT a.attisdropped;
  IF col_type IS DISTINCT FROM 'timestamp with time zone' OR col_not_null IS NOT TRUE THEN
    RAISE EXCEPTION 'posts monotonic stamp: posts.updated_at must be timestamptz NOT NULL, found %', col_type;
  END IF;

  IF to_regprocedure('public.set_updated_at()') IS NULL THEN
    RAISE EXCEPTION 'posts monotonic stamp: set_updated_at() is missing';
  END IF;
  IF position('new.updated_at := now()' IN pg_get_functiondef('public.set_updated_at()'::regprocedure)) = 0
     AND position('new.updated_at = now()' IN pg_get_functiondef('public.set_updated_at()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'posts monotonic stamp: refusing to run after set_updated_at() changed';
  END IF;

  SELECT p.proname INTO current_fn
  FROM pg_trigger t
  JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE t.tgrelid = 'public.posts'::regclass
    AND t.tgname = 'trg_posts_updated_at'
    AND NOT t.tgisinternal;
  IF current_fn IS NOT NULL
     AND current_fn NOT IN ('set_updated_at', 'set_posts_content_updated_at') THEN
    RAISE EXCEPTION 'posts monotonic stamp: trg_posts_updated_at calls %', current_fn;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_trigger t
    WHERE t.tgrelid = 'public.posts'::regclass
      AND NOT t.tgisinternal
      AND (t.tgtype & 2) = 2
      AND (t.tgtype & 16) = 16
      AND t.tgname > 'trg_posts_updated_at'
  ) THEN
    RAISE EXCEPTION 'posts monotonic stamp: a later BEFORE UPDATE trigger exists on posts';
  END IF;

  IF to_regprocedure('public.admin_republish_post(uuid, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'posts monotonic stamp: admin_republish_post(uuid, jsonb) is not installed';
  END IF;
  IF to_regprocedure('public.admin_transfer_post_ownership(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'posts monotonic stamp: admin_transfer_post_ownership(uuid, uuid) is not installed';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.admin_republish_post(uuid, jsonb)'::regprocedure) IS NOT TRUE
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.admin_transfer_post_ownership(uuid, uuid)'::regprocedure) IS NOT TRUE THEN
    RAISE EXCEPTION 'posts monotonic stamp: reviewer functions must stay security definer';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public.set_posts_content_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at := GREATEST(
    clock_timestamp(),
    OLD.updated_at + INTERVAL '1 microsecond'
  );
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.set_posts_content_updated_at() IS
  'Posts only. Each update is strictly later than the stored posts.updated_at, including a transaction that waited on the row lock. Does not replace set_updated_at().';

DROP TRIGGER IF EXISTS trg_posts_updated_at ON public.posts;
CREATE TRIGGER trg_posts_updated_at
  BEFORE UPDATE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_posts_content_updated_at();

DROP FUNCTION public.admin_transfer_post_ownership(uuid, uuid);

CREATE FUNCTION public.admin_transfer_post_ownership(
  p_post_id uuid,
  p_new_author_user_id uuid
)
RETURNS TABLE (
  post_id uuid,
  old_author_id uuid,
  new_author_id uuid,
  did_change boolean,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_user_id uuid := auth.uid();
  v_old_author_id uuid;
BEGIN
  IF v_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '28000';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.report_reviewers rr
    WHERE rr.user_id = v_actor_user_id
  ) THEN
    RAISE EXCEPTION 'Admin permission required'
      USING ERRCODE = '42501';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Post id is required'
      USING ERRCODE = '22023';
  END IF;

  IF p_new_author_user_id IS NULL THEN
    RAISE EXCEPTION 'New author user id is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.author_id
  INTO v_old_author_id
  FROM public.posts p
  WHERE p.id = p_post_id
  FOR UPDATE;

  IF v_old_author_id IS NULL THEN
    RAISE EXCEPTION 'Post not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_new_author_user_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found or deleted'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_old_author_id = p_new_author_user_id THEN
    RETURN QUERY
    SELECT
      p_post_id,
      v_old_author_id,
      p_new_author_user_id,
      false,
      p.updated_at
    FROM public.posts p
    WHERE p.id = p_post_id;
    RETURN;
  END IF;

  UPDATE public.posts p
  SET author_id = p_new_author_user_id
  WHERE p.id = p_post_id;

  INSERT INTO public.admin_post_action_audit (
    action,
    actor_user_id,
    target_post_id,
    old_author_id,
    new_author_id,
    metadata
  )
  VALUES (
    'transfer_ownership',
    v_actor_user_id,
    p_post_id,
    v_old_author_id,
    p_new_author_user_id,
    jsonb_build_object(
      'rpc', 'admin_transfer_post_ownership'
    )
  );

  RETURN QUERY
  SELECT
    p_post_id,
    v_old_author_id,
    p_new_author_user_id,
    true,
    p.updated_at
  FROM public.posts p
  WHERE p.id = p_post_id;
END;
$function$;

COMMENT ON FUNCTION public.admin_transfer_post_ownership(uuid, uuid) IS
  'Reviewer ownership transfer. updated_at is the posts row after the author change. A no-op returns the current stamp and does not update the row.';

REVOKE ALL ON FUNCTION public.admin_transfer_post_ownership(uuid, uuid) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.admin_transfer_post_ownership(uuid, uuid) TO authenticated;
GRANT ALL ON FUNCTION public.admin_transfer_post_ownership(uuid, uuid) TO service_role;

DROP FUNCTION public.admin_republish_post(uuid, jsonb);

CREATE FUNCTION public.admin_republish_post(
  p_post_id uuid,
  p_payload jsonb
)
RETURNS TABLE (
  post_id uuid,
  author_id uuid,
  updated boolean,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_user_id uuid := auth.uid();
  v_author_id uuid;
  v_existing_type public.post_type;
  v_existing_selected_dates jsonb;
  v_existing_is_recurring boolean;
  v_existing_recurrence_days text[];
  v_final_selected_dates jsonb;
  v_final_is_recurring boolean;
  v_final_recurrence_days text[];
  v_has_structured boolean;
  v_payload_type text;
  v_final_type public.post_type;
  v_caption_preview text;
  v_video_edit jsonb := NULL;
  v_media_order jsonb := NULL;
  v_media_order_provided boolean := false;
  v_updated_at timestamptz;
BEGIN
  IF v_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '28000';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.report_reviewers rr
    WHERE rr.user_id = v_actor_user_id
  ) THEN
    RAISE EXCEPTION 'Admin permission required'
      USING ERRCODE = '42501';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Post id is required'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Payload must be a JSON object'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    p.author_id,
    p.type,
    p.selected_dates,
    p.is_recurring,
    p.recurrence_days,
    left(coalesce(p.caption, ''), 240)
  INTO
    v_author_id,
    v_existing_type,
    v_existing_selected_dates,
    v_existing_is_recurring,
    v_existing_recurrence_days,
    v_caption_preview
  FROM public.posts p
  WHERE p.id = p_post_id
  FOR UPDATE;

  IF v_author_id IS NULL THEN
    RAISE EXCEPTION 'Post not found'
      USING ERRCODE = 'P0002';
  END IF;

  v_final_selected_dates := CASE
    WHEN p_payload ? 'selected_dates' THEN
      CASE
        WHEN jsonb_typeof(p_payload->'selected_dates') = 'array' THEN p_payload->'selected_dates'
        WHEN jsonb_typeof(p_payload->'selected_dates') = 'null' THEN NULL
        WHEN nullif(p_payload->>'selected_dates', '') IS NOT NULL THEN jsonb_build_array(p_payload->>'selected_dates')
        ELSE NULL
      END
    ELSE v_existing_selected_dates
  END;

  v_final_is_recurring := CASE
    WHEN p_payload ? 'is_recurring' THEN
      coalesce((p_payload->>'is_recurring')::boolean, false)
    ELSE v_existing_is_recurring
  END;

  v_final_recurrence_days := CASE
    WHEN p_payload ? 'recurrence_days' THEN
      CASE
        WHEN jsonb_typeof(p_payload->'recurrence_days') = 'array' THEN
          nullif(
            array(SELECT jsonb_array_elements_text(p_payload->'recurrence_days')),
            '{}'::text[]
          )
        WHEN jsonb_typeof(p_payload->'recurrence_days') = 'null' THEN NULL
        WHEN nullif(p_payload->>'recurrence_days', '') IS NOT NULL THEN array[p_payload->>'recurrence_days']
        ELSE NULL
      END
    ELSE v_existing_recurrence_days
  END;

  v_has_structured := (
    (
      v_final_selected_dates IS NOT NULL
      AND jsonb_typeof(v_final_selected_dates) = 'array'
      AND jsonb_array_length(v_final_selected_dates) > 0
    )
    OR (
      v_final_recurrence_days IS NOT NULL
      AND cardinality(v_final_recurrence_days) > 0
    )
    OR coalesce(v_final_is_recurring, false) = true
  );

  IF NOT (p_payload ? 'type') THEN
    v_final_type := v_existing_type;
  ELSE
    v_payload_type := nullif(p_payload->>'type', '');
    IF v_payload_type IS NULL
       OR v_payload_type = v_existing_type::text
    THEN
      v_final_type := v_existing_type;
    ELSE
      IF v_existing_type::text NOT IN ('experience', 'hangout') THEN
        RAISE EXCEPTION 'Post type switching is not supported for this post type'
          USING ERRCODE = '22023';
      END IF;

      IF v_payload_type NOT IN ('experience', 'hangout') THEN
        RAISE EXCEPTION 'Invalid post type for republish'
          USING ERRCODE = '22023';
      END IF;

      IF v_payload_type = 'hangout' AND NOT v_has_structured THEN
        RAISE EXCEPTION 'Event (hangout) requires a structured schedule'
          USING ERRCODE = '22023';
      END IF;

      IF v_payload_type = 'experience' AND v_has_structured THEN
        RAISE EXCEPTION 'Post (experience) cannot have a structured schedule'
          USING ERRCODE = '22023';
      END IF;

      v_final_type := v_payload_type::public.post_type;
    END IF;
  END IF;

  INSERT INTO public.admin_post_action_audit (
    action,
    actor_user_id,
    target_post_id,
    old_author_id,
    new_author_id,
    metadata
  )
  VALUES (
    'edit_post',
    v_actor_user_id,
    p_post_id,
    v_author_id,
    NULL,
    jsonb_build_object(
      'rpc', 'admin_republish_post',
      'edited_post_id', p_post_id,
      'author_id', v_author_id,
      'post_type', v_existing_type::text,
      'old_type', v_existing_type::text,
      'new_type', v_final_type::text,
      'old_caption_preview', v_caption_preview
    )
  );

  UPDATE public.posts p
  SET
    type = v_final_type,
    caption = CASE
      WHEN p_payload ? 'caption' THEN p_payload->>'caption'
      ELSE p.caption
    END,
    visibility = CASE
      WHEN p_payload ? 'visibility' THEN p_payload->>'visibility'
      ELSE p.visibility
    END,
    tags = CASE
      WHEN p_payload ? 'tags' THEN
        CASE
          WHEN jsonb_typeof(p_payload->'tags') = 'array' THEN
            nullif(
              array(SELECT jsonb_array_elements_text(p_payload->'tags')),
              '{}'::text[]
            )
          WHEN jsonb_typeof(p_payload->'tags') = 'null' THEN NULL
          WHEN nullif(p_payload->>'tags', '') IS NOT NULL THEN array[p_payload->>'tags']
          ELSE NULL
        END
      ELSE p.tags
    END,
    selected_dates = CASE
      WHEN p_payload ? 'selected_dates' THEN
        CASE
          WHEN jsonb_typeof(p_payload->'selected_dates') = 'array' THEN p_payload->'selected_dates'
          WHEN jsonb_typeof(p_payload->'selected_dates') = 'null' THEN NULL
          WHEN nullif(p_payload->>'selected_dates', '') IS NOT NULL THEN jsonb_build_array(p_payload->>'selected_dates')
          ELSE NULL
        END
      ELSE p.selected_dates
    END,
    rsvp_capacity = CASE
      WHEN p_payload ? 'rsvp_capacity' THEN
        nullif(p_payload->>'rsvp_capacity', '')::integer
      ELSE p.rsvp_capacity
    END,
    is_recurring = CASE
      WHEN p_payload ? 'is_recurring' THEN
        coalesce((p_payload->>'is_recurring')::boolean, false)
      ELSE p.is_recurring
    END,
    repeat_weekly = CASE
      WHEN p_payload ? 'repeat_weekly' THEN
        coalesce((p_payload->>'repeat_weekly')::boolean, false)
      ELSE p.repeat_weekly
    END,
    recurrence_days = CASE
      WHEN p_payload ? 'recurrence_days' THEN
        CASE
          WHEN jsonb_typeof(p_payload->'recurrence_days') = 'array' THEN
            nullif(
              array(SELECT jsonb_array_elements_text(p_payload->'recurrence_days')),
              '{}'::text[]
            )
          WHEN jsonb_typeof(p_payload->'recurrence_days') = 'null' THEN NULL
          WHEN nullif(p_payload->>'recurrence_days', '') IS NOT NULL THEN array[p_payload->>'recurrence_days']
          ELSE NULL
        END
      ELSE p.recurrence_days
    END,
    rating_enabled = CASE
      WHEN p_payload ? 'rating_enabled' THEN
        coalesce((p_payload->>'rating_enabled')::boolean, false)
      ELSE p.rating_enabled
    END,
    duration = CASE
      WHEN p_payload ? 'duration' THEN nullif(p_payload->>'duration', '')
      ELSE p.duration
    END,
    start_at = CASE
      WHEN p_payload ? 'start_at' THEN
        nullif(p_payload->>'start_at', '')::timestamptz
      ELSE p.start_at
    END,
    hero_images = CASE
      WHEN p_payload ? 'hero_images' THEN
        CASE
          WHEN jsonb_typeof(p_payload->'hero_images') = 'array' THEN
            coalesce(
              array(SELECT jsonb_array_elements_text(p_payload->'hero_images')),
              '{}'::text[]
            )
          WHEN jsonb_typeof(p_payload->'hero_images') = 'null' THEN '{}'::text[]
          WHEN nullif(p_payload->>'hero_images', '') IS NOT NULL THEN array[p_payload->>'hero_images']
          ELSE '{}'::text[]
        END
      ELSE p.hero_images
    END
  WHERE p.id = p_post_id;

  IF p_payload ? 'activities' THEN
    IF jsonb_typeof(p_payload->'activities') <> 'array' THEN
      RAISE EXCEPTION 'activities must be a JSON array'
        USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.activities a
    WHERE a.post_id = p_post_id;

    INSERT INTO public.activities (
      post_id,
      order_idx,
      title,
      location_name,
      location_desc,
      location_url,
      location_notes,
      notes,
      duration,
      activity_type,
      custom_activity,
      additional_info,
      tags,
      images,
      section_body
    )
    SELECT
      p_post_id,
      coalesce(nullif(item->>'order_idx', '')::integer, ordinality::integer - 1),
      nullif(item->>'title', ''),
      coalesce(item->>'location_name', ''),
      coalesce(item->>'location_desc', ''),
      coalesce(item->>'location_url', ''),
      coalesce(item->>'location_notes', ''),
      nullif(item->>'notes', ''),
      nullif(item->>'duration', ''),
      coalesce(item->>'activity_type', ''),
      coalesce(item->>'custom_activity', ''),
      CASE
        WHEN item ? 'additional_info'
         AND jsonb_typeof(item->'additional_info') IN ('array', 'object')
        THEN item->'additional_info'
        ELSE '[]'::jsonb
      END,
      CASE
        WHEN item ? 'tags' AND jsonb_typeof(item->'tags') = 'array' THEN
          coalesce(array(SELECT jsonb_array_elements_text(item->'tags')), '{}'::text[])
        WHEN item ? 'tags' AND jsonb_typeof(item->'tags') = 'null' THEN
          '{}'::text[]
        WHEN item ? 'tags' AND nullif(item->>'tags', '') IS NOT NULL THEN
          array[item->>'tags']
        ELSE '{}'::text[]
      END,
      CASE
        WHEN item ? 'images' AND jsonb_typeof(item->'images') = 'array' THEN
          coalesce(array(SELECT jsonb_array_elements_text(item->'images')), '{}'::text[])
        WHEN item ? 'images' AND jsonb_typeof(item->'images') = 'null' THEN
          '{}'::text[]
        WHEN item ? 'images' AND nullif(item->>'images', '') IS NOT NULL THEN
          array[item->>'images']
        ELSE '{}'::text[]
      END,
      nullif(item->>'section_body', '')
    FROM jsonb_array_elements(p_payload->'activities') WITH ORDINALITY AS rows(item, ordinality);
  END IF;

  -- Optional Edit media commit (same transaction). Omit keys → prior admin behavior.
  IF p_payload ? 'video_edit'
     AND jsonb_typeof(p_payload->'video_edit') <> 'null'
  THEN
    v_video_edit := p_payload->'video_edit';
  END IF;
  IF p_payload ? 'media_order' THEN
    v_media_order_provided := true;
    v_media_order := p_payload->'media_order';
  END IF;

  IF v_video_edit IS NOT NULL OR v_media_order_provided THEN
    -- Staging rows are owned by the reviewer actor (not spoofed as post author).
    PERFORM public._apply_post_media_edit_core(
      p_post_id,
      v_actor_user_id,
      v_video_edit,
      v_media_order,
      v_media_order_provided
    );
  END IF;

  SELECT p.updated_at
  INTO v_updated_at
  FROM public.posts p
  WHERE p.id = p_post_id;

  RETURN QUERY
  SELECT
    p_post_id,
    v_author_id,
    true,
    v_updated_at;
END;
$function$;

COMMENT ON FUNCTION public.admin_republish_post(uuid, jsonb) IS
  'Reviewer atomic edit. Optional payload.video_edit + payload.media_order apply post_media changes via _apply_post_media_edit_core. Omitting those keys preserves prior admin republish behavior.';

REVOKE ALL ON FUNCTION public.admin_republish_post(uuid, jsonb) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.admin_republish_post(uuid, jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.admin_republish_post(uuid, jsonb) TO service_role;
DO $check$
BEGIN
  IF (
    SELECT count(*)
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = 'public.posts'::regclass
      AND t.tgname = 'trg_posts_updated_at'
      AND NOT t.tgisinternal
      AND p.proname = 'set_posts_content_updated_at'
  ) <> 1 THEN
    RAISE EXCEPTION 'posts monotonic stamp: trigger was not installed once';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = 'public.posts'::regclass
      AND NOT t.tgisinternal
      AND p.proname = 'set_updated_at'
  ) THEN
    RAISE EXCEPTION 'posts monotonic stamp: set_updated_at still fires on posts';
  END IF;

  IF position('clock_timestamp()' IN pg_get_functiondef('public.set_updated_at()'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'posts monotonic stamp: set_updated_at() was changed';
  END IF;

  IF pg_get_function_identity_arguments('public.admin_republish_post(uuid, jsonb)'::regprocedure)
       IS DISTINCT FROM 'p_post_id uuid, p_payload jsonb'
     OR pg_get_function_result('public.admin_republish_post(uuid, jsonb)'::regprocedure)
        NOT LIKE '%updated_at timestamp with time zone%'
     OR pg_get_function_identity_arguments('public.admin_transfer_post_ownership(uuid, uuid)'::regprocedure)
        IS DISTINCT FROM 'p_post_id uuid, p_new_author_user_id uuid'
     OR pg_get_function_result('public.admin_transfer_post_ownership(uuid, uuid)'::regprocedure)
        NOT LIKE '%updated_at timestamp with time zone%' THEN
    RAISE EXCEPTION 'posts monotonic stamp: reviewer return contract mismatch';
  END IF;

  IF has_function_privilege('anon', 'public.admin_republish_post(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_transfer_post_ownership(uuid, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.admin_republish_post(uuid, jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.admin_transfer_post_ownership(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'posts monotonic stamp: reviewer grants changed';
  END IF;
END
$check$;
