-- Unapplied. Do not edit a deployed migration.
-- Legacy owner_create_post is unchanged and still inserts a published row.
-- Geographic publishing uses two committed steps:
--   1. owner_prepare_content_draft inserts a draft, or returns the existing row.
--   2. After set_post_discovery_place has stored the city, publish_draft_with_its_place
--      flips that draft to published in one update.
-- A closed international gate aborts only that update. The draft remains.
-- A second publish of an already classified post does not write again,
-- so follower notifications do not fire twice.

CREATE OR REPLACE FUNCTION public.owner_prepare_content_draft(
  p_post_id uuid,
  p_payload jsonb
)
RETURNS TABLE (
  post jsonb,
  created boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_existing public.posts%ROWTYPE;
  v_new_type text;
  v_activity jsonb;
  v_idx integer := 0;
  v_post_row public.posts%ROWTYPE;
  v_media_order jsonb := NULL;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post id' USING ERRCODE = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid payload: expected JSON object' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing
  FROM public.posts p
  WHERE p.id = p_post_id;

  IF FOUND THEN
    IF v_existing.author_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Not authorized to publish with this post id' USING ERRCODE = '42501';
    END IF;
    IF coalesce(v_existing.status, '') = 'draft'
       OR (
         coalesce(v_existing.status, '') = 'published'
         AND v_existing.discovery_country_code IS NOT NULL
         AND v_existing.discovery_timezone IS NOT NULL
       ) THEN
      post := to_jsonb(v_existing);
      created := false;
      RETURN NEXT;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Post id already exists with unsupported status' USING ERRCODE = '22023';
  END IF;

  v_new_type := lower(coalesce(p_payload->>'type', ''));
  IF v_new_type NOT IN ('experience', 'hangout') THEN
    RAISE EXCEPTION 'Invalid post type for create' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'caption' IS NULL THEN
    RAISE EXCEPTION 'Missing caption' USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'media_order' THEN
    IF jsonb_typeof(p_payload->'media_order') = 'null' THEN
      v_media_order := NULL;
    ELSIF jsonb_typeof(p_payload->'media_order') <> 'array' THEN
      RAISE EXCEPTION 'Invalid media_order: expected JSON array' USING ERRCODE = '22023';
    ELSIF jsonb_array_length(p_payload->'media_order') > 10 THEN
      RAISE EXCEPTION 'Invalid media_order: exceeds maximum of 10 items' USING ERRCODE = '22023';
    ELSE
      v_media_order := p_payload->'media_order';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.post_media pm
    WHERE pm.publish_post_id = p_post_id
      AND pm.owner_user_id = v_actor
      AND pm.post_id IS NULL
      AND pm.video_status IN ('pending', 'uploading')
  ) THEN
    RAISE EXCEPTION 'Video upload is still in progress; wait for upload to finish before publishing'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.post_media pm
    WHERE pm.publish_post_id = p_post_id
      AND pm.owner_user_id = v_actor
      AND pm.post_id IS NULL
      AND pm.video_status = 'failed'
  ) THEN
    RAISE EXCEPTION 'Video upload failed; remove or replace the video before publishing'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.posts (
    id, author_id, type, caption, status, visibility,
    is_anonymous, anonymous_name, anonymous_avatar,
    rsvp_capacity, selected_dates, is_recurring, recurrence_days,
    tags, rating_enabled, media_order
  ) VALUES (
    p_post_id,
    v_actor,
    v_new_type::public.post_type,
    p_payload->>'caption',
    'draft',
    coalesce(nullif(p_payload->>'visibility', ''), 'public'),
    false, NULL, NULL,
    CASE
      WHEN p_payload ? 'rsvp_capacity' AND (p_payload->>'rsvp_capacity') IS NULL THEN NULL
      WHEN p_payload ? 'rsvp_capacity' THEN (p_payload->>'rsvp_capacity')::integer
      ELSE NULL
    END,
    NULL,
    CASE WHEN p_payload ? 'is_recurring' THEN (p_payload->>'is_recurring')::boolean ELSE NULL END,
    CASE
      WHEN p_payload ? 'recurrence_days'
           AND jsonb_typeof(p_payload->'recurrence_days') = 'array'
           AND jsonb_array_length(p_payload->'recurrence_days') > 0
      THEN (SELECT array_agg(value) FROM jsonb_array_elements_text(p_payload->'recurrence_days') AS t(value))
      ELSE NULL
    END,
    CASE
      WHEN p_payload ? 'tags'
           AND jsonb_typeof(p_payload->'tags') = 'array'
           AND jsonb_array_length(p_payload->'tags') > 0
      THEN (SELECT array_agg(value) FROM jsonb_array_elements_text(p_payload->'tags') AS t(value))
      ELSE NULL
    END,
    CASE
      WHEN p_payload ? 'rating_enabled' THEN coalesce((p_payload->>'rating_enabled')::boolean, false)
      ELSE false
    END,
    v_media_order
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING * INTO v_post_row;

  IF NOT FOUND THEN
    SELECT * INTO v_existing FROM public.posts p WHERE p.id = p_post_id;
    IF v_existing.author_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Not authorized to publish with this post id' USING ERRCODE = '42501';
    END IF;
    post := to_jsonb(v_existing);
    created := false;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_payload ? 'activities'
     AND jsonb_typeof(p_payload->'activities') = 'array'
     AND jsonb_array_length(p_payload->'activities') > 0
  THEN
    FOR v_activity IN
      SELECT value FROM jsonb_array_elements(p_payload->'activities') AS t(value)
    LOOP
      INSERT INTO public.activities (
        post_id, order_idx, title, activity_type, custom_activity,
        location_name, location_desc, location_url, location_notes,
        additional_info, tags, images, section_body
      ) VALUES (
        p_post_id,
        coalesce(nullif(v_activity->>'order_idx', '')::integer, v_idx),
        coalesce(
          nullif(v_activity->>'title', ''),
          nullif(v_activity->>'custom_activity', ''),
          nullif(v_activity->>'activity_type', ''),
          format('Stop %s', v_idx + 1)
        ),
        nullif(v_activity->>'activity_type', ''),
        nullif(v_activity->>'custom_activity', ''),
        nullif(v_activity->>'location_name', ''),
        nullif(v_activity->>'location_desc', ''),
        nullif(v_activity->>'location_url', ''),
        nullif(v_activity->>'location_notes', ''),
        CASE
          WHEN v_activity ? 'additional_info' AND jsonb_typeof(v_activity->'additional_info') = 'array'
          THEN v_activity->'additional_info' ELSE NULL
        END,
        CASE
          WHEN v_activity ? 'tags'
               AND jsonb_typeof(v_activity->'tags') = 'array'
               AND jsonb_array_length(v_activity->'tags') > 0
          THEN (SELECT array_agg(value) FROM jsonb_array_elements_text(v_activity->'tags') AS t(value))
          ELSE NULL
        END,
        CASE
          WHEN v_activity ? 'images'
               AND jsonb_typeof(v_activity->'images') = 'array'
               AND jsonb_array_length(v_activity->'images') > 0
          THEN (SELECT array_agg(value) FROM jsonb_array_elements_text(v_activity->'images') AS t(value))
          ELSE NULL
        END,
        nullif(v_activity->>'section_body', '')
      );
      v_idx := v_idx + 1;
    END LOOP;
  END IF;

  post := to_jsonb(v_post_row);
  created := true;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.owner_prepare_content_draft(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_prepare_content_draft(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.publish_draft_with_its_place(p_post_id uuid)
RETURNS TABLE (
  post_id uuid,
  discovery_country_code text,
  discovery_timezone text,
  status text,
  created boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_author uuid;
  v_status text;
  v_country text;
  v_tz text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post' USING ERRCODE = '22023';
  END IF;

  SELECT p.author_id, coalesce(p.status, 'published'), p.discovery_country_code, p.discovery_timezone
    INTO v_author, v_status, v_country, v_tz
  FROM public.posts p
  WHERE p.id = p_post_id;

  IF v_author IS NULL THEN
    RAISE EXCEPTION 'Post not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_author IS DISTINCT FROM v_actor AND NOT public.is_report_reviewer() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  IF v_status = 'published' AND v_country IS NOT NULL AND v_tz IS NOT NULL THEN
    post_id := p_post_id;
    discovery_country_code := v_country;
    discovery_timezone := v_tz;
    status := v_status;
    created := false;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Only a draft can be published with its saved city' USING ERRCODE = '22023';
  END IF;
  IF v_country IS NULL OR v_tz IS NULL THEN
    RAISE EXCEPTION 'Choose a city before publishing' USING ERRCODE = '22023';
  END IF;

  UPDATE public.posts
  SET status = 'published',
      updated_at = now()
  WHERE id = p_post_id
  RETURNING posts.discovery_country_code, posts.discovery_timezone, posts.status
    INTO v_country, v_tz, v_status;

  post_id := p_post_id;
  discovery_country_code := v_country;
  discovery_timezone := v_tz;
  status := v_status;
  created := true;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.publish_draft_with_its_place(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_draft_with_its_place(uuid) TO authenticated;
