-- Schema-only lab snapshot assembled from production catalog definitions.
-- No rows, credentials, or secrets. Generated for the disposable integration database.

SET check_function_bodies = off;

CREATE OR REPLACE FUNCTION public._apply_post_media_edit_core(p_post_id uuid, p_staging_actor uuid, p_video_edit jsonb, p_media_order jsonb, p_media_order_provided boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_author_id uuid;
  v_op text;
  v_staged_id uuid;
  v_expected_attached_id uuid;
  v_attached_id uuid;
  v_attached_count int;
  v_staging public.post_media%ROWTYPE;
  v_retired_sort int;
  v_video_ref_count int;
  v_order_video_id uuid;
  v_item jsonb;
BEGIN
  IF p_staging_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post id'
      USING ERRCODE = '22023';
  END IF;

  -- Lock post row (callers may already hold the lock in the same transaction).
  SELECT p.author_id
  INTO v_author_id
  FROM public.posts p
  WHERE p.id = p_post_id
  FOR UPDATE;

  IF v_author_id IS NULL THEN
    RAISE EXCEPTION 'Post not found'
      USING ERRCODE = 'P0002';
  END IF;

  -- Default when video_edit omitted: no post_media mutation (media_order-only path).
  IF p_video_edit IS NULL OR jsonb_typeof(p_video_edit) = 'null' THEN
    v_op := 'UNCHANGED';
  ELSE
    IF jsonb_typeof(p_video_edit) <> 'object' THEN
      RAISE EXCEPTION 'Invalid video_edit: expected JSON object'
        USING ERRCODE = '22023';
    END IF;

    v_op := upper(coalesce(nullif(p_video_edit->>'op', ''), ''));
    IF v_op NOT IN ('ADD', 'REPLACE', 'REMOVE', 'UNCHANGED') THEN
      RAISE EXCEPTION 'Invalid video_edit.op'
        USING ERRCODE = '22023';
    END IF;

    IF p_video_edit ? 'staged_media_id'
       AND nullif(p_video_edit->>'staged_media_id', '') IS NOT NULL
    THEN
      BEGIN
        v_staged_id := (p_video_edit->>'staged_media_id')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Invalid video_edit.staged_media_id'
          USING ERRCODE = '22023';
      END;
    ELSE
      v_staged_id := NULL;
    END IF;

    IF p_video_edit ? 'expected_attached_media_id'
       AND nullif(p_video_edit->>'expected_attached_media_id', '') IS NOT NULL
    THEN
      BEGIN
        v_expected_attached_id := (p_video_edit->>'expected_attached_media_id')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Invalid video_edit.expected_attached_media_id'
          USING ERRCODE = '22023';
      END;
    ELSE
      v_expected_attached_id := NULL;
    END IF;
  END IF;

  SELECT pm.id
  INTO v_attached_id
  FROM public.post_media pm
  WHERE pm.post_id = p_post_id
    AND pm.kind = 'video'
  ORDER BY pm.sort_order ASC, pm.created_at ASC
  LIMIT 1;

  SELECT count(*)::int
  INTO v_attached_count
  FROM public.post_media pm
  WHERE pm.post_id = p_post_id
    AND pm.kind = 'video';

  IF v_attached_count > 1 THEN
    RAISE EXCEPTION 'Post has multiple attached videos; refuse unsafe edit'
      USING ERRCODE = '22023';
  END IF;

  IF v_op IN ('REPLACE', 'REMOVE') AND v_expected_attached_id IS NOT NULL THEN
    IF v_attached_id IS DISTINCT FROM v_expected_attached_id THEN
      RAISE EXCEPTION 'Stale attached video; reload and retry'
        USING ERRCODE = '40001';
    END IF;
  END IF;

  IF v_op = 'ADD' THEN
    IF v_staged_id IS NULL THEN
      RAISE EXCEPTION 'ADD requires staged_media_id'
        USING ERRCODE = '22023';
    END IF;

    IF v_attached_id IS NOT NULL AND v_attached_id = v_staged_id THEN
      NULL;
    ELSIF v_attached_id IS NOT NULL THEN
      RAISE EXCEPTION 'Post already has an attached video; use REPLACE'
        USING ERRCODE = '22023';
    ELSE
      SELECT *
      INTO v_staging
      FROM public.post_media pm
      WHERE pm.id = v_staged_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Staged media not found'
          USING ERRCODE = 'P0002';
      END IF;

      -- Staging actor owns the unattached row (owner OR reviewer who staged).
      IF v_staging.owner_user_id IS DISTINCT FROM p_staging_actor
         OR v_staging.publish_post_id IS DISTINCT FROM p_post_id
      THEN
        RAISE EXCEPTION 'Staged media not authorized for this post'
          USING ERRCODE = '42501';
      END IF;

      IF v_staging.post_id IS NOT NULL THEN
        RAISE EXCEPTION 'Staged media is not unattached'
          USING ERRCODE = '22023';
      END IF;

      IF v_staging.video_status NOT IN ('processing', 'ready') THEN
        RAISE EXCEPTION 'Staged media is not publish-ready'
          USING ERRCODE = '22023';
      END IF;

      UPDATE public.post_media
      SET post_id = p_post_id,
          sort_order = 0
      WHERE id = v_staged_id;
    END IF;

  ELSIF v_op = 'REPLACE' THEN
    IF v_staged_id IS NULL THEN
      RAISE EXCEPTION 'REPLACE requires staged_media_id'
        USING ERRCODE = '22023';
    END IF;

    IF v_attached_id IS NULL THEN
      SELECT *
      INTO v_staging
      FROM public.post_media pm
      WHERE pm.id = v_staged_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Staged media not found'
          USING ERRCODE = 'P0002';
      END IF;

      IF v_staging.owner_user_id IS DISTINCT FROM p_staging_actor
         OR v_staging.publish_post_id IS DISTINCT FROM p_post_id
      THEN
        RAISE EXCEPTION 'Staged media not authorized for this post'
          USING ERRCODE = '42501';
      END IF;

      IF v_staging.post_id = p_post_id THEN
        NULL;
      ELSIF v_staging.post_id IS NOT NULL THEN
        RAISE EXCEPTION 'Staged media is attached to another post'
          USING ERRCODE = '22023';
      ELSIF v_staging.video_status NOT IN ('processing', 'ready') THEN
        RAISE EXCEPTION 'Staged media is not publish-ready'
          USING ERRCODE = '22023';
      ELSE
        UPDATE public.post_media
        SET post_id = p_post_id,
            sort_order = 0
        WHERE id = v_staged_id;
      END IF;
    ELSIF v_attached_id = v_staged_id THEN
      NULL;
    ELSE
      SELECT *
      INTO v_staging
      FROM public.post_media pm
      WHERE pm.id = v_staged_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Staged media not found'
          USING ERRCODE = 'P0002';
      END IF;

      IF v_staging.owner_user_id IS DISTINCT FROM p_staging_actor
         OR v_staging.publish_post_id IS DISTINCT FROM p_post_id
      THEN
        RAISE EXCEPTION 'Staged media not authorized for this post'
          USING ERRCODE = '42501';
      END IF;

      IF v_staging.post_id IS NOT NULL THEN
        RAISE EXCEPTION 'Staged media is not unattached'
          USING ERRCODE = '22023';
      END IF;

      IF v_staging.video_status NOT IN ('processing', 'ready') THEN
        RAISE EXCEPTION 'Staged media is not publish-ready'
          USING ERRCODE = '22023';
      END IF;

      v_retired_sort := 1000;
      WHILE EXISTS (
        SELECT 1
        FROM public.post_media pm
        WHERE pm.publish_post_id = p_post_id
          AND pm.post_id IS NULL
          AND pm.sort_order = v_retired_sort
      ) LOOP
        v_retired_sort := v_retired_sort + 1;
      END LOOP;

      UPDATE public.post_media
      SET post_id = NULL,
          sort_order = v_retired_sort
      WHERE id = v_attached_id
        AND post_id = p_post_id;

      UPDATE public.post_media
      SET post_id = p_post_id,
          sort_order = 0
      WHERE id = v_staged_id
        AND post_id IS NULL;
    END IF;

  ELSIF v_op = 'REMOVE' THEN
    IF v_staged_id IS NOT NULL THEN
      RAISE EXCEPTION 'REMOVE must not include staged_media_id'
        USING ERRCODE = '22023';
    END IF;

    IF v_attached_id IS NULL THEN
      NULL;
    ELSE
      v_retired_sort := 1000;
      WHILE EXISTS (
        SELECT 1
        FROM public.post_media pm
        WHERE pm.publish_post_id = p_post_id
          AND pm.post_id IS NULL
          AND pm.sort_order = v_retired_sort
      ) LOOP
        v_retired_sort := v_retired_sort + 1;
      END LOOP;

      UPDATE public.post_media
      SET post_id = NULL,
          sort_order = v_retired_sort
      WHERE id = v_attached_id
        AND post_id = p_post_id;
    END IF;

  ELSIF v_op = 'UNCHANGED' THEN
    NULL;
  END IF;

  IF p_media_order_provided THEN
    IF p_media_order IS NULL OR jsonb_typeof(p_media_order) = 'null' THEN
      UPDATE public.posts
      SET media_order = NULL,
          updated_at = now()
      WHERE id = p_post_id;
    ELSIF jsonb_typeof(p_media_order) <> 'array' THEN
      RAISE EXCEPTION 'Invalid media_order: expected JSON array'
        USING ERRCODE = '22023';
    ELSIF jsonb_array_length(p_media_order) > 10 THEN
      RAISE EXCEPTION 'Invalid media_order: exceeds maximum of 10 items'
        USING ERRCODE = '22023';
    ELSE
      v_video_ref_count := 0;

      FOR v_item IN
        SELECT value FROM jsonb_array_elements(p_media_order) AS t(value)
      LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN
          RAISE EXCEPTION 'Invalid media_order item'
            USING ERRCODE = '22023';
        END IF;

        IF coalesce(v_item->>'kind', '') = 'video' THEN
          v_video_ref_count := v_video_ref_count + 1;
          IF v_video_ref_count > 1 THEN
            RAISE EXCEPTION 'Invalid media_order: at most one video'
              USING ERRCODE = '22023';
          END IF;

          BEGIN
            v_order_video_id := (v_item->>'mediaId')::uuid;
          EXCEPTION WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'Invalid media_order video mediaId'
              USING ERRCODE = '22023';
          END;

          IF v_order_video_id IS NULL THEN
            RAISE EXCEPTION 'Invalid media_order video mediaId'
              USING ERRCODE = '22023';
          END IF;

          IF NOT EXISTS (
            SELECT 1
            FROM public.post_media pm
            WHERE pm.id = v_order_video_id
              AND pm.post_id = p_post_id
              AND pm.kind = 'video'
          ) THEN
            RAISE EXCEPTION 'media_order references video that is not attached'
              USING ERRCODE = '22023';
          END IF;
        ELSIF coalesce(v_item->>'kind', '') = 'image' THEN
          IF nullif(v_item->>'url', '') IS NULL THEN
            RAISE EXCEPTION 'Invalid media_order image url'
              USING ERRCODE = '22023';
          END IF;
        ELSE
          RAISE EXCEPTION 'Invalid media_order kind'
            USING ERRCODE = '22023';
        END IF;
      END LOOP;

      IF v_op = 'REMOVE' AND v_video_ref_count > 0 THEN
        RAISE EXCEPTION 'REMOVE media_order must not reference a video'
          USING ERRCODE = '22023';
      END IF;

      IF v_op IN ('ADD', 'REPLACE') AND v_staged_id IS NOT NULL AND v_video_ref_count = 1 THEN
        IF v_order_video_id IS DISTINCT FROM v_staged_id THEN
          RAISE EXCEPTION 'media_order video must match staged_media_id'
            USING ERRCODE = '22023';
        END IF;
      END IF;

      UPDATE public.posts
      SET media_order = p_media_order,
          updated_at = now()
      WHERE id = p_post_id;
    END IF;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public._assert_active_group_admin(p_conversation_id uuid, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = p_user_id
      AND m.left_at IS NULL
      AND m.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public._assert_no_blocks_between_sets(p_set_a uuid[], p_set_b uuid[])
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM unnest(COALESCE(p_set_a, ARRAY[]::uuid[])) AS a(uid)
    CROSS JOIN unnest(COALESCE(p_set_b, ARRAY[]::uuid[])) AS b(uid)
    WHERE a.uid IS DISTINCT FROM b.uid
      AND public.users_are_blocked_pair(a.uid, b.uid)
  ) THEN
    RAISE EXCEPTION 'Cannot include blocked users in this group';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public._client_crash_fingerprint(p_source text, p_error_name text, p_message text, p_stack text, p_page_label text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT encode(
    sha256(
      convert_to(
        COALESCE(p_source, '') || E'\n' ||
        COALESCE(p_error_name, '') || E'\n' ||
        public._client_crash_normalize(COALESCE(p_message, '')) || E'\n' ||
        public._client_crash_top_frame(COALESCE(p_stack, '')) || E'\n' ||
        public._client_crash_normalize(COALESCE(p_page_label, '')),
        'UTF8'
      )
    ),
    'hex'
  );
$function$;

CREATE OR REPLACE FUNCTION public._client_crash_normalize(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT btrim(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            lower(COALESCE(p_text, '')),
            'https?://[^[:space:]]+',
            '<url>',
            'gi'
          ),
          '[?#][^[:space:]]*',
          '',
          'g'
        ),
        '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
        '<uuid>',
        'g'
      ),
      '[0-9]{6,}',
      '<id>',
      'g'
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public._client_crash_path_only(p_route text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v text;
BEGIN
  v := btrim(COALESCE(p_route, ''));
  IF v = '' THEN
    RETURN NULL;
  END IF;

  v := split_part(v, '#', 1);
  v := split_part(v, '?', 1);

  IF v ~* '^https?://' THEN
    v := regexp_replace(v, '^https?://[^/]+', '');
  END IF;

  v := btrim(v);
  IF v = '' THEN
    RETURN NULL;
  END IF;

  RETURN left(v, 300);
END;
$function$;

CREATE OR REPLACE FUNCTION public._client_crash_redact(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            COALESCE(p_text, ''),
            'Bearer[[:space:]]+[A-Za-z0-9._\-+/=]+',
            '[REDACTED]',
            'gi'
          ),
          'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',
          '[REDACTED]',
          'g'
        ),
        '[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}',
        '[REDACTED]',
          'g'
      ),
      'apikey[[:space:]]*[=:][[:space:]]*[^[:space:]&''"]+',
      'apikey=[REDACTED]',
      'gi'
    ),
    'sb-[A-Za-z0-9_-]{8,}',
    '[REDACTED]',
    'g'
  );
$function$;

CREATE OR REPLACE FUNCTION public._client_crash_top_frame(p_stack text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_line text;
  v_trim text;
BEGIN
  IF p_stack IS NULL OR btrim(p_stack) = '' THEN
    RETURN '';
  END IF;

  FOREACH v_line IN ARRAY string_to_array(p_stack, E'\n')
  LOOP
    v_trim := btrim(v_line);
    CONTINUE WHEN v_trim = '';
    CONTINUE WHEN v_trim ~* '^(error|typeerror|referenceerror|syntaxerror|rangeerror|evalerror|urierror)\b';
    RETURN left(public._client_crash_normalize(v_trim), 240);
  END LOOP;

  RETURN '';
END;
$function$;

CREATE OR REPLACE FUNCTION public._close_active_group_ups_for_conversation(p_conversation_id uuid, p_now timestamp with time zone DEFAULT now(), p_creator_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_opp_id uuid;
BEGIN
  IF p_conversation_id IS NULL THEN
    RETURN;
  END IF;

  FOR v_opp_id IN
    UPDATE public.social_opportunities o
    SET
      status = 'closed',
      closed_at = p_now
    WHERE o.kind = 'group_up'
      AND o.conversation_id = p_conversation_id
      AND o.status = 'active'
      AND (p_creator_id IS NULL OR o.creator_id = p_creator_id)
    RETURNING o.id
  LOOP
    UPDATE public.group_up_requests r
    SET
      status = 'closed',
      resolved_at = COALESCE(r.resolved_at, p_now),
      updated_at = p_now
    WHERE r.opportunity_id = v_opp_id
      AND r.status = 'pending';
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public._count_active_members(p_conversation_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COUNT(*)::integer
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL;
$function$;

CREATE OR REPLACE FUNCTION public._create_host_only_group_conversation(p_creator_id uuid, p_title text, p_description text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_title text;
  v_description text;
  v_conv_id uuid;
BEGIN
  IF p_creator_id IS NULL THEN
    RAISE EXCEPTION 'Missing creator';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  v_title := public._normalize_group_title(p_title);
  v_description := public._normalize_group_description(p_description);

  INSERT INTO public.conversations (kind, title, description, created_by)
  VALUES ('group', v_title, v_description, p_creator_id)
  RETURNING id INTO v_conv_id;

  INSERT INTO public.conversation_members (
    conversation_id,
    user_id,
    role,
    unread_count,
    joined_at
  )
  VALUES (
    v_conv_id,
    p_creator_id,
    'admin',
    0,
    now()
  )
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET
    left_at = NULL,
    role = 'admin',
    unread_count = 0,
    joined_at = now();

  RETURN v_conv_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._ensure_group_has_admin(p_conversation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_active integer;
  v_admins integer;
  v_promote uuid;
BEGIN
  SELECT COUNT(*)::integer
  INTO v_active
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL;

  IF v_active = 0 THEN
    RETURN;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_admins
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL
    AND m.role = 'admin';

  IF v_admins > 0 THEN
    RETURN;
  END IF;

  SELECT m.user_id
  INTO v_promote
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL
  ORDER BY m.joined_at ASC, m.user_id ASC
  LIMIT 1;

  IF v_promote IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.conversation_members m
  SET role = 'admin'
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_promote
    AND m.left_at IS NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public._group_up_opportunity_json(o social_opportunities)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', o.id,
    'source_post_id', o.source_post_id,
    'creator_id', o.creator_id,
    'conversation_id', o.conversation_id,
    'status', o.status,
    'description', o.description,
    'occurs_at', o.occurs_at,
    'occurs_time_explicit', o.occurs_time_explicit,
    'discoverable_until', o.discoverable_until,
    'created_at', o.created_at,
    'closed_at', o.closed_at
  );
$function$;

CREATE OR REPLACE FUNCTION public._lock_active_group_ups_for_conversation(p_conversation_id uuid, p_creator_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_conversation_id IS NULL THEN
    RETURN;
  END IF;

  PERFORM 1
  FROM public.social_opportunities o
  WHERE o.kind = 'group_up'
    AND o.conversation_id = p_conversation_id
    AND o.status = 'active'
    AND (p_creator_id IS NULL OR o.creator_id = p_creator_id)
  FOR UPDATE;
END;
$function$;

CREATE OR REPLACE FUNCTION public._lock_group_conversation(p_conversation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_kind text;
  v_dissolved_at timestamptz;
BEGIN
  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  SELECT c.kind, c.dissolved_at
  INTO v_kind, v_dissolved_at
  FROM public.conversations c
  WHERE c.id = p_conversation_id
  FOR UPDATE;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Not a group conversation';
  END IF;

  IF v_dissolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Group has been deleted';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public._normalize_group_description(p_description text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_description text;
BEGIN
  IF p_description IS NULL THEN
    RETURN NULL;
  END IF;

  v_description := btrim(p_description);
  IF length(v_description) = 0 THEN
    RETURN NULL;
  END IF;
  IF length(v_description) > 200 THEN
    RAISE EXCEPTION 'Group description is too long';
  END IF;
  RETURN v_description;
END;
$function$;

CREATE OR REPLACE FUNCTION public._normalize_group_title(p_title text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_title text;
BEGIN
  v_title := btrim(COALESCE(p_title, ''));
  IF length(v_title) = 0 THEN
    RAISE EXCEPTION 'Group title is required';
  END IF;
  IF length(v_title) > 80 THEN
    RAISE EXCEPTION 'Group title is too long';
  END IF;
  RETURN v_title;
END;
$function$;

CREATE OR REPLACE FUNCTION public._postgis_deprecate(oldname text, newname text, version text)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE STRICT COST 500
AS $function$
DECLARE
  curver_text text;
BEGIN
  --
  -- Raises a NOTICE if it was deprecated in this version,
  -- a WARNING if in a previous version (only up to minor version checked)
  --
	curver_text := '3.3.7';
	IF pg_catalog.split_part(curver_text,'.',1)::int > pg_catalog.split_part(version,'.',1)::int OR
	   ( pg_catalog.split_part(curver_text,'.',1) = pg_catalog.split_part(version,'.',1) AND
		 pg_catalog.split_part(curver_text,'.',2) != split_part(version,'.',2) )
	THEN
	  RAISE WARNING '% signature was deprecated in %. Please use %', oldname, version, newname;
	ELSE
	  RAISE DEBUG '% signature was deprecated in %. Please use %', oldname, version, newname;
	END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public._postgis_pgsql_version()
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$
	SELECT CASE WHEN pg_catalog.split_part(s,'.',1)::integer > 9 THEN pg_catalog.split_part(s,'.',1) || '0'
	ELSE pg_catalog.split_part(s,'.', 1) || pg_catalog.split_part(s,'.', 2) END AS v
	FROM pg_catalog.substring(version(), E'PostgreSQL ([0-9\\.]+)') AS s;
$function$;

CREATE OR REPLACE FUNCTION public._postgis_scripts_pgsql_version()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$SELECT '170'::text AS version$function$;

CREATE OR REPLACE FUNCTION public._st_distancetree(geography, geography)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE STRICT
AS $function$SELECT public._ST_DistanceTree($1, $2, 0.0, true)$function$;

CREATE OR REPLACE FUNCTION public._st_distanceuncached(geography, geography, boolean)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE STRICT
AS $function$SELECT public._ST_DistanceUnCached($1, $2, 0.0, $3)$function$;

CREATE OR REPLACE FUNCTION public._st_distanceuncached(geography, geography)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE STRICT
AS $function$SELECT public._ST_DistanceUnCached($1, $2, 0.0, true)$function$;

CREATE OR REPLACE FUNCTION public._st_dwithinuncached(geography, geography, double precision)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$SELECT $1 OPERATOR(public.&&) public._ST_Expand($2,$3) AND $2 OPERATOR(public.&&) public._ST_Expand($1,$3) AND public._ST_DWithinUnCached($1, $2, $3, true)$function$;

CREATE OR REPLACE FUNCTION public._st_within(geom1 geometry, geom2 geometry)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$SELECT public._ST_Contains($2,$1)$function$;

CREATE OR REPLACE FUNCTION public.accept_group_up_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_active_members integer := 200;
  v_me uuid := auth.uid();
  v_opp_id uuid;
  v_opp public.social_opportunities%ROWTYPE;
  v_req public.group_up_requests%ROWTYPE;
  v_other uuid;
  v_conv_id uuid;
  v_left_at timestamptz;
  v_active integer;
  v_membership_granted boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Missing request';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT r.opportunity_id
  INTO v_opp_id
  FROM public.group_up_requests r
  WHERE r.id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up request not found';
  END IF;

  SELECT *
  INTO v_opp
  FROM public.social_opportunities o
  WHERE o.id = v_opp_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up not found';
  END IF;

  SELECT *
  INTO v_req
  FROM public.group_up_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up request not found';
  END IF;

  IF v_req.opportunity_id <> v_opp.id THEN
    RAISE EXCEPTION 'Group Up request not found';
  END IF;

  IF v_opp.kind <> 'group_up' THEN
    RAISE EXCEPTION 'Not a Group Up';
  END IF;

  IF v_opp.creator_id <> v_me THEN
    RAISE EXCEPTION 'Not the Group Up owner';
  END IF;

  IF v_opp.conversation_id IS NULL THEN
    RAISE EXCEPTION 'Group Up conversation missing';
  END IF;

  v_conv_id := v_opp.conversation_id;
  v_other := v_req.requester_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversations c
    WHERE c.id = v_conv_id
      AND c.kind = 'group'
  ) THEN
    RAISE EXCEPTION 'Group Up conversation missing';
  END IF;

  -- Idempotent: already accepted + active member — no enqueue
  IF v_req.status = 'accepted'
     AND EXISTS (
       SELECT 1
       FROM public.conversation_members cm
       WHERE cm.conversation_id = v_conv_id
         AND cm.user_id = v_other
         AND cm.left_at IS NULL
     ) THEN
    RETURN jsonb_build_object(
      'accepted', true,
      'reason', NULL,
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at,
        'updated_at', v_req.updated_at,
        'resolved_at', v_req.resolved_at
      ),
      'opportunity_id', v_opp.id,
      'conversation_id', v_conv_id,
      'requester_user_id', v_other
    );
  END IF;

  IF v_req.status IN ('withdrawn', 'declined', 'closed') THEN
    RAISE EXCEPTION 'Group Up request is not pending';
  END IF;

  IF v_req.status <> 'pending' AND v_req.status <> 'accepted' THEN
    RAISE EXCEPTION 'Group Up request is not pending';
  END IF;

  IF v_opp.status <> 'active' THEN
    IF v_req.status = 'pending' THEN
      UPDATE public.group_up_requests
      SET status = 'closed',
          resolved_at = now(),
          updated_at = now()
      WHERE id = v_req.id
      RETURNING * INTO v_req;
    END IF;

    RETURN jsonb_build_object(
      'accepted', false,
      'reason', 'group_unavailable',
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at,
        'updated_at', v_req.updated_at,
        'resolved_at', v_req.resolved_at
      ),
      'opportunity_id', v_opp.id,
      'conversation_id', v_conv_id,
      'requester_user_id', v_other
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_other
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_other) THEN
    RAISE EXCEPTION 'Cannot include blocked users in this group';
  END IF;

  PERFORM public._lock_group_conversation(v_conv_id);

  -- Already an active member: mark accepted, no membership grant, no enqueue
  IF EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = v_conv_id
      AND cm.user_id = v_other
      AND cm.left_at IS NULL
  ) THEN
    UPDATE public.group_up_requests
    SET status = 'accepted',
        resolved_at = COALESCE(resolved_at, now()),
        updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;

    RETURN jsonb_build_object(
      'accepted', true,
      'reason', NULL,
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at,
        'updated_at', v_req.updated_at,
        'resolved_at', v_req.resolved_at
      ),
      'opportunity_id', v_opp.id,
      'conversation_id', v_conv_id,
      'requester_user_id', v_other
    );
  END IF;

  v_active := public._count_active_members(v_conv_id);
  IF v_active >= c_max_active_members THEN
    RAISE EXCEPTION 'Group member limit is %', c_max_active_members;
  END IF;

  SELECT m.left_at
  INTO v_left_at
  FROM public.conversation_members m
  WHERE m.conversation_id = v_conv_id
    AND m.user_id = v_other;

  IF FOUND THEN
    UPDATE public.conversation_members m
    SET
      left_at = NULL,
      role = 'member',
      unread_count = 0,
      joined_at = now()
    WHERE m.conversation_id = v_conv_id
      AND m.user_id = v_other
      AND m.left_at IS NOT NULL;
    v_membership_granted := true;
  ELSE
    INSERT INTO public.conversation_members (
      conversation_id,
      user_id,
      role,
      unread_count,
      joined_at
    )
    VALUES (
      v_conv_id,
      v_other,
      'member',
      0,
      now()
    );
    v_membership_granted := true;
  END IF;

  UPDATE public.group_up_requests
  SET status = 'accepted',
      resolved_at = COALESCE(resolved_at, now()),
      updated_at = now()
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  IF v_membership_granted THEN
    PERFORM public.enqueue_group_up_push(v_req.id, 'accepted');
    PERFORM public.kick_group_up_push_drain(v_req.id);
  END IF;

  RETURN jsonb_build_object(
    'accepted', true,
    'reason', NULL,
    'request', jsonb_build_object(
      'id', v_req.id,
      'opportunity_id', v_req.opportunity_id,
      'status', v_req.status,
      'created_at', v_req.created_at,
      'updated_at', v_req.updated_at,
      'resolved_at', v_req.resolved_at
    ),
    'opportunity_id', v_opp.id,
    'conversation_id', v_conv_id,
    'requester_user_id', v_other
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_open_plan_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_opp_id uuid;
  v_opp public.social_opportunities%ROWTYPE;
  v_req public.open_plan_requests%ROWTYPE;
  v_other uuid;
  v_low uuid;
  v_high uuid;
  v_conv_id uuid;
  v_plan_valid boolean;
  v_repair boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Missing request';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT r.opportunity_id
  INTO v_opp_id
  FROM public.open_plan_requests r
  WHERE r.id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open Plan request not found';
  END IF;

  SELECT *
  INTO v_opp
  FROM public.social_opportunities o
  WHERE o.id = v_opp_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open Plan not found';
  END IF;

  SELECT *
  INTO v_req
  FROM public.open_plan_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open Plan request not found';
  END IF;

  IF v_req.opportunity_id <> v_opp.id THEN
    RAISE EXCEPTION 'Open Plan request not found';
  END IF;

  IF v_opp.kind <> 'open_plan' THEN
    RAISE EXCEPTION 'Not an Open Plan';
  END IF;

  IF v_opp.creator_id <> v_me THEN
    RAISE EXCEPTION 'Not the Open Plan owner';
  END IF;

  IF v_req.status = 'accepted' AND v_req.conversation_id IS NOT NULL THEN
    PERFORM public.insert_match_context_message(
      v_req.conversation_id,
      v_me,
      'open_plan_request',
      v_req.id,
      v_opp.source_post_id,
      v_opp.occurs_at,
      'You matched on an Open Plan'
    );

    RETURN jsonb_build_object(
      'accepted', true,
      'reason', NULL,
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at,
        'updated_at', v_req.updated_at,
        'resolved_at', v_req.resolved_at
      ),
      'conversation_id', v_req.conversation_id
    );
  END IF;

  IF v_req.status = 'accepted' AND v_req.conversation_id IS NULL THEN
    v_repair := true;
  ELSIF v_req.status IN ('withdrawn', 'declined', 'closed') THEN
    RAISE EXCEPTION 'Open Plan request is not pending';
  ELSIF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Open Plan request is not pending';
  END IF;

  v_plan_valid :=
    v_opp.status = 'active'
    AND v_opp.discoverable_until > now()
    AND v_opp.occurs_at IS NOT NULL
    AND v_opp.occurs_at > now();

  IF NOT v_repair AND NOT v_plan_valid THEN
    UPDATE public.open_plan_requests
    SET status = 'closed',
        resolved_at = now(),
        updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;

    RETURN jsonb_build_object(
      'accepted', false,
      'reason', 'plan_unavailable',
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at,
        'updated_at', v_req.updated_at,
        'resolved_at', v_req.resolved_at
      ),
      'conversation_id', NULL
    );
  END IF;

  v_other := v_req.requester_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_other
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_other) THEN
    RAISE EXCEPTION 'Cannot accept this Open Plan request';
  END IF;

  IF v_me < v_other THEN
    v_low := v_me;
    v_high := v_other;
  ELSE
    v_low := v_other;
    v_high := v_me;
  END IF;

  INSERT INTO public.conversations (
    kind,
    created_by,
    direct_user_low,
    direct_user_high
  )
  VALUES (
    'direct',
    v_me,
    v_low,
    v_high
  )
  ON CONFLICT (direct_user_low, direct_user_high) DO NOTHING
  RETURNING id INTO v_conv_id;

  IF v_conv_id IS NULL THEN
    SELECT c.id
    INTO v_conv_id
    FROM public.conversations c
    WHERE c.kind = 'direct'
      AND c.direct_user_low = v_low
      AND c.direct_user_high = v_high;

    IF v_conv_id IS NULL THEN
      RAISE EXCEPTION 'Failed to resolve direct conversation';
    END IF;
  END IF;

  INSERT INTO public.conversation_members (conversation_id, user_id)
  VALUES (v_conv_id, v_me)
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET left_at = NULL;

  INSERT INTO public.conversation_members (conversation_id, user_id)
  VALUES (v_conv_id, v_other)
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET left_at = NULL;

  PERFORM public.dm_grant_direct_access(
    v_me, v_other, 'full', 'open_plan', p_request_id, NULL
  );
  PERFORM public.dm_grant_direct_access(
    v_other, v_me, 'full', 'open_plan', p_request_id, NULL
  );

  UPDATE public.open_plan_requests
  SET status = 'accepted',
      resolved_at = COALESCE(resolved_at, now()),
      updated_at = now(),
      conversation_id = v_conv_id
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  PERFORM public.insert_match_context_message(
    v_conv_id,
    v_me,
    'open_plan_request',
    v_req.id,
    v_opp.source_post_id,
    v_opp.occurs_at,
    'You matched on an Open Plan'
  );

  RETURN jsonb_build_object(
    'accepted', true,
    'reason', NULL,
    'request', jsonb_build_object(
      'id', v_req.id,
      'opportunity_id', v_req.opportunity_id,
      'status', v_req.status,
      'created_at', v_req.created_at,
      'updated_at', v_req.updated_at,
      'resolved_at', v_req.resolved_at
    ),
    'conversation_id', v_conv_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.activities_autonumber_order_idx()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if NEW.order_idx is null then
    select coalesce(max(a.order_idx) + 1, 1)
      into NEW.order_idx
      from public.activities a
     where a.post_id = NEW.post_id;
  end if;
  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_conversation_members(p_conversation_id uuid, p_user_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_active_members integer := 200;
  v_me uuid := auth.uid();
  v_ids uuid[];
  v_active integer;
  v_uid uuid;
  v_added uuid[] := ARRAY[]::uuid[];
  v_left_at timestamptz;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM public._lock_group_conversation(p_conversation_id);
  PERFORM public._ensure_group_has_admin(p_conversation_id);
  PERFORM public._assert_active_group_admin(p_conversation_id, v_me);

  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), ARRAY[]::uuid[])
  INTO v_ids
  FROM unnest(COALESCE(p_user_ids, ARRAY[]::uuid[])) AS x
  WHERE x IS NOT NULL
    AND x <> v_me;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'No members to add';
  END IF;

  -- Drop already-active.
  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::uuid[])
  INTO v_ids
  FROM unnest(v_ids) AS x
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = x
      AND m.left_at IS NULL
  );

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'added_user_ids', '[]'::jsonb,
      'member_count', public._count_active_members(p_conversation_id)
    );
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_ids) AS u(uid)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE pr.user_id = u.uid
        AND pr.deleted_at IS NULL
    )
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_ids) AS u(uid)
    WHERE public.users_are_blocked_pair(v_me, u.uid)
  ) THEN
    RAISE EXCEPTION 'Cannot include blocked users in this group';
  END IF;

  v_active := public._count_active_members(p_conversation_id);
  IF v_active + COALESCE(array_length(v_ids, 1), 0) > c_max_active_members THEN
    RAISE EXCEPTION 'Group member limit is %', c_max_active_members;
  END IF;

  FOREACH v_uid IN ARRAY v_ids
  LOOP
    SELECT m.left_at
    INTO v_left_at
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = v_uid;

    IF FOUND THEN
      UPDATE public.conversation_members m
      SET
        left_at = NULL,
        role = 'member',
        unread_count = 0,
        joined_at = now()
      WHERE m.conversation_id = p_conversation_id
        AND m.user_id = v_uid
        AND m.left_at IS NOT NULL;
    ELSE
      INSERT INTO public.conversation_members (
        conversation_id,
        user_id,
        role,
        unread_count,
        joined_at
      )
      VALUES (
        p_conversation_id,
        v_uid,
        'member',
        0,
        now()
      );
    END IF;

    v_added := array_append(v_added, v_uid);
  END LOOP;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'added_user_ids', to_jsonb(v_added),
    'member_count', public._count_active_members(p_conversation_id)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.addauth(text)
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$
DECLARE
	lockid alias for $1;
	okay boolean;
	myrec record;
BEGIN
	-- check to see if table exists
	--  if not, CREATE TEMP TABLE mylock (transid xid, lockcode text)
	okay := 'f';
	FOR myrec IN SELECT * FROM pg_class WHERE relname = 'temp_lock_have_table' LOOP
		okay := 't';
	END LOOP;
	IF (okay <> 't') THEN
		CREATE TEMP TABLE temp_lock_have_table (transid xid, lockcode text);
			-- this will only work from pgsql7.4 up
			-- ON COMMIT DELETE ROWS;
	END IF;

	--  INSERT INTO mylock VALUES ( $1)
--	EXECUTE 'INSERT INTO temp_lock_have_table VALUES ( '||
--		quote_literal(getTransactionID()) || ',' ||
--		quote_literal(lockid) ||')';

	INSERT INTO temp_lock_have_table VALUES (getTransactionID(), lockid);

	RETURN true::boolean;
END;
$function$;

CREATE OR REPLACE FUNCTION public.addgeometrycolumn(catalog_name character varying, schema_name character varying, table_name character varying, column_name character varying, new_srid_in integer, new_type character varying, new_dim integer, use_typmod boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	rec RECORD;
	sr varchar;
	real_schema name;
	sql text;
	new_srid integer;

BEGIN

	-- Verify geometry type
	IF (postgis_type_name(new_type,new_dim) IS NULL )
	THEN
		RAISE EXCEPTION 'Invalid type name "%(%)" - valid ones are:
	POINT, MULTIPOINT,
	LINESTRING, MULTILINESTRING,
	POLYGON, MULTIPOLYGON,
	CIRCULARSTRING, COMPOUNDCURVE, MULTICURVE,
	CURVEPOLYGON, MULTISURFACE,
	GEOMETRY, GEOMETRYCOLLECTION,
	POINTM, MULTIPOINTM,
	LINESTRINGM, MULTILINESTRINGM,
	POLYGONM, MULTIPOLYGONM,
	CIRCULARSTRINGM, COMPOUNDCURVEM, MULTICURVEM
	CURVEPOLYGONM, MULTISURFACEM, TRIANGLE, TRIANGLEM,
	POLYHEDRALSURFACE, POLYHEDRALSURFACEM, TIN, TINM
	or GEOMETRYCOLLECTIONM', new_type, new_dim;
		RETURN 'fail';
	END IF;

	-- Verify dimension
	IF ( (new_dim >4) OR (new_dim <2) ) THEN
		RAISE EXCEPTION 'invalid dimension';
		RETURN 'fail';
	END IF;

	IF ( (new_type LIKE '%M') AND (new_dim!=3) ) THEN
		RAISE EXCEPTION 'TypeM needs 3 dimensions';
		RETURN 'fail';
	END IF;

	-- Verify SRID
	IF ( new_srid_in > 0 ) THEN
		IF new_srid_in > 998999 THEN
			RAISE EXCEPTION 'AddGeometryColumn() - SRID must be <= %', 998999;
		END IF;
		new_srid := new_srid_in;
		SELECT SRID INTO sr FROM spatial_ref_sys WHERE SRID = new_srid;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'AddGeometryColumn() - invalid SRID';
			RETURN 'fail';
		END IF;
	ELSE
		new_srid := public.ST_SRID('POINT EMPTY'::public.geometry);
		IF ( new_srid_in != new_srid ) THEN
			RAISE NOTICE 'SRID value % converted to the officially unknown SRID value %', new_srid_in, new_srid;
		END IF;
	END IF;

	-- Verify schema
	IF ( schema_name IS NOT NULL AND schema_name != '' ) THEN
		sql := 'SELECT nspname FROM pg_namespace ' ||
			'WHERE text(nspname) = ' || quote_literal(schema_name) ||
			'LIMIT 1';
		RAISE DEBUG '%', sql;
		EXECUTE sql INTO real_schema;

		IF ( real_schema IS NULL ) THEN
			RAISE EXCEPTION 'Schema % is not a valid schemaname', quote_literal(schema_name);
			RETURN 'fail';
		END IF;
	END IF;

	IF ( real_schema IS NULL ) THEN
		RAISE DEBUG 'Detecting schema';
		sql := 'SELECT n.nspname AS schemaname ' ||
			'FROM pg_catalog.pg_class c ' ||
			  'JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace ' ||
			'WHERE c.relkind = ' || quote_literal('r') ||
			' AND n.nspname NOT IN (' || quote_literal('pg_catalog') || ', ' || quote_literal('pg_toast') || ')' ||
			' AND pg_catalog.pg_table_is_visible(c.oid)' ||
			' AND c.relname = ' || quote_literal(table_name);
		RAISE DEBUG '%', sql;
		EXECUTE sql INTO real_schema;

		IF ( real_schema IS NULL ) THEN
			RAISE EXCEPTION 'Table % does not occur in the search_path', quote_literal(table_name);
			RETURN 'fail';
		END IF;
	END IF;

	-- Add geometry column to table
	IF use_typmod THEN
		 sql := 'ALTER TABLE ' ||
			quote_ident(real_schema) || '.' || quote_ident(table_name)
			|| ' ADD COLUMN ' || quote_ident(column_name) ||
			' geometry(' || public.postgis_type_name(new_type, new_dim) || ', ' || new_srid::text || ')';
		RAISE DEBUG '%', sql;
	ELSE
		sql := 'ALTER TABLE ' ||
			quote_ident(real_schema) || '.' || quote_ident(table_name)
			|| ' ADD COLUMN ' || quote_ident(column_name) ||
			' geometry ';
		RAISE DEBUG '%', sql;
	END IF;
	EXECUTE sql;

	IF NOT use_typmod THEN
		-- Add table CHECKs
		sql := 'ALTER TABLE ' ||
			quote_ident(real_schema) || '.' || quote_ident(table_name)
			|| ' ADD CONSTRAINT '
			|| quote_ident('enforce_srid_' || column_name)
			|| ' CHECK (st_srid(' || quote_ident(column_name) ||
			') = ' || new_srid::text || ')' ;
		RAISE DEBUG '%', sql;
		EXECUTE sql;

		sql := 'ALTER TABLE ' ||
			quote_ident(real_schema) || '.' || quote_ident(table_name)
			|| ' ADD CONSTRAINT '
			|| quote_ident('enforce_dims_' || column_name)
			|| ' CHECK (st_ndims(' || quote_ident(column_name) ||
			') = ' || new_dim::text || ')' ;
		RAISE DEBUG '%', sql;
		EXECUTE sql;

		IF ( NOT (new_type = 'GEOMETRY')) THEN
			sql := 'ALTER TABLE ' ||
				quote_ident(real_schema) || '.' || quote_ident(table_name) || ' ADD CONSTRAINT ' ||
				quote_ident('enforce_geotype_' || column_name) ||
				' CHECK (GeometryType(' ||
				quote_ident(column_name) || ')=' ||
				quote_literal(new_type) || ' OR (' ||
				quote_ident(column_name) || ') is null)';
			RAISE DEBUG '%', sql;
			EXECUTE sql;
		END IF;
	END IF;

	RETURN
		real_schema || '.' ||
		table_name || '.' || column_name ||
		' SRID:' || new_srid::text ||
		' TYPE:' || new_type ||
		' DIMS:' || new_dim::text || ' ';
END;
$function$;

CREATE OR REPLACE FUNCTION public.addgeometrycolumn(schema_name character varying, table_name character varying, column_name character varying, new_srid integer, new_type character varying, new_dim integer, use_typmod boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 STABLE STRICT
AS $function$
DECLARE
	ret  text;
BEGIN
	SELECT public.AddGeometryColumn('',$1,$2,$3,$4,$5,$6,$7) into ret;
	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.addgeometrycolumn(table_name character varying, column_name character varying, new_srid integer, new_type character varying, new_dim integer, use_typmod boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	ret  text;
BEGIN
	SELECT public.AddGeometryColumn('','',$1,$2,$3,$4,$5, $6) into ret;
	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_post(p_post_id uuid)
 RETURNS TABLE(post_id uuid, author_id uuid, deleted boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor_user_id uuid := auth.uid();
  v_author_id uuid;
  v_post_type text;
  v_post_status text;
  v_caption_preview text;
begin
  if v_actor_user_id is null then
    raise exception 'Authentication required'
      using errcode = '28000';
  end if;

  if not exists (
    select 1
    from public.report_reviewers rr
    where rr.user_id = v_actor_user_id
  ) then
    raise exception 'Admin permission required'
      using errcode = '42501';
  end if;

  if p_post_id is null then
    raise exception 'Post id is required'
      using errcode = '22023';
  end if;

  select
    p.author_id,
    p.type::text,
    p.status::text,
    left(coalesce(p.caption, ''), 240)
  into
    v_author_id,
    v_post_type,
    v_post_status,
    v_caption_preview
  from public.posts p
  where p.id = p_post_id
  for update;

  if v_author_id is null then
    raise exception 'Post not found'
      using errcode = 'P0002';
  end if;

  insert into public.admin_post_action_audit (
    action,
    actor_user_id,
    target_post_id,
    old_author_id,
    new_author_id,
    metadata
  )
  values (
    'delete_post',
    v_actor_user_id,
    p_post_id,
    v_author_id,
    null,
    jsonb_build_object(
      'rpc', 'admin_delete_post',
      'deleted_post_id', p_post_id,
      'old_author_id', v_author_id,
      'post_type', v_post_type,
      'post_status', v_post_status,
      'caption_preview', v_caption_preview
    )
  );

  delete from public.posts p
  where p.id = p_post_id;

  return query
  select
    p_post_id,
    v_author_id,
    true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_post_for_edit(p_post_id uuid)
 RETURNS TABLE(post jsonb, activities jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor_user_id uuid := auth.uid();
begin
  if v_actor_user_id is null then
    raise exception 'Authentication required'
      using errcode = '28000';
  end if;

  if not exists (
    select 1
    from public.report_reviewers rr
    where rr.user_id = v_actor_user_id
  ) then
    raise exception 'Admin permission required'
      using errcode = '42501';
  end if;

  if p_post_id is null then
    raise exception 'Post id is required'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.posts p
    where p.id = p_post_id
  ) then
    raise exception 'Post not found'
      using errcode = 'P0002';
  end if;

  return query
  select
    to_jsonb(p) as post,
    coalesce(
      (
        select jsonb_agg(to_jsonb(a) order by a.order_idx)
        from public.activities a
        where a.post_id = p.id
      ),
      '[]'::jsonb
    ) as activities
  from public.posts p
  where p.id = p_post_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_republish_post(p_post_id uuid, p_payload jsonb)
 RETURNS TABLE(post_id uuid, author_id uuid, updated boolean)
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

  RETURN QUERY
  SELECT
    p_post_id,
    v_author_id,
    true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_transfer_post_ownership(p_post_id uuid, p_new_author_user_id uuid)
 RETURNS TABLE(post_id uuid, old_author_id uuid, new_author_id uuid, did_change boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor_user_id uuid := auth.uid();
  v_old_author_id uuid;
begin
  if v_actor_user_id is null then
    raise exception 'Authentication required'
      using errcode = '28000';
  end if;

  if not exists (
    select 1
    from public.report_reviewers rr
    where rr.user_id = v_actor_user_id
  ) then
    raise exception 'Admin permission required'
      using errcode = '42501';
  end if;

  if p_post_id is null then
    raise exception 'Post id is required'
      using errcode = '22023';
  end if;

  if p_new_author_user_id is null then
    raise exception 'New author user id is required'
      using errcode = '22023';
  end if;

  select p.author_id
  into v_old_author_id
  from public.posts p
  where p.id = p_post_id
  for update;

  if v_old_author_id is null then
    raise exception 'Post not found'
      using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.profiles pr
    where pr.user_id = p_new_author_user_id
      and pr.deleted_at is null
  ) then
    raise exception 'Target user profile not found or deleted'
      using errcode = 'P0002';
  end if;

  if v_old_author_id = p_new_author_user_id then
    return query
    select
      p_post_id,
      v_old_author_id,
      p_new_author_user_id,
      false;
    return;
  end if;

  update public.posts p
  set author_id = p_new_author_user_id,
      updated_at = now()
  where p.id = p_post_id;

  insert into public.admin_post_action_audit (
    action,
    actor_user_id,
    target_post_id,
    old_author_id,
    new_author_id,
    metadata
  )
  values (
    'transfer_ownership',
    v_actor_user_id,
    p_post_id,
    v_old_author_id,
    p_new_author_user_id,
    jsonb_build_object(
      'rpc', 'admin_transfer_post_ownership'
    )
  );

  return query
  select
    p_post_id,
    v_old_author_id,
    p_new_author_user_id,
    true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.app_update_config_set_audit_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  new.updated_at := now();

  if tg_op = 'UPDATE' then
    new.updated_by_user_id := auth.uid();
  elsif tg_op = 'INSERT' and auth.uid() is not null then
    new.updated_by_user_id := auth.uid();
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.assign_user_number()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    next_number INTEGER;
BEGIN
    -- Get the next user number by finding the highest existing number + 1
    SELECT COALESCE(MAX(user_number), 0) + 1 INTO next_number
    FROM profiles
    WHERE user_number IS NOT NULL;
    
    RETURN next_number;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attach_ready_post_media_on_post_publish()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.status, '') <> 'published' THEN
    RETURN NEW;
  END IF;

  UPDATE public.post_media pm
  SET post_id = NEW.id
  WHERE pm.publish_post_id = NEW.id
    AND pm.owner_user_id = NEW.author_id
    AND pm.post_id IS NULL
    AND pm.video_status IN ('processing', 'ready');

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.build_message_reply_snapshot(p_target messages)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_strip_nulls(
    jsonb_build_object(
      'v', 1,
      'message_id', p_target.id,
      'sender_user_id', p_target.sender_user_id,
      'message_kind', p_target.message_kind,
      'body_excerpt', CASE
        WHEN p_target.message_kind = 'text'
          THEN left(btrim(COALESCE(p_target.body, '')), 140)
        WHEN p_target.message_kind = 'match_context'
          AND length(btrim(COALESCE(p_target.body, ''))) > 0
          THEN left(btrim(p_target.body), 140)
        ELSE NULL
      END,
      'attachment_label', CASE p_target.message_kind
        WHEN 'image' THEN 'Photo'
        WHEN 'shared_post' THEN 'Shared post'
        WHEN 'match_context' THEN 'Match'
        ELSE NULL
      END
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_view_post(p_post_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_viewer_user_id uuid := auth.uid();
  v_viewer_profile_id uuid;
  v_post record;
  v_author_profile record;
  v_viewer_follows_author boolean := false;
  v_author_follows_viewer boolean := false;
begin
  select p.*
  into v_post
  from public.posts p
  where p.id = p_post_id;

  if not found then
    return false;
  end if;

  select pr.*
  into v_author_profile
  from public.profiles pr
  where pr.user_id = v_post.author_id
  limit 1;

  if not found then
    return false;
  end if;

  if v_author_profile.deleted_at is not null then
    return false;
  end if;

  if v_viewer_user_id is not null and v_post.author_id = v_viewer_user_id then
    return true;
  end if;

  if public.post_has_nonready_attached_video(p_post_id) then
    return false;
  end if;

  if coalesce(v_post.status::text, 'published') <> 'published' then
    return false;
  end if;

  if v_viewer_user_id is not null
     and public.users_are_blocked_pair(v_viewer_user_id, v_post.author_id) then
    return false;
  end if;

  if v_viewer_user_id is not null then
    select pr.id
    into v_viewer_profile_id
    from public.profiles pr
    where pr.user_id = v_viewer_user_id
    limit 1;
  end if;

  if v_viewer_profile_id is not null then

    select exists (
      select 1
      from public.follows f
      where f.follower_id = v_viewer_profile_id
        and f.following_id = v_author_profile.id
        and f.status = 'approved'
    )
    into v_viewer_follows_author;

    select exists (
      select 1
      from public.follows f
      where f.follower_id = v_author_profile.id
        and f.following_id = v_viewer_profile_id
        and f.status = 'approved'
    )
    into v_author_follows_viewer;
  end if;

  if coalesce(v_author_profile.is_private, false) = true
     and v_viewer_follows_author = false then
    return false;
  end if;

  if v_post.visibility is null
     or v_post.visibility::text in ('public', 'anonymous') then
    return true;
  end if;

  if v_post.visibility::text = 'followers' then
    return v_viewer_follows_author;
  end if;

  if v_post.visibility::text = 'friends' then
    return v_viewer_follows_author and v_author_follows_viewer;
  end if;

  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.can_view_post_as(p_viewer_user_id uuid, p_post_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_user_id uuid := p_viewer_user_id;
  v_viewer_profile_id uuid;
  v_post record;
  v_author_profile record;
  v_viewer_follows_author boolean := false;
  v_author_follows_viewer boolean := false;
BEGIN
  SELECT p.*
  INTO v_post
  FROM public.posts p
  WHERE p.id = p_post_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT pr.*
  INTO v_author_profile
  FROM public.profiles pr
  WHERE pr.user_id = v_post.author_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_author_profile.deleted_at IS NOT NULL THEN
    RETURN false;
  END IF;

  IF v_viewer_user_id IS NOT NULL AND v_post.author_id = v_viewer_user_id THEN
    RETURN true;
  END IF;

  IF public.post_has_nonready_attached_video(p_post_id) THEN
    RETURN false;
  END IF;

  IF coalesce(v_post.status::text, 'published') <> 'published' THEN
    RETURN false;
  END IF;

  IF v_viewer_user_id IS NOT NULL
     AND public.users_are_blocked_pair(v_viewer_user_id, v_post.author_id) THEN
    RETURN false;
  END IF;

  IF v_viewer_user_id IS NOT NULL THEN
    SELECT pr.id
    INTO v_viewer_profile_id
    FROM public.profiles pr
    WHERE pr.user_id = v_viewer_user_id
    LIMIT 1;
  END IF;

  IF v_viewer_profile_id IS NOT NULL THEN

    SELECT EXISTS (
      SELECT 1
      FROM public.follows f
      WHERE f.follower_id = v_viewer_profile_id
        AND f.following_id = v_author_profile.id
        AND f.status = 'approved'
    )
    INTO v_viewer_follows_author;

    SELECT EXISTS (
      SELECT 1
      FROM public.follows f
      WHERE f.follower_id = v_author_profile.id
        AND f.following_id = v_viewer_profile_id
        AND f.status = 'approved'
    )
    INTO v_author_follows_viewer;
  END IF;

  IF coalesce(v_author_profile.is_private, false) = true
     AND v_viewer_follows_author = false THEN
    RETURN false;
  END IF;

  IF v_post.visibility IS NULL
     OR v_post.visibility::text IN ('public', 'anonymous') THEN
    RETURN true;
  END IF;

  IF v_post.visibility::text = 'followers' THEN
    RETURN v_viewer_follows_author;
  END IF;

  IF v_post.visibility::text = 'friends' THEN
    RETURN v_viewer_follows_author AND v_author_follows_viewer;
  END IF;

  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_group_up(p_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing opportunity';
  END IF;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.id = p_opportunity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up not found';
  END IF;

  IF v_row.kind <> 'group_up' THEN
    RAISE EXCEPTION 'Not a Group Up';
  END IF;

  IF v_row.creator_id <> v_me THEN
    RAISE EXCEPTION 'Not the Group Up owner';
  END IF;

  IF v_row.status = 'active' THEN
    UPDATE public.social_opportunities
    SET status = 'closed',
        closed_at = now()
    WHERE id = p_opportunity_id
    RETURNING * INTO v_row;
  END IF;

  UPDATE public.group_up_requests r
  SET status = 'closed',
      resolved_at = COALESCE(r.resolved_at, now()),
      updated_at = now()
  WHERE r.opportunity_id = p_opportunity_id
    AND r.status = 'pending';

  RETURN jsonb_build_object(
    'opportunity', public._group_up_opportunity_json(v_row)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_open_plan(p_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing opportunity';
  END IF;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.id = p_opportunity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open Plan not found';
  END IF;

  IF v_row.kind <> 'open_plan' THEN
    RAISE EXCEPTION 'Not an Open Plan';
  END IF;

  IF v_row.creator_id <> v_me THEN
    RAISE EXCEPTION 'Not the Open Plan owner';
  END IF;

  IF v_row.status = 'active' THEN
    UPDATE public.social_opportunities
    SET status = 'closed',
        closed_at = now()
    WHERE id = p_opportunity_id
    RETURNING * INTO v_row;
  END IF;

  UPDATE public.open_plan_requests
  SET status = 'closed',
      resolved_at = COALESCE(resolved_at, now()),
      updated_at = now()
  WHERE opportunity_id = p_opportunity_id
    AND status = 'pending';

  RETURN jsonb_build_object(
    'opportunity', jsonb_build_object(
      'id', v_row.id,
      'source_post_id', v_row.source_post_id,
      'creator_id', v_row.creator_id,
      'status', v_row.status,
      'description', v_row.description,
      'occurs_at', v_row.occurs_at,
      'occurs_time_explicit', v_row.occurs_time_explicit,
      'discoverable_until', v_row.discoverable_until,
      'created_at', v_row.created_at,
      'closed_at', v_row.closed_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.checkauth(text, text, text)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
DECLARE
	schema text;
BEGIN
	IF NOT LongTransactionsEnabled() THEN
		RAISE EXCEPTION 'Long transaction support disabled, use EnableLongTransaction() to enable.';
	END IF;

	if ( $1 != '' ) THEN
		schema = $1;
	ELSE
		SELECT current_schema() into schema;
	END IF;

	-- TODO: check for an already existing trigger ?

	EXECUTE 'CREATE TRIGGER check_auth BEFORE UPDATE OR DELETE ON '
		|| quote_ident(schema) || '.' || quote_ident($2)
		||' FOR EACH ROW EXECUTE PROCEDURE CheckAuthTrigger('
		|| quote_literal($3) || ')';

	RETURN 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.checkauth(text, text)
 RETURNS integer
 LANGUAGE sql
AS $function$ SELECT CheckAuth('', $1, $2) $function$;

CREATE OR REPLACE FUNCTION public.claim_comment_push_outbox_batch(p_limit integer DEFAULT 25)
 RETURNS SETOF comment_push_outbox
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT o.id
    FROM public.comment_push_outbox o
    WHERE (
      o.status = 'pending'
      OR (
        o.status = 'processing'
        AND o.processing_at IS NOT NULL
        AND o.processing_at < now() - interval '5 minutes'
      )
    )
    ORDER BY o.created_at ASC
    LIMIT GREATEST(LEAST(COALESCE(p_limit, 25), 100), 1)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.comment_push_outbox o
  SET
    status = 'processing',
    processing_at = now(),
    attempts = o.attempts + 1,
    updated_at = now()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_dm_image_cleanup(p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit integer;
BEGIN
  PERFORM public.dm_image_require_service_role();
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 40), 1), 50);

  RETURN COALESCE(
    (
      SELECT jsonb_agg(row_to_json(t)::jsonb)
      FROM (
        SELECT target_kind, target_id, object_path
        FROM (
          SELECT
            'message'::text AS target_kind,
            o.message_id AS target_id,
            o.object_path,
            o.expires_at AS sort_at
          FROM public.dm_image_objects o
          WHERE o.expired_at IS NULL
            AND o.expires_at <= now()
          UNION ALL
          SELECT
            'reservation'::text,
            r.id,
            r.object_path,
            r.expires_at
          FROM public.dm_image_upload_reservations r
          WHERE r.status = 'pending'
            AND r.expires_at <= now()
          UNION ALL
          SELECT
            'reservation'::text,
            r.id,
            r.object_path,
            COALESCE(r.abandoned_at, r.created_at)
          FROM public.dm_image_upload_reservations r
          WHERE r.status = 'abandoned'
        ) queued
        ORDER BY sort_at
        LIMIT v_limit
      ) t
    ),
    '[]'::jsonb
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_dm_push_outbox_batch(p_limit integer DEFAULT 25)
 RETURNS SETOF dm_push_outbox
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  WITH claimable AS (
    SELECT o.id, o.recipient_user_id, o.conversation_id, o.created_at, o.status
    FROM public.dm_push_outbox o
    WHERE o.status = 'pending'
      OR (
        o.status = 'processing'
        AND o.processing_at IS NOT NULL
        AND o.processing_at < now() - interval '5 minutes'
      )
  ),
  latest_per_group AS (
    SELECT DISTINCT ON (c.recipient_user_id, c.conversation_id)
      c.id
    FROM claimable c
    ORDER BY c.recipient_user_id, c.conversation_id, c.created_at DESC
  ),
  supersede_targets AS (
    SELECT c.id
    FROM claimable c
    WHERE c.id NOT IN (SELECT id FROM latest_per_group)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.dm_push_outbox o
  SET
    status = 'superseded',
    last_error = 'superseded by newer message',
    processing_at = NULL,
    updated_at = now()
  FROM supersede_targets s
  WHERE o.id = s.id;

  RETURN QUERY
  WITH claimable AS (
    SELECT o.id, o.recipient_user_id, o.conversation_id, o.created_at, o.status, o.processing_at
    FROM public.dm_push_outbox o
    WHERE o.status = 'pending'
      OR (
        o.status = 'processing'
        AND o.processing_at IS NOT NULL
        AND o.processing_at < now() - interval '5 minutes'
      )
  ),
  latest_per_group AS (
    SELECT DISTINCT ON (c.recipient_user_id, c.conversation_id)
      c.id,
      c.created_at
    FROM claimable c
    ORDER BY c.recipient_user_id, c.conversation_id, c.created_at DESC
  ),
  picked AS (
    SELECT l.id
    FROM latest_per_group l
    JOIN public.dm_push_outbox o ON o.id = l.id
    ORDER BY l.created_at ASC
    LIMIT GREATEST(LEAST(COALESCE(p_limit, 25), 100), 1)
    FOR UPDATE OF o SKIP LOCKED
  )
  UPDATE public.dm_push_outbox o
  SET
    status = 'processing',
    processing_at = now(),
    attempts = o.attempts + 1,
    updated_at = now()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_edit_staging_gc_batch(p_limit integer DEFAULT 10)
 RETURNS TABLE(post_media_id uuid, bunny_video_id text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit integer;
BEGIN
  v_limit := GREATEST(LEAST(COALESCE(p_limit, 10), 25), 1);

  RETURN QUERY
  WITH picked AS (
    SELECT pm.id
    FROM public.post_media pm
    WHERE pm.kind = 'video'
      AND pm.post_id IS NULL
      AND pm.sort_order = 0
      AND pm.created_at < now() - interval '7 days'
      AND pm.video_status IN (
        'pending',
        'uploading',
        'processing',
        'ready',
        'failed'
      )
      AND EXISTS (
        SELECT 1
        FROM public.posts p
        WHERE p.id = pm.publish_post_id
          AND p.status = 'published'
      )
    ORDER BY pm.created_at ASC
    LIMIT v_limit
    FOR UPDATE OF pm SKIP LOCKED
  ),
  deleted AS (
    DELETE FROM public.post_media pm
    USING picked
    WHERE pm.id = picked.id
      AND pm.post_id IS NULL
      AND pm.sort_order = 0
      AND pm.kind = 'video'
    RETURNING pm.id, pm.bunny_video_id
  ),
  inserted AS (
    INSERT INTO public.edit_staging_gc_outbox (
      post_media_id,
      bunny_video_id,
      claimed_at,
      attempt_count,
      last_error,
      status
    )
    SELECT
      d.id,
      d.bunny_video_id,
      now(),
      0,
      NULL,
      'pending'
    FROM deleted d
    RETURNING
      edit_staging_gc_outbox.post_media_id,
      edit_staging_gc_outbox.bunny_video_id
  )
  SELECT i.post_media_id, i.bunny_video_id
  FROM inserted i;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_group_up_push_outbox_batch(p_limit integer DEFAULT 25)
 RETURNS SETOF group_up_push_outbox
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT o.id
    FROM public.group_up_push_outbox o
    WHERE (
      o.status = 'pending'
      OR (
        o.status = 'processing'
        AND o.processing_at IS NOT NULL
        AND o.processing_at < now() - interval '5 minutes'
      )
    )
    ORDER BY o.created_at ASC
    LIMIT GREATEST(LEAST(COALESCE(p_limit, 25), 100), 1)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.group_up_push_outbox o
  SET
    status = 'processing',
    processing_at = now(),
    attempts = o.attempts + 1,
    updated_at = now()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_open_plan_request_push_outbox_batch(p_limit integer DEFAULT 25)
 RETURNS SETOF open_plan_request_push_outbox
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT o.id
    FROM public.open_plan_request_push_outbox o
    WHERE (
      o.status = 'pending'
      OR (
        o.status = 'processing'
        AND o.processing_at IS NOT NULL
        AND o.processing_at < now() - interval '5 minutes'
      )
    )
    ORDER BY o.created_at ASC
    LIMIT GREATEST(LEAST(COALESCE(p_limit, 25), 100), 1)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.open_plan_request_push_outbox o
  SET
    status = 'processing',
    processing_at = now(),
    attempts = o.attempts + 1,
    updated_at = now()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_saved_event_reminder(p_user_id uuid, p_post_id uuid, p_occurrence_date date, p_reminder_kind text DEFAULT 'day_before'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.saved_event_reminder_sent (
    user_id,
    post_id,
    occurrence_date,
    reminder_kind,
    status,
    attempts
  )
  VALUES (
    p_user_id,
    p_post_id,
    p_occurrence_date,
    COALESCE(NULLIF(btrim(p_reminder_kind), ''), 'day_before'),
    'pending',
    1
  )
  ON CONFLICT (user_id, post_id, occurrence_date, reminder_kind) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  -- Retry stale pending (>10m) or failed (attempts < 5) rows only.
  UPDATE public.saved_event_reminder_sent r
  SET
    status = 'pending',
    attempts = r.attempts + 1,
    updated_at = now(),
    last_error = NULL
  WHERE r.user_id = p_user_id
    AND r.post_id = p_post_id
    AND r.occurrence_date = p_occurrence_date
    AND r.reminder_kind = COALESCE(NULLIF(btrim(p_reminder_kind), ''), 'day_before')
    AND (
      (r.status = 'pending' AND r.updated_at < now() - interval '10 minutes')
      OR (r.status = 'failed' AND r.attempts < 5)
    )
  RETURNING r.id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.clear_push_device_alert_channel_on_token_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.token IS DISTINCT FROM OLD.token THEN
    NEW.android_alert_channel := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.comment_notify_recipient_eligible(p_recipient_user_id uuid, p_actor_user_id uuid, p_post_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_recipient_user_id IS NULL
     OR p_actor_user_id IS NULL
     OR p_post_id IS NULL
     OR p_recipient_user_id = p_actor_user_id THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_recipient_user_id
      AND pr.deleted_at IS NULL
  ) THEN
    RETURN false;
  END IF;

  IF public.users_are_blocked_pair(p_recipient_user_id, p_actor_user_id) THEN
    RETURN false;
  END IF;

  IF NOT public.can_view_post_as(p_recipient_user_id, p_post_id) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.comment_push_delivery_state(p_comment_id uuid, p_recipient_user_id uuid, p_actor_user_id uuid, p_post_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_deleted boolean;
  v_comment_post uuid;
BEGIN
  IF p_comment_id IS NULL
     OR p_recipient_user_id IS NULL
     OR p_actor_user_id IS NULL
     OR p_post_id IS NULL THEN
    RETURN 'stale';
  END IF;

  SELECT
    COALESCE(c.is_deleted, false),
    c.post_id
  INTO
    v_deleted,
    v_comment_post
  FROM public.comments c
  WHERE c.id = p_comment_id;

  IF NOT FOUND THEN
    RETURN 'stale';
  END IF;

  IF v_deleted OR v_comment_post IS DISTINCT FROM p_post_id THEN
    RETURN 'stale';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.posts p
    WHERE p.id = p_post_id
  ) THEN
    RETURN 'stale';
  END IF;

  IF NOT public.comment_notify_recipient_eligible(
    p_recipient_user_id,
    p_actor_user_id,
    p_post_id
  ) THEN
    RETURN 'stale';
  END IF;

  RETURN 'current';
END;
$function$;

CREATE OR REPLACE FUNCTION public.comments_enforce_immutable_keys()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.author_id IS DISTINCT FROM OLD.author_id
     OR NEW.post_id IS DISTINCT FROM OLD.post_id
     OR NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    RAISE EXCEPTION 'Comment identity fields are immutable'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_dm_image_cleanup(p_message_ids uuid[], p_reservation_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_messages integer := 0;
  v_reservations integer := 0;
BEGIN
  PERFORM public.dm_image_require_service_role();

  UPDATE public.dm_image_objects o
  SET expired_at = now()
  WHERE o.message_id = ANY (COALESCE(p_message_ids, ARRAY[]::uuid[]))
    AND o.expired_at IS NULL
    AND o.expires_at <= now();
  GET DIAGNOSTICS v_messages = ROW_COUNT;

  UPDATE public.conversations c
  SET last_message_preview = 'Photo expired'
  FROM public.messages m
  WHERE m.id = ANY (COALESCE(p_message_ids, ARRAY[]::uuid[]))
    AND c.id = m.conversation_id
    AND c.last_message_sender_id = m.sender_user_id
    AND c.last_message_at = m.created_at
    AND c.last_message_preview = 'Photo';

  UPDATE public.dm_image_upload_reservations r
  SET
    status = 'abandoned',
    abandoned_at = COALESCE(r.abandoned_at, now()),
    updated_at = now()
  WHERE r.id = ANY (COALESCE(p_reservation_ids, ARRAY[]::uuid[]))
    AND r.status = 'pending'
    AND r.expires_at <= now();
  GET DIAGNOSTICS v_reservations = ROW_COUNT;

  -- Confirmed Storage removal only. A failed remove is absent from
  -- p_reservation_ids, so the row stays claimable after the token expires.
  -- The two-hour token can recreate the object, so a confirmed removal
  -- before that still leaves the abandoned row for the next run.
  DELETE FROM public.dm_image_upload_reservations r
  WHERE r.id = ANY (COALESCE(p_reservation_ids, ARRAY[]::uuid[]))
    AND r.status = 'abandoned'
    AND r.created_at <= now() - interval '2 hours';

  RETURN jsonb_build_object(
    'messages_expired', v_messages,
    'reservations_abandoned', v_reservations
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_pair_up_match(p_to_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_from public.social_opportunities%ROWTYPE;
  v_from_id uuid;
  v_to_id uuid;
  v_other uuid;
  v_low uuid;
  v_high uuid;
  v_conv_id uuid;
  v_created boolean := false;
  v_has_outgoing boolean := false;
  v_has_incoming boolean := false;
  v_prior_match_msg uuid;
  v_match_msg_id uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = p_to_opportunity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target opportunity not found';
  END IF;

  -- Closed or expired rows stay rejected. Window is checked after interests.
  IF v_to.kind <> 'pair_up'
     OR v_to.status <> 'active' THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_to.creator_id = v_me THEN
    RAISE EXCEPTION 'Cannot complete a match with yourself';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_to.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = v_to.source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not in pool';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_to.creator_id) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  v_from_id := v_from.id;
  v_to_id := v_to.id;

  PERFORM o.id
  FROM public.social_opportunities o
  WHERE o.id IN (v_from_id, v_to_id)
  ORDER BY o.id
  FOR UPDATE;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.id = v_from_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = v_to_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_from.kind <> 'pair_up'
     OR v_from.status <> 'active'
     OR v_from.creator_id <> v_me
     OR v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.creator_id = v_me
     OR v_from.source_post_id <> v_to.source_post_id
     OR public.users_are_blocked_pair(v_me, v_to.creator_id) THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_to.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_from_id
      AND i.to_opportunity_id = v_to_id
  )
  INTO v_has_outgoing;

  SELECT EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_to_id
      AND i.to_opportunity_id = v_from_id
  )
  INTO v_has_incoming;

  -- Already-mutual pairs may finish after source end or discoverable_until.
  -- New non-mutual completes still require the live window and source gate.
  IF v_has_outgoing AND v_has_incoming THEN
    NULL;
  ELSE
    IF v_from.discoverable_until <= now()
       OR v_to.discoverable_until <= now()
       OR NOT public.people_source_is_eligible(v_to.source_post_id) THEN
      RAISE EXCEPTION 'Target is not an active Pair Up';
    END IF;
    RAISE EXCEPTION 'Not a mutual Pair Up';
  END IF;

  v_other := v_to.creator_id;

  IF v_me < v_other THEN
    v_low := v_me;
    v_high := v_other;
  ELSE
    v_low := v_other;
    v_high := v_me;
  END IF;

  INSERT INTO public.conversations (
    kind,
    created_by,
    direct_user_low,
    direct_user_high
  )
  VALUES (
    'direct',
    v_me,
    v_low,
    v_high
  )
  ON CONFLICT (direct_user_low, direct_user_high) DO NOTHING
  RETURNING id INTO v_conv_id;

  IF v_conv_id IS NOT NULL THEN
    v_created := true;
  ELSE
    SELECT c.id
    INTO v_conv_id
    FROM public.conversations c
    WHERE c.kind = 'direct'
      AND c.direct_user_low = v_low
      AND c.direct_user_high = v_high;

    IF v_conv_id IS NULL THEN
      RAISE EXCEPTION 'Failed to resolve direct conversation';
    END IF;
  END IF;

  INSERT INTO public.conversation_members (conversation_id, user_id)
  VALUES (v_conv_id, v_me)
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET left_at = NULL;

  INSERT INTO public.conversation_members (conversation_id, user_id)
  VALUES (v_conv_id, v_other)
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET left_at = NULL;

  PERFORM public.dm_grant_direct_access(v_me, v_other, 'full', 'pair_up', NULL, NULL);
  PERFORM public.dm_grant_direct_access(v_other, v_me, 'full', 'pair_up', NULL, NULL);

  SELECT m.id
  INTO v_prior_match_msg
  FROM public.messages m
  WHERE m.conversation_id = v_conv_id
    AND m.message_kind = 'match_context'
    AND m.reference_type = 'pair_up_match'
    AND m.reference_id = v_from.source_post_id
  LIMIT 1;

  PERFORM public.insert_match_context_message(
    v_conv_id,
    v_me,
    'pair_up_match',
    v_from.source_post_id,
    v_from.source_post_id,
    NULL,
    'You matched through P2P'
  );

  IF v_prior_match_msg IS NULL THEN
    SELECT m.id
    INTO v_match_msg_id
    FROM public.messages m
    WHERE m.conversation_id = v_conv_id
      AND m.message_kind = 'match_context'
      AND m.reference_type = 'pair_up_match'
      AND m.reference_id = v_from.source_post_id
    LIMIT 1;

    IF v_match_msg_id IS NOT NULL THEN
      PERFORM public.notify_duo_match_recipient(
        v_conv_id,
        v_match_msg_id,
        v_me,
        v_other
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'conversation_id', v_conv_id,
    'other_user_id', v_other,
    'source_post_id', v_from.source_post_id,
    'created', v_created
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.connect_discover_pair_up(p_to_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_target_creator uuid;
  v_source_post_id uuid;
  v_viewer_discover boolean;
  v_target_discover boolean;
  v_join jsonb;
  v_express jsonb;
  v_opportunity jsonb;
  v_interest_from uuid;
  v_interest_to uuid;
  v_stamped integer := 0;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = p_to_opportunity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target opportunity not found';
  END IF;

  IF v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_to.creator_id = v_me THEN
    RAISE EXCEPTION 'Cannot connect with yourself';
  END IF;

  v_target_creator := v_to.creator_id;
  v_source_post_id := v_to.source_post_id;

  PERFORM pr.user_id
  FROM public.profiles pr
  WHERE pr.user_id IN (v_me, v_target_creator)
  ORDER BY pr.user_id
  FOR UPDATE;

  SELECT pr.p2p_discover_enabled
  INTO v_viewer_discover
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  IF NOT FOUND OR v_viewer_discover IS NOT TRUE THEN
    RAISE EXCEPTION 'Discover is not enabled';
  END IF;

  SELECT pr.p2p_discover_enabled
  INTO v_target_discover
  FROM public.profiles pr
  WHERE pr.user_id = v_target_creator
    AND pr.deleted_at IS NULL;

  IF NOT FOUND OR v_target_discover IS NOT TRUE THEN
    RAISE EXCEPTION 'Target is not available in Discover';
  END IF;

  IF NOT public.people_source_is_eligible(v_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_target_creator) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  v_join := public.join_pair_up(v_source_post_id, NULL);
  v_opportunity := v_join -> 'opportunity';

  IF v_opportunity IS NULL OR jsonb_typeof(v_opportunity) = 'null' THEN
    RAISE EXCEPTION 'Join failed';
  END IF;

  v_express := public.express_pair_up_interest(p_to_opportunity_id);
  v_interest_from := NULLIF(v_express ->> 'from_opportunity_id', '')::uuid;
  v_interest_to := NULLIF(v_express ->> 'to_opportunity_id', '')::uuid;

  IF v_interest_from IS NULL OR v_interest_to IS DISTINCT FROM p_to_opportunity_id THEN
    RAISE EXCEPTION 'Discover interest was not recorded';
  END IF;

  UPDATE public.social_opportunity_interests AS interest
  SET discover_sourced = true
  WHERE interest.from_opportunity_id = v_interest_from
    AND interest.to_opportunity_id = v_interest_to;

  GET DIAGNOSTICS v_stamped = ROW_COUNT;
  IF v_stamped <> 1 THEN
    RAISE EXCEPTION 'Discover interest was not recorded';
  END IF;

  INSERT INTO public.discover_pair_up_candidate_pins (
    viewer_id,
    to_opportunity_id
  )
  VALUES (v_me, p_to_opportunity_id)
  ON CONFLICT (viewer_id, to_opportunity_id) DO NOTHING;

  RETURN jsonb_build_object(
    'opportunity', v_opportunity,
    'from_opportunity_id', v_express ->> 'from_opportunity_id',
    'to_opportunity_id', v_express ->> 'to_opportunity_id',
    'matched', COALESCE((v_express ->> 'matched')::boolean, false)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.connect_profile_pair_up(p_to_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_target_creator uuid;
  v_source_post_id uuid;
  v_target_discover boolean;
  v_mine_id uuid;
  v_join jsonb;
  v_express jsonb;
  v_opportunity jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = p_to_opportunity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target opportunity not found';
  END IF;

  IF v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_to.creator_id = v_me THEN
    RAISE EXCEPTION 'Cannot connect with yourself';
  END IF;

  v_target_creator := v_to.creator_id;
  v_source_post_id := v_to.source_post_id;

  -- Lock profiles to serialize Discover OFF / deletion races on the *target*
  -- (viewer Discover is intentionally not required for Profile Connect).
  PERFORM pr.user_id
  FROM public.profiles pr
  WHERE pr.user_id IN (v_me, v_target_creator)
  ORDER BY pr.user_id
  FOR UPDATE;

  SELECT pr.p2p_discover_enabled
  INTO v_target_discover
  FROM public.profiles pr
  WHERE pr.user_id = v_target_creator
    AND pr.deleted_at IS NULL;

  -- Profile opportunities only exist while target discoverability is ON.
  IF NOT FOUND OR v_target_discover IS NOT TRUE THEN
    RAISE EXCEPTION 'Target is not available on Profile';
  END IF;

  IF NOT public.people_source_is_eligible(v_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_target_creator) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  SELECT mine.id
  INTO v_mine_id
  FROM public.social_opportunities mine
  WHERE mine.kind = 'pair_up'
    AND mine.status = 'active'
    AND mine.discoverable_until > now()
    AND mine.creator_id = v_me
    AND mine.source_post_id = v_source_post_id
  LIMIT 1;

  IF v_mine_id IS NULL THEN
    v_join := public.join_pair_up(v_source_post_id, NULL);
    v_opportunity := v_join -> 'opportunity';
    IF v_opportunity IS NULL OR jsonb_typeof(v_opportunity) = 'null' THEN
      RAISE EXCEPTION 'Join failed';
    END IF;
  ELSE
    v_opportunity := (
      SELECT jsonb_build_object(
        'id', mine.id,
        'source_post_id', mine.source_post_id,
        'status', mine.status,
        'description', mine.description,
        'discoverable_until', mine.discoverable_until,
        'created_at', mine.created_at
      )
      FROM public.social_opportunities mine
      WHERE mine.id = v_mine_id
    );
  END IF;

  v_express := public.express_pair_up_interest(p_to_opportunity_id);

  RETURN jsonb_build_object(
    'opportunity', v_opportunity,
    'from_opportunity_id', v_express ->> 'from_opportunity_id',
    'to_opportunity_id', v_express ->> 'to_opportunity_id',
    'matched', COALESCE((v_express ->> 'matched')::boolean, false)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.contains_2d(geometry, box2df)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 1
AS $function$SELECT $2 OPERATOR(public.@) $1;$function$;

CREATE OR REPLACE FUNCTION public.count_edit_staging_gc_candidates()
 RETURNS TABLE(candidate_count bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT count(*)::bigint AS candidate_count
  FROM public.post_media pm
  WHERE pm.kind = 'video'
    AND pm.post_id IS NULL
    AND pm.sort_order = 0
    AND pm.created_at < now() - interval '7 days'
    AND pm.video_status IN (
      'pending',
      'uploading',
      'processing',
      'ready',
      'failed'
    )
    AND EXISTS (
      SELECT 1
      FROM public.posts p
      WHERE p.id = pm.publish_post_id
        AND p.status = 'published'
    );
$function$;

CREATE OR REPLACE FUNCTION public.create_group_conversation(p_title text, p_member_user_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_active_members integer := 200;
  v_me uuid := auth.uid();
  v_title text;
  v_ids uuid[];
  v_conv_id uuid;
  v_uid uuid;
  v_count integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_title := public._normalize_group_title(p_title);

  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), ARRAY[]::uuid[])
  INTO v_ids
  FROM unnest(COALESCE(p_member_user_ids, ARRAY[]::uuid[])) AS x
  WHERE x IS NOT NULL
    AND x <> v_me;

  IF COALESCE(array_length(v_ids, 1), 0) < 2 THEN
    RAISE EXCEPTION 'Group requires at least 2 other members';
  END IF;

  IF 1 + COALESCE(array_length(v_ids, 1), 0) > c_max_active_members THEN
    RAISE EXCEPTION 'Group member limit is %', c_max_active_members;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_ids) AS u(uid)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE pr.user_id = u.uid
        AND pr.deleted_at IS NULL
    )
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_ids) AS u(uid)
    WHERE public.users_are_blocked_pair(v_me, u.uid)
  ) THEN
    RAISE EXCEPTION 'Cannot include blocked users in this group';
  END IF;

  INSERT INTO public.conversations (kind, title, created_by)
  VALUES ('group', v_title, v_me)
  RETURNING id INTO v_conv_id;

  INSERT INTO public.conversation_members (
    conversation_id,
    user_id,
    role,
    unread_count,
    joined_at
  )
  VALUES (
    v_conv_id,
    v_me,
    'admin',
    0,
    now()
  );

  FOREACH v_uid IN ARRAY v_ids
  LOOP
    INSERT INTO public.conversation_members (
      conversation_id,
      user_id,
      role,
      unread_count,
      joined_at
    )
    VALUES (
      v_conv_id,
      v_uid,
      'member',
      0,
      now()
    );
  END LOOP;

  v_count := public._count_active_members(v_conv_id);

  RETURN jsonb_build_object(
    'conversation_id', v_conv_id,
    'kind', 'group',
    'title', v_title,
    'member_count', v_count,
    'created', true
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_group_up(p_source_post_id uuid, p_title text, p_description text, p_occurs_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_occurs_time_explicit boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_description_max integer := 200;
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_title text;
  v_description text;
  v_conv_id uuid;
  v_stale_id uuid;
  v_discoverable_until timestamptz;
  v_time_explicit boolean;
  v_dissolved_at timestamptz;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF p_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing source post';
  END IF;

  IF NOT public.group_up_source_is_eligible(p_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  v_title := public._normalize_group_title(p_title);

  v_description := NULLIF(btrim(p_description), '');
  IF v_description IS NULL THEN
    RAISE EXCEPTION 'Description required';
  END IF;
  IF char_length(v_description) > c_description_max THEN
    RAISE EXCEPTION 'Description too long';
  END IF;

  IF p_occurs_at IS NOT NULL AND p_occurs_at <= now() THEN
    RAISE EXCEPTION 'Group Up time must be in the future';
  END IF;

  v_time_explicit :=
    CASE
      WHEN p_occurs_at IS NULL THEN true
      ELSE COALESCE(p_occurs_time_explicit, true)
    END;

  v_discoverable_until :=
    CASE
      WHEN p_occurs_at IS NULL THEN now() + interval '14 days'
      ELSE LEAST(now() + interval '14 days', p_occurs_at)
    END;

  PERFORM pg_advisory_xact_lock(
    hashtext('group_up_create'),
    hashtext(v_me::text || ':' || p_source_post_id::text)
  );

  PERFORM 1
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'group_up'
  FOR UPDATE;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'group_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  IF FOUND THEN
    SELECT c.dissolved_at
    INTO v_dissolved_at
    FROM public.conversations c
    WHERE c.id = v_row.conversation_id;

    IF v_dissolved_at IS NULL THEN
      RETURN jsonb_build_object(
        'opportunity', public._group_up_opportunity_json(v_row)
      );
    END IF;

    PERFORM public._lock_active_group_ups_for_conversation(
      v_row.conversation_id,
      v_me
    );
    PERFORM public._close_active_group_ups_for_conversation(
      v_row.conversation_id,
      now(),
      v_me
    );
  END IF;

  FOR v_stale_id IN
    UPDATE public.social_opportunities o
    SET status = 'expired',
        closed_at = now()
    WHERE o.creator_id = v_me
      AND o.source_post_id = p_source_post_id
      AND o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until <= now()
    RETURNING o.id
  LOOP
    UPDATE public.group_up_requests r
    SET status = 'closed',
        resolved_at = COALESCE(r.resolved_at, now()),
        updated_at = now()
    WHERE r.opportunity_id = v_stale_id
      AND r.status = 'pending';
  END LOOP;

  SELECT o.conversation_id
  INTO v_conv_id
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'group_up'
    AND o.conversation_id IS NOT NULL
  ORDER BY o.created_at DESC
  LIMIT 1;

  IF v_conv_id IS NOT NULL THEN
    SELECT c.dissolved_at
    INTO v_dissolved_at
    FROM public.conversations c
    WHERE c.id = v_conv_id;

    IF v_dissolved_at IS NOT NULL THEN
      v_conv_id := NULL;
    END IF;
  END IF;

  IF v_conv_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.conversation_members m
       WHERE m.conversation_id = v_conv_id
         AND m.user_id = v_me
         AND m.left_at IS NULL
     ) THEN
    v_conv_id := NULL;
  END IF;

  IF v_conv_id IS NULL THEN
    v_conv_id := public._create_host_only_group_conversation(
      v_me,
      v_title,
      v_description
    );
  END IF;

  BEGIN
    INSERT INTO public.social_opportunities (
      kind,
      source_post_id,
      creator_id,
      conversation_id,
      status,
      description,
      occurs_at,
      occurs_time_explicit,
      discoverable_until
    )
    VALUES (
      'group_up',
      p_source_post_id,
      v_me,
      v_conv_id,
      'active',
      v_description,
      p_occurs_at,
      v_time_explicit,
      v_discoverable_until
    )
    RETURNING * INTO v_row;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT *
      INTO v_row
      FROM public.social_opportunities o
      WHERE o.creator_id = v_me
        AND o.source_post_id = p_source_post_id
        AND o.kind = 'group_up'
        AND o.status = 'active'
        AND o.discoverable_until > now()
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE;
      END IF;
  END;

  RETURN jsonb_build_object(
    'opportunity', public._group_up_opportunity_json(v_row)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_invite_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.notifications (
    user_id,
    actor_id,
    type,
    entity_type,
    entity_id,
    additional_data,
    is_read,
    created_at
  ) VALUES (
    NEW.invitee_id,
    NEW.inviter_id,
    'invite',
    'post',
    NEW.post_id,
    (
      jsonb_build_object(
        'post_id', NEW.post_id,
        'invite_id', NEW.id,
        'post_type', (
          SELECT p.type FROM public.posts p WHERE p.id = NEW.post_id
        ),
        'post_caption', (
          SELECT p.caption FROM public.posts p WHERE p.id = NEW.post_id
        )
      )
      || CASE
        WHEN NEW.note IS NOT NULL AND btrim(NEW.note) <> '' THEN
          jsonb_build_object('invite_note', left(btrim(NEW.note), 200))
        ELSE '{}'::jsonb
      END
      || CASE
        WHEN NEW.thread_id IS NOT NULL THEN
          jsonb_build_object(
            'thread_id', NEW.thread_id,
            'thread_kind', (
              SELECT t.thread_kind
              FROM public.invite_threads t
              WHERE t.id = NEW.thread_id
            )
          )
        ELSE '{}'::jsonb
      END
    ),
    false,
    NOW()
  );
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_invite_status_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    -- Only create notification if status changed to accepted or declined
    IF OLD.status != NEW.status AND NEW.status IN ('accepted', 'declined') THEN
        -- Create notification for the inviter about the status change
        INSERT INTO notifications (
            user_id,
            actor_id,
            type,
            entity_type,
            entity_id,
            additional_data,
            is_read,
            created_at
        ) VALUES (
            NEW.inviter_id,  -- The person who sent the invite
            NEW.invitee_id,  -- The person who responded
            'rsvp',  -- Use rsvp type for accepted/declined responses
            'post',
            NEW.post_id,
            jsonb_build_object(
                'post_id', NEW.post_id,
                'invite_id', NEW.id,
                'status', NEW.status,
                'post_type', (
                    SELECT type FROM posts WHERE id = NEW.post_id
                ),
                'post_caption', (
                    SELECT caption FROM posts WHERE id = NEW.post_id
                )
            ),
            false,
            NOW()
        );
    END IF;
    
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_invite_thread_with_invites(p_post_id uuid, p_invitee_ids uuid[], p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid;
  v_normalized_note text;
  v_input_len integer;
  v_distinct uuid[];
  v_self uuid;
  v_pass1 uuid[];
  v_skipped_self uuid[];
  v_pass2 uuid[];
  v_skipped_blocked uuid[];
  v_already uuid[];
  v_new uuid[];
  v_new_len integer;
  v_thread_kind text;
  v_expires_at timestamptz;
  v_inv_q smallint;
  v_invitee_q smallint;
  v_max_body_length smallint := 400;
  v_thread_id uuid;
  v_inserted_ids uuid[];
  v_note_included boolean;
BEGIN
  v_uid := auth.uid();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated'
      USING ERRCODE = '28000',
            HINT = 'User must be signed in';
  END IF;

  v_input_len := COALESCE(cardinality(p_invitee_ids), 0);

  IF v_input_len > 2000 THEN
    RAISE EXCEPTION 'invitee_list_too_large'
      USING ERRCODE = '22023',
            HINT = 'At most 2000 invitee ids per request';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.posts p
    WHERE p.id = p_post_id
  ) THEN
    RAISE EXCEPTION 'post_not_found'
      USING ERRCODE = 'P0001',
            DETAIL = format('No post with id %s', p_post_id);
  END IF;

  -- Invite notes stay capped at 200. Do not change this.
  v_normalized_note := NULLIF(left(btrim(COALESCE(p_note, '')), 200), '');
  v_note_included := (v_normalized_note IS NOT NULL);

  SELECT COALESCE(
           array_agg(DISTINCT u ORDER BY u),
           ARRAY[]::uuid[]
         )
  INTO v_distinct
  FROM unnest(COALESCE(p_invitee_ids, ARRAY[]::uuid[])) AS u(u)
  WHERE u IS NOT NULL;

  v_self := v_uid;

  SELECT COALESCE(array_agg(u ORDER BY u), ARRAY[]::uuid[])
  INTO v_skipped_self
  FROM unnest(v_distinct) AS u(u)
  WHERE u = v_self;

  SELECT COALESCE(array_agg(u ORDER BY u), ARRAY[]::uuid[])
  INTO v_pass1
  FROM unnest(v_distinct) AS u(u)
  WHERE u <> v_self;

  SELECT COALESCE(array_agg(u ORDER BY u), ARRAY[]::uuid[])
  INTO v_skipped_blocked
  FROM unnest(v_pass1) AS u(u)
  WHERE COALESCE(public.users_are_blocked_pair(v_uid, u), false);

  SELECT COALESCE(array_agg(u ORDER BY u), ARRAY[]::uuid[])
  INTO v_pass2
  FROM unnest(v_pass1) AS u(u)
  WHERE NOT COALESCE(public.users_are_blocked_pair(v_uid, u), false);

  SELECT COALESCE(array_agg(u ORDER BY u), ARRAY[]::uuid[])
  INTO v_already
  FROM unnest(v_pass2) AS u(u)
  WHERE EXISTS (
    SELECT 1
    FROM public.invites i
    WHERE i.post_id = p_post_id
      AND i.inviter_id = v_uid
      AND i.invitee_id = u
  );

  SELECT COALESCE(array_agg(u ORDER BY u), ARRAY[]::uuid[])
  INTO v_new
  FROM unnest(v_pass2) AS u(u)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.invites i
    WHERE i.post_id = p_post_id
      AND i.inviter_id = v_uid
      AND i.invitee_id = u
  );

  v_new_len := COALESCE(array_length(v_new, 1), 0);

  IF v_new_len = 0 THEN
    RETURN jsonb_build_object(
      'thread_id', NULL,
      'thread_kind', NULL,
      'inserted_invite_ids', '[]'::jsonb,
      'inserted_invitee_ids', '[]'::jsonb,
      'already_invited_invitee_ids', to_jsonb(v_already),
      'skipped_self_invitee_ids', to_jsonb(v_skipped_self),
      'skipped_blocked_invitee_ids', to_jsonb(v_skipped_blocked),
      'effective_recipient_count', 0,
      'note_was_included', v_note_included
    );
  END IF;

  IF v_new_len = 1 THEN
    v_thread_kind := 'personal';
  ELSIF v_new_len <= 10 THEN
    v_thread_kind := 'group';
  ELSE
    v_thread_kind := 'announcement';
  END IF;

  IF v_thread_kind IN ('personal', 'group') THEN
    v_expires_at := now() + interval '48 hours';
  ELSE
    v_expires_at := NULL;
  END IF;

  IF v_thread_kind = 'personal' THEN
    v_inv_q := 8;
    v_invitee_q := 8;
  ELSIF v_thread_kind = 'group' THEN
    v_inv_q := 8;
    v_invitee_q := 8;
  ELSE
    v_inv_q := 0;
    v_invitee_q := 0;
  END IF;

  INSERT INTO public.invite_threads (
    post_id,
    inviter_user_id,
    thread_kind,
    expires_at,
    inviter_message_quota,
    invitee_message_quota,
    max_body_length
  ) VALUES (
    p_post_id,
    v_uid,
    v_thread_kind,
    v_expires_at,
    v_inv_q,
    v_invitee_q,
    v_max_body_length
  )
  RETURNING id INTO v_thread_id;

  WITH ordered AS (
    SELECT nu
    FROM unnest(v_new) AS nu(nu)
    ORDER BY nu
  ),
  ins AS (
    INSERT INTO public.invites (
      post_id,
      inviter_id,
      invitee_id,
      note,
      thread_id
    )
    SELECT
      p_post_id,
      v_uid,
      o.nu,
      v_normalized_note,
      v_thread_id
    FROM ordered o
    RETURNING id, invitee_id
  )
  SELECT COALESCE(array_agg(id ORDER BY invitee_id), ARRAY[]::uuid[])
  INTO v_inserted_ids
  FROM ins;

  RETURN jsonb_build_object(
    'thread_id', v_thread_id,
    'thread_kind', v_thread_kind,
    'inserted_invite_ids', to_jsonb(v_inserted_ids),
    'inserted_invitee_ids', to_jsonb(v_new),
    'already_invited_invitee_ids', to_jsonb(v_already),
    'skipped_self_invitee_ids', to_jsonb(v_skipped_self),
    'skipped_blocked_invitee_ids', to_jsonb(v_skipped_blocked),
    'effective_recipient_count', v_new_len,
    'note_was_included', v_note_included
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_notification(p_user_id uuid, p_actor_id uuid, p_type text, p_entity_type text, p_entity_id uuid, p_additional_data jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status text;
  v_follower uuid;
  v_following uuid;
  v_follower_user uuid;
  v_following_user uuid;
  v_key_count integer;
begin
  if p_user_id is null
     or not exists (
       select 1
       from auth.users u
       where u.id = p_user_id
     ) then
    return null;
  end if;

  if p_user_id = p_actor_id then
    return null;
  end if;

  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_type is distinct from 'follow'
     or p_entity_type is distinct from 'post'
     or p_additional_data is null
     or jsonb_typeof(p_additional_data) is distinct from 'object' then
    raise exception 'notification not permitted' using errcode = '42501';
  end if;

  select count(*) into v_key_count from jsonb_object_keys(p_additional_data);
  if v_key_count <> 3
     or not (
       p_additional_data ? 'follow_request_status'
       and p_additional_data ? 'follower_profile_id'
       and p_additional_data ? 'following_profile_id'
     ) then
    raise exception 'notification not permitted' using errcode = '42501';
  end if;

  begin
    v_status := p_additional_data->>'follow_request_status';
    v_follower := (p_additional_data->>'follower_profile_id')::uuid;
    v_following := (p_additional_data->>'following_profile_id')::uuid;
  exception
    when invalid_text_representation then
      raise exception 'notification not permitted' using errcode = '42501';
  end;

  if v_status not in ('pending', 'approved', 'declined') then
    raise exception 'notification not permitted' using errcode = '42501';
  end if;

  select user_id into v_follower_user
  from public.profiles
  where id = v_follower;

  select user_id into v_following_user
  from public.profiles
  where id = v_following;

  if v_follower_user is null or v_following_user is null then
    raise exception 'notification not permitted' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.follows f
    where f.follower_id = v_follower
      and f.following_id = v_following
      and f.status = v_status
  ) then
    raise exception 'notification not permitted' using errcode = '42501';
  end if;

  if v_status = 'pending'
     and auth.uid() = v_follower_user
     and p_actor_id = v_follower_user
     and p_user_id = v_following_user
     and p_entity_id = v_follower then
    null;
  elsif v_status = 'pending'
     and auth.uid() = v_follower_user
     and p_actor_id = v_following_user
     and p_user_id = v_follower_user
     and p_entity_id = v_following then
    null;
  elsif v_status in ('approved', 'declined')
     and auth.uid() = v_following_user
     and p_actor_id = v_following_user
     and p_user_id = v_follower_user
     and p_entity_id = v_following then
    null;
  else
    raise exception 'notification not permitted' using errcode = '42501';
  end if;

  return public.create_notification_internal(
    p_user_id,
    p_actor_id,
    p_type,
    p_entity_type,
    p_entity_id,
    p_additional_data
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_notification_internal(p_user_id uuid, p_actor_id uuid, p_type text, p_entity_type text, p_entity_id uuid, p_additional_data jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  notification_id uuid;
begin
  if p_user_id is null
     or not exists (
       select 1
       from auth.users u
       where u.id = p_user_id
     ) then
    return null;
  end if;

  if p_user_id = p_actor_id then
    return null;
  end if;

  insert into public.notifications (
    user_id,
    actor_id,
    type,
    entity_type,
    entity_id,
    additional_data
  )
  values (
    p_user_id,
    p_actor_id,
    p_type,
    p_entity_type,
    p_entity_id,
    coalesce(p_additional_data, '{}'::jsonb)
  )
  returning id into notification_id;

  return notification_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_open_plan(p_source_post_id uuid, p_occurs_at timestamp with time zone, p_description text DEFAULT NULL::text, p_occurs_time_explicit boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_description text;
  v_until timestamptz;
  v_time_explicit boolean := COALESCE(p_occurs_time_explicit, true);
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF p_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing source post';
  END IF;

  IF p_occurs_at IS NULL THEN
    RAISE EXCEPTION 'Missing occurs_at';
  END IF;

  IF p_occurs_at <= now() THEN
    RAISE EXCEPTION 'occurs_at must be in the future';
  END IF;

  IF NOT public.open_plan_source_is_eligible(p_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  v_description := NULLIF(btrim(p_description), '');

  -- Reuse user-facing active Open Plan (no silent overwrite).
  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'open_plan'
    AND o.status = 'active'
    AND o.discoverable_until > now()
    AND o.occurs_at > now()
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'opportunity', jsonb_build_object(
        'id', v_row.id,
        'source_post_id', v_row.source_post_id,
        'creator_id', v_row.creator_id,
        'status', v_row.status,
        'description', v_row.description,
        'occurs_at', v_row.occurs_at,
        'occurs_time_explicit', v_row.occurs_time_explicit,
        'discoverable_until', v_row.discoverable_until,
        'created_at', v_row.created_at,
        'closed_at', v_row.closed_at
      )
    );
  END IF;

  -- Expire stale active rows (past window or past meetup) before insert.
  UPDATE public.social_opportunities
  SET status = 'expired',
      closed_at = now()
  WHERE creator_id = v_me
    AND source_post_id = p_source_post_id
    AND kind = 'open_plan'
    AND status = 'active'
    AND (
      discoverable_until <= now()
      OR occurs_at IS NULL
      OR occurs_at <= now()
    );

  v_until := LEAST(now() + interval '14 days', p_occurs_at);

  BEGIN
    INSERT INTO public.social_opportunities (
      kind,
      source_post_id,
      creator_id,
      status,
      description,
      occurs_at,
      occurs_time_explicit,
      discoverable_until
    )
    VALUES (
      'open_plan',
      p_source_post_id,
      v_me,
      'active',
      v_description,
      p_occurs_at,
      v_time_explicit,
      v_until
    )
    RETURNING * INTO v_row;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT *
      INTO v_row
      FROM public.social_opportunities o
      WHERE o.creator_id = v_me
        AND o.source_post_id = p_source_post_id
        AND o.kind = 'open_plan'
        AND o.status = 'active'
        AND o.discoverable_until > now()
        AND o.occurs_at > now()
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE;
      END IF;
  END;

  RETURN jsonb_build_object(
    'opportunity', jsonb_build_object(
      'id', v_row.id,
      'source_post_id', v_row.source_post_id,
      'creator_id', v_row.creator_id,
      'status', v_row.status,
      'description', v_row.description,
      'occurs_at', v_row.occurs_at,
      'occurs_time_explicit', v_row.occurs_time_explicit,
      'discoverable_until', v_row.discoverable_until,
      'created_at', v_row.created_at,
      'closed_at', v_row.closed_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_post_follower_notifications(p_post_id uuid, p_post_type text, p_author_auth_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_author_profile_id uuid;
begin
  if to_regclass('public.profiles') is null
     or to_regclass('public.follows') is null
     or to_regclass('public.notifications') is null
     or to_regclass('public.notification_settings') is null then
    return;
  end if;

  if p_post_id is null or p_author_auth_user_id is null then
    return;
  end if;

  if p_post_type is null or p_post_type not in ('hangout', 'experience') then
    return;
  end if;

  select p.id
  into v_author_profile_id
  from public.profiles p
  where p.user_id = p_author_auth_user_id
  limit 1;

  if v_author_profile_id is null then
    return;
  end if;

  insert into public.notifications (
    user_id,
    actor_id,
    type,
    entity_type,
    entity_id,
    additional_data
  )
  select distinct
    fp.user_id,
    p_author_auth_user_id,
    'post',
    p_post_type,
    p_post_id,
    '{}'::jsonb
  from public.follows f
  inner join public.profiles fp
    on fp.id = f.follower_id
  inner join auth.users recipient_auth
    on recipient_auth.id = fp.user_id
  inner join public.notification_settings ns
    on ns.target_user_id = v_author_profile_id
   and ns.user_id = f.follower_id
   and ns.enabled = true
  where f.following_id = v_author_profile_id
    and coalesce(f.status, 'approved') = 'approved'
    and fp.user_id is not null
    and fp.deleted_at is null
    and fp.user_id is distinct from p_author_auth_user_id
    and not exists (
      select 1
      from public.notifications n
      where n.user_id = fp.user_id
        and n.entity_id = p_post_id
        and n.type = 'post'
        and n.actor_id = p_author_auth_user_id
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.decline_group_up_request(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_opp_id uuid;
  v_opp public.social_opportunities%ROWTYPE;
  v_req public.group_up_requests%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Missing request';
  END IF;

  SELECT r.opportunity_id
  INTO v_opp_id
  FROM public.group_up_requests r
  WHERE r.id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up request not found';
  END IF;

  SELECT *
  INTO v_opp
  FROM public.social_opportunities o
  WHERE o.id = v_opp_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up not found';
  END IF;

  SELECT *
  INTO v_req
  FROM public.group_up_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up request not found';
  END IF;

  IF v_req.opportunity_id <> v_opp.id THEN
    RAISE EXCEPTION 'Group Up request not found';
  END IF;

  IF v_opp.kind <> 'group_up' THEN
    RAISE EXCEPTION 'Not a Group Up';
  END IF;

  IF v_opp.creator_id <> v_me THEN
    RAISE EXCEPTION 'Not the Group Up owner';
  END IF;

  IF v_req.status = 'declined' THEN
    RETURN jsonb_build_object(
      'declined', true,
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at,
        'updated_at', v_req.updated_at,
        'resolved_at', v_req.resolved_at
      ),
      'opportunity_id', v_opp.id,
      'conversation_id', v_opp.conversation_id,
      'requester_user_id', v_req.requester_id
    );
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Group Up request is not pending';
  END IF;

  UPDATE public.group_up_requests
  SET status = 'declined',
      resolved_at = now(),
      updated_at = now()
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  RETURN jsonb_build_object(
    'declined', true,
    'request', jsonb_build_object(
      'id', v_req.id,
      'opportunity_id', v_req.opportunity_id,
      'status', v_req.status,
      'created_at', v_req.created_at,
      'updated_at', v_req.updated_at,
      'resolved_at', v_req.resolved_at
    ),
    'opportunity_id', v_opp.id,
    'conversation_id', v_opp.conversation_id,
    'requester_user_id', v_req.requester_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.disablelongtransactions()
 RETURNS text
 LANGUAGE plpgsql
AS $function$
DECLARE
	rec RECORD;

BEGIN

	--
	-- Drop all triggers applied by CheckAuth()
	--
	FOR rec IN
		SELECT c.relname, t.tgname, t.tgargs FROM pg_trigger t, pg_class c, pg_proc p
		WHERE p.proname = 'checkauthtrigger' and t.tgfoid = p.oid and t.tgrelid = c.oid
	LOOP
		EXECUTE 'DROP TRIGGER ' || quote_ident(rec.tgname) ||
			' ON ' || quote_ident(rec.relname);
	END LOOP;

	--
	-- Drop the authorization_table table
	--
	FOR rec IN SELECT * FROM pg_class WHERE relname = 'authorization_table' LOOP
		DROP TABLE authorization_table;
	END LOOP;

	--
	-- Drop the authorized_tables view
	--
	FOR rec IN SELECT * FROM pg_class WHERE relname = 'authorized_tables' LOOP
		DROP VIEW authorized_tables;
	END LOOP;

	RETURN 'Long transactions support disabled';
END;
$function$;

CREATE OR REPLACE FUNCTION public.dissolve_group_conversation(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_dissolved_at timestamptz;
  v_now timestamptz := now();
  v_is_admin_record boolean := false;
  v_is_active_admin boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  PERFORM public._lock_active_group_ups_for_conversation(p_conversation_id, NULL);

  SELECT c.kind, c.dissolved_at
  INTO v_kind, v_dissolved_at
  FROM public.conversations c
  WHERE c.id = p_conversation_id
  FOR UPDATE;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Not a group conversation';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = v_me
      AND m.role = 'admin'
  )
  INTO v_is_admin_record;

  IF NOT v_is_admin_record THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  IF v_dissolved_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'dissolved', true
    );
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = v_me
      AND m.left_at IS NULL
      AND m.role = 'admin'
  )
  INTO v_is_active_admin;

  IF NOT v_is_active_admin THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  UPDATE public.conversations c
  SET
    dissolved_at = v_now,
    updated_at = v_now
  WHERE c.id = p_conversation_id
    AND c.dissolved_at IS NULL;

  PERFORM public._close_active_group_ups_for_conversation(
    p_conversation_id,
    v_now,
    NULL
  );

  UPDATE public.conversation_members m
  SET left_at = v_now
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'dissolved', true
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_direct_access_mode(p_from_user_id uuid, p_to_user_id uuid, p_conversation_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_pa uuid;
  v_pb uuid;
  v_target_private boolean;
  v_from_has_qualifying boolean := false;
  v_to_has_qualifying boolean := false;
  v_from_has_inflight boolean := false;
BEGIN
  IF p_from_user_id IS NULL
     OR p_to_user_id IS NULL
     OR p_from_user_id = p_to_user_id THEN
    RETURN 'denied';
  END IF;

  IF public.users_are_blocked_pair(p_from_user_id, p_to_user_id) THEN
    RETURN 'denied';
  END IF;

  SELECT pr.id
  INTO v_pa
  FROM public.profiles pr
  WHERE pr.user_id = p_from_user_id
    AND pr.deleted_at IS NULL
  LIMIT 1;

  SELECT pr.id
  INTO v_pb
  FROM public.profiles pr
  WHERE pr.user_id = p_to_user_id
    AND pr.deleted_at IS NULL
  LIMIT 1;

  IF v_pa IS NOT NULL AND v_pb IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.follows f
      WHERE f.follower_id = v_pa
        AND f.following_id = v_pb
        AND f.status = 'approved'
    ) AND EXISTS (
      SELECT 1
      FROM public.follows f
      WHERE f.follower_id = v_pb
        AND f.following_id = v_pa
        AND f.status = 'approved'
    ) THEN
      RETURN 'full';
    END IF;
  END IF;

  IF p_conversation_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE m.conversation_id = p_conversation_id
        AND m.sender_user_id = p_from_user_id
        AND m.message_kind IN ('text', 'shared_post', 'image')
    )
    INTO v_from_has_qualifying;

    SELECT EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE m.conversation_id = p_conversation_id
        AND m.sender_user_id = p_to_user_id
        AND m.message_kind IN ('text', 'shared_post', 'image')
    )
    INTO v_to_has_qualifying;

    SELECT EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE m.conversation_id = p_conversation_id
        AND m.sender_user_id = p_from_user_id
        AND m.message_kind IN ('text', 'shared_post', 'image')
        AND COALESCE(m.reference_snapshot->>'origin', '') <> 'duo'
    )
    INTO v_from_has_inflight;

    IF COALESCE(v_from_has_qualifying, false)
       AND COALESCE(v_to_has_qualifying, false) THEN
      RETURN 'full';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.dm_direct_access_grants g
    WHERE g.from_user_id = p_from_user_id
      AND g.to_user_id = p_to_user_id
      AND g.access_mode = 'full'
      AND (g.expires_at IS NULL OR g.expires_at > now())
  ) THEN
    RETURN 'full';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.dm_direct_access_grants g
    WHERE g.from_user_id = p_from_user_id
      AND g.to_user_id = p_to_user_id
      AND g.access_mode = 'request'
      AND (g.expires_at IS NULL OR g.expires_at > now())
  ) THEN
    RETURN 'request';
  END IF;

  SELECT COALESCE(pr.is_private, false)
  INTO v_target_private
  FROM public.profiles pr
  WHERE pr.user_id = p_to_user_id
    AND pr.deleted_at IS NULL
  LIMIT 1;

  IF FOUND AND COALESCE(v_target_private, false) = false THEN
    RETURN 'request';
  END IF;

  IF p_conversation_id IS NOT NULL
     AND COALESCE(v_from_has_inflight, false)
     AND NOT COALESCE(v_to_has_qualifying, false) THEN
    RETURN 'request';
  END IF;

  RETURN 'denied';
END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_direct_assert_can_send_new(p_conversation_id uuid, p_sender uuid, p_other uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_count integer;
  v_pending integer;
BEGIN
  PERFORM 1
  FROM public.conversation_members cm
  WHERE cm.conversation_id = p_conversation_id
    AND cm.user_id = p_sender
    AND cm.left_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  IF public.dm_direct_is_unlocked(p_conversation_id, p_sender, p_other) THEN
    RETURN;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_count
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_user_id = p_sender
    AND m.message_kind IN ('text', 'shared_post', 'image');

  SELECT COUNT(*)::integer
  INTO v_pending
  FROM public.dm_image_upload_reservations r
  WHERE r.conversation_id = p_conversation_id
    AND r.sender_user_id = p_sender
    AND r.status = 'pending'
    AND r.expires_at > now();

  IF COALESCE(v_count, 0) + COALESCE(v_pending, 0) >= 2 THEN
    RAISE EXCEPTION 'DM_STRANGER_LIMIT_REACHED';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_direct_is_unlocked(p_conversation_id uuid, p_user_a uuid, p_user_b uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN public.dm_direct_access_mode(
    p_user_a,
    p_user_b,
    p_conversation_id
  ) = 'full';
END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_grant_direct_access(p_from_user_id uuid, p_to_user_id uuid, p_access_mode text, p_source_type text, p_source_id uuid, p_expires_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_from_user_id IS NULL OR p_to_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing grant users';
  END IF;

  IF p_from_user_id = p_to_user_id THEN
    RAISE EXCEPTION 'Cannot grant DM access to self';
  END IF;

  IF p_access_mode IS NULL OR p_access_mode NOT IN ('request', 'full') THEN
    RAISE EXCEPTION 'Invalid access_mode';
  END IF;

  IF p_source_type IS NULL OR btrim(p_source_type) = '' THEN
    RAISE EXCEPTION 'Missing source_type';
  END IF;

  IF p_source_id IS NOT NULL THEN
    INSERT INTO public.dm_direct_access_grants (
      from_user_id,
      to_user_id,
      access_mode,
      source_type,
      source_id,
      expires_at
    )
    VALUES (
      p_from_user_id,
      p_to_user_id,
      p_access_mode,
      p_source_type,
      p_source_id,
      p_expires_at
    )
    ON CONFLICT (from_user_id, to_user_id, source_type, source_id)
      WHERE source_id IS NOT NULL
    DO UPDATE SET
      access_mode = EXCLUDED.access_mode,
      expires_at = EXCLUDED.expires_at;
  ELSE
    INSERT INTO public.dm_direct_access_grants (
      from_user_id,
      to_user_id,
      access_mode,
      source_type,
      source_id,
      expires_at
    )
    VALUES (
      p_from_user_id,
      p_to_user_id,
      p_access_mode,
      p_source_type,
      NULL,
      p_expires_at
    )
    ON CONFLICT (from_user_id, to_user_id, source_type)
      WHERE source_id IS NULL
    DO UPDATE SET
      access_mode = EXCLUDED.access_mode,
      expires_at = EXCLUDED.expires_at;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_image_magic_format(p_prefix bytea)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_prefix IS NULL OR octet_length(p_prefix) < 12 OR octet_length(p_prefix) > 32 THEN NULL
    WHEN get_byte(p_prefix, 0) = 255
     AND get_byte(p_prefix, 1) = 216
     AND get_byte(p_prefix, 2) = 255 THEN 'image/jpeg'
    WHEN get_byte(p_prefix, 0) = 82
     AND get_byte(p_prefix, 1) = 73
     AND get_byte(p_prefix, 2) = 70
     AND get_byte(p_prefix, 3) = 70
     AND get_byte(p_prefix, 8) = 87
     AND get_byte(p_prefix, 9) = 69
     AND get_byte(p_prefix, 10) = 66
     AND get_byte(p_prefix, 11) = 80 THEN 'image/webp'
    ELSE NULL
  END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_image_message_requires_object()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.message_kind IS DISTINCT FROM 'image' THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.dm_image_objects o
    WHERE o.message_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'DM_IMAGE_OBJECT_REQUIRED';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_image_require_service_role()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF coalesce(auth.role(), '') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dm_message_client_json(p_msg messages)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', p_msg.id,
    'conversation_id', p_msg.conversation_id,
    'sender_user_id', p_msg.sender_user_id,
    'body', p_msg.body,
    'client_message_id', p_msg.client_message_id,
    'created_at', p_msg.created_at,
    'edited_at', p_msg.edited_at,
    'message_kind', p_msg.message_kind,
    'reference_type', p_msg.reference_type,
    'reference_id', p_msg.reference_id,
    'reference_snapshot', p_msg.reference_snapshot,
    'reply_to_message_id', p_msg.reply_to_message_id,
    'reply_snapshot', p_msg.reply_snapshot
  );
$function$;

CREATE OR REPLACE FUNCTION public.dropgeometrycolumn(catalog_name character varying, schema_name character varying, table_name character varying, column_name character varying)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	myrec RECORD;
	okay boolean;
	real_schema name;

BEGIN

	-- Find, check or fix schema_name
	IF ( schema_name != '' ) THEN
		okay = false;

		FOR myrec IN SELECT nspname FROM pg_namespace WHERE text(nspname) = schema_name LOOP
			okay := true;
		END LOOP;

		IF ( okay <>  true ) THEN
			RAISE NOTICE 'Invalid schema name - using current_schema()';
			SELECT current_schema() into real_schema;
		ELSE
			real_schema = schema_name;
		END IF;
	ELSE
		SELECT current_schema() into real_schema;
	END IF;

	-- Find out if the column is in the geometry_columns table
	okay = false;
	FOR myrec IN SELECT * from public.geometry_columns where f_table_schema = text(real_schema) and f_table_name = table_name and f_geometry_column = column_name LOOP
		okay := true;
	END LOOP;
	IF (okay <> true) THEN
		RAISE EXCEPTION 'column not found in geometry_columns table';
		RETURN false;
	END IF;

	-- Remove table column
	EXECUTE 'ALTER TABLE ' || quote_ident(real_schema) || '.' ||
		quote_ident(table_name) || ' DROP COLUMN ' ||
		quote_ident(column_name);

	RETURN real_schema || '.' || table_name || '.' || column_name ||' effectively removed.';

END;
$function$;

CREATE OR REPLACE FUNCTION public.dropgeometrycolumn(schema_name character varying, table_name character varying, column_name character varying)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	ret text;
BEGIN
	SELECT public.DropGeometryColumn('',$1,$2,$3) into ret;
	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dropgeometrycolumn(table_name character varying, column_name character varying)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	ret text;
BEGIN
	SELECT public.DropGeometryColumn('','',$1,$2) into ret;
	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dropgeometrytable(catalog_name character varying, schema_name character varying, table_name character varying)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	real_schema name;

BEGIN

	IF ( schema_name = '' ) THEN
		SELECT current_schema() into real_schema;
	ELSE
		real_schema = schema_name;
	END IF;

	-- TODO: Should we warn if table doesn't exist probably instead just saying dropped
	-- Remove table
	EXECUTE 'DROP TABLE IF EXISTS '
		|| quote_ident(real_schema) || '.' ||
		quote_ident(table_name) || ' RESTRICT';

	RETURN
		real_schema || '.' ||
		table_name ||' dropped.';

END;
$function$;

CREATE OR REPLACE FUNCTION public.dropgeometrytable(schema_name character varying, table_name character varying)
 RETURNS text
 LANGUAGE sql
 STRICT
AS $function$ SELECT public.DropGeometryTable('',$1,$2) $function$;

CREATE OR REPLACE FUNCTION public.dropgeometrytable(table_name character varying)
 RETURNS text
 LANGUAGE sql
 STRICT
AS $function$ SELECT public.DropGeometryTable('','',$1) $function$;

CREATE OR REPLACE FUNCTION public.enablelongtransactions()
 RETURNS text
 LANGUAGE plpgsql
AS $function$
DECLARE
	"query" text;
	exists bool;
	rec RECORD;

BEGIN

	exists = 'f';
	FOR rec IN SELECT * FROM pg_class WHERE relname = 'authorization_table'
	LOOP
		exists = 't';
	END LOOP;

	IF NOT exists
	THEN
		"query" = 'CREATE TABLE authorization_table (
			toid oid, -- table oid
			rid text, -- row id
			expires timestamp,
			authid text
		)';
		EXECUTE "query";
	END IF;

	exists = 'f';
	FOR rec IN SELECT * FROM pg_class WHERE relname = 'authorized_tables'
	LOOP
		exists = 't';
	END LOOP;

	IF NOT exists THEN
		"query" = 'CREATE VIEW authorized_tables AS ' ||
			'SELECT ' ||
			'n.nspname as schema, ' ||
			'c.relname as table, trim(' ||
			quote_literal(chr(92) || '000') ||
			' from t.tgargs) as id_column ' ||
			'FROM pg_trigger t, pg_class c, pg_proc p ' ||
			', pg_namespace n ' ||
			'WHERE p.proname = ' || quote_literal('checkauthtrigger') ||
			' AND c.relnamespace = n.oid' ||
			' AND t.tgfoid = p.oid and t.tgrelid = c.oid';
		EXECUTE "query";
	END IF;

	RETURN 'Long transactions support enabled';
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_comment_push(p_comment_id uuid, p_recipient_user_id uuid, p_post_id uuid, p_actor_id uuid, p_post_type text, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_comment_id IS NULL
     OR p_recipient_user_id IS NULL
     OR p_post_id IS NULL
     OR p_actor_id IS NULL
     OR NULLIF(btrim(COALESCE(p_post_type, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_body, '')), '') IS NULL THEN
    RETURN;
  END IF;

  IF NOT public.comment_notify_recipient_eligible(
    p_recipient_user_id,
    p_actor_id,
    p_post_id
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.comment_push_outbox (
    recipient_user_id,
    comment_id,
    post_id,
    actor_id,
    post_type,
    body
  )
  VALUES (
    p_recipient_user_id,
    p_comment_id,
    p_post_id,
    p_actor_id,
    btrim(p_post_type),
    btrim(p_body)
  )
  ON CONFLICT (comment_id, recipient_user_id) DO NOTHING;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_dm_push_outbox_for_message(p_message_id uuid, p_conversation_id uuid, p_sender_user_id uuid, p_preview text, p_conversation_kind text, p_group_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_recipient uuid;
  v_sender_name text;
BEGIN
  SELECT coalesce(p.display_name, p.username, 'Someone')
  INTO v_sender_name
  FROM public.profiles p
  WHERE p.user_id = p_sender_user_id
  LIMIT 1;

  FOR v_recipient IN
    SELECT m.user_id
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id <> p_sender_user_id
      AND m.left_at IS NULL
      AND m.notifications_muted = false
  LOOP
    INSERT INTO public.dm_push_outbox (
      recipient_user_id,
      conversation_id,
      sender_user_id,
      message_id,
      body,
      sender_name,
      conversation_kind,
      group_name
    )
    VALUES (
      v_recipient,
      p_conversation_id,
      p_sender_user_id,
      p_message_id,
      p_preview,
      v_sender_name,
      p_conversation_kind,
      CASE WHEN p_conversation_kind = 'group' THEN p_group_name ELSE NULL END
    )
    ON CONFLICT (recipient_user_id, message_id)
      WHERE message_id IS NOT NULL
    DO NOTHING;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_group_up_push(p_request_id uuid, p_event_kind text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_recipient uuid;
  v_opportunity_id uuid;
  v_conversation_id uuid;
  v_body text;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Missing request';
  END IF;

  IF p_event_kind = 'request' THEN
    SELECT o.creator_id, o.id, o.conversation_id
    INTO v_recipient, v_opportunity_id, v_conversation_id
    FROM public.group_up_requests r
    JOIN public.social_opportunities o ON o.id = r.opportunity_id
    WHERE r.id = p_request_id
      AND r.status = 'pending'
      AND o.kind = 'group_up';
    v_body := 'Someone wants to join your group.';
  ELSIF p_event_kind = 'accepted' THEN
    SELECT r.requester_id, o.id, o.conversation_id
    INTO v_recipient, v_opportunity_id, v_conversation_id
    FROM public.group_up_requests r
    JOIN public.social_opportunities o ON o.id = r.opportunity_id
    WHERE r.id = p_request_id
      AND r.status = 'accepted'
      AND o.kind = 'group_up'
      AND o.conversation_id IS NOT NULL;
    v_body := 'You''re in! Your Group Up request was accepted.';
  ELSE
    RAISE EXCEPTION 'Invalid Group Up push event kind: %', p_event_kind;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up request not found for push enqueue';
  END IF;

  IF v_recipient IS NULL OR v_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Group Up opportunity incomplete for push enqueue';
  END IF;

  IF p_event_kind = 'accepted' AND v_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Group Up conversation missing for approval push';
  END IF;

  INSERT INTO public.group_up_push_outbox (
    event_kind,
    recipient_user_id,
    request_id,
    opportunity_id,
    conversation_id,
    body
  )
  VALUES (
    p_event_kind,
    v_recipient,
    p_request_id,
    v_opportunity_id,
    CASE WHEN p_event_kind = 'accepted' THEN v_conversation_id ELSE NULL END,
    v_body
  )
  ON CONFLICT (request_id, event_kind) DO NOTHING;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_open_plan_request_push(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_recipient uuid;
  v_opportunity_id uuid;
  v_source_post_id uuid;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Missing request';
  END IF;

  SELECT
    o.creator_id,
    o.id,
    o.source_post_id
  INTO
    v_recipient,
    v_opportunity_id,
    v_source_post_id
  FROM public.open_plan_requests r
  JOIN public.social_opportunities o ON o.id = r.opportunity_id
  WHERE r.id = p_request_id
    AND r.status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open Plan request not found for push enqueue';
  END IF;

  IF v_recipient IS NULL OR v_opportunity_id IS NULL OR v_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Open Plan opportunity incomplete for push enqueue';
  END IF;

  INSERT INTO public.open_plan_request_push_outbox (
    recipient_user_id,
    request_id,
    opportunity_id,
    source_post_id,
    body
  )
  VALUES (
    v_recipient,
    p_request_id,
    v_opportunity_id,
    v_source_post_id,
    'Someone is interested in your open plan.'
  )
  ON CONFLICT (request_id) DO NOTHING;
END;
$function$;

CREATE OR REPLACE FUNCTION public.express_pair_up_interest(p_to_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_from public.social_opportunities%ROWTYPE;
  v_from_id uuid;
  v_to_id uuid;
  v_matched boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = p_to_opportunity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target opportunity not found';
  END IF;

  IF v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_to.creator_id = v_me THEN
    RAISE EXCEPTION 'Cannot express interest in yourself';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_to.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = v_to.source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not in pool';
  END IF;

  IF NOT public.people_source_is_eligible(v_to.source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_to.creator_id) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  v_from_id := v_from.id;
  v_to_id := v_to.id;

  PERFORM o.id
  FROM public.social_opportunities o
  WHERE o.id IN (v_from_id, v_to_id)
  ORDER BY o.id
  FOR UPDATE;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.id = v_from_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = v_to_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_from.kind <> 'pair_up'
     OR v_from.status <> 'active'
     OR v_from.discoverable_until <= now()
     OR v_from.creator_id <> v_me
     OR v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.discoverable_until <= now()
     OR v_from.source_post_id <> v_to.source_post_id
     OR NOT public.people_source_is_eligible(v_to.source_post_id)
     OR public.users_are_blocked_pair(v_me, v_to.creator_id) THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_to.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  BEGIN
    INSERT INTO public.social_opportunity_interests (
      from_opportunity_id,
      to_opportunity_id
    )
    VALUES (v_from_id, v_to_id);
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;

  SELECT EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_to_id
      AND i.to_opportunity_id = v_from_id
  )
  INTO v_matched;

  RETURN jsonb_build_object(
    'from_opportunity_id', v_from_id,
    'to_opportunity_id', v_to_id,
    'matched', v_matched
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.find_srid(character varying, character varying, character varying)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE PARALLEL SAFE STRICT
AS $function$
DECLARE
	schem varchar =  $1;
	tabl varchar = $2;
	sr int4;
BEGIN
-- if the table contains a . and the schema is empty
-- split the table into a schema and a table
-- otherwise drop through to default behavior
	IF ( schem = '' and strpos(tabl,'.') > 0 ) THEN
	 schem = substr(tabl,1,strpos(tabl,'.')-1);
	 tabl = substr(tabl,length(schem)+2);
	END IF;

	select SRID into sr from public.geometry_columns where (f_table_schema = schem or schem = '') and f_table_name = tabl and f_geometry_column = $3;
	IF NOT FOUND THEN
	   RAISE EXCEPTION 'find_srid() - could not find the corresponding SRID - is the geometry registered in the GEOMETRY_COLUMNS table?  Is there an uppercase/lowercase mismatch?';
	END IF;
	return sr;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_comment_push_outbox_row(p_id uuid, p_status text, p_devices_sent integer DEFAULT 0, p_last_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_status NOT IN (
    'sent',
    'failed',
    'skipped_no_tokens',
    'skipped_stale',
    'pending'
  ) THEN
    RAISE EXCEPTION
      'Invalid comment_push_outbox finish status: %',
      p_status;
  END IF;

  UPDATE public.comment_push_outbox o
  SET
    status = p_status,
    devices_sent = GREATEST(COALESCE(p_devices_sent, 0), 0),
    last_error = NULLIF(btrim(COALESCE(p_last_error, '')), ''),
    sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE o.sent_at END,
    processing_at = NULL,
    updated_at = now()
  WHERE o.id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_dm_push_outbox_row(p_id uuid, p_status text, p_devices_sent integer DEFAULT 0, p_last_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_status NOT IN (
    'sent',
    'failed',
    'skipped_no_tokens',
    'pending',
    'skipped_muted',
    'skipped_read'
  ) THEN
    RAISE EXCEPTION 'Invalid dm_push_outbox finish status: %', p_status;
  END IF;

  UPDATE public.dm_push_outbox o
  SET
    status = p_status,
    devices_sent = GREATEST(COALESCE(p_devices_sent, 0), 0),
    last_error = NULLIF(btrim(COALESCE(p_last_error, '')), ''),
    sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE o.sent_at END,
    processing_at = NULL,
    updated_at = now()
  WHERE o.id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_edit_staging_gc_item(p_post_media_id uuid, p_outcome text, p_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_outcome text := lower(btrim(COALESCE(p_outcome, '')));
  v_err text := left(NULLIF(btrim(COALESCE(p_error, '')), ''), 240);
  v_attempts integer;
BEGIN
  IF p_post_media_id IS NULL THEN
    RAISE EXCEPTION 'Missing post_media_id'
      USING ERRCODE = '22023';
  END IF;

  IF v_outcome NOT IN (
    'deleted',
    'already_missing',
    'retryable_failed',
    'dead'
  ) THEN
    RAISE EXCEPTION 'Invalid edit_staging_gc finish outcome: %', p_outcome
      USING ERRCODE = '22023';
  END IF;

  IF v_outcome IN ('deleted', 'already_missing') THEN
    DELETE FROM public.edit_staging_gc_outbox o
    WHERE o.post_media_id = p_post_media_id;
    RETURN;
  END IF;

  IF v_outcome = 'dead' THEN
    UPDATE public.edit_staging_gc_outbox o
    SET
      status = 'dead',
      last_error = COALESCE(v_err, o.last_error),
      attempt_count = GREATEST(o.attempt_count, 5)
    WHERE o.post_media_id = p_post_media_id;
    RETURN;
  END IF;

  -- retryable_failed
  UPDATE public.edit_staging_gc_outbox o
  SET
    attempt_count = o.attempt_count + 1,
    last_error = v_err,
    status = CASE
      WHEN o.attempt_count + 1 >= 5 THEN 'dead'
      ELSE 'pending'
    END
  WHERE o.post_media_id = p_post_media_id
    AND o.status = 'pending'
  RETURNING o.attempt_count INTO v_attempts;

  -- No-op if missing or already dead (idempotent finish).
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_group_up_push_outbox_row(p_id uuid, p_status text, p_devices_sent integer DEFAULT 0, p_last_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_status NOT IN (
    'sent',
    'failed',
    'skipped_no_tokens',
    'skipped_muted',
    'skipped_stale',
    'pending'
  ) THEN
    RAISE EXCEPTION
      'Invalid group_up_push_outbox finish status: %',
      p_status;
  END IF;

  UPDATE public.group_up_push_outbox o
  SET
    status = p_status,
    devices_sent = GREATEST(COALESCE(p_devices_sent, 0), 0),
    last_error = NULLIF(btrim(COALESCE(p_last_error, '')), ''),
    sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE o.sent_at END,
    processing_at = NULL,
    updated_at = now()
  WHERE o.id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_open_plan_request_push_outbox_row(p_id uuid, p_status text, p_devices_sent integer DEFAULT 0, p_last_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'skipped_no_tokens', 'pending') THEN
    RAISE EXCEPTION
      'Invalid open_plan_request_push_outbox finish status: %',
      p_status;
  END IF;

  UPDATE public.open_plan_request_push_outbox o
  SET
    status = p_status,
    devices_sent = GREATEST(COALESCE(p_devices_sent, 0), 0),
    last_error = NULLIF(btrim(COALESCE(p_last_error, '')), ''),
    sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE o.sent_at END,
    processing_at = NULL,
    updated_at = now()
  WHERE o.id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_saved_event_reminder(p_id uuid, p_status text, p_devices_sent integer DEFAULT 0, p_last_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'skipped_no_tokens') THEN
    RAISE EXCEPTION 'Invalid saved_event_reminder finish status: %', p_status;
  END IF;

  UPDATE public.saved_event_reminder_sent r
  SET
    status = p_status,
    devices_sent = GREATEST(COALESCE(p_devices_sent, 0), 0),
    last_error = NULLIF(btrim(COALESCE(p_last_error, '')), ''),
    sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE r.sent_at END,
    updated_at = now()
  WHERE r.id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_activities_for_posts_sanitized(p_post_ids uuid[])
 RETURNS TABLE(post_id uuid, order_idx integer, images text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select
    a.post_id,
    a.order_idx,
    public.strip_data_images(a.images) as images
  from public.activities a
  where a.post_id = any(p_post_ids)
    and public.can_view_post(a.post_id)
  order by a.post_id, a.order_idx asc nulls last;
$function$;

CREATE OR REPLACE FUNCTION public.get_app_update_runtime_config(p_platform text)
 RETURNS TABLE(platform text, latest_version text, latest_build text, minimum_supported_version text, minimum_supported_build text, update_mode text, title text, message text, store_url text, is_active boolean, store_release_ready boolean, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    c.platform,
    c.latest_version,
    c.latest_build,
    c.minimum_supported_version,
    c.minimum_supported_build,
    c.update_mode,
    c.title,
    c.message,
    CASE
      WHEN c.platform = 'android' THEN c.android_store_url
      WHEN c.platform = 'ios' THEN c.ios_store_url
      ELSE ''
    END AS store_url,
    c.is_active,
    c.store_release_ready,
    c.updated_at
  FROM public.app_update_config c
  WHERE c.platform = p_platform
    AND c.platform IN ('android', 'ios')
    AND c.is_active = true
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.get_bounded_tag_catalog(p_query text DEFAULT NULL::text, p_limit integer DEFAULT 48)
 RETURNS TABLE(tag text, use_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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

CREATE OR REPLACE FUNCTION public.get_company_announcements_runtime()
 RETURNS TABLE(id uuid, title text, message text, starts_at timestamp with time zone, expires_at timestamp with time zone, created_at timestamp with time zone, is_seen boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.title,
    a.message,
    a.starts_at,
    a.expires_at,
    a.created_at,
    EXISTS (
      SELECT 1
      FROM public.company_announcement_reads r
      WHERE r.announcement_id = a.id
        AND r.user_id = v_uid
    ) AS is_seen
  FROM public.company_announcements a
  WHERE a.is_active = true
    AND (a.starts_at IS NULL OR a.starts_at <= now())
    AND (a.expires_at IS NULL OR a.expires_at > now())
  ORDER BY a.created_at DESC
  LIMIT 5;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_conversation_message_window(p_conversation_id uuid, p_message_id uuid, p_before_limit integer DEFAULT 15, p_after_limit integer DEFAULT 15)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_dissolved_at timestamptz;
  v_history_visible_after timestamptz;
  v_before integer;
  v_after integer;
  v_pin_ok boolean := false;
  v_target public.messages%ROWTYPE;
  v_older jsonb := '[]'::jsonb;
  v_newer jsonb := '[]'::jsonb;
  v_target_json jsonb;
  v_messages jsonb := '[]'::jsonb;
  v_has_older boolean := false;
  v_has_newer boolean := false;
  v_older_fetch integer;
  v_newer_fetch integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  IF p_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing message id';
  END IF;

  IF p_before_limit IS NULL OR p_after_limit IS NULL THEN
    RAISE EXCEPTION 'Invalid window limit';
  END IF;

  IF p_before_limit < 0 OR p_after_limit < 0 THEN
    RAISE EXCEPTION 'Invalid window limit';
  END IF;

  IF p_before_limit > 30 OR p_after_limit > 30 THEN
    RAISE EXCEPTION 'Window limit too large';
  END IF;

  v_before := p_before_limit;
  v_after := p_after_limit;

  SELECT c.kind, c.dissolved_at
  INTO v_kind, v_dissolved_at
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Pins are only supported in group conversations';
  END IF;

  IF v_dissolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Group has been deleted';
  END IF;

  SELECT m.history_visible_after
  INTO v_history_visible_after
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  -- v1: require an active pin row (removed pin → unavailable, not a history bypass).
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_message_pins p
    WHERE p.conversation_id = p_conversation_id
      AND p.message_id = p_message_id
  )
  INTO v_pin_ok;

  IF NOT v_pin_ok THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'target_message_id', p_message_id,
      'available', false,
      'reason', 'pin_unavailable',
      'messages', '[]'::jsonb,
      'has_older', false,
      'has_newer', false
    );
  END IF;

  SELECT m.*
  INTO v_target
  FROM public.messages m
  WHERE m.id = p_message_id
    AND m.conversation_id = p_conversation_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'target_message_id', p_message_id,
      'available', false,
      'reason', 'message_unavailable',
      'messages', '[]'::jsonb,
      'has_older', false,
      'has_newer', false
    );
  END IF;

  IF v_history_visible_after IS NOT NULL
     AND v_target.created_at < v_history_visible_after THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'target_message_id', p_message_id,
      'available', false,
      'reason', 'not_visible',
      'messages', '[]'::jsonb,
      'has_older', false,
      'has_newer', false
    );
  END IF;

  -- Target JSON — same columns as list_messages (image expiry; no object_path).
  SELECT row_to_json(t)::jsonb
  INTO v_target_json
  FROM (
    SELECT
      m.id,
      m.conversation_id,
      m.sender_user_id,
      m.body,
      m.client_message_id,
      m.created_at,
      m.edited_at,
      m.message_kind,
      m.reference_type,
      m.reference_id,
      m.reference_snapshot,
      m.reply_to_message_id,
      m.reply_snapshot,
      img.expires_at AS image_expires_at,
      img.expired_at AS image_expired_at
    FROM public.messages m
    LEFT JOIN public.dm_image_objects img
      ON img.message_id = m.id
    WHERE m.id = v_target.id
  ) t;

  v_older_fetch := v_before + 1;
  v_newer_fetch := v_after + 1;

  IF v_before > 0 THEN
    SELECT COALESCE(
      jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at ASC, t.id ASC),
      '[]'::jsonb
    )
    INTO v_older
    FROM (
      SELECT
        u.id,
        u.conversation_id,
        u.sender_user_id,
        u.body,
        u.client_message_id,
        u.created_at,
        u.edited_at,
        u.message_kind,
        u.reference_type,
        u.reference_id,
        u.reference_snapshot,
        u.reply_to_message_id,
        u.reply_snapshot,
        u.image_expires_at,
        u.image_expired_at
      FROM (
        SELECT
          m.id,
          m.conversation_id,
          m.sender_user_id,
          m.body,
          m.client_message_id,
          m.created_at,
          m.edited_at,
          m.message_kind,
          m.reference_type,
          m.reference_id,
          m.reference_snapshot,
          m.reply_to_message_id,
          m.reply_snapshot,
          img.expires_at AS image_expires_at,
          img.expired_at AS image_expired_at
        FROM public.messages m
        LEFT JOIN public.dm_image_objects img
          ON img.message_id = m.id
        WHERE m.conversation_id = p_conversation_id
          AND (
            v_history_visible_after IS NULL
            OR m.created_at >= v_history_visible_after
          )
          AND (
            m.created_at < v_target.created_at
            OR (
              m.created_at = v_target.created_at
              AND m.id < v_target.id
            )
          )
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT v_older_fetch
      ) u
      ORDER BY u.created_at ASC, u.id ASC
    ) t;

    IF jsonb_array_length(v_older) > v_before THEN
      v_has_older := true;
      v_older := (
        SELECT COALESCE(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)
        FROM jsonb_array_elements(v_older) WITH ORDINALITY AS x(elem, ord)
        WHERE ord > 1
      );
    END IF;
  END IF;

  IF v_after > 0 THEN
    SELECT COALESCE(
      jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at ASC, t.id ASC),
      '[]'::jsonb
    )
    INTO v_newer
    FROM (
      SELECT
        m.id,
        m.conversation_id,
        m.sender_user_id,
        m.body,
        m.client_message_id,
        m.created_at,
        m.edited_at,
        m.message_kind,
        m.reference_type,
        m.reference_id,
        m.reference_snapshot,
        m.reply_to_message_id,
        m.reply_snapshot,
        img.expires_at AS image_expires_at,
        img.expired_at AS image_expired_at
      FROM public.messages m
      LEFT JOIN public.dm_image_objects img
        ON img.message_id = m.id
      WHERE m.conversation_id = p_conversation_id
        AND (
          v_history_visible_after IS NULL
          OR m.created_at >= v_history_visible_after
        )
        AND (
          m.created_at > v_target.created_at
          OR (
            m.created_at = v_target.created_at
            AND m.id > v_target.id
          )
        )
      ORDER BY m.created_at ASC, m.id ASC
      LIMIT v_newer_fetch
    ) t;

    IF jsonb_array_length(v_newer) > v_after THEN
      v_has_newer := true;
      v_newer := (
        SELECT COALESCE(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)
        FROM jsonb_array_elements(v_newer) WITH ORDINALITY AS x(elem, ord)
        WHERE ord <= v_after
      );
    END IF;
  END IF;

  -- Chronological ASC: older neighbors + target (exactly once) + newer neighbors.
  -- does NOT touch unread_count or push outbox.
  v_messages := COALESCE(v_older, '[]'::jsonb)
    || jsonb_build_array(v_target_json)
    || COALESCE(v_newer, '[]'::jsonb);

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'target_message_id', p_message_id,
    'available', true,
    'reason', NULL,
    'messages', v_messages,
    'has_older', v_has_older,
    'has_newer', v_has_newer
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_direct_messaging_access(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_low uuid;
  v_high uuid;
  v_other uuid;
  v_mode text;
  v_unlocked boolean;
  v_messages integer;
  v_pending integer;
  v_count integer;
  v_can_send boolean;
  v_remaining integer;
  v_restriction text;
  v_is_request boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = v_me
      AND m.left_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT c.kind, c.direct_user_low, c.direct_user_high
  INTO v_kind, v_low, v_high
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind IS DISTINCT FROM 'direct' THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'kind', COALESCE(v_kind, 'group'),
      'access_mode', 'full',
      'unlocked', true,
      'can_send', true,
      'qualifying_sent_count', 0,
      'messages_remaining', NULL,
      'restriction', NULL,
      'is_request', false
    );
  END IF;

  IF v_low = v_me THEN
    v_other := v_high;
  ELSIF v_high = v_me THEN
    v_other := v_low;
  ELSE
    RAISE EXCEPTION 'Invalid direct conversation';
  END IF;

  IF v_other IS NULL THEN
    RAISE EXCEPTION 'Invalid direct conversation';
  END IF;

  v_mode := public.dm_direct_access_mode(v_me, v_other, p_conversation_id);

  SELECT COUNT(*)::integer
  INTO v_messages
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_user_id = v_me
    AND m.message_kind IN ('text', 'shared_post', 'image');

  SELECT COUNT(*)::integer
  INTO v_pending
  FROM public.dm_image_upload_reservations r
  WHERE r.conversation_id = p_conversation_id
    AND r.sender_user_id = v_me
    AND r.status = 'pending'
    AND r.expires_at > now();

  v_count := COALESCE(v_messages, 0) + COALESCE(v_pending, 0);

  IF v_mode = 'full' THEN
    v_unlocked := true;
    v_can_send := true;
    v_remaining := NULL;
    v_restriction := NULL;
    v_is_request := false;
  ELSIF v_mode = 'request' THEN
    v_unlocked := false;
    v_is_request := EXISTS (
      SELECT 1
      FROM public.messages msg
      WHERE msg.conversation_id = p_conversation_id
        AND msg.sender_user_id = v_other
        AND msg.message_kind IN ('text', 'shared_post', 'image')
    ) AND NOT EXISTS (
      SELECT 1
      FROM public.messages msg
      WHERE msg.conversation_id = p_conversation_id
        AND msg.sender_user_id = v_me
        AND msg.message_kind IN ('text', 'shared_post', 'image')
    );
    IF v_count >= 2 THEN
      v_can_send := false;
      v_remaining := 0;
      v_restriction := 'waiting_for_reply';
    ELSE
      v_can_send := true;
      v_remaining := GREATEST(0, 2 - v_count);
      v_restriction := NULL;
    END IF;
  ELSE
    v_unlocked := false;
    v_can_send := false;
    v_remaining := NULL;
    v_is_request := false;
    IF public.users_are_blocked_pair(v_me, v_other) THEN
      v_restriction := 'blocked';
    ELSE
      v_restriction := 'private';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'kind', 'direct',
    'access_mode', v_mode,
    'unlocked', v_unlocked,
    'can_send', v_can_send,
    'qualifying_sent_count', v_count,
    'messages_remaining', v_remaining,
    'restriction', v_restriction,
    'is_request', v_is_request
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_feed_with_related_data(p_type post_type DEFAULT NULL::post_type, p_tags text[] DEFAULT NULL::text[], p_search text DEFAULT NULL::text, p_limit integer DEFAULT 12, p_offset integer DEFAULT 0, p_viewer_user_id uuid DEFAULT NULL::uuid, p_occurs_on date DEFAULT NULL::date, p_occurs_tz text DEFAULT NULL::text, p_friends_only boolean DEFAULT false, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_interested_tags text[] DEFAULT NULL::text[], p_exclude_tags text[] DEFAULT NULL::text[], p_include_untagged boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_user_id UUID;
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_posts JSONB;
  v_true_total INTEGER;
  v_interested text[] := NULL;
  v_excluded text[] := NULL;
  v_include_untagged boolean := COALESCE(p_include_untagged, true);
  v_default_all boolean;
  v_addis_today date;
BEGIN
  -- Authoritative viewer identity (JWT subject). Ignore client p_viewer_user_id for authz.
  v_viewer_user_id := auth.uid();

  IF v_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = v_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  -- Empty arrays behave like NULL (current feed). Non-empty lists drive prefs.
  IF p_interested_tags IS NOT NULL AND COALESCE(cardinality(p_interested_tags), 0) > 0 THEN
    v_interested := p_interested_tags;
  END IF;
  IF p_exclude_tags IS NOT NULL AND COALESCE(cardinality(p_exclude_tags), 0) > 0 THEN
    v_excluded := p_exclude_tags;
  END IF;

  v_addis_today := (timezone('Africa/Addis_Ababa', now()))::date;
  v_default_all :=
    p_type IS NULL
    AND NOT COALESCE(p_friends_only, false)
    AND p_search IS NULL
    AND p_tags IS NULL
    AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
    AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL);

  WITH
  eligible_base AS (
    SELECT DISTINCT
      p.id,
      p.created_at,
      CASE
        WHEN COALESCE(p_friends_only, false) THEN 0
        WHEN v_interested IS NULL THEN 0
        WHEN p.tags IS NOT NULL AND p.tags && v_interested THEN 1
        ELSE 0
      END AS interest_bucket,
      p.type AS post_type,
      p.tags AS tags,
      COALESCE(p.like_count, 0) AS like_count,
      COALESCE(p.save_count, 0) AS save_count,
      COALESCE(p.comment_count, 0) AS comment_count,
      COALESCE(p.rating_count, 0) AS rating_count,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 0
        WHEN v_viewer_profile_id = author_profile.id THEN 0
        WHEN mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved' THEN 1
        WHEN mutual_follow.status = 'approved' THEN 2
        ELSE 0
      END AS rel_rank,
      CASE
        WHEN NOT v_default_all THEN NULL::date
        ELSE (
          SELECT MIN(cands.d)
          FROM (
            SELECT ((trim(sched))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date AS d
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS sched
            WHERE NULLIF(trim(sched), '') IS NOT NULL
              AND ((trim(sched))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                >= v_addis_today
            UNION ALL
            SELECT gs.d::date AS d
            FROM generate_series(
              v_addis_today::timestamp,
              (v_addis_today + 6)::timestamp,
              interval '1 day'
            ) AS gs(d)
            WHERE p.type = 'hangout'
              AND COALESCE(p.is_recurring, false) = true
              AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
              AND EXTRACT(ISODOW FROM gs.d::date)::int = ANY (
                ARRAY(
                  SELECT CASE upper(btrim(rec.code))
                    WHEN 'MO' THEN 1
                    WHEN 'TU' THEN 2
                    WHEN 'WE' THEN 3
                    WHEN 'TH' THEN 4
                    WHEN 'FR' THEN 5
                    WHEN 'SA' THEN 6
                    WHEN 'SU' THEN 7
                    ELSE NULL
                  END
                  FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
                  WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
                )
              )
          ) cands
        )
      END AS next_relevant_day
    FROM posts p
    INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    WHERE
      (p_type IS NULL OR p.type = p_type)
      AND (p_tags IS NULL OR (p.tags IS NOT NULL AND p.tags && p_tags))
      -- Hard exclusions: any overlap with excluded tags removes the post (before pagination).
      AND (
        v_excluded IS NULL
        OR p.tags IS NULL
        OR NOT (p.tags && v_excluded)
      )
      -- Untagged: NULL or empty array. Default include=true preserves prior behavior.
      AND (
        v_include_untagged
        OR (
          p.tags IS NOT NULL
          AND COALESCE(cardinality(p.tags), 0) > 0
        )
      )
      AND (
        p_search IS NULL
        OR EXISTS (
          SELECT 1
          FROM regexp_split_to_table(btrim(p_search), '[[:space:]]+') AS qsplit(raw_tok)
          CROSS JOIN LATERAL (
            SELECT NULLIF(regexp_replace(lower(btrim(qsplit.raw_tok)), '^#+', ''), '') AS nq
          ) n
          WHERE n.nq IS NOT NULL
          AND (
            p.caption ILIKE '%' || n.nq || '%'
            OR EXISTS (
              SELECT 1
              FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) AS tag_arr(t)
              WHERE NULLIF(regexp_replace(lower(btrim(tag_arr.t)), '^#+', ''), '') IS NOT NULL
              AND regexp_replace(lower(btrim(tag_arr.t)), '^#+', '') ILIKE '%' || n.nq || '%'
            )
          )
        )
      )
      AND (
        author_profile.is_private = false
        OR v_viewer_profile_id = author_profile.id
        OR (author_profile.is_private = true AND mutual_follow.status = 'approved')
      )
      AND (
        p.visibility IS NULL
        OR p.visibility = 'public'
        OR p.visibility = 'anonymous'
        OR v_viewer_profile_id = author_profile.id
        OR (p.visibility = 'friends' AND mutual_follow.status = 'approved' AND reverse_follow.status = 'approved')
      )
      AND COALESCE(p.status, 'published') = 'published'
      AND (
        p.type != 'hangout'
        OR (
          p.type = 'hangout'
          AND (
            (
              COALESCE(p.is_recurring, false) = true
              AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
              AND EXISTS (
                SELECT 1
                FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
                WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
              )
            )
            OR (
              COALESCE(p.is_recurring, false) = false
              AND COALESCE(jsonb_array_length(p.selected_dates), 0) = 0
            )
            OR (
              COALESCE(p.is_recurring, false) = false
              AND EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
                WHERE NULLIF(trim(elem), '') IS NOT NULL
                  AND ((trim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                    >= (timezone('Africa/Addis_Ababa', now()))::date
              )
            )
          )
        )
      )
      AND (
        v_viewer_user_id IS NULL
        OR p.author_id IS NULL
        OR p.author_id = v_viewer_user_id
        OR NOT EXISTS (
          SELECT 1
          FROM public.user_blocks ub
          WHERE (ub.blocker_user_id = v_viewer_user_id AND ub.blocked_user_id = p.author_id)
             OR (ub.blocker_user_id = p.author_id AND ub.blocked_user_id = v_viewer_user_id)
        )
      )
      -- V1.1: hide non-ready attached video from Home Feed for everyone (including creator).
      -- Same predicate as post_has_nonready_attached_video. The helper stays for other callers.
      AND NOT EXISTS (
        SELECT 1
        FROM public.post_media pm
        WHERE pm.post_id = p.id
          AND pm.video_status IN ('pending', 'uploading', 'processing')
      )
      -- Optional friends-only filter: mutual approved follow in both directions (excludes self posts).
      AND (
        NOT COALESCE(p_friends_only, false)
        OR (
          mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved'
        )
      )
      -- Optional viewer-local occurrence filter (three modes; all skipped when inactive):
      -- 1) No filter â€” neither range nor single-day params fully set.
      -- 2) Range mode (week filters) â€” p_occurs_from + p_occurs_to + p_occurs_tz all set.
      --    Experiences and non-recurring hangouts qualify via selected_dates (A).
      --    Recurring hangouts qualify only via post_recurrence_covers_addis_day (B).
      -- 3) Single-day mode (Today/Tomorrow spotlight) — p_occurs_on + p_occurs_tz when range inactive.
      AND (
        (
          (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
        )
        OR (
          p_occurs_from IS NOT NULL
          AND p_occurs_to IS NOT NULL
          AND p_occurs_tz IS NOT NULL
          AND (
            (
              (
                p.type <> 'hangout'
                OR COALESCE(p.is_recurring, false) = false
              )
              AND EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS sched
                WHERE NULLIF(trim(sched), '') IS NOT NULL
                  AND (((trim(sched))::timestamptz AT TIME ZONE p_occurs_tz)::date
                       BETWEEN p_occurs_from AND p_occurs_to)
              )
            )
            OR (
              p.type = 'hangout'
              AND EXISTS (
                SELECT 1
                FROM generate_series(
                  p_occurs_from::timestamp,
                  p_occurs_to::timestamp,
                  interval '1 day'
                ) AS gs(d)
                WHERE public.post_recurrence_covers_addis_day(
                  p.selected_dates,
                  p.created_at,
                  p.is_recurring,
                  p.recurrence_days,
                  p.recurrence_ends_on,
                  gs.d::date
                )
              )
            )
          )
        )
        OR (
          (p_occurs_from IS NULL OR p_occurs_to IS NULL)
          AND p_occurs_on IS NOT NULL
          AND p_occurs_tz IS NOT NULL
          AND (
            (
              (
                p.type <> 'hangout'
                OR COALESCE(p.is_recurring, false) = false
              )
              AND EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS sched
                WHERE NULLIF(trim(sched), '') IS NOT NULL
                  AND (((trim(sched))::timestamptz AT TIME ZONE p_occurs_tz)::date = p_occurs_on)
              )
            )
            OR (
              p.type = 'hangout'
              AND public.post_recurrence_covers_addis_day(
                p.selected_dates,
                p.created_at,
                p.is_recurring,
                p.recurrence_days,
                p.recurrence_ends_on,
                p_occurs_on
              )
            )
          )
        )
      )
  ),
  true_total_cte AS (
    SELECT COUNT(*)::INTEGER AS cnt FROM eligible_base
  ),

  -- Ranking V2 (optimized): score only true Default-All.
  -- Reuses eligible_base columns (no second posts/profiles/follows join).
  -- Recurrence urgency: 7-day generate_series + ISODOW ANY (no days×codes cross join).
  scored AS (
    SELECT
      eb.id,
      eb.created_at,
      eb.interest_bucket,
      CASE
        WHEN NOT v_default_all THEN NULL::integer
        ELSE (
          CASE
            WHEN eb.post_type = 'hangout' AND eb.created_at >= (now() - interval '1 day') THEN 5
            WHEN eb.post_type = 'hangout' AND eb.created_at >= (now() - interval '2 days') THEN 3
            WHEN eb.post_type = 'hangout' AND eb.created_at >= (now() - interval '4 days') THEN 1
            ELSE 0
          END
          +
          CASE
            WHEN eb.post_type = 'hangout'
              AND eb.next_relevant_day IS NOT NULL
              AND eb.next_relevant_day >= v_addis_today
              AND eb.next_relevant_day < (v_addis_today + 7)
            THEN CASE
              WHEN eb.next_relevant_day <= v_addis_today THEN 8
              WHEN eb.next_relevant_day = (v_addis_today + 1) THEN 7
              WHEN eb.next_relevant_day <= (v_addis_today + 3) THEN 5
              ELSE 3
            END
            ELSE 0
          END
          +
          CASE
            WHEN eb.created_at >= (now() - interval '1 day') THEN 6
            WHEN eb.created_at >= (now() - interval '3 days') THEN 5
            WHEN eb.created_at >= (now() - interval '7 days') THEN 3
            WHEN eb.created_at >= (now() - interval '14 days') THEN 1
            ELSE 0
          END
          +
          CASE
            WHEN v_interested IS NOT NULL
              AND eb.tags IS NOT NULL
              AND eb.tags && v_interested
            THEN 5
            ELSE 0
          END
          +
          CASE eb.rel_rank
            WHEN 1 THEN 3
            WHEN 2 THEN 2
            ELSE 0
          END
          +
          LEAST(
            3,
            FLOOR((
              ln(1::numeric + eb.like_count::numeric)
              + ln(1::numeric + eb.save_count::numeric)
              + ln(1::numeric + eb.comment_count::numeric)
              + CASE
                  WHEN eb.post_type = 'experience'
                  THEN 0.25 * ln(1::numeric + eb.rating_count::numeric)
                  ELSE 0::numeric
                END
            ) / 2)::integer
          )
        )
      END AS for_you_score
    FROM eligible_base eb
  ),
  page_ids AS (
    SELECT
      id,
      created_at,
      interest_bucket,
      for_you_score
    FROM scored
    ORDER BY
      CASE WHEN v_default_all THEN for_you_score ELSE NULL END DESC NULLS LAST,
      CASE WHEN v_default_all THEN NULL ELSE interest_bucket END DESC NULLS LAST,
      created_at DESC,
      id DESC
    LIMIT p_limit
    OFFSET p_offset
  ),
  -- Social snapshot: page_ids only (never eligible_base).
  viewer_pair_own AS (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.creator_id = v_viewer_user_id
  ),
  viewer_open_plan_own AS (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.creator_id = v_viewer_user_id
  ),
  viewer_group_own AS (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'group_up'
      AND o.status = 'active'
      AND o.creator_id = v_viewer_user_id
  ),
  -- Same discoverable filters as get_group_up_counts_for_sources.
  group_discoverable_counts AS (
    SELECT
      o.source_post_id,
      count(*)::integer AS cnt
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts sp
      ON sp.id = o.source_post_id
    INNER JOIN public.profiles src_author
      ON src_author.user_id = sp.author_id
     AND src_author.deleted_at IS NULL
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(sp.id)
      AND COALESCE(sp.status, 'published') = 'published'
      AND sp.visibility = 'public'
      AND COALESCE(src_author.is_private, false) = false
      AND sp.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, sp.author_id)
      AND (
        o.creator_id = v_viewer_user_id
        OR EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = o.conversation_id
            AND cm.user_id = v_viewer_user_id
            AND cm.left_at IS NULL
        )
        OR (
          NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id
              AND dec.requester_id = v_viewer_user_id
              AND dec.status = 'declined'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id
              AND acc.requester_id = v_viewer_user_id
              AND acc.status = 'accepted'
          )
        )
      )
    GROUP BY o.source_post_id
  ),
  -- Active discoverable Pair Ups (Duo) for page_ids only — mirrors Group page-scoped aggregate.
  pair_discoverable_counts AS (
    SELECT
      o.source_post_id,
      count(*)::integer AS cnt
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    INNER JOIN public.posts sp
      ON sp.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.people_source_is_eligible(o.source_post_id)
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, sp.author_id)
    GROUP BY o.source_post_id
  ),
  filtered_posts AS (
    SELECT
      p.id,
      p.type,
      p.caption,
      p.is_anonymous,
      p.anonymous_name,
      p.anonymous_avatar,
      p.created_at,
      page_ids.interest_bucket AS interest_bucket,
      page_ids.for_you_score AS for_you_score,
      p.selected_dates,
      p.tags,
      p.author_id,
      jsonb_build_object(
        'id', author_profile.id,
        'username', author_profile.username,
        'display_name', author_profile.display_name,
        'avatar_url', author_profile.avatar_url,
        'echo_preset', author_profile.echo_preset
      ) AS author,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 'none'
        WHEN v_viewer_profile_id = author_profile.id THEN 'self'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
             AND reverse_follow.follower_id IS NOT NULL AND reverse_follow.status = 'approved'
        THEN 'friends'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
        THEN 'following'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'pending'
        THEN 'pending'
        ELSE 'none'
      END AS follow_status,
      CASE WHEN v_viewer_user_id IS NOT NULL AND user_like.post_id IS NOT NULL THEN true ELSE false END AS is_liked,
      CASE WHEN v_viewer_user_id IS NOT NULL AND user_save.post_id IS NOT NULL THEN true ELSE false END AS is_saved,
      COALESCE(p.like_count, 0) AS like_count,
      COALESCE(p.save_count, 0) AS save_count,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(p.like_count, 0) + COALESCE(demo.demo_like_count, 0)
        ELSE COALESCE(p.like_count, 0)
      END AS effective_like_count,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(p.save_count, 0) + COALESCE(demo.demo_save_count, 0)
        ELSE COALESCE(p.save_count, 0)
      END AS effective_save_count,
      COALESCE(p.comment_count, 0) AS comment_count,
      (SELECT COUNT(*)::int FROM activities a WHERE a.post_id = p.id) AS activity_count,
      EXISTS(
        SELECT 1 FROM activities a
        WHERE a.post_id = p.id AND a.images IS NOT NULL AND array_length(a.images, 1) > 0
      ) AS has_images,
      (
        SELECT (a.images)[1]::text
        FROM activities a
        WHERE a.post_id = p.id AND a.images IS NOT NULL AND array_length(a.images, 1) > 0
        ORDER BY a.order_idx ASC NULLS LAST
        LIMIT 1
      ) AS first_image_url,
      (
        SELECT COALESCE(SUM(array_length(a.images, 1)), 0)::int
        FROM activities a
        WHERE a.post_id = p.id
      ) AS image_count,
      CASE
        WHEN p.type = 'hangout' THEN
          jsonb_build_object(
            'currentUserStatus', COALESCE(user_rsvp.status, NULL),
            'going_count', COALESCE(rsvp_going_cnt.cnt, 0)
          )
        ELSE NULL
      END AS rsvp_data,
      p.rsvp_capacity AS rsvp_capacity,
      p.rating_enabled,
      p.rating_average,
      p.rating_count,
      CASE
        WHEN p.type = 'experience' THEN
          CASE
            WHEN (COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)) = 0 THEN 0
            ELSE ROUND(
              (
                (COALESCE(demo.demo_rating_average, 0)::numeric * COALESCE(demo.demo_rating_count, 0)::numeric) +
                (COALESCE(p.rating_average, 0)::numeric * COALESCE(p.rating_count, 0)::numeric)
              ) / NULLIF((COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0))::numeric, 0),
              2
            )
          END
        ELSE COALESCE(p.rating_average, 0)
      END AS effective_rating_average,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)
        ELSE COALESCE(p.rating_count, 0)
      END AS effective_rating_count,
      (
        SELECT pr.stars
        FROM post_ratings pr
        WHERE pr.post_id = p.id
          AND pr.user_id = v_viewer_user_id
        LIMIT 1
      ) AS viewer_rating,
      p.is_recurring AS is_recurring,
      p.recurrence_days AS recurrence_days,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        WHEN p.type = 'hangout' THEN (viewer_pair_own.source_post_id IS NOT NULL)
        WHEN p.type = 'experience' THEN (viewer_open_plan_own.source_post_id IS NOT NULL)
        ELSE false
      END AS duo_own_active,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        ELSE (viewer_group_own.source_post_id IS NOT NULL)
      END AS group_own_active,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        ELSE COALESCE(group_discoverable_counts.cnt, 0)
      END AS discoverable_group_count,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        ELSE COALESCE(pair_discoverable_counts.cnt, 0)
      END AS discoverable_pair_count,
      p.social_discovery_boosted_at AS social_discovery_boosted_at,
      p.media_order AS media_order,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', pm.id,
              'bunny_video_id', pm.bunny_video_id,
              'video_status', pm.video_status,
              'poster_url', pm.poster_url,
              'duration_sec', pm.duration_sec,
              'width', pm.width,
              'height', pm.height,
              'sort_order', pm.sort_order
            )
            ORDER BY pm.sort_order ASC NULLS LAST, pm.id ASC
          )
          FROM public.post_media pm
          WHERE pm.post_id = p.id
        ),
        '[]'::jsonb
      ) AS post_media,
      slot0.slot0_location_name,
      slot0.slot0_location_url,
      slot0.slot0_key_info,
      latest_comment.latest_comment_preview
    FROM page_ids
    INNER JOIN posts p ON p.id = page_ids.id
    INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    LEFT JOIN post_likes user_like ON
      user_like.post_id = p.id AND user_like.user_id = v_viewer_user_id
    LEFT JOIN saved_posts user_save ON
      user_save.post_id = p.id AND user_save.user_id = v_viewer_user_id
    LEFT JOIN public.post_demo_engagement demo ON
      demo.post_id = p.id
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS cnt
      FROM rsvp_responses r
      WHERE r.post_id = p.id AND r.status = 'going'
    ) rsvp_going_cnt ON true
    LEFT JOIN rsvp_responses user_rsvp ON
      user_rsvp.post_id = p.id AND user_rsvp.user_id = v_viewer_user_id
    LEFT JOIN viewer_pair_own ON viewer_pair_own.source_post_id = p.id
    LEFT JOIN viewer_open_plan_own ON viewer_open_plan_own.source_post_id = p.id
    LEFT JOIN viewer_group_own ON viewer_group_own.source_post_id = p.id
    LEFT JOIN group_discoverable_counts ON group_discoverable_counts.source_post_id = p.id
    LEFT JOIN pair_discoverable_counts ON pair_discoverable_counts.source_post_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        a.location_name AS slot0_location_name,
        a.location_url AS slot0_location_url,
        (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'title', 'V4KeyInfo',
                'value', COALESCE(ki.elem->>'value', '')
              )
              ORDER BY ki.ord
            ),
            '[]'::jsonb
          )
          FROM (
            SELECT x.elem, x.ord
            FROM jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(a.additional_info) = 'array' THEN a.additional_info
                ELSE '[]'::jsonb
              END
            ) WITH ORDINALITY AS x(elem, ord)
            WHERE btrim(COALESCE(x.elem->>'title', '')) = 'V4KeyInfo'
              AND NULLIF(btrim(COALESCE(x.elem->>'value', '')), '') IS NOT NULL
            ORDER BY x.ord
            LIMIT 4
          ) ki
        ) AS slot0_key_info
      FROM activities a
      WHERE a.post_id = p.id
      ORDER BY a.order_idx ASC NULLS LAST, a.created_at ASC
      LIMIT 1
    ) slot0 ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'id', c.id,
        'author_label', COALESCE(
          NULLIF(btrim(pr.display_name), ''),
          NULLIF(btrim(pr.username), ''),
          'Unknown User'
        ),
        'text', left(btrim(c.content), 160)
      ) AS latest_comment_preview
      FROM public.comments c
      LEFT JOIN public.profiles pr
        ON pr.user_id = c.author_id
       AND pr.deleted_at IS NULL
      WHERE c.post_id = p.id
        AND c.parent_id IS NULL
        AND c.is_deleted = false
        AND btrim(c.content) <> ''
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 1
    ) latest_comment ON true
    ORDER BY
      CASE WHEN page_ids.for_you_score IS NOT NULL THEN page_ids.for_you_score ELSE NULL END DESC NULLS LAST,
      page_ids.interest_bucket DESC,
      page_ids.created_at DESC,
      page_ids.id DESC
  )
  SELECT
    (SELECT cnt FROM true_total_cte),
    (SELECT jsonb_agg(
      jsonb_build_object(
        'id', fp.id,
        'caption', fp.caption,
        'author', fp.author,
        'created_at', fp.created_at,
        'type', fp.type,
        'tags', fp.tags,
        'is_liked', fp.is_liked,
        'is_saved', fp.is_saved,
        'like_count', fp.like_count,
        'save_count', fp.save_count,
        'effective_like_count', fp.effective_like_count,
        'effective_save_count', fp.effective_save_count,
        'comment_count', fp.comment_count,
        'follow_status', fp.follow_status,
        'activity_count', fp.activity_count,
        'first_image_url', fp.first_image_url,
        'has_images', fp.has_images,
        'image_count', fp.image_count,
        'is_anonymous', fp.is_anonymous,
        'anonymous_name', fp.anonymous_name,
        'anonymous_avatar', fp.anonymous_avatar,
        'selected_dates', fp.selected_dates,
        'author_id', fp.author_id,
        'rsvp_data', fp.rsvp_data,
        'rsvp_capacity', fp.rsvp_capacity,
        'rating_enabled', fp.rating_enabled,
        'rating_average', fp.rating_average,
        'rating_count', fp.rating_count,
        'effective_rating_average', fp.effective_rating_average,
        'effective_rating_count', fp.effective_rating_count,
        'viewer_rating', fp.viewer_rating,
        'is_recurring', fp.is_recurring,
        'recurrence_days', fp.recurrence_days,
        'duo_own_active', fp.duo_own_active,
        'group_own_active', fp.group_own_active,
        'discoverable_group_count', fp.discoverable_group_count,
        'discoverable_pair_count', fp.discoverable_pair_count,
        'social_discovery_boosted_at', fp.social_discovery_boosted_at,
        'media_order', fp.media_order,
        'post_media', fp.post_media,
        'slot0_location_name', fp.slot0_location_name,
        'slot0_location_url', fp.slot0_location_url,
        'slot0_key_info', fp.slot0_key_info,
        'latest_comment_preview', fp.latest_comment_preview
      ) ORDER BY
        CASE WHEN fp.for_you_score IS NOT NULL THEN fp.for_you_score ELSE NULL END DESC NULLS LAST,
        fp.interest_bucket DESC,
        fp.created_at DESC,
        fp.id DESC
    ) FROM filtered_posts fp)
  INTO v_true_total, v_posts
  FROM true_total_cte
  LIMIT 1;

  v_result := jsonb_build_object(
    'posts', COALESCE(v_posts, '[]'::jsonb),
    'count', COALESCE(v_true_total, 0)
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_follow_counts(p_profile_id uuid)
 RETURNS TABLE(following_count bigint, followers_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    (SELECT count(*) FROM public.follows
      WHERE follower_id = p_profile_id AND status = 'approved') AS following_count,
    (SELECT count(*) FROM public.follows
      WHERE following_id = p_profile_id AND status = 'approved') AS followers_count;
$function$;

CREATE OR REPLACE FUNCTION public.get_follow_list_with_profiles(p_profile_id uuid, p_mode text, p_viewer_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_users JSONB;
BEGIN
  -- Step 1: Get viewer's profile ID if viewer_user_id is provided (exclude soft-deleted)
  IF p_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = p_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  -- Step 2: Query follow list with profile data and viewer follow status
  WITH follow_list AS (
    SELECT DISTINCT
      -- Profile data
      profile.id,
      profile.user_id,
      profile.username,
      profile.display_name,
      profile.avatar_url,
      -- Follow relationship created_at (for ordering)
      follow_relationship.created_at as follow_created_at,
      -- Viewer's follow status for this profile
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 'none'
        WHEN v_viewer_profile_id = profile.id THEN 'self'
        WHEN viewer_follows_target.follower_id IS NOT NULL AND viewer_follows_target.status = 'approved' 
             AND target_follows_viewer.follower_id IS NOT NULL AND target_follows_viewer.status = 'approved' 
        THEN 'friends'
        WHEN viewer_follows_target.follower_id IS NOT NULL AND viewer_follows_target.status = 'approved' 
        THEN 'following'
        WHEN viewer_follows_target.follower_id IS NOT NULL AND viewer_follows_target.status = 'pending' 
        THEN 'pending'
        ELSE 'none'
      END as viewer_follow_status
    FROM follows follow_relationship
    -- Join to get the profile being followed/following (exclude soft-deleted)
    INNER JOIN profiles profile ON 
      ((p_mode = 'followers' AND profile.id = follow_relationship.follower_id)
       OR (p_mode = 'following' AND profile.id = follow_relationship.following_id))
      AND profile.deleted_at IS NULL
    -- Join to check if viewer follows this profile (for follow button status)
    LEFT JOIN follows viewer_follows_target ON 
      viewer_follows_target.follower_id = v_viewer_profile_id 
      AND viewer_follows_target.following_id = profile.id
    -- Join to check if this profile follows viewer (for mutual follow check)
    LEFT JOIN follows target_follows_viewer ON 
      target_follows_viewer.follower_id = profile.id 
      AND target_follows_viewer.following_id = v_viewer_profile_id
    WHERE
      -- Filter by mode: followers or following
      ((p_mode = 'followers' AND follow_relationship.following_id = p_profile_id)
       OR (p_mode = 'following' AND follow_relationship.follower_id = p_profile_id))
      -- Only show approved follows (not pending or declined)
      AND follow_relationship.status = 'approved'
    ORDER BY follow_relationship.created_at DESC
    LIMIT p_limit
    OFFSET p_offset
  )
  -- Aggregate results into JSON array
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', id,
      'user_id', user_id,
      'username', username,
      'display_name', display_name,
      'avatar_url', avatar_url,
      'viewer_follow_status', viewer_follow_status
    ) ORDER BY follow_created_at DESC
  )
  INTO v_users
  FROM follow_list;

  -- Step 3: Build final result
  v_result := jsonb_build_object(
    'users', COALESCE(v_users, '[]'::jsonb),
    'count', jsonb_array_length(COALESCE(v_users, '[]'::jsonb))
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_group_up_counts_for_sources(p_source_post_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_source_ids integer := 50;
  v_me uuid := auth.uid();
  v_ids uuid[];
  v_rows jsonb;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('counts', '[]'::jsonb);
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::uuid[])
  INTO v_ids
  FROM unnest(COALESCE(p_source_post_ids, ARRAY[]::uuid[])) AS x
  WHERE x IS NOT NULL;

  IF COALESCE(array_length(v_ids, 1), 0) > c_max_source_ids THEN
    RAISE EXCEPTION 'Too many source ids';
  END IF;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('counts', '[]'::jsonb);
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'source_post_id', c.source_post_id,
        'discoverable_group_count', c.cnt
      )
      ORDER BY c.source_post_id
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      o.source_post_id,
      count(*)::integer AS cnt
    FROM public.social_opportunities o
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.source_post_id = ANY (v_ids)
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND p.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND (
        o.creator_id = v_me
        OR EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = o.conversation_id
            AND cm.user_id = v_me
            AND cm.left_at IS NULL
        )
        OR (
          NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id
              AND dec.requester_id = v_me
              AND dec.status = 'declined'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id
              AND acc.requester_id = v_me
              AND acc.status = 'accepted'
          )
        )
      )
    GROUP BY o.source_post_id
  ) c;

  RETURN jsonb_build_object('counts', COALESCE(v_rows, '[]'::jsonb));
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_home_hangout_occurrence_day_counts(p_month_start date, p_viewer_user_id uuid DEFAULT NULL::uuid, p_friends_only boolean DEFAULT false, p_occurs_tz text DEFAULT 'Africa/Addis_Ababa'::text)
 RETURNS TABLE(day date, event_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_user_id uuid;
  v_viewer_profile_id uuid;
  v_month_start date;
  v_month_end date;
  v_tz text;
BEGIN
  -- Viewer identity from JWT only (NULL for anonymous). p_viewer_user_id is non-authoritative.
  v_viewer_user_id := auth.uid();

  IF p_month_start IS NULL THEN
    RAISE EXCEPTION 'p_month_start is required'
      USING ERRCODE = '22023';
  END IF;

  v_month_start := date_trunc('month', p_month_start)::date;
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

  v_tz := NULLIF(btrim(p_occurs_tz), '');
  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'p_occurs_tz is required'
      USING ERRCODE = '22023';
  END IF;

  IF v_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = v_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  RETURN QUERY
  WITH
  month_days AS (
    SELECT gs.d::date AS day
    FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
  ),
  eligible_posts AS (
    SELECT
      p.id,
      p.selected_dates,
      p.is_recurring,
      p.recurrence_days,
      p.recurrence_ends_on,
      p.created_at
    FROM posts p
    INNER JOIN profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    WHERE
      p.type = 'hangout'::post_type
      AND (
        author_profile.is_private = false
        OR v_viewer_profile_id = author_profile.id
        OR (
          author_profile.is_private = true
          AND mutual_follow.status = 'approved'
        )
      )
      AND (
        p.visibility IS NULL
        OR p.visibility = 'public'
        OR p.visibility = 'anonymous'
        OR v_viewer_profile_id = author_profile.id
        OR (
          p.visibility = 'friends'
          AND mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved'
        )
      )
      AND COALESCE(p.status, 'published') = 'published'
      AND (
        (
          COALESCE(p.is_recurring, false) = true
          AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
            WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
          )
        )
        OR (
          COALESCE(p.is_recurring, false) = false
          AND COALESCE(jsonb_array_length(p.selected_dates), 0) = 0
        )
        OR (
          COALESCE(p.is_recurring, false) = false
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(trim(elem), '') IS NOT NULL
              AND ((trim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                >= (timezone('Africa/Addis_Ababa', now()))::date
          )
        )
      )
      AND (
        v_viewer_user_id IS NULL
        OR NOT public.users_are_blocked_pair(v_viewer_user_id, p.author_id)
      )
      AND NOT public.post_has_nonready_attached_video(p.id)
      AND (
        NOT COALESCE(p_friends_only, false)
        OR (
          mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved'
        )
      )
      -- Calendar counts require a schedulable occurrence (exclude unscheduled hangouts).
      AND (
        COALESCE(p.is_recurring, false) = true
        OR COALESCE(jsonb_array_length(p.selected_dates), 0) > 0
      )
  ),
  post_day AS (
    SELECT DISTINCT ep.id AS post_id, md.day
    FROM eligible_posts ep
    CROSS JOIN month_days md
    WHERE (
      (
        COALESCE(ep.is_recurring, false) = false
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(COALESCE(ep.selected_dates, '[]'::jsonb)) AS sched
          WHERE NULLIF(trim(sched), '') IS NOT NULL
            AND (((trim(sched))::timestamptz AT TIME ZONE v_tz)::date = md.day)
        )
      )
      OR public.post_recurrence_covers_addis_day(
        ep.selected_dates,
        ep.created_at,
        ep.is_recurring,
        ep.recurrence_days,
        ep.recurrence_ends_on,
        md.day
      )
    )
  ),
  counts AS (
    SELECT pd.day, count(*)::integer AS event_count
    FROM post_day pd
    GROUP BY pd.day
  )
  SELECT
    md.day,
    COALESCE(c.event_count, 0)::integer AS event_count
  FROM month_days md
  LEFT JOIN counts c ON c.day = md.day
  ORDER BY md.day;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_invite_thread_for_viewer(p_thread_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_thread public.invite_threads%ROWTYPE;
  v_inv public.invites%ROWTYPE;
  v_other uuid;
  v_viewer_role text;
  v_blocked boolean := false;
  v_is_expired boolean;
  v_my_used integer;
  v_my_quota integer;
  v_my_remaining integer;
  v_can_compose boolean;
  v_post_type text;
  v_post_caption text;
  v_messages jsonb;
  v_participants jsonb;
  v_participant_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT *
  INTO v_thread
  FROM public.invite_threads t
  WHERE t.id = p_thread_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'thread_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_thread.thread_kind NOT IN ('personal', 'group') THEN
    RAISE EXCEPTION 'thread_not_chat' USING ERRCODE = '22023';
  END IF;

  IF v_thread.inviter_user_id = v_uid THEN
    v_viewer_role := 'inviter';
  ELSIF EXISTS (
    SELECT 1
    FROM public.invites i
    WHERE i.thread_id = p_thread_id
      AND i.invitee_id = v_uid
  ) THEN
    v_viewer_role := 'invitee';
  ELSE
    RAISE EXCEPTION 'not_participant' USING ERRCODE = '42501';
  END IF;

  IF v_viewer_role = 'invitee' THEN
    SELECT *
    INTO v_inv
    FROM public.invites i
    WHERE i.thread_id = p_thread_id
      AND i.invitee_id = v_uid
    ORDER BY i.created_at ASC
    LIMIT 1;
  ELSE
    SELECT *
    INTO v_inv
    FROM public.invites i
    WHERE i.thread_id = p_thread_id
    ORDER BY i.created_at ASC
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invite_row_missing' USING ERRCODE = 'P0001';
  END IF;

  IF v_thread.thread_kind = 'personal' THEN
    IF v_viewer_role = 'inviter' THEN
      v_other := v_inv.invitee_id;
    ELSE
      v_other := v_thread.inviter_user_id;
    END IF;

    v_blocked := COALESCE(public.users_are_blocked_pair(v_uid, v_other), false);
  ELSE
    v_other := NULL;

    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT v_thread.inviter_user_id AS user_id
        UNION
        SELECT i.invitee_id AS user_id
        FROM public.invites i
        WHERE i.thread_id = p_thread_id
      ) participants
      WHERE participants.user_id <> v_uid
        AND COALESCE(public.users_are_blocked_pair(v_uid, participants.user_id), false)
    )
    INTO v_blocked;
  END IF;

  v_is_expired :=
    (v_thread.expires_at IS NULL OR v_thread.expires_at <= now());

  SELECT p.type::text, p.caption
  INTO v_post_type, v_post_caption
  FROM public.posts p
  WHERE p.id = v_thread.post_id;

  SELECT COUNT(*)::integer
  INTO v_my_used
  FROM public.invite_thread_messages m
  WHERE m.thread_id = p_thread_id
    AND m.sender_user_id = v_uid;

  IF v_viewer_role = 'inviter' THEN
    v_my_quota := v_thread.inviter_message_quota;
  ELSE
    v_my_quota := v_thread.invitee_message_quota;
  END IF;

  v_my_remaining := GREATEST(v_my_quota - v_my_used, 0);

  v_can_compose :=
    (NOT v_blocked)
    AND (v_thread.closed_at IS NULL)
    AND (NOT v_is_expired)
    AND (v_my_remaining > 0);

  SELECT COUNT(*)::integer
  INTO v_participant_count
  FROM (
    SELECT v_thread.inviter_user_id AS user_id
    UNION
    SELECT i.invitee_id AS user_id
    FROM public.invites i
    WHERE i.thread_id = p_thread_id
  ) participants;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'user_id', participants.user_id,
        'role', participants.role,
        'is_viewer', participants.user_id = v_uid,
        'username', pr.username,
        'display_name', pr.display_name,
        'avatar_url', pr.avatar_url
      )
      ORDER BY participants.sort_order ASC, pr.display_name NULLS LAST, pr.username NULLS LAST
    ),
    '[]'::jsonb
  )
  INTO v_participants
  FROM (
    SELECT
      v_thread.inviter_user_id AS user_id,
      'inviter'::text AS role,
      0 AS sort_order
    UNION ALL
    SELECT
      i.invitee_id AS user_id,
      'invitee'::text AS role,
      1 AS sort_order
    FROM public.invites i
    WHERE i.thread_id = p_thread_id
  ) participants
  LEFT JOIN public.profiles pr
    ON pr.user_id = participants.user_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'sender_user_id', m.sender_user_id,
        'body', m.body,
        'created_at', m.created_at,
        'sender_profile', jsonb_build_object(
          'user_id', m.sender_user_id,
          'username', sender_profile.username,
          'display_name', sender_profile.display_name,
          'avatar_url', sender_profile.avatar_url
        ),
        'thumb_up_count',
        (
          SELECT COUNT(*)::integer
          FROM public.invite_message_reactions r
          WHERE r.message_id = m.id
            AND r.reaction_type = 'thumb_up'
        ),
        'viewer_has_thumb_up',
        EXISTS (
          SELECT 1
          FROM public.invite_message_reactions r2
          WHERE r2.message_id = m.id
            AND r2.user_id = v_uid
            AND r2.reaction_type = 'thumb_up'
        )
      )
      ORDER BY m.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_messages
  FROM public.invite_thread_messages m
  LEFT JOIN public.profiles sender_profile
    ON sender_profile.user_id = m.sender_user_id
  WHERE m.thread_id = p_thread_id;

  RETURN jsonb_build_object(
    'thread',
    jsonb_build_object(
      'id', v_thread.id,
      'post_id', v_thread.post_id,
      'thread_kind', v_thread.thread_kind,
      'expires_at', v_thread.expires_at,
      'closed_at', v_thread.closed_at,
      'inviter_message_quota', v_thread.inviter_message_quota,
      'invitee_message_quota', v_thread.invitee_message_quota,
      'max_body_length', v_thread.max_body_length,
      'created_at', v_thread.created_at
    ),
    'post_peek',
    jsonb_build_object(
      'post_id', v_thread.post_id,
      'post_type', v_post_type,
      'post_caption', v_post_caption
    ),
    'invite',
    jsonb_build_object(
      'invite_id', v_inv.id,
      'invite_note', v_inv.note,
      'invite_status', v_inv.status
    ),
    'viewer_role', v_viewer_role,
    'other_user_id', v_other,
    'participants', v_participants,
    'participant_count', v_participant_count,
    'messages', v_messages,
    'my_messages_used', v_my_used,
    'my_messages_remaining', v_my_remaining,
    'can_compose', v_can_compose,
    'is_expired', v_is_expired,
    'blocked_pair', v_blocked
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_duo_comment(p_post_id uuid, p_other_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_conv_id uuid;
  v_mode text;
  v_msg public.messages%ROWTYPE;
  v_private_denied boolean := false;
  v_recipient_private boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_post_id IS NULL OR p_other_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing post or user';
  END IF;

  IF p_other_user_id = v_me THEN
    RETURN jsonb_build_object('status', 'unavailable', 'message', NULL);
  END IF;

  IF public.users_are_blocked_pair(v_me, p_other_user_id) THEN
    RETURN jsonb_build_object('status', 'unavailable', 'message', NULL);
  END IF;

  IF v_me < p_other_user_id THEN
    v_low := v_me;
    v_high := p_other_user_id;
  ELSE
    v_low := p_other_user_id;
    v_high := v_me;
  END IF;

  SELECT c.id
  INTO v_conv_id
  FROM public.conversations c
  WHERE c.kind = 'direct'
    AND c.direct_user_low = v_low
    AND c.direct_user_high = v_high;

  IF v_conv_id IS NULL THEN
    RETURN jsonb_build_object('status', 'absent', 'message', NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members mem
    WHERE mem.conversation_id = v_conv_id
      AND mem.user_id = v_me
      AND mem.left_at IS NULL
  ) THEN
    RETURN jsonb_build_object('status', 'unavailable', 'message', NULL);
  END IF;

  v_mode := public.dm_direct_access_mode(v_me, p_other_user_id, v_conv_id);
  IF v_mode IS DISTINCT FROM 'full'
     AND v_mode IS DISTINCT FROM 'request' THEN
    SELECT COALESCE(pr.is_private, false)
    INTO v_recipient_private
    FROM public.profiles pr
    WHERE pr.user_id = p_other_user_id
      AND pr.deleted_at IS NULL;

    IF NOT FOUND OR NOT COALESCE(v_recipient_private, false) THEN
      RETURN jsonb_build_object('status', 'unavailable', 'message', NULL);
    END IF;

    IF NOT public.can_view_post_as(v_me, p_post_id) THEN
      RETURN jsonb_build_object('status', 'unavailable', 'message', NULL);
    END IF;

    v_private_denied := true;
  END IF;

  SELECT msg.*
  INTO v_msg
  FROM public.messages msg
  WHERE msg.conversation_id = v_conv_id
    AND msg.sender_user_id = v_me
    AND msg.message_kind = 'shared_post'
    AND msg.reference_type = 'post'
    AND msg.reference_id = p_post_id
    AND msg.reference_snapshot->>'origin' = 'duo'
  ORDER BY msg.created_at ASC, msg.id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    IF v_private_denied THEN
      RETURN jsonb_build_object('status', 'unavailable', 'message', NULL);
    END IF;
    RETURN jsonb_build_object('status', 'absent', 'message', NULL);
  END IF;

  RETURN jsonb_build_object(
    'status', 'sent',
    'message', jsonb_build_object(
      'id', v_msg.id,
      'body', v_msg.body,
      'created_at', v_msg.created_at,
      'conversation_id', v_msg.conversation_id,
      'reference_id', v_msg.reference_id
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_group_up_for_conversation(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_hist public.social_opportunities%ROWTYPE;
  v_conv public.conversations%ROWTYPE;
  v_post public.posts%ROWTYPE;
  v_can_renew boolean := false;
  v_active_found boolean := false;
  v_renew_source_post_id uuid;
  v_renew_last_occurs_at timestamptz;
  v_source_post_id uuid;
  v_group_up_occurs_at timestamptz;
  v_source_context jsonb := NULL;
  v_hist_found boolean := false;
BEGIN
  IF v_me IS NULL OR p_conversation_id IS NULL THEN
    RETURN jsonb_build_object(
      'opportunity', NULL,
      'can_renew', false,
      'renew_source_post_id', NULL,
      'renew_last_occurs_at', NULL,
      'conversation_title', NULL,
      'conversation_description', NULL,
      'source_context', NULL
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = p_conversation_id
      AND cm.user_id = v_me
      AND cm.left_at IS NULL
  ) THEN
    RETURN jsonb_build_object(
      'opportunity', NULL,
      'can_renew', false,
      'renew_source_post_id', NULL,
      'renew_last_occurs_at', NULL,
      'conversation_title', NULL,
      'conversation_description', NULL,
      'source_context', NULL
    );
  END IF;

  SELECT *
  INTO v_conv
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.kind = 'group_up'
    AND o.conversation_id = p_conversation_id
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  v_active_found := FOUND;

  SELECT *
  INTO v_hist
  FROM public.social_opportunities o
  WHERE o.kind = 'group_up'
    AND o.conversation_id = p_conversation_id
  ORDER BY o.created_at DESC
  LIMIT 1;

  v_hist_found := FOUND;

  IF v_hist_found AND v_hist.creator_id = v_me AND NOT v_active_found THEN
    v_can_renew := public.group_up_source_is_eligible(v_hist.source_post_id);
    IF v_can_renew THEN
      v_renew_source_post_id := v_hist.source_post_id;
      IF v_hist.occurs_at IS NOT NULL AND v_hist.occurs_at > now() THEN
        v_renew_last_occurs_at := v_hist.occurs_at;
      END IF;
    END IF;
  END IF;

  IF v_active_found THEN
    v_source_post_id := v_row.source_post_id;
    v_group_up_occurs_at := v_row.occurs_at;
  ELSIF v_hist_found THEN
    v_source_post_id := v_hist.source_post_id;
    v_group_up_occurs_at := v_hist.occurs_at;
  END IF;

  IF v_source_post_id IS NOT NULL THEN
    SELECT *
    INTO v_post
    FROM public.posts p
    WHERE p.id = v_source_post_id;

    IF FOUND AND v_post.type IN ('hangout', 'experience') THEN
      v_source_context := jsonb_build_object(
        'source_post_id', v_source_post_id,
        'post_type', v_post.type,
        'caption', v_post.caption,
        'is_recurring', v_post.is_recurring,
        'selected_dates', v_post.selected_dates,
        'recurrence_days', v_post.recurrence_days,
        'group_up_occurs_at', v_group_up_occurs_at
      );
    END IF;
  END IF;

  IF NOT v_active_found THEN
    RETURN jsonb_build_object(
      'opportunity', NULL,
      'can_renew', v_can_renew,
      'renew_source_post_id', v_renew_source_post_id,
      'renew_last_occurs_at', v_renew_last_occurs_at,
      'conversation_title', v_conv.title,
      'conversation_description', v_conv.description,
      'source_context', v_source_context
    );
  END IF;

  RETURN jsonb_build_object(
    'opportunity', public._group_up_opportunity_json(v_row),
    'can_renew', false,
    'renew_source_post_id', NULL,
    'renew_last_occurs_at', NULL,
    'conversation_title', v_conv.title,
    'conversation_description', v_conv.description,
    'source_context', v_source_context
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_group_up_for_source(p_source_post_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
BEGIN
  IF v_me IS NULL OR p_source_post_id IS NULL THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'group_up'
    AND o.status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  RETURN jsonb_build_object(
    'opportunity', public._group_up_opportunity_json(v_row)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_group_ups_for_sources(p_source_post_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_source_ids integer := 100;
  v_me uuid := auth.uid();
  v_ids uuid[];
  v_rows jsonb;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::uuid[])
  INTO v_ids
  FROM unnest(COALESCE(p_source_post_ids, ARRAY[]::uuid[])) AS x
  WHERE x IS NOT NULL;

  IF COALESCE(array_length(v_ids, 1), 0) > c_max_source_ids THEN
    RAISE EXCEPTION 'Too many source ids';
  END IF;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  SELECT COALESCE(
    jsonb_agg(public._group_up_opportunity_json(o) ORDER BY o.source_post_id),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.kind = 'group_up'
    AND o.status = 'active'
    AND o.source_post_id = ANY (v_ids);

  RETURN jsonb_build_object('opportunities', v_rows);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_interest_preferences()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_interested text[] := '{}'::text[];
  v_excluded text[] := '{}'::text[];
  v_include_untagged boolean := true;
  v_apply_to_people boolean := false;
  v_onboarding boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Require an active profile for the session user (same gate as prior Phase 1).
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT
    ip.home_interested_tags,
    ip.home_excluded_tags,
    ip.home_include_untagged,
    ip.apply_interests_to_people,
    ip.interest_onboarding_completed
  INTO
    v_interested,
    v_excluded,
    v_include_untagged,
    v_apply_to_people,
    v_onboarding
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND THEN
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_include_untagged := true;
    v_apply_to_people := false;
    v_onboarding := false;
  END IF;

  RETURN jsonb_build_object(
    'home_interested_tags', to_jsonb(coalesce(v_interested, '{}'::text[])),
    'home_excluded_tags', to_jsonb(coalesce(v_excluded, '{}'::text[])),
    'home_include_untagged', coalesce(v_include_untagged, true),
    'apply_interests_to_people', coalesce(v_apply_to_people, false),
    'interest_onboarding_completed', coalesce(v_onboarding, false)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_open_plan_for_source(p_source_post_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  IF p_source_post_id IS NULL THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'open_plan'
    AND o.status = 'active'
    AND o.discoverable_until > now()
    AND o.occurs_at > now()
    AND public.open_plan_source_is_eligible(o.source_post_id)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  RETURN jsonb_build_object(
    'opportunity', jsonb_build_object(
      'id', v_row.id,
      'source_post_id', v_row.source_post_id,
      'creator_id', v_row.creator_id,
      'status', v_row.status,
      'description', v_row.description,
      'occurs_at', v_row.occurs_at,
      'occurs_time_explicit', v_row.occurs_time_explicit,
      'discoverable_until', v_row.discoverable_until,
      'created_at', v_row.created_at,
      'closed_at', v_row.closed_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_open_plan_request(p_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_req public.open_plan_requests%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('request', NULL);
  END IF;

  IF p_opportunity_id IS NULL THEN
    RETURN jsonb_build_object('request', NULL);
  END IF;

  SELECT *
  INTO v_req
  FROM public.open_plan_requests r
  WHERE r.opportunity_id = p_opportunity_id
    AND r.requester_id = v_me
    AND r.status = 'pending'
  LIMIT 1;

  IF NOT FOUND THEN
    SELECT *
    INTO v_req
    FROM public.open_plan_requests r
    WHERE r.opportunity_id = p_opportunity_id
      AND r.requester_id = v_me
      AND r.status = 'accepted'
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    SELECT *
    INTO v_req
    FROM public.open_plan_requests r
    WHERE r.opportunity_id = p_opportunity_id
      AND r.requester_id = v_me
    ORDER BY r.created_at DESC
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('request', NULL);
  END IF;

  RETURN jsonb_build_object(
    'request', jsonb_build_object(
      'id', v_req.id,
      'opportunity_id', v_req.opportunity_id,
      'status', v_req.status,
      'created_at', v_req.created_at,
      'updated_at', v_req.updated_at,
      'resolved_at', v_req.resolved_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_open_plans_for_sources(p_source_post_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  c_max_source_ids integer := 100;
  v_ids uuid[];
  v_count integer;
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  IF p_source_post_ids IS NULL OR COALESCE(cardinality(p_source_post_ids), 0) = 0 THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  SELECT ARRAY_AGG(DISTINCT x)
  INTO v_ids
  FROM unnest(p_source_post_ids) AS x
  WHERE x IS NOT NULL;

  v_count := COALESCE(cardinality(v_ids), 0);
  IF v_count = 0 THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  IF v_count > c_max_source_ids THEN
    RAISE EXCEPTION 'Too many source ids';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'source_post_id', o.source_post_id,
        'creator_id', o.creator_id,
        'status', o.status,
        'description', o.description,
        'occurs_at', o.occurs_at,
        'occurs_time_explicit', o.occurs_time_explicit,
        'discoverable_until', o.discoverable_until,
        'created_at', o.created_at,
        'closed_at', o.closed_at
      )
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = ANY (v_ids)
    AND o.kind = 'open_plan'
    AND o.status = 'active'
    AND o.discoverable_until > now()
    AND o.occurs_at > now()
    AND public.open_plan_source_is_eligible(o.source_post_id);

  RETURN jsonb_build_object(
    'opportunities', COALESCE(v_rows, '[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_pair_up_for_source(p_source_post_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  IF p_source_post_id IS NULL THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
    AND public.people_source_is_eligible(o.source_post_id)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('opportunity', NULL);
  END IF;

  RETURN jsonb_build_object(
    'opportunity', jsonb_build_object(
      'id', v_row.id,
      'source_post_id', v_row.source_post_id,
      'status', v_row.status,
      'description', v_row.description,
      'discoverable_until', v_row.discoverable_until,
      'created_at', v_row.created_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_pair_ups_for_sources(p_source_post_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  c_max_source_ids integer := 100;
  v_ids uuid[];
  v_count integer;
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  IF p_source_post_ids IS NULL OR COALESCE(cardinality(p_source_post_ids), 0) = 0 THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  SELECT ARRAY_AGG(DISTINCT x)
  INTO v_ids
  FROM unnest(p_source_post_ids) AS x
  WHERE x IS NOT NULL;

  v_count := COALESCE(cardinality(v_ids), 0);
  IF v_count = 0 THEN
    RETURN jsonb_build_object('opportunities', '[]'::jsonb);
  END IF;

  IF v_count > c_max_source_ids THEN
    RAISE EXCEPTION 'Too many source ids';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'source_post_id', o.source_post_id,
        'status', o.status,
        'description', o.description,
        'discoverable_until', o.discoverable_until,
        'created_at', o.created_at
      )
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = ANY (v_ids)
    AND o.kind = 'pair_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
    AND public.people_source_is_eligible(o.source_post_id);

  RETURN jsonb_build_object(
    'opportunities', COALESCE(v_rows, '[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_or_create_direct_conversation(p_other_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_conv_id uuid;
  v_created boolean := false;
  v_row public.conversations%ROWTYPE;
  v_mode text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_other_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing other user';
  END IF;

  IF p_other_user_id = v_me THEN
    RAISE EXCEPTION 'Cannot create a direct conversation with yourself';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_other_user_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF public.users_are_blocked_pair(v_me, p_other_user_id) THEN
    RAISE EXCEPTION 'Cannot message this user';
  END IF;

  IF v_me < p_other_user_id THEN
    v_low := v_me;
    v_high := p_other_user_id;
  ELSE
    v_low := p_other_user_id;
    v_high := v_me;
  END IF;

  SELECT c.id
  INTO v_conv_id
  FROM public.conversations c
  WHERE c.kind = 'direct'
    AND c.direct_user_low = v_low
    AND c.direct_user_high = v_high;

  v_mode := public.dm_direct_access_mode(v_me, p_other_user_id, v_conv_id);

  IF v_mode = 'denied' THEN
    RAISE EXCEPTION 'DM_DIRECT_ACCESS_DENIED';
  END IF;

  IF v_conv_id IS NULL THEN
    INSERT INTO public.conversations (
      kind,
      created_by,
      direct_user_low,
      direct_user_high
    )
    VALUES (
      'direct',
      v_me,
      v_low,
      v_high
    )
    ON CONFLICT (direct_user_low, direct_user_high) DO NOTHING
    RETURNING id INTO v_conv_id;

    IF v_conv_id IS NOT NULL THEN
      v_created := true;
      INSERT INTO public.conversation_members (conversation_id, user_id)
      VALUES
        (v_conv_id, v_me),
        (v_conv_id, p_other_user_id);
    ELSE
      SELECT c.id
      INTO v_conv_id
      FROM public.conversations c
      WHERE c.kind = 'direct'
        AND c.direct_user_low = v_low
        AND c.direct_user_high = v_high;

      IF v_conv_id IS NULL THEN
        RAISE EXCEPTION 'Failed to resolve direct conversation';
      END IF;

      INSERT INTO public.conversation_members (conversation_id, user_id)
      VALUES (v_conv_id, v_me)
      ON CONFLICT (conversation_id, user_id) DO UPDATE
      SET left_at = NULL;

      INSERT INTO public.conversation_members (conversation_id, user_id)
      VALUES (v_conv_id, p_other_user_id)
      ON CONFLICT (conversation_id, user_id) DO NOTHING;
    END IF;
  ELSE
    INSERT INTO public.conversation_members (conversation_id, user_id)
    VALUES (v_conv_id, v_me)
    ON CONFLICT (conversation_id, user_id) DO UPDATE
    SET left_at = NULL;

    INSERT INTO public.conversation_members (conversation_id, user_id)
    VALUES (v_conv_id, p_other_user_id)
    ON CONFLICT (conversation_id, user_id) DO NOTHING;
  END IF;

  SELECT c.*
  INTO v_row
  FROM public.conversations c
  WHERE c.id = v_conv_id;

  RETURN jsonb_build_object(
    'conversation_id', v_row.id,
    'kind', v_row.kind,
    'other_user_id', p_other_user_id,
    'created', v_created,
    'created_at', v_row.created_at,
    'last_message_at', v_row.last_message_at,
    'last_message_preview', v_row.last_message_preview,
    'last_message_sender_id', v_row.last_message_sender_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_people_deck_seen(p_scope text)
 RETURNS TABLE(item_id uuid, seen_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_scope text := btrim(COALESCE(p_scope, ''));
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  IF v_scope NOT IN ('my_plans', 'discover', 'open_plans', 'groups_new') THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;

  RETURN QUERY
  SELECT s.item_id, s.seen_at
  FROM public.people_deck_seen s
  WHERE s.user_id = v_uid
    AND s.scope = v_scope
    AND s.seen_at >= now() - interval '14 days'
  ORDER BY s.seen_at DESC
  LIMIT 1000;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_people_opportunity_day_counts(p_month_start date, p_surface text, p_query text DEFAULT NULL::text, p_source_kind text DEFAULT NULL::text)
 RETURNS TABLE(day date, opportunity_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_surface text := lower(btrim(COALESCE(p_surface, '')));
  v_query text := NULLIF(lower(btrim(p_query)), '');
  v_kind text := NULLIF(lower(btrim(p_source_kind)), '');
  v_month_start date;
  v_month_end date;
  v_discover boolean;
  v_source_count integer;
BEGIN
  IF p_month_start IS NULL THEN
    RAISE EXCEPTION 'p_month_start is required'
      USING ERRCODE = '22023';
  END IF;

  IF v_me IS NULL OR v_surface NOT IN (
    'discover_events', 'discover_plans', 'duo', 'group_new'
  ) THEN
    RETURN;
  END IF;

  v_month_start := date_trunc('month', p_month_start)::date;
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

  IF v_surface = 'discover_plans' THEN
    v_query := NULL;
  END IF;

  IF v_surface <> 'group_new' THEN
    v_kind := NULL;
  ELSIF v_kind IS NULL OR v_kind = 'all' THEN
    v_kind := NULL;
  ELSIF v_kind NOT IN ('hangout', 'experience') THEN
    RETURN QUERY
    SELECT gs.d::date, 0::integer
    FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
    ORDER BY 1;
    RETURN;
  END IF;

  IF v_surface = 'discover_events' THEN
    SELECT pr.p2p_discover_enabled
    INTO v_discover
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL;
    IF NOT FOUND OR v_discover IS NOT TRUE THEN
      RETURN QUERY
      SELECT gs.d::date, 0::integer
      FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
      ORDER BY 1;
      RETURN;
    END IF;
  END IF;

  IF v_surface = 'duo' THEN
    SELECT COUNT(*)::integer
    INTO v_source_count
    FROM (
      SELECT DISTINCT o.source_post_id
      FROM public.social_opportunities o
      WHERE o.creator_id = v_me
        AND o.kind = 'pair_up'
        AND o.status = 'active'
        AND (
          (
            o.discoverable_until > now()
            AND public.people_source_is_eligible(o.source_post_id)
          )
          OR EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests i
            INNER JOIN public.social_opportunities other
              ON other.id = i.to_opportunity_id
             AND other.kind = 'pair_up'
             AND other.status = 'active'
             AND other.source_post_id = o.source_post_id
             AND other.creator_id <> v_me
            WHERE i.from_opportunity_id = o.id
              AND NOT EXISTS (
                SELECT 1
                FROM public.conversations c
                INNER JOIN public.messages msg
                  ON msg.conversation_id = c.id
                 AND msg.message_kind = 'match_context'
                 AND msg.reference_type = 'pair_up_match'
                 AND msg.reference_id = o.source_post_id
                WHERE c.kind = 'direct'
                  AND c.direct_user_low = LEAST(v_me, other.creator_id)
                  AND c.direct_user_high = GREATEST(v_me, other.creator_id)
              )
              AND (
                public.people_source_is_eligible(o.source_post_id)
                OR EXISTS (
                  SELECT 1
                  FROM public.social_opportunity_interests rev
                  WHERE rev.from_opportunity_id = other.id
                    AND rev.to_opportunity_id = o.id
                )
              )
          )
        )
    ) s;
    IF v_source_count > 500 THEN
      RAISE EXCEPTION 'Too many active Pair Ups';
    END IF;
    IF v_source_count = 0 THEN
      RETURN QUERY
      SELECT gs.d::date, 0::integer
      FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
      ORDER BY 1;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  WITH month_days AS (
    SELECT gs.d::date AS day
    FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
  ),
  eligible AS (
    SELECT
      o.id AS opportunity_id,
      'schedule'::text AS date_mode,
      NULL::timestamptz AS occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
     AND pr.p2p_discover_enabled = true
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE v_surface = 'discover_events'
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id <> v_me
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = o.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
        )
        OR (
          EXISTS (
            SELECT 1
            FROM public.discover_pair_up_candidate_pins pin
            WHERE pin.viewer_id = v_me
              AND pin.to_opportunity_id = o.id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            INNER JOIN public.social_opportunity_interests rev
              ON rev.to_opportunity_id = mine.id
             AND rev.from_opportunity_id = o.id
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
        )
      )
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND p.type = 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND public.people_source_is_eligible(o.source_post_id)

    UNION ALL

    SELECT
      o.id AS opportunity_id,
      'occurs_at'::text AS date_mode,
      o.occurs_at,
      NULL::boolean AS is_recurring,
      NULL::jsonb AS selected_dates,
      NULL::text[] AS recurrence_days,
      NULL::date AS recurrence_ends_on
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    WHERE v_surface = 'discover_plans'
      AND o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
      AND NOT EXISTS (
        SELECT 1
        FROM public.open_plan_requests acc
        WHERE acc.opportunity_id = o.id
          AND acc.requester_id = v_me
          AND acc.status = 'accepted'
      )

    UNION ALL

    SELECT
      o.id AS opportunity_id,
      'schedule'::text AS date_mode,
      NULL::timestamptz AS occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on
    FROM (
      SELECT
        mo.source_post_id,
        bool_or(
          mo.discoverable_until > now()
          AND public.people_source_is_eligible(mo.source_post_id)
        ) AS in_window
      FROM public.social_opportunities mo
      WHERE mo.creator_id = v_me
        AND mo.kind = 'pair_up'
        AND mo.status = 'active'
        AND (
          (
            mo.discoverable_until > now()
            AND public.people_source_is_eligible(mo.source_post_id)
          )
          OR EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests i
            INNER JOIN public.social_opportunities other
              ON other.id = i.to_opportunity_id
             AND other.kind = 'pair_up'
             AND other.status = 'active'
             AND other.source_post_id = mo.source_post_id
             AND other.creator_id <> v_me
            WHERE i.from_opportunity_id = mo.id
              AND NOT EXISTS (
                SELECT 1
                FROM public.conversations c
                INNER JOIN public.messages msg
                  ON msg.conversation_id = c.id
                 AND msg.message_kind = 'match_context'
                 AND msg.reference_type = 'pair_up_match'
                 AND msg.reference_id = mo.source_post_id
                WHERE c.kind = 'direct'
                  AND c.direct_user_low = LEAST(v_me, other.creator_id)
                  AND c.direct_user_high = GREATEST(v_me, other.creator_id)
              )
              AND (
                public.people_source_is_eligible(mo.source_post_id)
                OR EXISTS (
                  SELECT 1
                  FROM public.social_opportunity_interests rev
                  WHERE rev.from_opportunity_id = other.id
                    AND rev.to_opportunity_id = mo.id
                )
              )
          )
        )
      GROUP BY mo.source_post_id
    ) s
    INNER JOIN public.social_opportunities o
      ON o.source_post_id = s.source_post_id
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    WHERE v_surface = 'duo'
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND (
        (
          s.in_window
          AND o.discoverable_until > now()
        )
        OR EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          INNER JOIN public.social_opportunity_interests i
            ON i.from_opportunity_id = mine.id
           AND i.to_opportunity_id = o.id
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = s.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
            AND NOT EXISTS (
              SELECT 1
              FROM public.conversations c
              INNER JOIN public.messages msg
                ON msg.conversation_id = c.id
               AND msg.message_kind = 'match_context'
               AND msg.reference_type = 'pair_up_match'
               AND msg.reference_id = s.source_post_id
              WHERE c.kind = 'direct'
                AND c.direct_user_low = LEAST(v_me, o.creator_id)
                AND c.direct_user_high = GREATEST(v_me, o.creator_id)
            )
            AND (
              public.people_source_is_eligible(s.source_post_id)
              OR EXISTS (
                SELECT 1
                FROM public.social_opportunity_interests rev
                WHERE rev.from_opportunity_id = o.id
                  AND rev.to_opportunity_id = mine.id
              )
            )
        )
      )

    UNION ALL

    SELECT
      o.id AS opportunity_id,
      CASE
        WHEN p.type = 'experience' THEN 'occurs_at'
        ELSE 'schedule'
      END AS date_mode,
      o.occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on
    FROM public.social_opportunities o
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE v_surface = 'group_new'
      AND o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND (v_kind IS NULL OR p.type::text = v_kind)
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND p.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND (
        o.creator_id = v_me
        OR (
          NOT EXISTS (
            SELECT 1
            FROM public.conversation_members cm
            WHERE cm.conversation_id = o.conversation_id
              AND cm.user_id = v_me
              AND cm.left_at IS NULL
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id
              AND acc.requester_id = v_me
              AND acc.status = 'accepted'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id
              AND dec.requester_id = v_me
              AND dec.status = 'declined'
          )
        )
      )
  ),
  opportunity_day AS (
    SELECT DISTINCT e.opportunity_id, md.day
    FROM eligible e
    INNER JOIN month_days md
      ON (
        (
          e.date_mode = 'occurs_at'
          AND e.occurs_at IS NOT NULL
          AND (e.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date = md.day
        )
        OR (
          e.date_mode = 'schedule'
          AND COALESCE(e.is_recurring, false) = false
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(e.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(btrim(elem), '') IS NOT NULL
              AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date = md.day
          )
        )
        OR (
          e.date_mode = 'schedule'
          AND COALESCE(e.is_recurring, false) = true
          AND public.post_recurrence_series_is_open(e.recurrence_ends_on)
          AND (
            CASE EXTRACT(ISODOW FROM md.day)::integer
              WHEN 1 THEN 'MO'
              WHEN 2 THEN 'TU'
              WHEN 3 THEN 'WE'
              WHEN 4 THEN 'TH'
              WHEN 5 THEN 'FR'
              WHEN 6 THEN 'SA'
              ELSE 'SU'
            END
          ) = ANY (
            SELECT upper(btrim(code))
            FROM unnest(COALESCE(e.recurrence_days, ARRAY[]::text[])) AS rec(code)
          )
        )
      )
  ),
  counts AS (
    SELECT od.day, COUNT(*)::integer AS opportunity_count
    FROM opportunity_day od
    GROUP BY od.day
  )
  SELECT
    md.day,
    COALESCE(c.opportunity_count, 0)::integer AS opportunity_count
  FROM month_days md
  LEFT JOIN counts c ON c.day = md.day
  ORDER BY md.day;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_post_detail_with_related_data(p_post_id uuid, p_viewer_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_post JSONB;
BEGIN
  IF p_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = p_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  SELECT jsonb_build_object(
    'id', p.id,
    'type', p.type,
    'caption', p.caption,
    'created_at', p.created_at,
    'author_id', p.author_id,
    'status', p.status,
    'is_anonymous', p.is_anonymous,
    'anonymous_name', p.anonymous_name,
    'anonymous_avatar', p.anonymous_avatar,
    'visibility', p.visibility,
    'rsvp_capacity', p.rsvp_capacity,
    'selected_dates', p.selected_dates,
    'is_recurring', p.is_recurring,
    'recurrence_days', p.recurrence_days,
    'tags', p.tags,
    'rating_enabled', p.rating_enabled,
    'rating_average', p.rating_average,
    'rating_count', p.rating_count,
    'like_count', COALESCE(p.like_count, 0),
    'save_count', COALESCE(p.save_count, 0),
    'effective_like_count', CASE
      WHEN p.type = 'experience' THEN COALESCE(p.like_count, 0) + COALESCE(demo.demo_like_count, 0)
      ELSE COALESCE(p.like_count, 0)
    END,
    'effective_save_count', CASE
      WHEN p.type = 'experience' THEN COALESCE(p.save_count, 0) + COALESCE(demo.demo_save_count, 0)
      ELSE COALESCE(p.save_count, 0)
    END,
    'effective_rating_average', CASE
      WHEN p.type = 'experience' THEN
        CASE
          WHEN (COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)) = 0 THEN 0
          ELSE ROUND(
            (
              (COALESCE(demo.demo_rating_average, 0)::numeric * COALESCE(demo.demo_rating_count, 0)::numeric) +
              (COALESCE(p.rating_average, 0)::numeric * COALESCE(p.rating_count, 0)::numeric)
            ) / NULLIF((COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0))::numeric, 0),
            2
          )
        END
      ELSE COALESCE(p.rating_average, 0)
    END,
    'effective_rating_count', CASE
      WHEN p.type = 'experience' THEN COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)
      ELSE COALESCE(p.rating_count, 0)
    END,
    'viewer_rating', (
      SELECT pr.stars
      FROM post_ratings pr
      WHERE pr.post_id = p.id
        AND pr.user_id = p_viewer_user_id
      LIMIT 1
    ),
    'author', jsonb_build_object(
      'id', author_profile.id,
      'username', author_profile.username,
      'display_name', author_profile.display_name,
      'avatar_url', author_profile.avatar_url,
        'echo_preset', author_profile.echo_preset,
      'is_private', author_profile.is_private
    ),
    'follow_status', CASE
      WHEN v_viewer_profile_id IS NULL THEN 'none'
      WHEN v_viewer_profile_id = author_profile.id THEN 'self'
      WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
           AND reverse_follow.follower_id IS NOT NULL AND reverse_follow.status = 'approved'
      THEN 'friends'
      WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
      THEN 'following'
      WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'pending'
      THEN 'pending'
      ELSE 'none'
    END,
    'is_liked', CASE WHEN p_viewer_user_id IS NOT NULL AND user_like.post_id IS NOT NULL THEN true ELSE false END,
    'is_saved', CASE WHEN p_viewer_user_id IS NOT NULL AND user_save.post_id IS NOT NULL THEN true ELSE false END,
    'comment_count', COALESCE(p.comment_count, 0),
    'has_images', CASE
      WHEN EXISTS (
        SELECT 1
        FROM activities a
        WHERE a.post_id = p.id
          AND a.images IS NOT NULL
          AND array_length(a.images, 1) > 0
      ) THEN true
      ELSE false
    END,
    'activities', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', a.id,
            'title', a.title,
            'images', a.images,
            'order_idx', a.order_idx,
            'location_name', a.location_name,
            'location_desc', a.location_desc,
            'location_url', a.location_url,
            'location_notes', a.location_notes,
            'additional_info', a.additional_info,
            'tags', a.tags,
            'activity_type', a.activity_type,
            'section_body', a.section_body
          ) ORDER BY a.order_idx ASC
        )
        FROM activities a
        WHERE a.post_id = p.id
      ),
      '[]'::jsonb
    ),
    'rsvp_data', CASE
      WHEN p.type = 'hangout' THEN
        jsonb_build_object(
          'users', COALESCE(rsvp_users.json_array, '[]'::jsonb),
          'currentUserStatus', COALESCE(user_rsvp.status, NULL)
        )
      ELSE NULL
    END,
    'duo_own_active', CASE
      WHEN p_viewer_user_id IS NULL THEN NULL
      WHEN p.type = 'hangout' THEN EXISTS (
        SELECT 1 FROM public.social_opportunities o
        WHERE o.source_post_id = p.id
          AND o.kind = 'pair_up'
          AND o.status = 'active'
          AND o.creator_id = p_viewer_user_id
      )
      WHEN p.type = 'experience' THEN EXISTS (
        SELECT 1 FROM public.social_opportunities o
        WHERE o.source_post_id = p.id
          AND o.kind = 'open_plan'
          AND o.status = 'active'
          AND o.creator_id = p_viewer_user_id
      )
      ELSE false
    END,
    'group_own_active', CASE
      WHEN p_viewer_user_id IS NULL THEN NULL
      ELSE EXISTS (
        SELECT 1 FROM public.social_opportunities o
        WHERE o.source_post_id = p.id
          AND o.kind = 'group_up'
          AND o.status = 'active'
          AND o.creator_id = p_viewer_user_id
      )
    END,
    'discoverable_group_count', CASE
      WHEN p_viewer_user_id IS NULL THEN NULL
      ELSE (
        SELECT count(*)::integer
        FROM public.social_opportunities o
        INNER JOIN public.conversations c ON c.id = o.conversation_id
        INNER JOIN public.posts sp ON sp.id = o.source_post_id
        INNER JOIN public.profiles src_author
          ON src_author.user_id = sp.author_id
         AND src_author.deleted_at IS NULL
        WHERE o.source_post_id = p.id
          AND o.kind = 'group_up'
          AND o.status = 'active'
          AND o.discoverable_until > now()
          AND public.group_up_source_is_eligible(o.source_post_id)
          AND public.can_view_post(sp.id)
          AND COALESCE(sp.status, 'published') = 'published'
          AND sp.visibility = 'public'
          AND COALESCE(src_author.is_private, false) = false
          AND sp.type IN ('hangout', 'experience')
          AND NOT public.users_are_blocked_pair(p_viewer_user_id, o.creator_id)
          AND NOT public.users_are_blocked_pair(p_viewer_user_id, sp.author_id)
          AND (
            o.creator_id = p_viewer_user_id
            OR EXISTS (
              SELECT 1
              FROM public.conversation_members cm
              WHERE cm.conversation_id = o.conversation_id
                AND cm.user_id = p_viewer_user_id
                AND cm.left_at IS NULL
            )
            OR (
              NOT EXISTS (
                SELECT 1
                FROM public.group_up_requests dec
                WHERE dec.opportunity_id = o.id
                  AND dec.requester_id = p_viewer_user_id
                  AND dec.status = 'declined'
              )
              AND NOT EXISTS (
                SELECT 1
                FROM public.group_up_requests acc
                WHERE acc.opportunity_id = o.id
                  AND acc.requester_id = p_viewer_user_id
                  AND acc.status = 'accepted'
              )
            )
          )
      )
    END
  )
  INTO v_post
  FROM posts p
  INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
  LEFT JOIN follows mutual_follow ON
    mutual_follow.follower_id = v_viewer_profile_id
    AND mutual_follow.following_id = author_profile.id
  LEFT JOIN follows reverse_follow ON
    reverse_follow.follower_id = author_profile.id
    AND reverse_follow.following_id = v_viewer_profile_id
  LEFT JOIN post_likes user_like ON
    user_like.post_id = p.id
    AND user_like.user_id = p_viewer_user_id
  LEFT JOIN saved_posts user_save ON
    user_save.post_id = p.id
    AND user_save.user_id = p_viewer_user_id
  LEFT JOIN public.post_demo_engagement demo ON
    demo.post_id = p.id
  LEFT JOIN LATERAL (
    SELECT COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', sub.profile_id,
            'username', sub.username,
            'display_name', sub.display_name,
            'avatar_url', sub.avatar_url,
            'status', sub.status,
            'created_at', sub.created_at
          ) ORDER BY sub.created_at DESC
        )
        FROM (
          SELECT
            rsvp_profile.id as profile_id,
            rsvp_profile.username,
            rsvp_profile.display_name,
            rsvp_profile.avatar_url,
            rsvp_response.status,
            rsvp_response.created_at
          FROM rsvp_responses rsvp_response
          INNER JOIN profiles rsvp_profile ON rsvp_profile.user_id = rsvp_response.user_id AND rsvp_profile.deleted_at IS NULL
          WHERE rsvp_response.post_id = p.id
            AND rsvp_response.status = 'going'
          ORDER BY rsvp_response.created_at DESC
          LIMIT 10
        ) sub
      ),
      '[]'::jsonb
    ) as json_array
  ) rsvp_users ON true
  LEFT JOIN rsvp_responses user_rsvp ON
    user_rsvp.post_id = p.id
    AND user_rsvp.user_id = p_viewer_user_id
  WHERE p.id = p_post_id
    AND (
      p_viewer_user_id IS NULL
      OR NOT public.users_are_blocked_pair(p_viewer_user_id, p.author_id)
    )
    AND (
      author_profile.is_private = false
      OR v_viewer_profile_id = author_profile.id
      OR (author_profile.is_private = true AND mutual_follow.status = 'approved')
    )
    AND (
      p.visibility IS NULL
      OR p.visibility = 'public'
      OR p.visibility = 'anonymous'
      OR v_viewer_profile_id = author_profile.id
      OR (p.visibility = 'friends' AND mutual_follow.status = 'approved' AND reverse_follow.status = 'approved')
    )
    AND (
      COALESCE(p.status, 'published') = 'published'
      OR p.author_id = auth.uid()
    )
    -- V1: creator-only while any attached video is still processing.
    AND (
      p.author_id = auth.uid()
      OR NOT public.post_has_nonready_attached_video(p.id)
    );

  IF v_post IS NULL THEN
    v_result := jsonb_build_object('post', NULL, 'error', 'Post not found or access denied');
  ELSE
    v_result := jsonb_build_object('post', v_post);
  END IF;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_proj4_from_srid(integer)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
	BEGIN
	RETURN proj4text::text FROM public.spatial_ref_sys WHERE srid= $1;
	END;
	$function$;

CREATE OR REPLACE FUNCTION public.get_rsvp_list_with_profiles(p_post_id uuid, p_viewer_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result JSONB;
  v_users JSONB;
  v_current_user_status TEXT;
BEGIN
  -- p_viewer_user_id is retained for call-site compatibility; identity uses auth.uid().
  IF p_post_id IS NULL OR NOT public.can_view_post(p_post_id) THEN
    RETURN jsonb_build_object(
      'users', '[]'::jsonb,
      'currentUserStatus', NULL
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'username', p.username,
        'display_name', p.display_name,
        'avatar_url', p.avatar_url,
        'status', r.status,
        'created_at', r.created_at
      ) ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_users
  FROM rsvp_responses r
  INNER JOIN profiles p ON p.user_id = r.user_id AND p.deleted_at IS NULL
  WHERE r.post_id = p_post_id;

  IF auth.uid() IS NOT NULL THEN
    SELECT r.status
    INTO v_current_user_status
    FROM rsvp_responses r
    WHERE r.post_id = p_post_id
      AND r.user_id = auth.uid()
    LIMIT 1;
  END IF;

  v_result := jsonb_build_object(
    'users', COALESCE(v_users, '[]'::jsonb),
    'currentUserStatus', v_current_user_status
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_usage_kpis(p_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date;
  v_start date;
  v_from timestamptz;
  v_to timestamptz;
  v_metric text;
  v_events bigint;
  v_actors bigint;
  v_usage jsonb := '{}'::jsonb;
  v_comments bigint;
  v_open_plans bigint;
  v_group_ups bigint;
  v_duo_joins bigint;
  v_saves bigint;
  v_metrics text[] := ARRAY[
    'app_active',
    'people_visit',
    'tab_discover',
    'tab_duo',
    'tab_plans',
    'tab_groups',
    'duo_express',
    'duo_withdraw',
    'duo_complete',
    'post_detail_open',
    'profile_view',
    'post_save',
    'post_unsave'
  ];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT public.is_report_reviewer() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_days IS NULL OR p_days NOT IN (1, 7, 30) THEN
    RAISE EXCEPTION 'Invalid window';
  END IF;

  -- Admin-only read. A slow product count fails this call; it does not touch writes.
  PERFORM set_config('statement_timeout', '5000', true);

  v_today := (timezone('utc', now()))::date;
  v_start := v_today - (p_days - 1);
  v_from := v_start::timestamp AT TIME ZONE 'utc';
  v_to := (v_today + 1)::timestamp AT TIME ZONE 'utc';

  FOREACH v_metric IN ARRAY v_metrics LOOP
    SELECT COALESCE(sum(d.event_count), 0)::bigint
    INTO v_events
    FROM public.usage_daily d
    WHERE d.metric = v_metric
      AND d.day >= v_start
      AND d.day <= v_today;

    SELECT count(DISTINCT a.user_id)::bigint
    INTO v_actors
    FROM public.usage_daily_actors a
    WHERE a.metric = v_metric
      AND a.day >= v_start
      AND a.day <= v_today;

    v_usage := v_usage || jsonb_build_object(
      v_metric,
      jsonb_build_object(
        'events', v_events,
        'actors', v_actors
      )
    );
  END LOOP;

  -- Existing product rows. Counts only. Soft-deleted comments stay in the total.
  SELECT count(*)::bigint
  INTO v_comments
  FROM public.comments c
  WHERE c.created_at >= v_from
    AND c.created_at < v_to;

  SELECT count(*)::bigint
  INTO v_open_plans
  FROM public.open_plan_requests r
  WHERE r.created_at >= v_from
    AND r.created_at < v_to;

  SELECT count(*)::bigint
  INTO v_group_ups
  FROM public.group_up_requests r
  WHERE r.created_at >= v_from
    AND r.created_at < v_to;

  SELECT count(*)::bigint
  INTO v_duo_joins
  FROM public.social_opportunities o
  WHERE o.kind = 'pair_up'
    AND o.created_at >= v_from
    AND o.created_at < v_to;

  -- Rows still present. An unsave deletes the row, so this is not a save-action log.
  SELECT count(*)::bigint
  INTO v_saves
  FROM public.saved_posts s
  WHERE s.created_at >= v_from
    AND s.created_at < v_to;

  RETURN jsonb_build_object(
    'window_days', p_days,
    'usage', v_usage,
    'product', jsonb_build_object(
      'comments_created', v_comments,
      'open_plan_requests_created', v_open_plans,
      'group_up_requests_created', v_group_ups,
      'duo_joins_created', v_duo_joins,
      'current_saves_created', v_saves
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_posts_created_with_related_data(p_user_id uuid, p_viewer_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_include_drafts boolean DEFAULT false, p_is_owner boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_profile_id UUID;
  v_user_profile_id UUID;
  v_is_owner BOOLEAN;
  v_result JSONB;
  v_posts JSONB;
BEGIN
  v_is_owner := (
    auth.uid() IS NOT NULL
    AND p_user_id = auth.uid()
  );

  SELECT id INTO v_user_profile_id
  FROM profiles
  WHERE user_id = p_user_id AND deleted_at IS NULL
  LIMIT 1;

  IF p_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = p_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  WITH filtered_posts AS (
    SELECT DISTINCT
      p.id,
      p.type,
      p.caption,
      p.is_anonymous,
      p.anonymous_name,
      p.anonymous_avatar,
      p.created_at,
      p.selected_dates,
      p.tags,
      p.author_id,
      p.status,
      jsonb_build_object(
        'id', author_profile.id,
        'username', author_profile.username,
        'display_name', author_profile.display_name,
        'avatar_url', author_profile.avatar_url,
        'echo_preset', author_profile.echo_preset,
        'is_private', author_profile.is_private
      ) as author,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 'none'
        WHEN v_viewer_profile_id = author_profile.id THEN 'self'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
             AND reverse_follow.follower_id IS NOT NULL AND reverse_follow.status = 'approved'
        THEN 'friends'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
        THEN 'following'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'pending'
        THEN 'pending'
        ELSE 'none'
      END as follow_status,
      CASE WHEN p_viewer_user_id IS NOT NULL AND user_like.post_id IS NOT NULL THEN true ELSE false END as is_liked,
      CASE WHEN p_viewer_user_id IS NOT NULL AND user_save.post_id IS NOT NULL THEN true ELSE false END as is_saved,
      COALESCE(p.like_count, 0) as like_count,
      COALESCE(p.save_count, 0) as save_count,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(p.like_count, 0) + COALESCE(demo.demo_like_count, 0)
        ELSE COALESCE(p.like_count, 0)
      END as effective_like_count,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(p.save_count, 0) + COALESCE(demo.demo_save_count, 0)
        ELSE COALESCE(p.save_count, 0)
      END as effective_save_count,
      COALESCE(p.comment_count, 0) as comment_count,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM activities a
          WHERE a.post_id = p.id
            AND a.images IS NOT NULL
            AND array_length(a.images, 1) > 0
        ) THEN true
        ELSE false
      END as has_images,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', a.id,
              'images', to_jsonb(a.images),
              'created_at', a.created_at
            ) ORDER BY a.created_at
          )
          FROM activities a
          WHERE a.post_id = p.id
        ),
        '[]'::jsonb
      ) as activities,
      CASE
        WHEN p.type = 'hangout' THEN
          jsonb_build_object(
            'users', COALESCE(rsvp_users.json_array, '[]'::jsonb),
            'currentUserStatus', COALESCE(user_rsvp.status, NULL)
          )
        ELSE NULL
      END as rsvp_data,
      p.rsvp_capacity as rsvp_capacity,
      p.rating_enabled,
      p.rating_average,
      p.rating_count,
      CASE
        WHEN p.type = 'experience' THEN
          CASE
            WHEN (COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)) = 0 THEN 0
            ELSE ROUND(
              (
                (COALESCE(demo.demo_rating_average, 0)::numeric * COALESCE(demo.demo_rating_count, 0)::numeric) +
                (COALESCE(p.rating_average, 0)::numeric * COALESCE(p.rating_count, 0)::numeric)
              ) / NULLIF((COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0))::numeric, 0),
              2
            )
          END
        ELSE COALESCE(p.rating_average, 0)
      END as effective_rating_average,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)
        ELSE COALESCE(p.rating_count, 0)
      END as effective_rating_count,
      (
        SELECT pr.stars
        FROM post_ratings pr
        WHERE pr.post_id = p.id
          AND pr.user_id = p_viewer_user_id
        LIMIT 1
      ) as viewer_rating,
      p.media_order AS media_order,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', pm.id,
              'bunny_video_id', pm.bunny_video_id,
              'video_status', pm.video_status,
              'poster_url', pm.poster_url,
              'duration_sec', pm.duration_sec,
              'width', pm.width,
              'height', pm.height,
              'sort_order', pm.sort_order
            )
            ORDER BY pm.sort_order ASC NULLS LAST, pm.id ASC
          )
          FROM public.post_media pm
          WHERE pm.post_id = p.id
        ),
        '[]'::jsonb
      ) AS post_media,
      slot0.slot0_location_name,
      slot0.slot0_location_url,
      slot0.slot0_key_info,
      latest_comment.latest_comment_preview
    FROM posts p
    INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    LEFT JOIN post_likes user_like ON
      user_like.post_id = p.id
      AND user_like.user_id = p_viewer_user_id
    LEFT JOIN saved_posts user_save ON
      user_save.post_id = p.id
      AND user_save.user_id = p_viewer_user_id
    LEFT JOIN public.post_demo_engagement demo ON
      demo.post_id = p.id
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        (
          SELECT jsonb_agg(
          jsonb_build_object(
            'id', sub.profile_id,
            'username', sub.username,
            'display_name', sub.display_name,
            'avatar_url', sub.avatar_url,
            'status', sub.status,
            'created_at', sub.created_at
          ) ORDER BY sub.created_at DESC
          )
          FROM (
            SELECT
              rsvp_profile.id as profile_id,
              rsvp_profile.username,
              rsvp_profile.display_name,
              rsvp_profile.avatar_url,
              rsvp_response.status,
              rsvp_response.created_at
            FROM rsvp_responses rsvp_response
            INNER JOIN profiles rsvp_profile ON rsvp_profile.user_id = rsvp_response.user_id AND rsvp_profile.deleted_at IS NULL
            WHERE rsvp_response.post_id = p.id
              AND rsvp_response.status = 'going'
            ORDER BY rsvp_response.created_at DESC
            LIMIT 10
          ) sub
        ),
        '[]'::jsonb
      ) as json_array
    ) rsvp_users ON true
    LEFT JOIN rsvp_responses user_rsvp ON
      user_rsvp.post_id = p.id
      AND user_rsvp.user_id = p_viewer_user_id
    LEFT JOIN LATERAL (
      SELECT
        a.location_name AS slot0_location_name,
        a.location_url AS slot0_location_url,
        (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'title', 'V4KeyInfo',
                'value', COALESCE(ki.elem->>'value', '')
              )
              ORDER BY ki.ord
            ),
            '[]'::jsonb
          )
          FROM (
            SELECT x.elem, x.ord
            FROM jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(a.additional_info) = 'array' THEN a.additional_info
                ELSE '[]'::jsonb
              END
            ) WITH ORDINALITY AS x(elem, ord)
            WHERE btrim(COALESCE(x.elem->>'title', '')) = 'V4KeyInfo'
              AND NULLIF(btrim(COALESCE(x.elem->>'value', '')), '') IS NOT NULL
            ORDER BY x.ord
            LIMIT 4
          ) ki
        ) AS slot0_key_info
      FROM activities a
      WHERE a.post_id = p.id
      ORDER BY a.order_idx ASC NULLS LAST, a.created_at ASC
      LIMIT 1
    ) slot0 ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'id', c.id,
        'author_label', COALESCE(
          NULLIF(btrim(pr.display_name), ''),
          NULLIF(btrim(pr.username), ''),
          'Unknown User'
        ),
        'text', left(btrim(c.content), 160)
      ) AS latest_comment_preview
      FROM public.comments c
      LEFT JOIN public.profiles pr
        ON pr.user_id = c.author_id
       AND pr.deleted_at IS NULL
      WHERE c.post_id = p.id
        AND c.parent_id IS NULL
        AND c.is_deleted = false
        AND btrim(c.content) <> ''
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 1
    ) latest_comment ON true
    WHERE
      p.author_id = p_user_id
      AND (v_is_owner OR p.is_anonymous IS NULL OR p.is_anonymous = false)
      AND (
        CASE
          WHEN v_is_owner THEN
            (COALESCE(p_include_drafts, false)
             OR COALESCE(p.status, 'published') = 'published')
          ELSE
            public.can_view_post(p.id)
        END
      )
      AND (
        v_is_owner
        OR auth.uid() IS NULL
        OR NOT public.users_are_blocked_pair(auth.uid(), p_user_id)
      )
    ORDER BY p.created_at DESC
    LIMIT p_limit
    OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', id,
      'type', type,
      'caption', caption,
      'is_anonymous', is_anonymous,
      'anonymous_name', anonymous_name,
      'anonymous_avatar', anonymous_avatar,
      'created_at', created_at,
      'selected_dates', selected_dates,
      'tags', tags,
      'author_id', author_id,
      'status', status,
      'author', author,
      'follow_status', follow_status,
      'is_liked', is_liked,
      'is_saved', is_saved,
      'like_count', like_count,
      'save_count', save_count,
      'effective_like_count', effective_like_count,
      'effective_save_count', effective_save_count,
      'comment_count', comment_count,
      'has_images', has_images,
      'activities', activities,
      'rsvp_data', rsvp_data,
      'rsvp_capacity', rsvp_capacity,
      'rating_enabled', rating_enabled,
      'rating_average', rating_average,
      'rating_count', rating_count,
      'effective_rating_average', effective_rating_average,
      'effective_rating_count', effective_rating_count,
      'viewer_rating', viewer_rating,
      'media_order', media_order,
      'post_media', post_media,
      'slot0_location_name', slot0_location_name,
      'slot0_location_url', slot0_location_url,
      'slot0_key_info', slot0_key_info,
      'latest_comment_preview', latest_comment_preview
    ) ORDER BY created_at DESC
  )
  INTO v_posts
  FROM filtered_posts;

  v_result := jsonb_build_object(
    'posts', COALESCE(v_posts, '[]'::jsonb),
    'count', jsonb_array_length(COALESCE(v_posts, '[]'::jsonb))
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_posts_liked_with_related_data(p_user_id uuid, p_viewer_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_posts JSONB;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('posts', '[]'::jsonb, 'count', 0);
  END IF;
  p_viewer_user_id := auth.uid();

  IF p_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = p_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  WITH filtered_posts AS (
    SELECT DISTINCT
      p.id,
      p.type,
      p.caption,
      p.is_anonymous,
      p.anonymous_name,
      p.anonymous_avatar,
      p.created_at,
      p.selected_dates,
      p.tags,
      p.author_id,
      pl.id as like_id,
      pl.created_at as liked_at,
      jsonb_build_object(
        'id', author_profile.id,
        'username', author_profile.username,
        'display_name', author_profile.display_name,
        'avatar_url', author_profile.avatar_url,
        'is_private', author_profile.is_private
      ) as author,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 'none'
        WHEN v_viewer_profile_id = author_profile.id THEN 'self'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
             AND reverse_follow.follower_id IS NOT NULL AND reverse_follow.status = 'approved'
        THEN 'friends'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
        THEN 'following'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'pending'
        THEN 'pending'
        ELSE 'none'
      END as follow_status,
      CASE WHEN p_viewer_user_id IS NOT NULL AND user_like.post_id IS NOT NULL THEN true ELSE false END as is_liked,
      CASE WHEN p_viewer_user_id IS NOT NULL AND user_save.post_id IS NOT NULL THEN true ELSE false END as is_saved,
      COALESCE(p.like_count, 0) as like_count,
      (
        SELECT COUNT(*)
        FROM comments c
        WHERE c.post_id = p.id
          AND c.is_deleted = false
      ) as comment_count,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM activities a
          WHERE a.post_id = p.id
            AND a.images IS NOT NULL
            AND array_length(a.images, 1) > 0
        ) THEN true
        ELSE false
      END as has_images,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', a.id,
              'images', to_jsonb(a.images),
              'created_at', a.created_at
            ) ORDER BY a.created_at
          )
          FROM activities a
          WHERE a.post_id = p.id
        ),
        '[]'::jsonb
      ) as activities,
      CASE
        WHEN p.type = 'hangout' THEN
          jsonb_build_object(
            'users', COALESCE(rsvp_users.json_array, '[]'::jsonb),
            'currentUserStatus', COALESCE(user_rsvp.status, NULL)
          )
        ELSE NULL
      END as rsvp_data
    FROM post_likes pl
    INNER JOIN posts p ON p.id = pl.post_id
    INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    LEFT JOIN post_likes user_like ON
      user_like.post_id = p.id
      AND user_like.user_id = p_viewer_user_id
    LEFT JOIN saved_posts user_save ON
      user_save.post_id = p.id
      AND user_save.user_id = p_viewer_user_id
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', sub.profile_id,
              'username', sub.username,
              'display_name', sub.display_name,
              'avatar_url', sub.avatar_url,
              'status', sub.status,
              'created_at', sub.created_at
            ) ORDER BY sub.created_at DESC
          )
          FROM (
            SELECT
              rsvp_profile.id as profile_id,
              rsvp_profile.username,
              rsvp_profile.display_name,
              rsvp_profile.avatar_url,
              rsvp_response.status,
              rsvp_response.created_at
            FROM rsvp_responses rsvp_response
            INNER JOIN profiles rsvp_profile ON rsvp_profile.user_id = rsvp_response.user_id AND rsvp_profile.deleted_at IS NULL
            WHERE rsvp_response.post_id = p.id
              AND rsvp_response.status = 'going'
            ORDER BY rsvp_response.created_at DESC
            LIMIT 10
          ) sub
        ),
        '[]'::jsonb
      ) as json_array
    ) rsvp_users ON true
    LEFT JOIN rsvp_responses user_rsvp ON
      user_rsvp.post_id = p.id
      AND user_rsvp.user_id = p_viewer_user_id
    WHERE
      pl.user_id = p_user_id
      AND p.status = 'published'
      AND (
        author_profile.is_private = false
        OR v_viewer_profile_id = author_profile.id
        OR (author_profile.is_private = true AND mutual_follow.status = 'approved')
      )
    ORDER BY pl.created_at DESC
    LIMIT p_limit
    OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', id,
      'type', type,
      'caption', caption,
      'is_anonymous', is_anonymous,
      'anonymous_name', anonymous_name,
      'anonymous_avatar', anonymous_avatar,
      'created_at', created_at,
      'selected_dates', selected_dates,
      'tags', tags,
      'author_id', author_id,
      'like_id', like_id,
      'liked_at', liked_at,
      'author', author,
      'follow_status', follow_status,
      'is_liked', is_liked,
      'is_saved', is_saved,
      'like_count', like_count,
      'comment_count', comment_count,
      'has_images', has_images,
      'activities', activities,
      'rsvp_data', rsvp_data
    ) ORDER BY liked_at DESC
  )
  INTO v_posts
  FROM filtered_posts;

  v_result := jsonb_build_object(
    'posts', COALESCE(v_posts, '[]'::jsonb),
    'count', jsonb_array_length(COALESCE(v_posts, '[]'::jsonb))
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_posts_saved_with_related_data(p_user_id uuid, p_viewer_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_posts JSONB;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('posts', '[]'::jsonb, 'count', 0);
  END IF;
  p_viewer_user_id := auth.uid();

  IF p_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = p_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  WITH filtered_posts AS (
    SELECT DISTINCT
      p.id,
      p.type,
      p.caption,
      p.is_anonymous,
      p.anonymous_name,
      p.anonymous_avatar,
      p.created_at,
      p.selected_dates,
      p.tags,
      p.author_id,
      sp.id as saved_post_id,
      sp.created_at as saved_at,
      jsonb_build_object(
        'id', author_profile.id,
        'username', author_profile.username,
        'display_name', author_profile.display_name,
        'avatar_url', author_profile.avatar_url,
        'is_private', author_profile.is_private
      ) as author,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 'none'
        WHEN v_viewer_profile_id = author_profile.id THEN 'self'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
             AND reverse_follow.follower_id IS NOT NULL AND reverse_follow.status = 'approved'
        THEN 'friends'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
        THEN 'following'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'pending'
        THEN 'pending'
        ELSE 'none'
      END as follow_status,
      CASE WHEN p_viewer_user_id IS NOT NULL AND user_like.post_id IS NOT NULL THEN true ELSE false END as is_liked,
      CASE WHEN p_viewer_user_id IS NOT NULL AND user_save.post_id IS NOT NULL THEN true ELSE false END as is_saved,
      COALESCE(p.like_count, 0) as like_count,
      (
        SELECT COUNT(*)
        FROM comments c
        WHERE c.post_id = p.id
          AND c.is_deleted = false
      ) as comment_count,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM activities a
          WHERE a.post_id = p.id
            AND a.images IS NOT NULL
            AND array_length(a.images, 1) > 0
        ) THEN true
        ELSE false
      END as has_images,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', a.id,
              'images', to_jsonb(a.images),
              'created_at', a.created_at
            ) ORDER BY a.created_at
          )
          FROM activities a
          WHERE a.post_id = p.id
        ),
        '[]'::jsonb
      ) as activities,
      CASE
        WHEN p.type = 'hangout' THEN
          jsonb_build_object(
            'users', COALESCE(rsvp_users.json_array, '[]'::jsonb),
            'currentUserStatus', COALESCE(user_rsvp.status, NULL)
          )
        ELSE NULL
      END as rsvp_data,
      slot0.slot0_location_name,
      slot0.slot0_location_url,
      slot0.slot0_key_info,
      latest_comment.latest_comment_preview
    FROM saved_posts sp
    INNER JOIN posts p ON p.id = sp.post_id
    INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    LEFT JOIN post_likes user_like ON
      user_like.post_id = p.id
      AND user_like.user_id = p_viewer_user_id
    LEFT JOIN saved_posts user_save ON
      user_save.post_id = p.id
      AND user_save.user_id = p_viewer_user_id
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', sub.profile_id,
              'username', sub.username,
              'display_name', sub.display_name,
              'avatar_url', sub.avatar_url,
              'status', sub.status,
              'created_at', sub.created_at
            ) ORDER BY sub.created_at DESC
          )
          FROM (
            SELECT
              rsvp_profile.id as profile_id,
              rsvp_profile.username,
              rsvp_profile.display_name,
              rsvp_profile.avatar_url,
              rsvp_response.status,
              rsvp_response.created_at
            FROM rsvp_responses rsvp_response
            INNER JOIN profiles rsvp_profile ON rsvp_profile.user_id = rsvp_response.user_id AND rsvp_profile.deleted_at IS NULL
            WHERE rsvp_response.post_id = p.id
              AND rsvp_response.status = 'going'
            ORDER BY rsvp_response.created_at DESC
            LIMIT 10
          ) sub
        ),
        '[]'::jsonb
      ) as json_array
    ) rsvp_users ON true
    LEFT JOIN rsvp_responses user_rsvp ON
      user_rsvp.post_id = p.id
      AND user_rsvp.user_id = p_viewer_user_id
    LEFT JOIN LATERAL (
      SELECT
        a.location_name AS slot0_location_name,
        a.location_url AS slot0_location_url,
        (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'title', 'V4KeyInfo',
                'value', COALESCE(ki.elem->>'value', '')
              )
              ORDER BY ki.ord
            ),
            '[]'::jsonb
          )
          FROM (
            SELECT x.elem, x.ord
            FROM jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(a.additional_info) = 'array' THEN a.additional_info
                ELSE '[]'::jsonb
              END
            ) WITH ORDINALITY AS x(elem, ord)
            WHERE btrim(COALESCE(x.elem->>'title', '')) = 'V4KeyInfo'
              AND NULLIF(btrim(COALESCE(x.elem->>'value', '')), '') IS NOT NULL
            ORDER BY x.ord
            LIMIT 4
          ) ki
        ) AS slot0_key_info
      FROM activities a
      WHERE a.post_id = p.id
      ORDER BY a.order_idx ASC NULLS LAST, a.created_at ASC
      LIMIT 1
    ) slot0 ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'id', c.id,
        'author_label', COALESCE(
          NULLIF(btrim(pr.display_name), ''),
          NULLIF(btrim(pr.username), ''),
          'Unknown User'
        ),
        'text', left(btrim(c.content), 160)
      ) AS latest_comment_preview
      FROM public.comments c
      LEFT JOIN public.profiles pr
        ON pr.user_id = c.author_id
       AND pr.deleted_at IS NULL
      WHERE c.post_id = p.id
        AND c.parent_id IS NULL
        AND c.is_deleted = false
        AND btrim(c.content) <> ''
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 1
    ) latest_comment ON true
    WHERE
      sp.user_id = p_user_id
      AND p.status = 'published'
      AND (
        author_profile.is_private = false
        OR v_viewer_profile_id = author_profile.id
        OR (author_profile.is_private = true AND mutual_follow.status = 'approved')
      )
    ORDER BY sp.created_at DESC
    LIMIT p_limit
    OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', id,
      'type', type,
      'caption', caption,
      'is_anonymous', is_anonymous,
      'anonymous_name', anonymous_name,
      'anonymous_avatar', anonymous_avatar,
      'created_at', created_at,
      'selected_dates', selected_dates,
      'tags', tags,
      'author_id', author_id,
      'saved_post_id', saved_post_id,
      'saved_at', saved_at,
      'author', author,
      'follow_status', follow_status,
      'is_liked', is_liked,
      'is_saved', is_saved,
      'like_count', like_count,
      'comment_count', comment_count,
      'has_images', has_images,
      'activities', activities,
      'rsvp_data', rsvp_data,
      'slot0_location_name', slot0_location_name,
      'slot0_location_url', slot0_location_url,
      'slot0_key_info', slot0_key_info,
      'latest_comment_preview', latest_comment_preview
    ) ORDER BY saved_at DESC
  )
  INTO v_posts
  FROM filtered_posts;

  v_result := jsonb_build_object(
    'posts', COALESCE(v_posts, '[]'::jsonb),
    'count', jsonb_array_length(COALESCE(v_posts, '[]'::jsonb))
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.grant_report_reviewer(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_inserted uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing user';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_user_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  PERFORM pg_advisory_xact_lock(872341);

  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  INSERT INTO public.report_reviewers (user_id, can_manage_reviewers)
  VALUES (p_user_id, false)
  ON CONFLICT (user_id) DO NOTHING
  RETURNING report_reviewers.user_id INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'status', 'already_administrator');
  END IF;

  INSERT INTO public.report_reviewer_audit (action, actor_user_id, target_user_id)
  VALUES ('grant', v_actor, p_user_id);

  RETURN jsonb_build_object('ok', true, 'status', 'granted');
END;
$function$;

CREATE OR REPLACE FUNCTION public.group_up_push_delivery_state(p_request_id uuid, p_event_kind text, p_recipient_user_id uuid, p_conversation_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_requester uuid;
  v_creator uuid;
  v_conversation uuid;
  v_active boolean;
BEGIN
  IF p_event_kind IS DISTINCT FROM 'request'
     AND p_event_kind IS DISTINCT FROM 'accepted' THEN
    RETURN 'stale';
  END IF;

  SELECT r.status, r.requester_id, o.creator_id, o.conversation_id
  INTO v_status, v_requester, v_creator, v_conversation
  FROM public.group_up_requests r
  JOIN public.social_opportunities o ON o.id = r.opportunity_id
  WHERE r.id = p_request_id;

  IF NOT FOUND THEN
    RETURN 'stale';
  END IF;

  IF p_event_kind = 'request' THEN
    IF v_status = 'pending' AND v_creator = p_recipient_user_id THEN
      RETURN 'current';
    END IF;
    RETURN 'stale';
  END IF;

  IF v_status IS DISTINCT FROM 'accepted'
     OR v_requester IS DISTINCT FROM p_recipient_user_id
     OR v_conversation IS NULL
     OR p_conversation_id IS NULL
     OR v_conversation IS DISTINCT FROM p_conversation_id THEN
    RETURN 'stale';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = v_conversation
      AND cm.user_id = p_recipient_user_id
      AND cm.left_at IS NULL
  )
  INTO v_active;

  IF v_active THEN
    RETURN 'current';
  END IF;
  RETURN 'stale';
END;
$function$;

CREATE OR REPLACE FUNCTION public.group_up_source_is_eligible(p_post_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.posts p
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE p.id = p_post_id
      AND p.type IN ('hangout', 'experience')
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND (
        auth.uid() IS NULL
        OR NOT public.users_are_blocked_pair(auth.uid(), p.author_id)
      )
      AND (
        (
          p.type = 'hangout'
          AND COALESCE(p.is_recurring, false) = true
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
            WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
          )
          AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
        )
        OR (
          p.type = 'hangout'
          AND COALESCE(p.is_recurring, false) = false
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(btrim(elem), '') IS NOT NULL
              AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                >= (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
          )
        )
        OR (
          p.type = 'experience'
          AND (
            (
              COALESCE(p.is_recurring, false) = true
              AND EXISTS (
                SELECT 1
                FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
                WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
              )
              AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
            )
            OR (
              COALESCE(p.is_recurring, false) = false
              AND (
                NOT EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements_text(
                    COALESCE(p.selected_dates, '[]'::jsonb)
                  ) AS elem
                  WHERE NULLIF(btrim(elem), '') IS NOT NULL
                )
                OR EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements_text(
                    COALESCE(p.selected_dates, '[]'::jsonb)
                  ) AS elem
                  WHERE NULLIF(btrim(elem), '') IS NOT NULL
                    AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                      >= (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
                )
              )
            )
          )
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.profiles (user_id)
  values (NEW.id)
  on conflict (user_id) do nothing;

  -- seed a placeholder username so routing never 404s
  update public.profiles
     set username = coalesce(username, 'user_' || member_no)
   where user_id = NEW.id;

  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hide_direct_conversation_for_me(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_hidden_at timestamptz;
  v_now timestamptz := now();
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  SELECT c.kind
  INTO v_kind
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'direct' THEN
    RAISE EXCEPTION 'Not a direct conversation';
  END IF;

  SELECT m.inbox_hidden_at
  INTO v_hidden_at
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  -- Idempotent while still hidden: do not advance history cutoff.
  IF v_hidden_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'hidden', true
    );
  END IF;

  UPDATE public.conversation_members m
  SET
    inbox_hidden_at = v_now,
    history_visible_after = v_now,
    unread_count = 0
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'hidden', true
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.hide_group_conversation_for_me(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_hidden_at timestamptz;
  v_now timestamptz := now();
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  SELECT c.kind
  INTO v_kind
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Not a group conversation';
  END IF;

  SELECT m.inbox_hidden_at
  INTO v_hidden_at
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  -- Idempotent while still hidden: do not advance history cutoff.
  IF v_hidden_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'hidden', true
    );
  END IF;

  UPDATE public.conversation_members m
  SET
    inbox_hidden_at = v_now,
    history_visible_after = v_now,
    unread_count = 0
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'hidden', true
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.increment_my_xp(p_delta integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid;
  v_new_xp integer;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  update public.profiles
  set xp = greatest(coalesce(xp, 0) + p_delta, 0)
  where user_id = v_user_id
  returning xp into v_new_xp;

  if v_new_xp is null then
    raise exception 'Profile not found for user';
  end if;

  return v_new_xp;
end;
$function$;

CREATE OR REPLACE FUNCTION public.insert_match_context_message(p_conversation_id uuid, p_actor_user_id uuid, p_reference_type text, p_reference_id uuid, p_source_post_id uuid, p_occurs_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_preview text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caption text := '';
  v_subtype text;
  v_preview text;
  v_body text;
  v_snapshot jsonb;
  v_msg_id uuid;
  v_created_at timestamptz;
BEGIN
  IF p_conversation_id IS NULL
     OR p_actor_user_id IS NULL
     OR p_reference_id IS NULL
     OR p_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing match_context insert args';
  END IF;

  IF p_reference_type = 'open_plan_request' THEN
    v_subtype := 'open_plan_match';
  ELSIF p_reference_type = 'pair_up_match' THEN
    v_subtype := 'pair_up_match';
  ELSE
    RAISE EXCEPTION 'Invalid match_context reference_type: %', p_reference_type;
  END IF;

  SELECT COALESCE(p.caption, '')
  INTO v_caption
  FROM public.posts p
  WHERE p.id = p_source_post_id;

  IF NOT FOUND THEN
    v_caption := '';
  END IF;

  v_preview := COALESCE(NULLIF(btrim(COALESCE(p_preview, '')), ''), '');
  v_body := v_preview;

  v_snapshot := jsonb_build_object(
    'v', 1,
    'subtype', v_subtype,
    'source_post_id', p_source_post_id,
    'caption', v_caption,
    'occurs_at', to_jsonb(p_occurs_at)
  );

  INSERT INTO public.messages (
    conversation_id,
    sender_user_id,
    body,
    client_message_id,
    message_kind,
    reference_type,
    reference_id,
    reference_snapshot
  )
  VALUES (
    p_conversation_id,
    p_actor_user_id,
    v_body,
    gen_random_uuid(),
    'match_context',
    p_reference_type,
    p_reference_id,
    v_snapshot
  )
  ON CONFLICT (conversation_id, message_kind, reference_type, reference_id)
    WHERE message_kind = 'match_context'
  DO NOTHING
  RETURNING id, created_at INTO v_msg_id, v_created_at;

  IF v_msg_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.conversations c
  SET
    last_message_at = v_created_at,
    last_message_preview = left(
      COALESCE(NULLIF(v_preview, ''), 'Match'),
      200
    ),
    last_message_sender_id = p_actor_user_id,
    updated_at = now()
  WHERE c.id = p_conversation_id
    AND (
      c.last_message_at IS NULL
      OR c.last_message_at <= v_created_at
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_contained_2d(geometry, box2df)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 1
AS $function$SELECT $2 OPERATOR(public.~) $1;$function$;

CREATE OR REPLACE FUNCTION public.is_report_reviewer()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.report_reviewers r
    where r.user_id = auth.uid()
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_report_reviewer_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.report_reviewers rr
    WHERE rr.user_id = auth.uid()
      AND rr.can_manage_reviewers IS TRUE
  );
$function$;

CREATE OR REPLACE FUNCTION public.join_pair_up(p_source_post_id uuid, p_description text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_description text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF p_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing source post';
  END IF;

  IF NOT public.people_source_is_eligible(p_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  v_description := NULLIF(btrim(p_description), '');

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'opportunity', jsonb_build_object(
        'id', v_row.id,
        'source_post_id', v_row.source_post_id,
        'status', v_row.status,
        'description', v_row.description,
        'discoverable_until', v_row.discoverable_until,
        'created_at', v_row.created_at
      )
    );
  END IF;

  UPDATE public.social_opportunities
  SET status = 'expired',
      closed_at = now()
  WHERE creator_id = v_me
    AND source_post_id = p_source_post_id
    AND kind = 'pair_up'
    AND status = 'active'
    AND discoverable_until <= now();

  BEGIN
    INSERT INTO public.social_opportunities (
      kind,
      source_post_id,
      creator_id,
      status,
      description,
      discoverable_until
    )
    VALUES (
      'pair_up',
      p_source_post_id,
      v_me,
      'active',
      v_description,
      now() + interval '14 days'
    )
    RETURNING * INTO v_row;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT *
      INTO v_row
      FROM public.social_opportunities o
      WHERE o.creator_id = v_me
        AND o.source_post_id = p_source_post_id
        AND o.kind = 'pair_up'
        AND o.status = 'active'
        AND o.discoverable_until > now()
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE;
      END IF;
  END;

  RETURN jsonb_build_object(
    'opportunity', jsonb_build_object(
      'id', v_row.id,
      'source_post_id', v_row.source_post_id,
      'status', v_row.status,
      'description', v_row.description,
      'discoverable_until', v_row.discoverable_until,
      'created_at', v_row.created_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.leave_conversation(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_role text;
  v_other_admins integer;
  v_other_actives integer;
  v_promote uuid;
  v_now timestamptz := now();
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM public._lock_active_group_ups_for_conversation(p_conversation_id, v_me);
  PERFORM public._lock_group_conversation(p_conversation_id);
  PERFORM public._ensure_group_has_admin(p_conversation_id);

  SELECT m.role
  INTO v_role
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT COUNT(*)::integer
  INTO v_other_admins
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL
    AND m.role = 'admin'
    AND m.user_id <> v_me;

  SELECT COUNT(*)::integer
  INTO v_other_actives
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL
    AND m.user_id <> v_me;

  IF v_role = 'admin' AND v_other_admins = 0 AND v_other_actives > 0 THEN
    SELECT m.user_id
    INTO v_promote
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.left_at IS NULL
      AND m.user_id <> v_me
    ORDER BY m.joined_at ASC, m.user_id ASC
    LIMIT 1;

    IF v_promote IS NOT NULL THEN
      UPDATE public.conversation_members m
      SET role = 'admin'
      WHERE m.conversation_id = p_conversation_id
        AND m.user_id = v_promote
        AND m.left_at IS NULL;
    END IF;
  END IF;

  PERFORM public._close_active_group_ups_for_conversation(
    p_conversation_id,
    v_now,
    v_me
  );

  UPDATE public.conversation_members m
  SET left_at = v_now
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'left', true,
    'member_count', public._count_active_members(p_conversation_id)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.leave_pair_up(p_source_post_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_updated integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing source post';
  END IF;

  UPDATE public.social_opportunities
  SET status = 'closed',
      closed_at = now()
  WHERE creator_id = v_me
    AND source_post_id = p_source_post_id
    AND kind = 'pair_up'
    AND status = 'active';

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN jsonb_build_object(
    'opportunity', NULL,
    'closed', v_updated > 0
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_combined_discover_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_window integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_query text := NULL;
  v_filter_fp text := NULL;
  v_discover boolean;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_cursor_v integer;
  v_cursor_pv integer;
  v_cursor_w integer;
  v_cursor_ao timestamptz;
  v_cursor_id uuid;
  v_cursor_k text;
  v_cursor_sv integer;
  v_cursor_b integer;
  v_cursor_r integer;
  v_cursor_rel integer;
  v_cursor_tg integer;
  v_cursor_ft integer;
  v_cursor_t timestamptz;
  v_cursor_ko integer;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_viewer_profile_id uuid;
  v_viewer_fp text;
  v_apply boolean := false;
  v_interested text[] := '{}'::text[];
  v_excluded text[] := '{}'::text[];
  v_pref_fp text := 'off';
  v_as_of timestamptz;
  v_empty jsonb;
BEGIN
  v_empty := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL,
    'error', NULL
  );

  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  SELECT pr.p2p_discover_enabled
  INTO v_discover
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  IF NOT FOUND OR v_discover IS NOT TRUE THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF v_query IS NOT NULL OR p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(
      chr(31),
      coalesce(v_query, ''),
      coalesce(p_occurs_from::text, ''),
      coalesce(p_occurs_to::text, '')
    ));
  END IF;

  IF p_window IS NULL OR p_window < 0 OR p_window > 7 THEN
    RETURN v_empty;
  END IF;

  -- Bound worst-case work for this SECURITY DEFINER read (local to call).
  PERFORM set_config('statement_timeout', '8000', true);

  v_viewer_fp := left(md5(v_me::text), 8);

  SELECT pr.id
  INTO v_viewer_profile_id
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  SELECT
    ip.apply_interests_to_people,
    public.normalize_interest_tag_array(ip.home_interested_tags),
    public.normalize_interest_tag_array(ip.home_excluded_tags)
  INTO v_apply, v_interested, v_excluded
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND OR v_apply IS NOT TRUE THEN
    v_apply := false;
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_pref_fp := 'off';
  ELSE
    v_pref_fp := md5(concat_ws(
      chr(31),
      '1',
      array_to_string(v_interested, ','),
      array_to_string(v_excluded, ',')
    ));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      -- Discover v4 cursor encoding (base64url JSON). encode(..., 'base64')
      -- wraps at 76 chars; padding via length() that still includes whitespace
      -- is restored after strip.
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        E'\\s+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_v := (v_cursor_json ->> 'v')::integer;
      v_cursor_pv := (v_cursor_json ->> 'pv')::integer;
      v_cursor_w := (v_cursor_json ->> 'w')::integer;
      v_cursor_b := (v_cursor_json ->> 'b')::integer;
      v_cursor_r := (v_cursor_json ->> 'r')::integer;
      v_cursor_rel := (v_cursor_json ->> 'rel')::integer;
      v_cursor_tg := (v_cursor_json ->> 'tg')::integer;
      v_cursor_ft := (v_cursor_json ->> 'ft')::integer;
      v_cursor_sv := (v_cursor_json ->> 'sv')::integer;
      v_cursor_ao := (v_cursor_json ->> 'ao')::timestamptz;
      v_cursor_t := (v_cursor_json ->> 't')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      v_cursor_k := v_cursor_json ->> 'k';
      v_cursor_ko := (v_cursor_json ->> 'ko')::integer;
      IF v_cursor_v IS DISTINCT FROM 4
         OR v_cursor_pv IS DISTINCT FROM 1
         OR v_cursor_w IS DISTINCT FROM p_window
         OR (v_cursor_json ->> 'u') IS DISTINCT FROM v_viewer_fp
         OR (v_cursor_json ->> 'pref') IS DISTINCT FROM v_pref_fp
         OR v_cursor_b IS NULL OR v_cursor_b NOT IN (0, 1)
         OR v_cursor_r IS NULL OR v_cursor_r < 1
         OR v_cursor_rel IS NULL OR v_cursor_rel NOT IN (0, 1, 2)
         OR v_cursor_tg IS NULL OR v_cursor_tg NOT IN (-1, 0, 1)
         OR v_cursor_ft IS NULL OR v_cursor_ft NOT IN (0, 1)
         OR v_cursor_sv IS NULL OR v_cursor_sv NOT IN (0, 1)
         OR v_cursor_ao IS NULL
         OR v_cursor_t IS NULL
         OR v_cursor_id IS NULL
         OR v_cursor_k IS NULL OR v_cursor_k NOT IN ('event', 'plan')
         OR v_cursor_ko IS NULL OR v_cursor_ko NOT IN (0, 1)
         OR (v_cursor_k = 'event' AND v_cursor_ko IS DISTINCT FROM 0)
         OR (v_cursor_k = 'plan' AND v_cursor_ko IS DISTINCT FROM 1) THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
      v_as_of := v_cursor_ao;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  IF NOT v_has_cursor THEN
    v_as_of := now();
  END IF;

  WITH inbound_creators AS (
    SELECT DISTINCT from_opp.creator_id
    FROM public.social_opportunity_interests i
    INNER JOIN public.social_opportunities from_opp
      ON from_opp.id = i.from_opportunity_id
    INNER JOIN public.social_opportunities to_opp
      ON to_opp.id = i.to_opportunity_id
    WHERE to_opp.creator_id = v_me
      AND from_opp.kind = 'pair_up'
      AND from_opp.status = 'active'
      AND from_opp.discoverable_until > now()
      AND to_opp.kind = 'pair_up'
      AND to_opp.status = 'active'
      AND to_opp.discoverable_until > now()
  ),
  viewer_follows AS (
    SELECT f.following_id
    FROM public.follows f
    WHERE v_viewer_profile_id IS NOT NULL
      AND f.follower_id = v_viewer_profile_id
      AND f.status = 'approved'
  ),
  eligible_events AS (
    SELECT
      o.id,
      o.source_post_id,
      o.creator_id,
      o.description,
      o.discoverable_until,
      o.created_at,
      NULL::timestamptz AS occurs_at,
      NULL::boolean AS occurs_time_explicit,
      'event'::text AS candidate_kind,
      0 AS kind_ord,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.people_deck_seen seen_row
          WHERE seen_row.user_id = v_me
            AND seen_row.scope = 'discover'
            AND seen_row.item_id = o.id
            AND seen_row.seen_at <= v_as_of
            AND seen_row.seen_at >= v_as_of - interval '14 days'
        ) THEN 1
        ELSE 0
      END AS sv,
      CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested,
      CASE
        WHEN vf.following_id IS NOT NULL THEN 2
        WHEN (
          EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests di
            INNER JOIN public.social_opportunities mo
              ON mo.id = di.from_opportunity_id
             AND mo.source_post_id = o.source_post_id
             AND mo.creator_id = v_me
             AND mo.kind = 'pair_up'
             AND mo.status = 'active'
            WHERE di.to_opportunity_id = o.id
          )
          OR EXISTS (
            SELECT 1
            FROM public.conversations c
            INNER JOIN public.conversation_members mem
              ON mem.conversation_id = c.id
             AND mem.user_id = v_me
             AND mem.left_at IS NULL
            INNER JOIN public.messages msg
              ON msg.conversation_id = c.id
             AND msg.sender_user_id = v_me
             AND msg.message_kind = 'shared_post'
             AND msg.reference_type = 'post'
             AND msg.reference_id = o.source_post_id
             AND msg.reference_snapshot->>'origin' = 'duo'
            WHERE c.kind = 'direct'
              AND c.direct_user_low = CASE WHEN v_me < o.creator_id THEN v_me ELSE o.creator_id END
              AND c.direct_user_high = CASE WHEN v_me < o.creator_id THEN o.creator_id ELSE v_me END
              AND public.dm_direct_access_mode(v_me, o.creator_id, c.id) IN ('full', 'request')
          )
        ) THEN 1
        ELSE 0
      END AS rel,
      CASE
        WHEN v_apply IS NOT TRUE THEN 0
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_excluded), 0) > 0
         AND p.tags && v_excluded THEN -1
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_interested), 0) > 0
         AND p.tags && v_interested THEN 1
        ELSE 0
      END AS tg,
      CASE
        WHEN get_byte(decode(md5(o.creator_id::text), 'hex'), 0) % 8 = p_window THEN 1
        ELSE 0
      END AS ft
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
     AND pr.p2p_discover_enabled = true
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    LEFT JOIN inbound_creators ic
      ON ic.creator_id = o.creator_id
    LEFT JOIN viewer_follows vf
      ON vf.following_id = pr.id
    WHERE o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id <> v_me
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = o.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
        )
        OR (
          EXISTS (
            SELECT 1
            FROM public.discover_pair_up_candidate_pins pin
            WHERE pin.viewer_id = v_me
              AND pin.to_opportunity_id = o.id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            INNER JOIN public.social_opportunity_interests rev
              ON rev.to_opportunity_id = mine.id
             AND rev.from_opportunity_id = o.id
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
        )
      )
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND p.type = 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
      AND public.people_source_is_eligible(o.source_post_id)
  ),
  eligible_plans AS (
    SELECT
      o.id,
      o.source_post_id,
      o.creator_id,
      o.description,
      o.discoverable_until,
      o.created_at,
      o.occurs_at,
      o.occurs_time_explicit,
      'plan'::text AS candidate_kind,
      1 AS kind_ord,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.people_deck_seen seen_row
          WHERE seen_row.user_id = v_me
            AND seen_row.scope = 'open_plans'
            AND seen_row.item_id = o.id
            AND seen_row.seen_at <= v_as_of
            AND seen_row.seen_at >= v_as_of - interval '14 days'
        ) THEN 1
        ELSE 0
      END AS sv,
      CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested,
      CASE
        WHEN vf.following_id IS NOT NULL THEN 2
        WHEN (
          EXISTS (
            SELECT 1
            FROM public.conversations c
            INNER JOIN public.conversation_members mem
              ON mem.conversation_id = c.id
             AND mem.user_id = v_me
             AND mem.left_at IS NULL
            INNER JOIN public.messages msg
              ON msg.conversation_id = c.id
             AND msg.sender_user_id = v_me
             AND msg.message_kind = 'shared_post'
             AND msg.reference_type = 'post'
             AND msg.reference_id = o.source_post_id
             AND msg.reference_snapshot->>'origin' = 'duo'
            WHERE c.kind = 'direct'
              AND c.direct_user_low = CASE WHEN v_me < o.creator_id THEN v_me ELSE o.creator_id END
              AND c.direct_user_high = CASE WHEN v_me < o.creator_id THEN o.creator_id ELSE v_me END
              AND public.dm_direct_access_mode(v_me, o.creator_id, c.id) IN ('full', 'request')
          )
        ) THEN 1
        ELSE 0
      END AS rel,
      CASE
        WHEN v_apply IS NOT TRUE THEN 0
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_excluded), 0) > 0
         AND p.tags && v_excluded THEN -1
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_interested), 0) > 0
         AND p.tags && v_interested THEN 1
        ELSE 0
      END AS tg,
      CASE
        WHEN get_byte(decode(md5(o.creator_id::text), 'hex'), 0) % 8 = p_window THEN 1
        ELSE 0
      END AS ft
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    LEFT JOIN inbound_creators ic
      ON ic.creator_id = o.creator_id
    LEFT JOIN viewer_follows vf
      ON vf.following_id = pr.id
    WHERE o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND (p_occurs_from IS NULL OR (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date >= p_occurs_from)
      AND (p_occurs_to IS NULL OR (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date <= p_occurs_to)
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND NOT EXISTS (
        SELECT 1
        FROM public.open_plan_requests acc
        WHERE acc.opportunity_id = o.id
          AND acc.requester_id = v_me
          AND acc.status = 'accepted'
      )
  ),
  eligible AS (
    SELECT * FROM eligible_events
    UNION ALL
    SELECT * FROM eligible_plans
  ),
  ranked AS (
    SELECT
      e.*,
      row_number() OVER (
        PARTITION BY e.sv, e.interested, e.creator_id
        ORDER BY e.created_at DESC, e.kind_ord ASC, e.id DESC
      ) AS creator_rn
    FROM eligible e
  ),
  paged AS (
    SELECT r.*
    FROM ranked r
    WHERE (
      NOT v_has_cursor
      OR r.sv > v_cursor_sv
      OR (
        r.sv = v_cursor_sv
        AND (
          r.interested < v_cursor_b
          OR (
            r.interested = v_cursor_b
            AND (
              r.creator_rn > v_cursor_r
              OR (
                r.creator_rn = v_cursor_r
                AND (
                  r.rel < v_cursor_rel
                  OR (
                    r.rel = v_cursor_rel
                    AND (
                      r.tg < v_cursor_tg
                      OR (
                        r.tg = v_cursor_tg
                        AND (
                          r.ft < v_cursor_ft
                          OR (
                            r.ft = v_cursor_ft
                            AND (
                              r.created_at < v_cursor_t
                              OR (
                                r.created_at = v_cursor_t
                                AND (
                                  r.kind_ord > v_cursor_ko
                                  OR (
                                    r.kind_ord = v_cursor_ko
                                    AND r.id < v_cursor_id
                                  )
                                )
                              )
                            )
                          )
                        )
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
    )
    ORDER BY
      r.sv ASC,
      r.interested DESC,
      r.creator_rn ASC,
      r.rel DESC,
      r.tg DESC,
      r.ft DESC,
      r.created_at DESC,
      r.kind_ord ASC,
      r.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      row_to_json(t)::jsonb
      ORDER BY
        t.sv ASC,
        t.interested DESC,
        t.creator_rn ASC,
        t.rel DESC,
        t.tg DESC,
        t.ft DESC,
        t.created_at DESC,
        t.kind_ord ASC,
        t.opportunity_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      m.id AS opportunity_id,
      m.source_post_id,
      m.candidate_kind,
      m.kind_ord,
      m.description,
      m.discoverable_until,
      m.created_at,
      m.occurs_at,
      m.occurs_time_explicit,
      CASE
        WHEN m.candidate_kind = 'event' THEN m.creator_id
        ELSE NULL
      END AS creator_id,
      CASE
        WHEN m.candidate_kind = 'event' THEN pr.id
        ELSE NULL
      END AS profile_id,
      pr.display_name,
      CASE
        WHEN m.candidate_kind = 'event' THEN pr.username
        ELSE NULL
      END AS username,
      pr.avatar_url,
      pr.profile_photos,
      pr.echo_preset,
      pr.bio,
      p.caption AS source_caption,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.type
        ELSE 'experience'
      END AS source_type,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.created_at
        ELSE NULL
      END AS source_created_at,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.selected_dates
        ELSE NULL
      END AS source_selected_dates,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.is_recurring
        ELSE NULL
      END AS source_is_recurring,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.recurrence_days
        ELSE NULL
      END AS source_recurrence_days,
      CASE
        WHEN m.candidate_kind = 'event' THEN EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN public.social_opportunities mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
           AND mo.creator_id = v_me
           AND mo.kind = 'pair_up'
           AND mo.status = 'active'
          WHERE i.to_opportunity_id = m.id
        )
        ELSE NULL
      END AS expressed_by_me,
      CASE
        WHEN m.candidate_kind = 'event' THEN EXISTS (
          SELECT 1
          FROM public.conversations c
          INNER JOIN public.conversation_members mem
            ON mem.conversation_id = c.id
           AND mem.user_id = v_me
           AND mem.left_at IS NULL
          INNER JOIN public.messages msg
            ON msg.conversation_id = c.id
           AND msg.sender_user_id = v_me
           AND msg.message_kind = 'shared_post'
           AND msg.reference_type = 'post'
           AND msg.reference_id = m.source_post_id
           AND msg.reference_snapshot->>'origin' = 'duo'
          WHERE c.kind = 'direct'
            AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
            AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
            AND public.dm_direct_access_mode(v_me, m.creator_id, c.id) IN ('full', 'request')
        )
        ELSE NULL
      END AS duo_commented_by_me,
      CASE
        WHEN m.candidate_kind = 'event' THEN EXISTS (
          SELECT 1
          FROM public.social_opportunities mine_pool
          WHERE mine_pool.creator_id = v_me
            AND mine_pool.source_post_id = m.source_post_id
            AND mine_pool.kind = 'pair_up'
            AND mine_pool.status = 'active'
            AND mine_pool.discoverable_until > now()
        )
        ELSE NULL
      END AS viewer_has_active_pair_up,
      CASE
        WHEN m.candidate_kind = 'plan' THEN
          CASE
            WHEN EXISTS (
              SELECT 1
              FROM public.open_plan_requests pend
              WHERE pend.opportunity_id = m.id
                AND pend.requester_id = v_me
                AND pend.status = 'pending'
            ) THEN 'pending'
            ELSE NULL
          END
        ELSE NULL
      END AS my_request_status,
      m.creator_rn,
      m.interested,
      m.rel,
      m.tg,
      m.ft,
      m.sv
    FROM paged m
    INNER JOIN public.profiles pr
      ON pr.user_id = m.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = m.source_post_id
  ) t;


  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    -- Discover v4 keyset encoding + Combined kind discriminant (k, ko).
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(
                jsonb_strip_nulls(jsonb_build_object(
                  'v', 4,
                  'pv', 1,
                  'w', p_window,
                  'ao', v_as_of,
                  'u', v_viewer_fp,
                  'f', v_filter_fp,
                  'pref', v_pref_fp,
                  'b', (v_last ->> 'interested')::integer,
                  'r', (v_last ->> 'creator_rn')::integer,
                  'rel', (v_last ->> 'rel')::integer,
                  'tg', (v_last ->> 'tg')::integer,
                  'ft', (v_last ->> 'ft')::integer,
                  'sv', (v_last ->> 'sv')::integer,
                  't', v_last ->> 'created_at',
                  'i', v_last ->> 'opportunity_id',
                  'k', v_last ->> 'candidate_kind',
                  'ko', (v_last ->> 'kind_ord')::integer
                ))::text,
                'UTF8'
              ),
              'base64'
            ),
            E'\\s+',
            '',
            'g'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
    v_has_more := false;
    v_next_cursor := NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_strip_nulls(
        (elem
          - 'interested'
          - 'creator_rn'
          - 'rel'
          - 'tg'
          - 'ft'
          - 'sv'
          - 'kind_ord')
        || jsonb_build_object(
          'is_seen', COALESCE((elem ->> 'sv')::integer, 0) = 1
        )
      )
      ORDER BY ordinality
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
    WITH ORDINALITY AS x(elem, ordinality);

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor,
    'error', NULL
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_conversation_members(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_rows jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  SELECT c.kind
  INTO v_kind
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Not a group conversation';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = v_me
      AND m.left_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'user_id', t.user_id,
        'role', t.role,
        'joined_at', t.joined_at,
        'display_name', t.display_name,
        'username', t.username,
        'avatar_url', t.avatar_url, 'echo_preset', t.echo_preset
      )
      ORDER BY
        CASE WHEN t.role = 'admin' THEN 0 ELSE 1 END,
        t.joined_at ASC,
        t.user_id ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      m.user_id,
      m.role,
      m.joined_at,
      pr.display_name,
      pr.username,
      pr.avatar_url, pr.echo_preset
    FROM public.conversation_members m
    LEFT JOIN public.profiles pr
      ON pr.user_id = m.user_id
      AND pr.deleted_at IS NULL
    WHERE m.conversation_id = p_conversation_id
      AND m.left_at IS NULL
  ) t;

  RETURN jsonb_build_object(
    'members', v_rows
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_discover_pair_up_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_window integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_query text := NULL;
  v_filter_fp text := NULL;
  v_discover boolean;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_b integer;
  v_cursor_t timestamptz;
  v_cursor_id uuid;
  v_cursor_r integer;
  v_cursor_v integer;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_viewer_profile_id uuid;
  v_viewer_fp text;
  v_apply boolean := false;
  v_interested text[] := '{}'::text[];
  v_excluded text[] := '{}'::text[];
  v_pref_fp text := 'off';
  v_cursor_pv integer;
  v_cursor_w integer;
  v_cursor_rel integer;
  v_cursor_tg integer;
  v_cursor_ft integer;
  v_cursor_sv integer;
  v_cursor_ao timestamptz;
  v_as_of timestamptz;
  v_empty jsonb := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  SELECT pr.p2p_discover_enabled
  INTO v_discover
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  IF NOT FOUND OR v_discover IS NOT TRUE THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF v_query IS NOT NULL OR p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(chr(31), coalesce(v_query, ''), coalesce(p_occurs_from::text, ''), coalesce(p_occurs_to::text, '')));
  END IF;

  IF p_window IS NOT NULL AND (p_window < 0 OR p_window > 7) THEN
    RETURN v_empty;
  END IF;

  -- Legacy clients omit p_window. This branch is the v2 function body.
  IF p_window IS NULL THEN
    IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
      BEGIN
        -- encode(..., 'base64') wraps at 76 chars. Padding via length() that still
        -- counts those newlines yields invalid '=' padding; decode then throws and
        -- the EXCEPTION handler returns an empty page while has_more was true.
        v_cursor_raw := regexp_replace(
          replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
          E'\\s+',
          '',
          'g'
        );
        WHILE length(v_cursor_raw) % 4 <> 0 LOOP
          v_cursor_raw := v_cursor_raw || '=';
        END LOOP;
        v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
        v_cursor_v := (v_cursor_json ->> 'v')::integer;
        v_cursor_b := (v_cursor_json ->> 'b')::integer;
        v_cursor_r := (v_cursor_json ->> 'r')::integer;
        v_cursor_t := (v_cursor_json ->> 't')::timestamptz;
        v_cursor_id := (v_cursor_json ->> 'i')::uuid;
        IF v_cursor_v IS DISTINCT FROM 2
           OR v_cursor_b IS NULL OR v_cursor_b NOT IN (0, 1)
           OR v_cursor_r IS NULL OR v_cursor_r < 1
           OR v_cursor_t IS NULL
           OR v_cursor_id IS NULL THEN
          RETURN v_empty;
        END IF;
        IF v_filter_fp IS NULL THEN
          IF (v_cursor_json ->> 'f') IS NOT NULL THEN
            RETURN v_empty;
          END IF;
        ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
          RETURN v_empty;
        END IF;
        v_has_cursor := true;
      EXCEPTION
        WHEN OTHERS THEN
          RETURN v_empty;
      END;
    END IF;

    WITH inbound_creators AS (
      SELECT DISTINCT from_opp.creator_id
      FROM public.social_opportunity_interests i
      INNER JOIN public.social_opportunities from_opp
        ON from_opp.id = i.from_opportunity_id
      INNER JOIN public.social_opportunities to_opp
        ON to_opp.id = i.to_opportunity_id
      WHERE to_opp.creator_id = v_me
        AND from_opp.kind = 'pair_up'
        AND from_opp.status = 'active'
        AND from_opp.discoverable_until > now()
        AND to_opp.kind = 'pair_up'
        AND to_opp.status = 'active'
        AND to_opp.discoverable_until > now()
    ),
    eligible AS (
      SELECT
        o.id,
        o.source_post_id,
        o.creator_id,
        o.description,
        o.discoverable_until,
        o.created_at,
        CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested
      FROM public.social_opportunities o
      INNER JOIN public.profiles pr
        ON pr.user_id = o.creator_id
       AND pr.deleted_at IS NULL
       AND pr.p2p_discover_enabled = true
      INNER JOIN public.posts p
        ON p.id = o.source_post_id
      INNER JOIN public.profiles author_profile
        ON author_profile.user_id = p.author_id
       AND author_profile.deleted_at IS NULL
      LEFT JOIN inbound_creators ic
        ON ic.creator_id = o.creator_id
      WHERE o.kind = 'pair_up'
        AND o.status = 'active'
        AND o.discoverable_until > now()
        AND o.creator_id <> v_me
        AND (
          NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
          OR (
            EXISTS (
              SELECT 1
              FROM public.discover_pair_up_candidate_pins pin
              WHERE pin.viewer_id = v_me
                AND pin.to_opportunity_id = o.id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM public.social_opportunities mine
              INNER JOIN public.social_opportunity_interests rev
                ON rev.to_opportunity_id = mine.id
               AND rev.from_opportunity_id = o.id
              WHERE mine.creator_id = v_me
                AND mine.source_post_id = o.source_post_id
                AND mine.kind = 'pair_up'
                AND mine.status = 'active'
            )
          )
        )
        AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
        AND p.type = 'hangout'
        AND COALESCE(p.status, 'published') = 'published'
        AND p.visibility = 'public'
        AND COALESCE(author_profile.is_private, false) = false
        AND public.can_view_post(p.id)
        AND NOT public.users_are_blocked_pair(v_me, p.author_id)
        AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
        AND public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
        AND public.people_source_is_eligible(o.source_post_id)
    ),
    ranked AS (
      SELECT
        e.*,
        row_number() OVER (
          PARTITION BY e.interested, e.creator_id
          ORDER BY e.created_at DESC, e.id DESC
        ) AS creator_rn
      FROM eligible e
    ),
    paged AS (
      SELECT r.*
      FROM ranked r
      WHERE (
        NOT v_has_cursor
        OR r.interested < v_cursor_b
        OR (
          r.interested = v_cursor_b
          AND (
            r.creator_rn > v_cursor_r
            OR (r.creator_rn = v_cursor_r AND r.created_at < v_cursor_t)
            OR (
              r.creator_rn = v_cursor_r
              AND r.created_at = v_cursor_t
              AND r.id < v_cursor_id
            )
          )
        )
      )
      ORDER BY r.interested DESC, r.creator_rn ASC, r.created_at DESC, r.id DESC
      LIMIT (v_limit + 1)
    )
    SELECT COALESCE(
      jsonb_agg(
        row_to_json(t)::jsonb
        ORDER BY t.interested DESC, t.creator_rn ASC, t.created_at DESC, t.opportunity_id DESC
      ),
      '[]'::jsonb
    )
    INTO v_rows
    FROM (
      SELECT
        m.id AS opportunity_id,
        m.source_post_id,
        m.creator_id,
        m.description,
        m.discoverable_until,
        m.created_at,
        pr.id AS profile_id,
        pr.display_name,
        pr.username,
        pr.avatar_url,
        pr.profile_photos,
        pr.echo_preset,
        pr.bio,
        p.caption AS source_caption,
        p.type AS source_type,
        p.created_at AS source_created_at,
        p.selected_dates AS source_selected_dates,
        p.is_recurring AS source_is_recurring,
        p.recurrence_days AS source_recurrence_days,
        EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN public.social_opportunities mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
           AND mo.creator_id = v_me
           AND mo.kind = 'pair_up'
           AND mo.status = 'active'
          WHERE i.to_opportunity_id = m.id
        ) AS expressed_by_me,
        EXISTS (
          SELECT 1
          FROM public.conversations c
          INNER JOIN public.conversation_members mem
            ON mem.conversation_id = c.id
           AND mem.user_id = v_me
           AND mem.left_at IS NULL
          INNER JOIN public.messages msg
            ON msg.conversation_id = c.id
           AND msg.sender_user_id = v_me
           AND msg.message_kind = 'shared_post'
           AND msg.reference_type = 'post'
           AND msg.reference_id = m.source_post_id
           AND msg.reference_snapshot->>'origin' = 'duo'
          WHERE c.kind = 'direct'
            AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
            AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
            AND public.dm_direct_access_mode(v_me, m.creator_id, c.id) IN ('full', 'request')
        ) AS duo_commented_by_me,
        EXISTS (
          SELECT 1
          FROM public.social_opportunities mine_pool
          WHERE mine_pool.creator_id = v_me
            AND mine_pool.source_post_id = m.source_post_id
            AND mine_pool.kind = 'pair_up'
            AND mine_pool.status = 'active'
            AND mine_pool.discoverable_until > now()
        ) AS viewer_has_active_pair_up,
        m.creator_rn,
        m.interested
      FROM paged m
      INNER JOIN public.profiles pr
        ON pr.user_id = m.creator_id
       AND pr.deleted_at IS NULL
      INNER JOIN public.posts p
        ON p.id = m.source_post_id
    ) t;

    IF jsonb_array_length(v_rows) > v_limit THEN
      v_has_more := true;
      SELECT jsonb_agg(elem ORDER BY ordinality)
      INTO v_rows
      FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
      WHERE ordinality <= v_limit;
    END IF;

    IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
      v_last := v_rows -> -1;
      v_next_cursor := replace(
        replace(
          rtrim(
            regexp_replace(
              encode(
                convert_to(
                  jsonb_strip_nulls(jsonb_build_object(
                    'v', 2,
                    'b', (v_last ->> 'interested')::integer,
                    'r', (v_last ->> 'creator_rn')::integer,
                    't', v_last ->> 'created_at',
                    'i', v_last ->> 'opportunity_id',
                    'f', v_filter_fp
                  ))::text,
                  'UTF8'
                ),
                'base64'
              ),
              E'\\s+',
              '',
              'g'
            ),
            '='
          ),
          '+',
          '-'
        ),
        '/',
        '_'
      );
    END IF;

    IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
      v_has_more := false;
      v_next_cursor := NULL;
    END IF;

    SELECT COALESCE(
      jsonb_agg(elem - 'interested' - 'creator_rn' ORDER BY ordinality),
      '[]'::jsonb
    )
    INTO v_rows
    FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
      WITH ORDINALITY AS x(elem, ordinality);

    RETURN jsonb_build_object(
      'candidates', COALESCE(v_rows, '[]'::jsonb),
      'has_more', v_has_more,
      'next_cursor', v_next_cursor
    );
  END IF;

  -- Explicit window 0..7. Cursor v=4. Seen state is frozen at page 0.
  v_has_cursor := false;
  v_rows := '[]'::jsonb;
  v_has_more := false;
  v_next_cursor := NULL;
  v_viewer_fp := left(md5(v_me::text), 8);

  SELECT pr.id
  INTO v_viewer_profile_id
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  SELECT
    ip.apply_interests_to_people,
    public.normalize_interest_tag_array(ip.home_interested_tags),
    public.normalize_interest_tag_array(ip.home_excluded_tags)
  INTO v_apply, v_interested, v_excluded
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND OR v_apply IS NOT TRUE THEN
    v_apply := false;
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_pref_fp := 'off';
  ELSE
    v_pref_fp := md5(concat_ws(
      chr(31),
      '1',
      array_to_string(v_interested, ','),
      array_to_string(v_excluded, ',')
    ));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        E'\\s+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_v := (v_cursor_json ->> 'v')::integer;
      v_cursor_pv := (v_cursor_json ->> 'pv')::integer;
      v_cursor_w := (v_cursor_json ->> 'w')::integer;
      v_cursor_b := (v_cursor_json ->> 'b')::integer;
      v_cursor_r := (v_cursor_json ->> 'r')::integer;
      v_cursor_rel := (v_cursor_json ->> 'rel')::integer;
      v_cursor_tg := (v_cursor_json ->> 'tg')::integer;
      v_cursor_ft := (v_cursor_json ->> 'ft')::integer;
      v_cursor_sv := (v_cursor_json ->> 'sv')::integer;
      v_cursor_ao := (v_cursor_json ->> 'ao')::timestamptz;
      v_cursor_t := (v_cursor_json ->> 't')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_v IS DISTINCT FROM 4
         OR v_cursor_pv IS DISTINCT FROM 1
         OR v_cursor_w IS DISTINCT FROM p_window
         OR (v_cursor_json ->> 'u') IS DISTINCT FROM v_viewer_fp
         OR (v_cursor_json ->> 'pref') IS DISTINCT FROM v_pref_fp
         OR v_cursor_b IS NULL OR v_cursor_b NOT IN (0, 1)
         OR v_cursor_r IS NULL OR v_cursor_r < 1
         OR v_cursor_rel IS NULL OR v_cursor_rel NOT IN (0, 1, 2)
         OR v_cursor_tg IS NULL OR v_cursor_tg NOT IN (-1, 0, 1)
         OR v_cursor_ft IS NULL OR v_cursor_ft NOT IN (0, 1)
         OR v_cursor_sv IS NULL OR v_cursor_sv NOT IN (0, 1)
         OR v_cursor_ao IS NULL
         OR v_cursor_t IS NULL
         OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
      v_as_of := v_cursor_ao;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  IF NOT v_has_cursor THEN
    v_as_of := now();
  END IF;

  WITH inbound_creators AS (
    SELECT DISTINCT from_opp.creator_id
    FROM public.social_opportunity_interests i
    INNER JOIN public.social_opportunities from_opp
      ON from_opp.id = i.from_opportunity_id
    INNER JOIN public.social_opportunities to_opp
      ON to_opp.id = i.to_opportunity_id
    WHERE to_opp.creator_id = v_me
      AND from_opp.kind = 'pair_up'
      AND from_opp.status = 'active'
      AND from_opp.discoverable_until > now()
      AND to_opp.kind = 'pair_up'
      AND to_opp.status = 'active'
      AND to_opp.discoverable_until > now()
  ),
  viewer_follows AS (
    SELECT f.following_id
    FROM public.follows f
    WHERE v_viewer_profile_id IS NOT NULL
      AND f.follower_id = v_viewer_profile_id
      AND f.status = 'approved'
  ),
  eligible AS (
    SELECT
      o.id,
      o.source_post_id,
      o.creator_id,
      o.description,
      o.discoverable_until,
      o.created_at,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.people_deck_seen seen_row
          WHERE seen_row.user_id = v_me
            AND seen_row.scope = 'discover'
            AND seen_row.item_id = o.id
            AND seen_row.seen_at <= v_as_of
            AND seen_row.seen_at >= v_as_of - interval '14 days'
        ) THEN 1
        ELSE 0
      END AS sv,
      CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested,
      CASE
        WHEN vf.following_id IS NOT NULL THEN 2
        WHEN (
          EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests di
            INNER JOIN public.social_opportunities mo
              ON mo.id = di.from_opportunity_id
             AND mo.source_post_id = o.source_post_id
             AND mo.creator_id = v_me
             AND mo.kind = 'pair_up'
             AND mo.status = 'active'
            WHERE di.to_opportunity_id = o.id
          )
          OR EXISTS (
            SELECT 1
            FROM public.conversations c
            INNER JOIN public.conversation_members mem
              ON mem.conversation_id = c.id
             AND mem.user_id = v_me
             AND mem.left_at IS NULL
            INNER JOIN public.messages msg
              ON msg.conversation_id = c.id
             AND msg.sender_user_id = v_me
             AND msg.message_kind = 'shared_post'
             AND msg.reference_type = 'post'
             AND msg.reference_id = o.source_post_id
             AND msg.reference_snapshot->>'origin' = 'duo'
            WHERE c.kind = 'direct'
              AND c.direct_user_low = CASE WHEN v_me < o.creator_id THEN v_me ELSE o.creator_id END
              AND c.direct_user_high = CASE WHEN v_me < o.creator_id THEN o.creator_id ELSE v_me END
              AND public.dm_direct_access_mode(v_me, o.creator_id, c.id) IN ('full', 'request')
          )
        ) THEN 1
        ELSE 0
      END AS rel,
      CASE
        WHEN v_apply IS NOT TRUE THEN 0
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_excluded), 0) > 0
         AND p.tags && v_excluded THEN -1
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_interested), 0) > 0
         AND p.tags && v_interested THEN 1
        ELSE 0
      END AS tg,
      CASE
        WHEN get_byte(decode(md5(o.creator_id::text), 'hex'), 0) % 8 = p_window THEN 1
        ELSE 0
      END AS ft
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
     AND pr.p2p_discover_enabled = true
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    LEFT JOIN inbound_creators ic
      ON ic.creator_id = o.creator_id
    LEFT JOIN viewer_follows vf
      ON vf.following_id = pr.id
    WHERE o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id <> v_me
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = o.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
        )
        OR (
          EXISTS (
            SELECT 1
            FROM public.discover_pair_up_candidate_pins pin
            WHERE pin.viewer_id = v_me
              AND pin.to_opportunity_id = o.id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            INNER JOIN public.social_opportunity_interests rev
              ON rev.to_opportunity_id = mine.id
             AND rev.from_opportunity_id = o.id
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
        )
      )
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND p.type = 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
      AND public.people_source_is_eligible(o.source_post_id)
  ),
  ranked AS (
    SELECT
      e.*,
      row_number() OVER (
        PARTITION BY e.sv, e.interested, e.creator_id
        ORDER BY e.created_at DESC, e.id DESC
      ) AS creator_rn
    FROM eligible e
  ),
  paged AS (
    SELECT r.*
    FROM ranked r
    WHERE (
      NOT v_has_cursor
      OR r.sv > v_cursor_sv
      OR (
        r.sv = v_cursor_sv
        AND (
      r.interested < v_cursor_b
      OR (
        r.interested = v_cursor_b
        AND (
          r.creator_rn > v_cursor_r
          OR (
            r.creator_rn = v_cursor_r
            AND (
              r.rel < v_cursor_rel
              OR (
                r.rel = v_cursor_rel
                AND (
                  r.tg < v_cursor_tg
                  OR (
                    r.tg = v_cursor_tg
                    AND (
                      r.ft < v_cursor_ft
                      OR (
                        r.ft = v_cursor_ft
                        AND (
                          r.created_at < v_cursor_t
                          OR (
                            r.created_at = v_cursor_t
                            AND r.id < v_cursor_id
                          )
                        )
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
        )
      )
    )
    ORDER BY
      r.sv ASC,
      r.interested DESC,
      r.creator_rn ASC,
      r.rel DESC,
      r.tg DESC,
      r.ft DESC,
      r.created_at DESC,
      r.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      row_to_json(t)::jsonb
      ORDER BY
        t.sv ASC,
        t.interested DESC,
        t.creator_rn ASC,
        t.rel DESC,
        t.tg DESC,
        t.ft DESC,
        t.created_at DESC,
        t.opportunity_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      m.id AS opportunity_id,
      m.source_post_id,
      m.creator_id,
      m.description,
      m.discoverable_until,
      m.created_at,
      pr.id AS profile_id,
      pr.display_name,
      pr.username,
      pr.avatar_url,
      pr.profile_photos,
      pr.echo_preset,
      pr.bio,
      p.caption AS source_caption,
      p.type AS source_type,
      p.created_at AS source_created_at,
      p.selected_dates AS source_selected_dates,
      p.is_recurring AS source_is_recurring,
      p.recurrence_days AS source_recurrence_days,
      EXISTS (
        SELECT 1
        FROM public.social_opportunity_interests i
        INNER JOIN public.social_opportunities mo
          ON mo.id = i.from_opportunity_id
         AND mo.source_post_id = m.source_post_id
         AND mo.creator_id = v_me
         AND mo.kind = 'pair_up'
         AND mo.status = 'active'
        WHERE i.to_opportunity_id = m.id
      ) AS expressed_by_me,
      EXISTS (
        SELECT 1
        FROM public.conversations c
        INNER JOIN public.conversation_members mem
          ON mem.conversation_id = c.id
         AND mem.user_id = v_me
         AND mem.left_at IS NULL
        INNER JOIN public.messages msg
          ON msg.conversation_id = c.id
         AND msg.sender_user_id = v_me
         AND msg.message_kind = 'shared_post'
         AND msg.reference_type = 'post'
         AND msg.reference_id = m.source_post_id
         AND msg.reference_snapshot->>'origin' = 'duo'
        WHERE c.kind = 'direct'
          AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
          AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
          AND public.dm_direct_access_mode(v_me, m.creator_id, c.id) IN ('full', 'request')
      ) AS duo_commented_by_me,
      EXISTS (
        SELECT 1
        FROM public.social_opportunities mine_pool
        WHERE mine_pool.creator_id = v_me
          AND mine_pool.source_post_id = m.source_post_id
          AND mine_pool.kind = 'pair_up'
          AND mine_pool.status = 'active'
          AND mine_pool.discoverable_until > now()
      ) AS viewer_has_active_pair_up,
      m.creator_rn,
      m.interested,
      m.rel,
      m.tg,
      m.ft,
      m.sv
    FROM paged m
    INNER JOIN public.profiles pr
      ON pr.user_id = m.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = m.source_post_id
  ) t;

  IF jsonb_array_length(v_rows) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(
                jsonb_strip_nulls(jsonb_build_object(
                  'v', 4,
                  'pv', 1,
                  'w', p_window,
                  'ao', v_as_of,
                  'u', v_viewer_fp,
                  'f', v_filter_fp,
                  'pref', v_pref_fp,
                  'b', (v_last ->> 'interested')::integer,
                  'r', (v_last ->> 'creator_rn')::integer,
                  'rel', (v_last ->> 'rel')::integer,
                  'tg', (v_last ->> 'tg')::integer,
                  'ft', (v_last ->> 'ft')::integer,
                  'sv', (v_last ->> 'sv')::integer,
                  't', v_last ->> 'created_at',
                  'i', v_last ->> 'opportunity_id'
                ))::text,
                'UTF8'
              ),
              'base64'
            ),
            E'\\s+',
            '',
            'g'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
    v_has_more := false;
    v_next_cursor := NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      (
        (elem - 'interested' - 'creator_rn' - 'rel' - 'tg' - 'ft' - 'sv')
        || jsonb_build_object(
          'is_seen', COALESCE((elem ->> 'sv')::integer, 0) = 1
        )
      )
      ORDER BY ordinality
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
    WITH ORDINALITY AS x(elem, ordinality);

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_dm_image_sign_targets(p_user_id uuid, p_message_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit integer;
BEGIN
  PERFORM public.dm_image_require_service_role();

  IF p_user_id IS NULL OR p_message_ids IS NULL THEN
    RAISE EXCEPTION 'Missing image sign arguments';
  END IF;

  v_limit := COALESCE(cardinality(p_message_ids), 0);
  IF v_limit < 1 OR v_limit > 30 THEN
    RAISE EXCEPTION 'Invalid image sign batch';
  END IF;

  RETURN COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'message_id', m.id,
          'object_path', CASE
            WHEN o.expired_at IS NULL AND o.expires_at > now() THEN o.object_path
            ELSE NULL
          END,
          'expired', (o.expired_at IS NOT NULL OR o.expires_at <= now())
        )
        ORDER BY m.created_at DESC
      )
      FROM public.messages m
      JOIN public.dm_image_objects o ON o.message_id = m.id
      JOIN public.conversation_members mem
        ON mem.conversation_id = m.conversation_id
       AND mem.user_id = p_user_id
       AND mem.left_at IS NULL
      WHERE m.id = ANY (p_message_ids)
        AND m.message_kind = 'image'
        AND (
          mem.history_visible_after IS NULL
          OR m.created_at >= mem.history_visible_after
        )
    ),
    '[]'::jsonb
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_group_message_pins(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_dissolved_at timestamptz;
  v_history_visible_after timestamptz;
  v_pins jsonb := '[]'::jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  SELECT c.kind, c.dissolved_at
  INTO v_kind, v_dissolved_at
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Pins are only supported in group conversations';
  END IF;

  IF v_dissolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Group has been deleted';
  END IF;

  SELECT m.history_visible_after
  INTO v_history_visible_after
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  -- Single join query (no N+1). Cap 5. Safe labels only — never Storage paths or URLs.
  SELECT COALESCE(
    jsonb_agg(row_to_json(t)::jsonb ORDER BY t.pinned_at DESC, t.message_id DESC),
    '[]'::jsonb
  )
  INTO v_pins
  FROM (
    SELECT
      p.conversation_id,
      p.message_id,
      p.pinned_by,
      p.pinned_at,
      m.sender_user_id,
      m.created_at,
      m.edited_at,
      m.message_kind,
      m.reply_to_message_id,
      CASE
        WHEN m.message_kind = 'text' THEN
          NULLIF(left(btrim(COALESCE(m.body, '')), 140), '')
        WHEN m.message_kind = 'shared_post' THEN
          NULLIF(left(btrim(COALESCE(m.body, '')), 140), '')
        ELSE NULL
      END AS preview_text,
      CASE
        WHEN m.message_kind = 'image' THEN
          CASE
            WHEN img.message_id IS NULL THEN 'Photo'
            WHEN img.expired_at IS NOT NULL THEN 'Photo expired'
            WHEN img.expires_at IS NOT NULL AND img.expires_at <= now() THEN 'Photo expired'
            ELSE 'Photo'
          END
        WHEN m.message_kind = 'shared_post' THEN 'Shared post'
        ELSE NULL
      END AS preview_label
    FROM public.conversation_message_pins p
    INNER JOIN public.messages m
      ON m.id = p.message_id
     AND m.conversation_id = p.conversation_id
    LEFT JOIN public.dm_image_objects img
      ON img.message_id = m.id
    WHERE p.conversation_id = p_conversation_id
      AND m.message_kind IN ('text', 'image', 'shared_post')
      AND (
        v_history_visible_after IS NULL
        OR m.created_at >= v_history_visible_after
      )
    ORDER BY p.pinned_at DESC, p.message_id DESC
    LIMIT 5
  ) t;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'pins', v_pins
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_group_up_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_source_kind text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_query text := NULL;
  v_filter_fp text := NULL;
  v_source_kind text := NULL;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_o timestamptz;
  v_cursor_o_is_null boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  v_source_kind := NULLIF(lower(btrim(p_source_kind)), '');
  IF v_source_kind IS NOT NULL AND v_source_kind NOT IN ('hangout', 'experience', 'all') THEN
    RETURN v_empty;
  END IF;
  IF v_source_kind = 'all' THEN
    v_source_kind := NULL;
  END IF;
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF v_query IS NOT NULL OR p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL OR v_source_kind IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(chr(31), coalesce(v_query, ''), coalesce(p_occurs_from::text, ''), coalesce(p_occurs_to::text, ''), coalesce(v_source_kind, '')));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        chr(92) || 's+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_json ? 'o' AND v_cursor_json -> 'o' IS NULL THEN
        v_cursor_o_is_null := true;
        v_cursor_o := NULL;
      ELSIF v_cursor_json ->> 'o' IS NOT NULL THEN
        v_cursor_o_is_null := false;
        v_cursor_o := (v_cursor_json ->> 'o')::timestamptz;
      ELSE
        RETURN v_empty;
      END IF;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      o.id, o.conversation_id, o.source_post_id,
      c.title AS group_title, c.description AS group_description,
      o.occurs_at, o.occurs_time_explicit, o.discoverable_until, o.created_at,
      p.caption AS source_caption, p.type AS source_type,
      p.selected_dates AS source_selected_dates,
      p.recurrence_days AS source_recurrence_days,
      p.is_recurring AS source_is_recurring,
      o.creator_id AS organizer_user_id,
      pr.display_name AS organizer_display_name,
      pr.username AS organizer_username,
      pr.avatar_url AS organizer_avatar_url,
      pr.echo_preset AS organizer_echo_preset,
      public._count_active_members(o.conversation_id) AS member_count,
      CASE
        WHEN o.creator_id = v_me THEN 'owner'
        WHEN EXISTS (
          SELECT 1 FROM public.group_up_requests pend
          WHERE pend.opportunity_id = o.id AND pend.requester_id = v_me AND pend.status = 'pending'
        ) THEN 'pending'
        ELSE 'none'
      END AS viewer_state,
      (
        SELECT pend.id FROM public.group_up_requests pend
        WHERE pend.opportunity_id = o.id AND pend.requester_id = v_me AND pend.status = 'pending'
        LIMIT 1
      ) AS request_id
    FROM public.social_opportunities o
    INNER JOIN public.conversations c ON c.id = o.conversation_id
    INNER JOIN public.posts p ON p.id = o.source_post_id
    INNER JOIN public.profiles pr ON pr.user_id = o.creator_id AND pr.deleted_at IS NULL
    INNER JOIN public.profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    WHERE o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND (v_source_kind IS NULL OR p.type::text = v_source_kind)
      AND (
        (p_occurs_from IS NULL AND p_occurs_to IS NULL)
        OR (p.type = 'hangout' AND public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to))
        OR (
          p.type = 'experience'
          AND o.occurs_at IS NOT NULL
          AND (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date >= COALESCE(p_occurs_from, '-infinity'::date)
          AND (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date <= COALESCE(p_occurs_to, 'infinity'::date)
        )
      )
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND p.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND (
        o.creator_id = v_me
        OR (
          NOT EXISTS (
            SELECT 1 FROM public.conversation_members cm
            WHERE cm.conversation_id = o.conversation_id AND cm.user_id = v_me AND cm.left_at IS NULL
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id AND acc.requester_id = v_me AND acc.status = 'accepted'
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id AND dec.requester_id = v_me AND dec.status = 'declined'
          )
        )
      )
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR (
        NOT v_cursor_o_is_null
        AND (
          e.occurs_at > v_cursor_o
          OR (e.occurs_at = v_cursor_o AND e.created_at < v_cursor_c)
          OR (e.occurs_at = v_cursor_o AND e.created_at = v_cursor_c AND e.id < v_cursor_id)
          OR e.occurs_at IS NULL
        )
      )
      OR (
        v_cursor_o_is_null
        AND e.occurs_at IS NULL
        AND (e.created_at < v_cursor_c OR (e.created_at = v_cursor_c AND e.id < v_cursor_id))
      )
    )
    ORDER BY e.occurs_at ASC NULLS LAST, e.created_at DESC, e.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'opportunity_id', t.id,
        'conversation_id', t.conversation_id,
        'source_post_id', t.source_post_id,
        'group_title', t.group_title,
        'group_description', t.group_description,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until,
        'created_at', t.created_at,
        'source_type', t.source_type,
        'source_caption', t.source_caption,
        'source_selected_dates', t.source_selected_dates,
        'source_recurrence_days', t.source_recurrence_days,
        'source_is_recurring', t.source_is_recurring,
        'organizer_user_id', t.organizer_user_id,
        'organizer_display_name', t.organizer_display_name,
        'organizer_username', t.organizer_username,
        'organizer_avatar_url', t.organizer_avatar_url,
        'organizer_echo_preset', t.organizer_echo_preset,
        'member_count', t.member_count,
        'viewer_state', t.viewer_state,
        'request_id', t.request_id
      )
      ORDER BY t.occurs_at ASC NULLS LAST, t.created_at DESC, t.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(replace(rtrim(regexp_replace(encode(convert_to((CASE WHEN v_filter_fp IS NULL THEN jsonb_build_object('o', v_last -> 'occurs_at', 'c', v_last ->> 'created_at', 'i', v_last ->> 'opportunity_id') ELSE jsonb_build_object('o', v_last -> 'occurs_at', 'c', v_last ->> 'created_at', 'i', v_last ->> 'opportunity_id', 'f', v_filter_fp) END)::text, 'UTF8'), 'base64'), chr(92) || 's+', '', 'g'), '='), '+', '-'), '/', '_');
  END IF;

  RETURN jsonb_build_object('candidates', COALESCE(v_rows, '[]'::jsonb), 'has_more', v_has_more, 'next_cursor', v_next_cursor);
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_group_up_requesters(p_conversation_id uuid, p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'requests', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  IF p_conversation_id IS NULL THEN
    RETURN v_empty;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.social_opportunities o
    WHERE o.kind = 'group_up'
      AND o.creator_id = v_me
      AND o.conversation_id = p_conversation_id
  ) THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      r.id AS request_id,
      r.opportunity_id,
      o.conversation_id,
      r.created_at AS requested_at,
      r.requester_id AS requester_user_id,
      req_pr.id AS requester_profile_id,
      req_pr.display_name,
      req_pr.username,
      req_pr.avatar_url,
      req_pr.profile_photos,
      req_pr.echo_preset,
      req_pr.bio,
      NULLIF(btrim(r.note), '') AS note
    FROM public.group_up_requests r
    INNER JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    INNER JOIN public.profiles req_pr
      ON req_pr.user_id = r.requester_id
     AND req_pr.deleted_at IS NULL
    WHERE r.status = 'pending'
      AND o.kind = 'group_up'
      AND o.creator_id = v_me
      AND o.status = 'active'
      AND o.conversation_id = p_conversation_id
      AND NOT public.users_are_blocked_pair(v_me, r.requester_id)
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR e.requested_at < v_cursor_c
      OR (
        e.requested_at = v_cursor_c
        AND e.request_id < v_cursor_id
      )
    )
    ORDER BY e.requested_at DESC, e.request_id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'request_id', t.request_id,
        'opportunity_id', t.opportunity_id,
        'conversation_id', t.conversation_id,
        'requested_at', t.requested_at,
        'requester_user_id', t.requester_user_id,
        'requester_profile_id', t.requester_profile_id,
        'display_name', t.display_name,
        'username', t.username,
        'avatar_url', t.avatar_url,
        'profile_photos', t.profile_photos,
        'echo_preset', t.echo_preset,
        'bio', t.bio,
        'note', t.note
      )
      ORDER BY t.requested_at DESC, t.request_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'c', v_last ->> 'requested_at',
                'i', v_last ->> 'request_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'requests', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_group_ups_for_source(p_source_post_id uuid, p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_o timestamptz;
  v_cursor_o_is_null boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL OR p_source_post_id IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_json ? 'o' AND v_cursor_json -> 'o' IS NULL THEN
        v_cursor_o_is_null := true;
        v_cursor_o := NULL;
      ELSIF v_cursor_json ->> 'o' IS NOT NULL THEN
        v_cursor_o_is_null := false;
        v_cursor_o := (v_cursor_json ->> 'o')::timestamptz;
      ELSE
        RETURN v_empty;
      END IF;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      o.id,
      o.conversation_id,
      o.source_post_id,
      c.title AS group_title,
      c.description AS group_description,
      o.occurs_at,
      o.occurs_time_explicit,
      o.discoverable_until,
      o.created_at,
      p.type AS source_type,
      o.creator_id AS organizer_user_id,
      pr.display_name AS organizer_display_name,
      pr.username AS organizer_username,
      pr.avatar_url AS organizer_avatar_url,
      pr.echo_preset AS organizer_echo_preset,
      public._count_active_members(o.conversation_id) AS member_count,
      CASE
        WHEN o.creator_id = v_me THEN 'owner'
        WHEN EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = o.conversation_id
            AND cm.user_id = v_me
            AND cm.left_at IS NULL
        ) THEN 'member'
        WHEN EXISTS (
          SELECT 1
          FROM public.group_up_requests pend
          WHERE pend.opportunity_id = o.id
            AND pend.requester_id = v_me
            AND pend.status = 'pending'
        ) THEN 'pending'
        ELSE 'none'
      END AS viewer_state,
      (
        SELECT pend.id
        FROM public.group_up_requests pend
        WHERE pend.opportunity_id = o.id
          AND pend.requester_id = v_me
          AND pend.status = 'pending'
        LIMIT 1
      ) AS request_id
    FROM public.social_opportunities o
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.source_post_id = p_source_post_id
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND p.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND (
        o.creator_id = v_me
        OR EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = o.conversation_id
            AND cm.user_id = v_me
            AND cm.left_at IS NULL
        )
        OR (
          NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id
              AND acc.requester_id = v_me
              AND acc.status = 'accepted'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id
              AND dec.requester_id = v_me
              AND dec.status = 'declined'
          )
        )
      )
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR (
        NOT v_cursor_o_is_null
        AND (
          e.occurs_at > v_cursor_o
          OR (
            e.occurs_at = v_cursor_o
            AND e.created_at < v_cursor_c
          )
          OR (
            e.occurs_at = v_cursor_o
            AND e.created_at = v_cursor_c
            AND e.id < v_cursor_id
          )
          OR e.occurs_at IS NULL
        )
      )
      OR (
        v_cursor_o_is_null
        AND e.occurs_at IS NULL
        AND (
          e.created_at < v_cursor_c
          OR (
            e.created_at = v_cursor_c
            AND e.id < v_cursor_id
          )
        )
      )
    )
    ORDER BY e.occurs_at ASC NULLS LAST, e.created_at DESC, e.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'opportunity_id', t.id,
        'conversation_id', t.conversation_id,
        'source_post_id', t.source_post_id,
        'group_title', t.group_title,
        'group_description', t.group_description,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until,
        'created_at', t.created_at,
        'source_type', t.source_type,
        'organizer_user_id', t.organizer_user_id,
        'organizer_display_name', t.organizer_display_name,
        'organizer_username', t.organizer_username,
        'organizer_avatar_url', t.organizer_avatar_url,
        'organizer_echo_preset', t.organizer_echo_preset,
        'member_count', t.member_count,
        'viewer_state', t.viewer_state,
        'request_id', t.request_id
      )
      ORDER BY t.occurs_at ASC NULLS LAST, t.created_at DESC, t.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'o', v_last -> 'occurs_at',
                'c', v_last ->> 'created_at',
                'i', v_last ->> 'opportunity_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_messages(p_conversation_id uuid, p_limit integer DEFAULT 20, p_before_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_fetch integer;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor jsonb := NULL;
  v_oldest jsonb;
  v_history_visible_after timestamptz;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  IF (p_before_created_at IS NULL) <> (p_before_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid cursor: created_at and id are both required';
  END IF;

  SELECT m.history_visible_after
  INTO v_history_visible_after
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_fetch := v_limit + 1;

  SELECT COALESCE(
    jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC, t.id DESC),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      m.id,
      m.conversation_id,
      m.sender_user_id,
      m.body,
      m.client_message_id,
      m.created_at,
      m.edited_at,
      m.message_kind,
      m.reference_type,
      m.reference_id,
      m.reference_snapshot,
      m.reply_to_message_id,
      m.reply_snapshot,
      img.expires_at AS image_expires_at,
      img.expired_at AS image_expired_at
    FROM public.messages m
    LEFT JOIN public.dm_image_objects img
      ON img.message_id = m.id
    WHERE m.conversation_id = p_conversation_id
      AND (
        v_history_visible_after IS NULL
        OR m.created_at >= v_history_visible_after
      )
      AND (
        p_before_created_at IS NULL
        OR m.created_at < p_before_created_at
        OR (
          m.created_at = p_before_created_at
          AND m.id < p_before_id
        )
      )
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT v_fetch
  ) t;

  IF jsonb_array_length(v_rows) > v_limit THEN
    v_has_more := true;
    v_rows := (
      SELECT COALESCE(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)
      FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ord)
      WHERE ord <= v_limit
    );
  END IF;

  IF jsonb_array_length(v_rows) > 0 THEN
    v_oldest := v_rows -> (jsonb_array_length(v_rows) - 1);
    v_next_cursor := jsonb_build_object(
      'created_at', v_oldest ->> 'created_at',
      'id', v_oldest ->> 'id'
    );
  END IF;

  IF NOT v_has_more THEN
    v_next_cursor := NULL;
  END IF;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'messages', v_rows,
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_conversations(p_limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_rows jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 40), 1), 50);

  SELECT COALESCE(
    jsonb_agg(row_to_json(t)::jsonb ORDER BY t.sort_at DESC, t.created_at DESC),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      c.id AS conversation_id,
      c.kind,
      CASE
        WHEN c.kind = 'direct' AND c.direct_user_low = v_me THEN c.direct_user_high
        WHEN c.kind = 'direct' AND c.direct_user_high = v_me THEN c.direct_user_low
        ELSE NULL
      END AS other_user_id,
      pr.display_name,
      pr.username,
      pr.avatar_url, pr.echo_preset,
      c.title,
      c.last_message_at,
      c.last_message_preview,
      c.last_message_sender_id,
      m.unread_count,
      (c.last_message_sender_id IS NOT NULL AND c.last_message_sender_id = v_me) AS is_last_from_me,
      c.created_at,
      COALESCE(c.last_message_at, c.created_at) AS sort_at,
      CASE
        WHEN c.kind = 'group' THEN (
          SELECT COUNT(*)::integer
          FROM public.conversation_members cm
          WHERE cm.conversation_id = c.id
            AND cm.left_at IS NULL
        )
        ELSE NULL
      END AS member_count,
      CASE
        WHEN c.kind = 'group' THEN (
          SELECT COALESCE(
            jsonb_agg(preview.row_json ORDER BY preview.ord),
            '[]'::jsonb
          )
          FROM (
            SELECT
              jsonb_build_object(
                'user_id', cm.user_id,
                'avatar_url', p.avatar_url, 'echo_preset', p.echo_preset,
                'display_name', p.display_name,
                'username', p.username,
                'joined_at', cm.joined_at
              ) AS row_json,
              ROW_NUMBER() OVER (
                ORDER BY cm.joined_at DESC NULLS LAST, cm.user_id ASC
              ) AS ord
            FROM public.conversation_members cm
            INNER JOIN public.profiles p
              ON p.user_id = cm.user_id
              AND p.deleted_at IS NULL
            WHERE cm.conversation_id = c.id
              AND cm.left_at IS NULL
          ) preview
          WHERE preview.ord <= 3
        )
        ELSE NULL
      END AS member_preview,
      CASE
        WHEN c.kind = 'group' THEN m.role
        ELSE NULL
      END AS viewer_role,
      CASE
        WHEN c.kind <> 'direct' THEN false
        WHEN c.last_message_at IS NULL THEN false
        WHEN CASE
          WHEN c.direct_user_low = v_me THEN c.direct_user_high
          WHEN c.direct_user_high = v_me THEN c.direct_user_low
          ELSE NULL
        END IS NULL THEN false
        WHEN NOT EXISTS (
          SELECT 1
          FROM public.messages msg
          WHERE msg.conversation_id = c.id
            AND msg.sender_user_id = CASE
              WHEN c.direct_user_low = v_me THEN c.direct_user_high
              ELSE c.direct_user_low
            END
            AND msg.message_kind IN ('text', 'shared_post', 'image')
        ) THEN false
        WHEN EXISTS (
          SELECT 1
          FROM public.messages msg
          WHERE msg.conversation_id = c.id
            AND msg.sender_user_id = v_me
            AND msg.message_kind IN ('text', 'shared_post', 'image')
        ) THEN false
        WHEN public.dm_direct_access_mode(
          CASE
            WHEN c.direct_user_low = v_me THEN c.direct_user_high
            ELSE c.direct_user_low
          END,
          v_me,
          c.id
        ) = 'request' THEN true
        ELSE false
      END AS is_request,
      m.notifications_muted
    FROM public.conversation_members m
    JOIN public.conversations c ON c.id = m.conversation_id
    LEFT JOIN public.profiles pr
      ON pr.user_id = CASE
        WHEN c.kind = 'direct' AND c.direct_user_low = v_me THEN c.direct_user_high
        WHEN c.kind = 'direct' AND c.direct_user_high = v_me THEN c.direct_user_low
        ELSE NULL
      END
      AND pr.deleted_at IS NULL
    WHERE m.user_id = v_me
      AND m.left_at IS NULL
      AND m.inbox_hidden_at IS NULL
      AND NOT (
        c.kind = 'direct'
        AND public.users_are_blocked_pair(
          v_me,
          CASE
            WHEN c.direct_user_low = v_me THEN c.direct_user_high
            WHEN c.direct_user_high = v_me THEN c.direct_user_low
            ELSE NULL
          END
        )
      )
    ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
    LIMIT v_limit
  ) t;

  RETURN jsonb_build_object(
    'conversations', v_rows
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_group_up_memberships(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'memberships', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH my_groups AS (
    -- Conversation-first: active group membership, not dissolved.
    SELECT
      cm.conversation_id,
      cm.joined_at,
      cm.role AS member_role,
      c.title AS group_title,
      c.description AS group_description,
      c.created_by,
      c.created_at AS conversation_created_at
    FROM public.conversation_members cm
    INNER JOIN public.conversations c
      ON c.id = cm.conversation_id
     AND c.kind = 'group'
     AND c.dissolved_at IS NULL
    WHERE cm.user_id = v_me
      AND cm.left_at IS NULL
  ),
  with_opportunity AS (
    SELECT
      g.conversation_id,
      g.joined_at,
      g.member_role,
      g.group_title,
      g.group_description,
      g.created_by,
      g.conversation_created_at,
      (
        SELECT o.id
        FROM public.social_opportunities o
        WHERE o.kind = 'group_up'
          AND o.conversation_id = g.conversation_id
          AND o.status = 'active'
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 1
      ) AS active_opp_id,
      (
        SELECT o.id
        FROM public.social_opportunities o
        WHERE o.kind = 'group_up'
          AND o.conversation_id = g.conversation_id
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 1
      ) AS hist_opp_id
    FROM my_groups g
  ),
  resolved AS (
    SELECT
      w.conversation_id,
      w.joined_at,
      w.member_role,
      w.group_title,
      w.group_description,
      w.created_by,
      w.conversation_created_at,
      COALESCE(w.active_opp_id, w.hist_opp_id) AS opportunity_id
    FROM with_opportunity w
  ),
  enriched AS (
    SELECT
      r.conversation_id,
      r.joined_at,
      r.group_title,
      r.group_description,
      o.id AS opportunity_id,
      o.source_post_id,
      o.occurs_at,
      o.occurs_time_explicit,
      o.discoverable_until,
      COALESCE(o.created_at, r.conversation_created_at) AS created_at,
      p.caption AS source_caption,
      p.type AS source_type,
      p.selected_dates AS source_selected_dates,
      p.recurrence_days AS source_recurrence_days,
      p.is_recurring AS source_is_recurring,
      COALESCE(o.creator_id, r.created_by) AS organizer_user_id,
      pr.display_name AS organizer_display_name,
      pr.username AS organizer_username,
      pr.avatar_url AS organizer_avatar_url,
      pr.echo_preset AS organizer_echo_preset,
      public._count_active_members(r.conversation_id) AS member_count,
      CASE
        WHEN o.id IS NOT NULL AND o.creator_id = v_me THEN 'owner'
        WHEN o.id IS NULL
             AND (
               r.member_role = 'admin'
               OR r.created_by = v_me
             )
        THEN 'owner'
        ELSE 'member'
      END AS viewer_state,
      -- Source context requires both opportunity and live post row.
      (o.id IS NULL OR p.id IS NULL) AS source_unavailable
    FROM resolved r
    LEFT JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    LEFT JOIN public.posts p
      ON p.id = o.source_post_id
    LEFT JOIN public.profiles pr
      ON pr.user_id = COALESCE(o.creator_id, r.created_by)
     AND pr.deleted_at IS NULL
  ),
  paged AS (
    SELECT e.*
    FROM enriched e
    WHERE (
      NOT v_has_cursor
      OR e.joined_at < v_cursor_c
      OR (
        e.joined_at = v_cursor_c
        AND e.conversation_id < v_cursor_id
      )
    )
    ORDER BY e.joined_at DESC, e.conversation_id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'opportunity_id', t.opportunity_id,
        'conversation_id', t.conversation_id,
        'source_post_id', t.source_post_id,
        'group_title', t.group_title,
        'group_description', t.group_description,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until,
        'created_at', t.created_at,
        'source_type', t.source_type,
        'source_caption', t.source_caption,
        'source_selected_dates', t.source_selected_dates,
        'source_recurrence_days', t.source_recurrence_days,
        'source_is_recurring', t.source_is_recurring,
        'organizer_user_id', t.organizer_user_id,
        'organizer_display_name', t.organizer_display_name,
        'organizer_username', t.organizer_username,
        'organizer_avatar_url', t.organizer_avatar_url,
        'organizer_echo_preset', t.organizer_echo_preset,
        'member_count', t.member_count,
        'viewer_state', t.viewer_state,
        'request_id', NULL,
        'joined_at', t.joined_at,
        'source_unavailable', t.source_unavailable
      )
      ORDER BY t.joined_at DESC, t.conversation_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'c', v_last ->> 'joined_at',
                'i', v_last ->> 'conversation_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'memberships', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_group_up_request_groups(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_c timestamptz;
  v_cursor_i uuid;
  v_cursor_v uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'groups', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_i := (v_cursor_json ->> 'i')::uuid;
      v_cursor_v := (v_cursor_json ->> 'v')::uuid;
      IF v_cursor_c IS NULL OR v_cursor_i IS NULL OR v_cursor_v IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      r.id AS request_id,
      r.created_at AS requested_at,
      o.id AS opportunity_id,
      o.conversation_id,
      vs.last_seen_request_at,
      vs.last_seen_request_id
    FROM public.group_up_requests r
    INNER JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    LEFT JOIN public.group_up_request_view_state vs
      ON vs.host_user_id = v_me
     AND vs.conversation_id = o.conversation_id
    WHERE r.status = 'pending'
      AND o.kind = 'group_up'
      AND o.creator_id = v_me
      AND o.status = 'active'
      AND o.conversation_id IS NOT NULL
      AND o.discoverable_until > now()
      AND (o.occurs_at IS NULL OR o.occurs_at > now())
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND NOT public.users_are_blocked_pair(v_me, r.requester_id)
  ),
  agg AS (
    SELECT
      e.conversation_id,
      COUNT(*)::integer AS pending_count,
      COUNT(*) FILTER (
        WHERE e.last_seen_request_at IS NULL
           OR e.requested_at > e.last_seen_request_at
           OR (
             e.requested_at = e.last_seen_request_at
             AND e.request_id > e.last_seen_request_id
           )
      )::integer AS new_count
    FROM eligible e
    GROUP BY e.conversation_id
  ),
  latest AS (
    SELECT DISTINCT ON (e.conversation_id)
      e.conversation_id,
      e.requested_at AS latest_request_at,
      e.request_id AS latest_request_id,
      e.opportunity_id
    FROM eligible e
    ORDER BY e.conversation_id, e.requested_at DESC, e.request_id DESC
  ),
  enriched AS (
    SELECT
      a.conversation_id,
      l.opportunity_id,
      l.latest_request_at,
      l.latest_request_id,
      a.pending_count,
      a.new_count,
      c.title AS group_title,
      o.description,
      o.source_post_id,
      p.type AS source_type,
      o.occurs_at,
      o.occurs_time_explicit
    FROM agg a
    INNER JOIN latest l
      ON l.conversation_id = a.conversation_id
    INNER JOIN public.conversations c
      ON c.id = a.conversation_id
    INNER JOIN public.social_opportunities o
      ON o.id = l.opportunity_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
  ),
  paged AS (
    SELECT e.*
    FROM enriched e
    WHERE (
      NOT v_has_cursor
      OR e.latest_request_at < v_cursor_c
      OR (
        e.latest_request_at = v_cursor_c
        AND e.latest_request_id < v_cursor_i
      )
      OR (
        e.latest_request_at = v_cursor_c
        AND e.latest_request_id = v_cursor_i
        AND e.conversation_id < v_cursor_v
      )
    )
    ORDER BY e.latest_request_at DESC, e.latest_request_id DESC, e.conversation_id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'conversation_id', t.conversation_id,
        'opportunity_id', t.opportunity_id,
        'group_title', t.group_title,
        'description', t.description,
        'source_post_id', t.source_post_id,
        'source_type', t.source_type,
        'latest_request_at', t.latest_request_at,
        'latest_request_id', t.latest_request_id,
        'pending_count', t.pending_count,
        'new_count', t.new_count,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit
      )
      ORDER BY t.latest_request_at DESC, t.latest_request_id DESC, t.conversation_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'c', v_last ->> 'latest_request_at',
                'i', v_last ->> 'latest_request_id',
                'v', v_last ->> 'conversation_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'groups', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_group_up_requests(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'requests', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      r.id AS request_id,
      r.opportunity_id,
      o.conversation_id,
      r.created_at AS requested_at,
      r.requester_id AS requester_user_id,
      req_pr.id AS requester_profile_id,
      req_pr.display_name,
      req_pr.username,
      req_pr.avatar_url,
      req_pr.profile_photos,
      req_pr.echo_preset,
      req_pr.bio,
      c.title,
      o.description,
      o.source_post_id,
      p.type AS source_type,
      p.caption AS source_caption,
      o.occurs_at,
      o.occurs_time_explicit,
      o.discoverable_until,
      public._count_active_members(o.conversation_id) AS member_count
    FROM public.group_up_requests r
    INNER JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.profiles req_pr
      ON req_pr.user_id = r.requester_id
     AND req_pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    WHERE r.status = 'pending'
      AND o.kind = 'group_up'
      AND o.creator_id = v_me
      AND o.status = 'active'
      AND o.conversation_id IS NOT NULL
      AND o.discoverable_until > now()
      AND (o.occurs_at IS NULL OR o.occurs_at > now())
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND NOT public.users_are_blocked_pair(v_me, r.requester_id)
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR e.requested_at < v_cursor_c
      OR (
        e.requested_at = v_cursor_c
        AND e.request_id < v_cursor_id
      )
    )
    ORDER BY e.requested_at DESC, e.request_id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'request_id', t.request_id,
        'opportunity_id', t.opportunity_id,
        'conversation_id', t.conversation_id,
        'requested_at', t.requested_at,
        'requester_user_id', t.requester_user_id,
        'requester_profile_id', t.requester_profile_id,
        'display_name', t.display_name,
        'username', t.username,
        'avatar_url', t.avatar_url,
        'profile_photos', t.profile_photos,
        'echo_preset', t.echo_preset,
        'bio', t.bio,
        'title', t.title,
        'description', t.description,
        'source_post_id', t.source_post_id,
        'source_type', t.source_type,
        'source_caption', t.source_caption,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until,
        'member_count', t.member_count
      )
      ORDER BY t.requested_at DESC, t.request_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'c', v_last ->> 'requested_at',
                'i', v_last ->> 'request_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'requests', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_open_plan_request_groups(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_c timestamptz;
  v_cursor_i uuid;
  v_cursor_v uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'groups', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_i := (v_cursor_json ->> 'i')::uuid;
      v_cursor_v := (v_cursor_json ->> 'v')::uuid;
      IF v_cursor_c IS NULL OR v_cursor_i IS NULL OR v_cursor_v IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      r.id AS request_id,
      r.created_at AS requested_at,
      r.requester_id,
      o.id AS opportunity_id
    FROM public.open_plan_requests r
    INNER JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    WHERE r.status = 'pending'
      AND o.kind = 'open_plan'
      AND o.creator_id = v_me
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND NOT public.users_are_blocked_pair(v_me, r.requester_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
      AND EXISTS (
        SELECT 1
        FROM public.profiles req_pr
        WHERE req_pr.user_id = r.requester_id
          AND req_pr.deleted_at IS NULL
      )
  ),
  agg AS (
    SELECT
      e.opportunity_id,
      COUNT(*)::integer AS pending_count
    FROM eligible e
    GROUP BY e.opportunity_id
  ),
  latest AS (
    SELECT DISTINCT ON (e.opportunity_id)
      e.opportunity_id,
      e.requested_at AS latest_request_at,
      e.request_id AS latest_request_id
    FROM eligible e
    ORDER BY e.opportunity_id, e.requested_at DESC, e.request_id DESC
  ),
  enriched AS (
    SELECT
      a.opportunity_id,
      o.source_post_id,
      o.description AS plan_description,
      p.caption AS source_caption,
      o.occurs_at,
      o.occurs_time_explicit,
      l.latest_request_at,
      l.latest_request_id,
      a.pending_count
    FROM agg a
    INNER JOIN latest l
      ON l.opportunity_id = a.opportunity_id
    INNER JOIN public.social_opportunities o
      ON o.id = a.opportunity_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
  ),
  paged AS (
    SELECT e.*
    FROM enriched e
    WHERE (
      NOT v_has_cursor
      OR e.latest_request_at < v_cursor_c
      OR (
        e.latest_request_at = v_cursor_c
        AND e.latest_request_id < v_cursor_i
      )
      OR (
        e.latest_request_at = v_cursor_c
        AND e.latest_request_id = v_cursor_i
        AND e.opportunity_id < v_cursor_v
      )
    )
    ORDER BY e.latest_request_at DESC, e.latest_request_id DESC, e.opportunity_id DESC
    LIMIT (v_limit + 1)
  ),
  with_previews AS (
    SELECT
      p.opportunity_id,
      p.source_post_id,
      p.plan_description,
      p.source_caption,
      p.occurs_at,
      p.occurs_time_explicit,
      p.latest_request_at,
      p.latest_request_id,
      p.pending_count,
      COALESCE(pr.preview_requesters, '[]'::jsonb) AS preview_requesters
    FROM paged p
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'avatar_url', s.avatar_url,
          'profile_photos', s.profile_photos,
          'echo_preset', s.echo_preset
        )
        ORDER BY s.requested_at DESC, s.request_id DESC
      ) AS preview_requesters
      FROM (
        SELECT
          e.requested_at,
          e.request_id,
          req_pr.avatar_url,
          req_pr.profile_photos,
          req_pr.echo_preset
        FROM eligible e
        INNER JOIN public.profiles req_pr
          ON req_pr.user_id = e.requester_id
         AND req_pr.deleted_at IS NULL
        WHERE e.opportunity_id = p.opportunity_id
        ORDER BY e.requested_at DESC, e.request_id DESC
        LIMIT 2
      ) s
    ) pr ON true
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'opportunity_id', t.opportunity_id,
        'source_post_id', t.source_post_id,
        'plan_description', t.plan_description,
        'source_caption', t.source_caption,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'pending_count', t.pending_count,
        'latest_request_at', t.latest_request_at,
        'latest_request_id', t.latest_request_id,
        'preview_requesters', t.preview_requesters
      )
      ORDER BY t.latest_request_at DESC, t.latest_request_id DESC, t.opportunity_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM with_previews t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'c', v_last ->> 'latest_request_at',
                'i', v_last ->> 'latest_request_id',
                'v', v_last ->> 'opportunity_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'groups', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_open_plan_requests(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'requests', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      r.id AS request_id,
      r.opportunity_id,
      r.created_at AS requested_at,
      req_pr.avatar_url,
      req_pr.profile_photos,
      req_pr.echo_preset,
      req_pr.bio,
      o.source_post_id,
      p.caption AS source_caption,
      p.type AS source_type,
      o.description AS plan_description,
      o.occurs_at,
      o.occurs_time_explicit,
      o.discoverable_until
    FROM public.open_plan_requests r
    INNER JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    INNER JOIN public.profiles req_pr
      ON req_pr.user_id = r.requester_id
     AND req_pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    WHERE r.status = 'pending'
      AND o.kind = 'open_plan'
      AND o.creator_id = v_me
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND NOT public.users_are_blocked_pair(v_me, r.requester_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR e.requested_at < v_cursor_c
      OR (
        e.requested_at = v_cursor_c
        AND e.request_id < v_cursor_id
      )
    )
    ORDER BY e.requested_at DESC, e.request_id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'request_id', t.request_id,
        'opportunity_id', t.opportunity_id,
        'requested_at', t.requested_at,
        'avatar_url', t.avatar_url,
        'profile_photos', t.profile_photos,
        'echo_preset', t.echo_preset,
        'bio', t.bio,
        'source_post_id', t.source_post_id,
        'source_caption', t.source_caption,
        'source_type', t.source_type,
        'plan_description', t.plan_description,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until
      )
      ORDER BY t.requested_at DESC, t.request_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'c', v_last ->> 'requested_at',
                'i', v_last ->> 'request_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'requests', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_open_plan_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_filter_fp text := NULL;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_o timestamptz;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(chr(31), coalesce(p_occurs_from::text, ''), coalesce(p_occurs_to::text, '')));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        E'\\s+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_o := (v_cursor_json ->> 'o')::timestamptz;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_o IS NULL OR v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      o.id,
      o.source_post_id,
      o.description,
      o.occurs_at,
      o.occurs_time_explicit,
      o.discoverable_until,
      o.created_at,
      pr.avatar_url,
      pr.profile_photos,
      pr.echo_preset,
      pr.bio,
      pr.display_name,
      p.caption AS source_caption,
      p.type AS source_type,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.open_plan_requests pend
          WHERE pend.opportunity_id = o.id
            AND pend.requester_id = v_me
            AND pend.status = 'pending'
        ) THEN 'pending'
        ELSE NULL
      END AS my_request_status
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    WHERE o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND (p_occurs_from IS NULL OR (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date >= p_occurs_from)
      AND (p_occurs_to IS NULL OR (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date <= p_occurs_to)
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
      AND NOT EXISTS (
        SELECT 1
        FROM public.open_plan_requests acc
        WHERE acc.opportunity_id = o.id
          AND acc.requester_id = v_me
          AND acc.status = 'accepted'
      )
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR e.occurs_at > v_cursor_o
      OR (
        e.occurs_at = v_cursor_o
        AND e.created_at < v_cursor_c
      )
      OR (
        e.occurs_at = v_cursor_o
        AND e.created_at = v_cursor_c
        AND e.id < v_cursor_id
      )
    )
    ORDER BY e.occurs_at ASC, e.created_at DESC, e.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'opportunity_id', t.id,
        'source_post_id', t.source_post_id,
        'description', t.description,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until,
        'created_at', t.created_at,
        'avatar_url', t.avatar_url,
        'profile_photos', t.profile_photos,
        'echo_preset', t.echo_preset,
        'bio', t.bio,
        'display_name', t.display_name,
        'source_caption', t.source_caption,
        'source_type', t.source_type,
        'my_request_status', t.my_request_status
      )
      ORDER BY t.occurs_at ASC, t.created_at DESC, t.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(
                jsonb_strip_nulls(jsonb_build_object(
                  'o', v_last ->> 'occurs_at',
                  'c', v_last ->> 'created_at',
                  'i', v_last ->> 'opportunity_id',
                  'f', v_filter_fp
                ))::text,
                'UTF8'
              ),
              'base64'
            ),
            E'\\s+',
            '',
            'g'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_open_plan_requesters(p_opportunity_id uuid, p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'requests', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  IF p_opportunity_id IS NULL THEN
    RETURN v_empty;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.social_opportunities o
    WHERE o.kind = 'open_plan'
      AND o.creator_id = v_me
      AND o.id = p_opportunity_id
  ) THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := replace(replace(btrim(p_cursor), '-', '+'), '_', '/');
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      r.id AS request_id,
      r.created_at AS requested_at,
      CASE
        WHEN r.identity_visible_to_host IS TRUE THEN req_pr.display_name
        ELSE NULL
      END AS display_name,
      CASE
        WHEN r.identity_visible_to_host IS TRUE THEN
          COALESCE(
            NULLIF(btrim(req_pr.username), ''),
            r.requester_id::text
          )
        ELSE NULL
      END AS profile_open_key,
      CASE
        WHEN r.identity_visible_to_host IS TRUE THEN NULLIF(btrim(r.note), '')
        ELSE NULL
      END AS note,
      req_pr.avatar_url,
      req_pr.profile_photos,
      req_pr.echo_preset,
      req_pr.bio
    FROM public.open_plan_requests r
    INNER JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    INNER JOIN public.profiles req_pr
      ON req_pr.user_id = r.requester_id
     AND req_pr.deleted_at IS NULL
    WHERE r.status = 'pending'
      AND o.kind = 'open_plan'
      AND o.creator_id = v_me
      AND o.id = p_opportunity_id
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND NOT public.users_are_blocked_pair(v_me, r.requester_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR e.requested_at < v_cursor_c
      OR (
        e.requested_at = v_cursor_c
        AND e.request_id < v_cursor_id
      )
    )
    ORDER BY e.requested_at DESC, e.request_id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'request_id', t.request_id,
        'requested_at', t.requested_at,
        'display_name', t.display_name,
        'profile_open_key', t.profile_open_key,
        'note', t.note,
        'avatar_url', t.avatar_url,
        'profile_photos', t.profile_photos,
        'echo_preset', t.echo_preset,
        'bio', t.bio
      )
      ORDER BY t.requested_at DESC, t.request_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          encode(
            convert_to(
              jsonb_build_object(
                'c', v_last ->> 'requested_at',
                'i', v_last ->> 'request_id'
              )::text,
              'UTF8'
            ),
            'base64'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'requests', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_pair_up_candidates(p_source_post_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_query text := NULL;
  c_max_caller_sources integer := 500;
  v_limit integer;
  v_offset integer;
  v_per_source integer;
  v_source_count integer;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  IF COALESCE(p_offset, 0) > 200 THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  v_offset := GREATEST(COALESCE(p_offset, 0), 0);
  v_per_source := v_offset + v_limit + 1;

  SELECT COUNT(*)::integer
  INTO v_source_count
  FROM (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    WHERE o.creator_id = v_me
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND (p_source_post_id IS NULL OR o.source_post_id = p_source_post_id)
      AND (
        (
          o.discoverable_until > now()
          AND public.people_source_is_eligible(o.source_post_id)
        )
        OR EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN public.social_opportunities other
            ON other.id = i.to_opportunity_id
           AND other.kind = 'pair_up'
           AND other.status = 'active'
           AND other.source_post_id = o.source_post_id
           AND other.creator_id <> v_me
          WHERE i.from_opportunity_id = o.id
            AND NOT EXISTS (
              SELECT 1
              FROM public.conversations c
              INNER JOIN public.messages msg
                ON msg.conversation_id = c.id
               AND msg.message_kind = 'match_context'
               AND msg.reference_type = 'pair_up_match'
               AND msg.reference_id = o.source_post_id
              WHERE c.kind = 'direct'
                AND c.direct_user_low = LEAST(v_me, other.creator_id)
                AND c.direct_user_high = GREATEST(v_me, other.creator_id)
            )
            AND (
              public.people_source_is_eligible(o.source_post_id)
              OR EXISTS (
                SELECT 1
                FROM public.social_opportunity_interests rev
                WHERE rev.from_opportunity_id = other.id
                  AND rev.to_opportunity_id = o.id
              )
            )
        )
      )
  ) s;

  IF v_source_count > c_max_caller_sources THEN
    RAISE EXCEPTION 'Too many active Pair Ups';
  END IF;

  IF v_source_count = 0 THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  WITH my_opps AS (
    SELECT
      o.id,
      o.source_post_id,
      (
        o.discoverable_until > now()
        AND public.people_source_is_eligible(o.source_post_id)
      ) AS in_window
    FROM public.social_opportunities o
    WHERE o.creator_id = v_me
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND (p_source_post_id IS NULL OR o.source_post_id = p_source_post_id)
      AND (
        (
          o.discoverable_until > now()
          AND public.people_source_is_eligible(o.source_post_id)
        )
        OR EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN public.social_opportunities other
            ON other.id = i.to_opportunity_id
           AND other.kind = 'pair_up'
           AND other.status = 'active'
           AND other.source_post_id = o.source_post_id
           AND other.creator_id <> v_me
          WHERE i.from_opportunity_id = o.id
            AND NOT EXISTS (
              SELECT 1
              FROM public.conversations c
              INNER JOIN public.messages msg
                ON msg.conversation_id = c.id
               AND msg.message_kind = 'match_context'
               AND msg.reference_type = 'pair_up_match'
               AND msg.reference_id = o.source_post_id
              WHERE c.kind = 'direct'
                AND c.direct_user_low = LEAST(v_me, other.creator_id)
                AND c.direct_user_high = GREATEST(v_me, other.creator_id)
            )
            AND (
              public.people_source_is_eligible(o.source_post_id)
              OR EXISTS (
                SELECT 1
                FROM public.social_opportunity_interests rev
                WHERE rev.from_opportunity_id = other.id
                  AND rev.to_opportunity_id = o.id
              )
            )
        )
      )
  ),
  my_sources AS (
    SELECT
      source_post_id,
      bool_or(in_window) AS in_window
    FROM my_opps
    GROUP BY source_post_id
  ),
  sourced AS (
    SELECT c.id, c.source_post_id, c.creator_id, c.description,
           c.discoverable_until, c.created_at
    FROM my_sources s
    CROSS JOIN LATERAL (
      SELECT o.id, o.source_post_id, o.creator_id, o.description,
             o.discoverable_until, o.created_at
      FROM public.social_opportunities o
      INNER JOIN public.profiles pr
        ON pr.user_id = o.creator_id
       AND pr.deleted_at IS NULL
      WHERE o.source_post_id = s.source_post_id
        AND o.kind = 'pair_up'
        AND o.status = 'active'
        AND o.creator_id <> v_me
        AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
        AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
        AND public.people_post_occurs_in_addis_range(o.source_post_id, p_occurs_from, p_occurs_to)
        AND (
          (
            s.in_window
            AND o.discoverable_until > now()
          )
          OR EXISTS (
            SELECT 1
            FROM my_opps mo
            INNER JOIN public.social_opportunity_interests i
              ON i.from_opportunity_id = mo.id
             AND i.to_opportunity_id = o.id
            WHERE mo.source_post_id = s.source_post_id
              AND NOT EXISTS (
                SELECT 1
                FROM public.conversations c
                INNER JOIN public.messages msg
                  ON msg.conversation_id = c.id
                 AND msg.message_kind = 'match_context'
                 AND msg.reference_type = 'pair_up_match'
                 AND msg.reference_id = s.source_post_id
                WHERE c.kind = 'direct'
                  AND c.direct_user_low = LEAST(v_me, o.creator_id)
                  AND c.direct_user_high = GREATEST(v_me, o.creator_id)
              )
              AND (
                public.people_source_is_eligible(s.source_post_id)
                OR EXISTS (
                  SELECT 1
                  FROM public.social_opportunity_interests rev
                  WHERE rev.from_opportunity_id = o.id
                    AND rev.to_opportunity_id = mo.id
                )
              )
          )
        )
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT v_per_source
    ) c
  ),
  ranked AS (
    SELECT
      s.*,
      ROW_NUMBER() OVER (
        PARTITION BY s.source_post_id
        ORDER BY s.created_at DESC, s.id DESC
      ) AS src_rn
    FROM sourced s
  ),
  mixed AS (
    SELECT *
    FROM ranked
    ORDER BY src_rn ASC, created_at DESC, id DESC
    OFFSET v_offset
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(row_to_json(t)::jsonb ORDER BY t.src_rn ASC, t.created_at DESC, t.opportunity_id DESC),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      m.id AS opportunity_id,
      m.source_post_id,
      m.creator_id,
      m.description,
      m.discoverable_until,
      m.created_at,
      pr.id AS profile_id,
      pr.display_name,
      pr.username,
      pr.avatar_url,
      pr.profile_photos,
      pr.echo_preset,
      pr.bio,
      p.caption AS source_caption,
      p.type AS source_type,
      p.created_at AS source_created_at,
      p.selected_dates AS source_selected_dates,
      p.is_recurring AS source_is_recurring,
      p.recurrence_days AS source_recurrence_days,
      EXISTS (
        SELECT 1
        FROM public.social_opportunity_interests i
        INNER JOIN my_opps mo
          ON mo.id = i.from_opportunity_id
         AND mo.source_post_id = m.source_post_id
        WHERE i.to_opportunity_id = m.id
      ) AS expressed_by_me,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.conversations c
          INNER JOIN public.messages msg
            ON msg.conversation_id = c.id
           AND msg.message_kind = 'match_context'
           AND msg.reference_type = 'pair_up_match'
           AND msg.reference_id = m.source_post_id
          WHERE c.kind = 'direct'
            AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
            AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
        ) THEN 'completed'
        WHEN EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN my_opps mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
          WHERE i.to_opportunity_id = m.id
        )
        AND EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN my_opps mo
            ON mo.id = i.to_opportunity_id
           AND mo.source_post_id = m.source_post_id
          WHERE i.from_opportunity_id = m.id
        ) THEN 'mutual_pending'
        WHEN EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN my_opps mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
          WHERE i.to_opportunity_id = m.id
        ) THEN 'outgoing'
        ELSE 'none'
      END AS duo_match_state,
      EXISTS (
        SELECT 1
        FROM public.conversations c
        INNER JOIN public.conversation_members mem
          ON mem.conversation_id = c.id
         AND mem.user_id = v_me
         AND mem.left_at IS NULL
        INNER JOIN public.messages msg
          ON msg.conversation_id = c.id
         AND msg.sender_user_id = v_me
         AND msg.message_kind = 'shared_post'
         AND msg.reference_type = 'post'
         AND msg.reference_id = m.source_post_id
         AND msg.reference_snapshot->>'origin' = 'duo'
        WHERE c.kind = 'direct'
          AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
          AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
          AND public.dm_direct_access_mode(v_me, m.creator_id, c.id) IN ('full', 'request')
      ) AS duo_commented_by_me,
      EXISTS (
        SELECT 1
        FROM public.social_opportunities mine_pool
        WHERE mine_pool.creator_id = v_me
          AND mine_pool.source_post_id = m.source_post_id
          AND mine_pool.kind = 'pair_up'
          AND mine_pool.status = 'active'
          AND mine_pool.discoverable_until > now()
      ) AS viewer_has_active_pair_up,
      m.src_rn
    FROM mixed m
    INNER JOIN public.profiles pr
      ON pr.user_id = m.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = m.source_post_id
  ) t;

  IF jsonb_array_length(v_rows) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  SELECT COALESCE(
    jsonb_agg(elem - 'src_rn' ORDER BY ordinality),
    '[]'::jsonb
  )
  INTO v_rows
  FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
    WITH ORDINALITY AS x(elem, ordinality);

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_people_sources(p_limit integer DEFAULT 15, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer;
  v_offset integer;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('sources', '[]'::jsonb, 'has_more', false);
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 15), 1), 50);

  -- Offset > 200 is a pagination/DoS guardrail, not a silent clamp (would repeat pages).
  IF COALESCE(p_offset, 0) > 200 THEN
    RETURN jsonb_build_object('sources', '[]'::jsonb, 'has_more', false);
  END IF;

  v_offset := GREATEST(COALESCE(p_offset, 0), 0);

  WITH active_pair_up AS (
    SELECT o.source_post_id,
           MAX(o.created_at) AS last_activity_at
    FROM public.social_opportunities o
    WHERE o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
    GROUP BY o.source_post_id
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object('source_post_id', q.source_post_id)
      ORDER BY q.last_activity_at DESC, q.source_post_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT s.source_post_id, s.last_activity_at
    FROM active_pair_up s
    WHERE public.people_source_is_eligible(s.source_post_id)
    ORDER BY s.last_activity_at DESC, s.source_post_id DESC
    OFFSET v_offset
    LIMIT (v_limit + 1)
  ) q;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT COALESCE(
      jsonb_agg(elem ORDER BY ordinality),
      '[]'::jsonb
    )
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  RETURN jsonb_build_object(
    'sources', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_profile_social_opportunities(p_profile_user_id uuid, p_limit integer DEFAULT 8, p_cursor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_owner public.profiles%ROWTYPE;
  v_viewer_profile_id uuid;
  v_is_self boolean;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_s timestamptz;
  v_cursor_c timestamptz;
  v_cursor_i uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'opportunities', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  IF p_profile_user_id IS NULL THEN
    RETURN v_empty;
  END IF;

  SELECT *
  INTO v_owner
  FROM public.profiles pr
  WHERE pr.user_id = p_profile_user_id
    AND pr.deleted_at IS NULL;

  IF NOT FOUND THEN
    RETURN v_empty;
  END IF;

  v_is_self := (v_me = p_profile_user_id);

  IF NOT v_is_self AND v_owner.p2p_discover_enabled IS NOT TRUE THEN
    RETURN v_empty;
  END IF;

  IF NOT v_is_self
     AND public.users_are_blocked_pair(v_me, p_profile_user_id) THEN
    RETURN v_empty;
  END IF;

  SELECT pr.id
  INTO v_viewer_profile_id
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  IF COALESCE(v_owner.is_private, false) = true
     AND NOT v_is_self THEN
    IF v_viewer_profile_id IS NULL
       OR NOT EXISTS (
         SELECT 1
         FROM public.follows f
         WHERE f.follower_id = v_viewer_profile_id
           AND f.following_id = v_owner.id
           AND f.status = 'approved'
       ) THEN
      RETURN v_empty;
    END IF;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 8), 1), 50);

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        E'\\s+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      IF NOT (v_cursor_json ? 'i')
         OR NULLIF(btrim(COALESCE(v_cursor_json ->> 'i', '')), '') IS NULL THEN
        RETURN v_empty;
      END IF;
      v_cursor_i := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_json ->> 's' IS NULL OR btrim(v_cursor_json ->> 's') = '' THEN
        v_cursor_s := NULL;
      ELSE
        v_cursor_s := (v_cursor_json ->> 's')::timestamptz;
      END IF;
      IF v_cursor_json ->> 'c' IS NULL OR btrim(v_cursor_json ->> 'c') = '' THEN
        v_cursor_c := NULL;
      ELSE
        v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH duo_raw AS (
    SELECT
      o.id AS opportunity_id,
      o.source_post_id,
      p.type AS source_type,
      p.caption AS source_caption,
      p.author_id AS source_author_id,
      author_pr.id AS source_author_profile_id,
      author_pr.display_name AS source_author_display_name,
      author_pr.username AS source_author_username,
      author_pr.avatar_url AS source_author_avatar_url,
      (
        SELECT (a.images)[1]::text
        FROM public.activities a
        WHERE a.post_id = p.id
          AND a.images IS NOT NULL
          AND array_length(a.images, 1) > 0
        ORDER BY a.order_idx ASC NULLS LAST
        LIMIT 1
      ) AS source_cover_url,
      p.selected_dates AS source_selected_dates,
      p.recurrence_days AS source_recurrence_days,
      p.is_recurring AS source_is_recurring,
      o.created_at,
      EXISTS (
        SELECT 1
        FROM public.social_opportunities mine
        WHERE mine.kind = 'pair_up'
          AND mine.status = 'active'
          AND mine.discoverable_until > now()
          AND mine.creator_id = v_me
          AND mine.source_post_id = o.source_post_id
      ) AS viewer_duo_joined,
      EXISTS (
        SELECT 1
        FROM public.social_opportunity_interests i
        INNER JOIN public.social_opportunities mo
          ON mo.id = i.from_opportunity_id
         AND mo.source_post_id = o.source_post_id
         AND mo.creator_id = v_me
         AND mo.kind = 'pair_up'
         AND mo.status = 'active'
        WHERE i.to_opportunity_id = o.id
      ) AS viewer_duo_interested,
      CASE
        WHEN COALESCE(p.is_recurring, false) = true THEN now()
        ELSE COALESCE(
          (
            SELECT MIN((btrim(elem))::timestamptz)
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(btrim(elem), '') IS NOT NULL
              AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                >= (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
          ),
          o.discoverable_until
        )
      END AS sort_at
    FROM public.social_opportunities o
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles author_pr
      ON author_pr.user_id = p.author_id
     AND author_pr.deleted_at IS NULL
    WHERE o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id = p_profile_user_id
      AND (v_is_self OR o.creator_id <> v_me)
      AND public.people_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND p.type = 'hangout'
      AND COALESCE(author_pr.is_private, false) = false
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
  ),
  duo_rows AS (
    SELECT DISTINCT ON (d.source_post_id)
      d.*
    FROM duo_raw d
    ORDER BY d.source_post_id, d.created_at ASC, d.opportunity_id ASC
  ),
  group_raw AS (
    SELECT
      o.id AS opportunity_id,
      o.source_post_id,
      p.type AS source_type,
      p.caption AS source_caption,
      p.author_id AS source_author_id,
      author_pr.id AS source_author_profile_id,
      author_pr.display_name AS source_author_display_name,
      author_pr.username AS source_author_username,
      author_pr.avatar_url AS source_author_avatar_url,
      (
        SELECT (a.images)[1]::text
        FROM public.activities a
        WHERE a.post_id = p.id
          AND a.images IS NOT NULL
          AND array_length(a.images, 1) > 0
        ORDER BY a.order_idx ASC NULLS LAST
        LIMIT 1
      ) AS source_cover_url,
      p.selected_dates AS source_selected_dates,
      p.recurrence_days AS source_recurrence_days,
      p.is_recurring AS source_is_recurring,
      o.occurs_at,
      o.occurs_time_explicit,
      c.title AS group_title,
      o.created_at,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = o.conversation_id
            AND cm.user_id = v_me
            AND cm.left_at IS NULL
        ) THEN 'member'
        WHEN EXISTS (
          SELECT 1
          FROM public.group_up_requests pend
          WHERE pend.opportunity_id = o.id
            AND pend.requester_id = v_me
            AND pend.status = 'pending'
        ) THEN 'pending'
        ELSE 'none'
      END AS viewer_group_state,
      (
        SELECT pend.id
        FROM public.group_up_requests pend
        WHERE pend.opportunity_id = o.id
          AND pend.requester_id = v_me
          AND pend.status = 'pending'
        LIMIT 1
      ) AS request_id,
      COALESCE(o.occurs_at, o.discoverable_until) AS sort_at
    FROM public.social_opportunities o
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
    INNER JOIN public.profiles author_pr
      ON author_pr.user_id = p.author_id
     AND author_pr.deleted_at IS NULL
    WHERE o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id = p_profile_user_id
      AND (v_is_self OR o.creator_id <> v_me)
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND p.type IN ('hangout', 'experience')
      AND COALESCE(author_pr.is_private, false) = false
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND NOT EXISTS (
        SELECT 1
        FROM public.group_up_requests dec
        WHERE dec.opportunity_id = o.id
          AND dec.requester_id = v_me
          AND dec.status = 'declined'
      )
  ),
  group_rows AS (
    SELECT DISTINCT ON (g.source_post_id)
      g.*
    FROM group_raw g
    ORDER BY g.source_post_id, g.created_at ASC, g.opportunity_id ASC
  ),
  post_ids AS (
    SELECT source_post_id FROM duo_rows
    UNION
    SELECT source_post_id FROM group_rows
  ),
  aggregated AS (
    SELECT
      pid.source_post_id,
      COALESCE(d.source_type, g.source_type) AS source_type,
      COALESCE(d.source_caption, g.source_caption) AS source_caption,
      COALESCE(d.source_cover_url, g.source_cover_url) AS source_cover_url,
      COALESCE(d.source_author_id, g.source_author_id) AS source_author_id,
      COALESCE(d.source_author_profile_id, g.source_author_profile_id)
        AS source_author_profile_id,
      COALESCE(d.source_author_display_name, g.source_author_display_name)
        AS source_author_display_name,
      COALESCE(d.source_author_username, g.source_author_username)
        AS source_author_username,
      COALESCE(d.source_author_avatar_url, g.source_author_avatar_url)
        AS source_author_avatar_url,
      COALESCE(d.source_selected_dates, g.source_selected_dates)
        AS source_selected_dates,
      COALESCE(d.source_recurrence_days, g.source_recurrence_days)
        AS source_recurrence_days,
      COALESCE(d.source_is_recurring, g.source_is_recurring)
        AS source_is_recurring,
      CASE
        WHEN d.created_at IS NULL THEN g.created_at
        WHEN g.created_at IS NULL THEN d.created_at
        ELSE LEAST(d.created_at, g.created_at)
      END AS created_at,
      CASE
        WHEN d.sort_at IS NULL THEN g.sort_at
        WHEN g.sort_at IS NULL THEN d.sort_at
        ELSE LEAST(d.sort_at, g.sort_at)
      END AS sort_at,
      CASE
        WHEN d.opportunity_id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'opportunity_id', d.opportunity_id,
          'viewer_duo_joined', d.viewer_duo_joined,
          'viewer_duo_interested', d.viewer_duo_interested
        )
      END AS duo,
      CASE
        WHEN g.opportunity_id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'opportunity_id', g.opportunity_id,
          'group_title', g.group_title,
          'occurs_at', g.occurs_at,
          'occurs_time_explicit', g.occurs_time_explicit,
          'viewer_group_state', g.viewer_group_state,
          'request_id', g.request_id
        )
      END AS group_payload
    FROM post_ids pid
    LEFT JOIN duo_rows d
      ON d.source_post_id = pid.source_post_id
    LEFT JOIN group_rows g
      ON g.source_post_id = pid.source_post_id
  ),
  ranked AS (
    SELECT
      a.*,
      row_number() OVER (
        ORDER BY a.sort_at ASC NULLS LAST,
                 a.created_at ASC NULLS LAST,
                 a.source_post_id ASC
      ) AS ord
    FROM aggregated a
    WHERE NOT v_has_cursor
       OR (
            (v_cursor_s IS NOT NULL AND a.sort_at IS NULL)
            OR (
              a.sort_at IS NOT NULL
              AND v_cursor_s IS NOT NULL
              AND a.sort_at > v_cursor_s
            )
            OR (
              a.sort_at IS NOT DISTINCT FROM v_cursor_s
              AND (
                (v_cursor_c IS NOT NULL AND a.created_at IS NULL)
                OR (
                  a.created_at IS NOT NULL
                  AND v_cursor_c IS NOT NULL
                  AND a.created_at > v_cursor_c
                )
                OR (
                  a.created_at IS NOT DISTINCT FROM v_cursor_c
                  AND a.source_post_id > v_cursor_i
                )
              )
            )
          )
  )
  SELECT
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'source_post_id', r.source_post_id,
            'source_type', r.source_type,
            'source_caption', r.source_caption,
            'source_cover_url', r.source_cover_url,
            'source_author_id', r.source_author_id,
            'source_author_profile_id', r.source_author_profile_id,
            'source_author_display_name', r.source_author_display_name,
            'source_author_username', r.source_author_username,
            'source_author_avatar_url', r.source_author_avatar_url,
            'source_selected_dates', r.source_selected_dates,
            'source_recurrence_days', r.source_recurrence_days,
            'source_is_recurring', r.source_is_recurring,
            'created_at', r.created_at,
            'duo', r.duo,
            'group', r.group_payload
          )
          ORDER BY r.sort_at ASC NULLS LAST,
                   r.created_at ASC NULLS LAST,
                   r.source_post_id ASC
        )
        FROM ranked r
        WHERE r.ord <= v_limit
      ),
      '[]'::jsonb
    ),
    EXISTS (SELECT 1 FROM ranked r WHERE r.ord = v_limit + 1),
    (
      SELECT jsonb_build_object(
        's', r.sort_at,
        'c', r.created_at,
        'i', r.source_post_id
      )
      FROM ranked r
      WHERE r.ord = LEAST(
        v_limit,
        (SELECT COALESCE(MAX(x.ord), 0) FROM ranked x WHERE x.ord <= v_limit)
      )
    )
  INTO v_rows, v_has_more, v_last;

  IF v_has_more AND v_last IS NOT NULL AND (v_last ? 'i') THEN
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(v_last::text, 'UTF8'),
              'base64'
            ),
            E'\\s+',
            '',
            'g'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  ELSE
    v_has_more := false;
    v_next_cursor := NULL;
  END IF;

  IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
    v_has_more := false;
    v_next_cursor := NULL;
  END IF;

  RETURN jsonb_build_object(
    'opportunities', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_report_reviewer_audit(p_limit integer)
 RETURNS TABLE(id uuid, action text, actor_user_id uuid, target_user_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 50);

  RETURN QUERY
  SELECT a.id, a.action, a.actor_user_id, a.target_user_id, a.created_at
  FROM public.report_reviewer_audit a
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT v_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_report_reviewers()
 RETURNS TABLE(user_id uuid, username text, display_name text, can_manage_reviewers boolean, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT
    rr.user_id,
    pr.username,
    pr.display_name,
    rr.can_manage_reviewers,
    rr.created_at
  FROM public.report_reviewers rr
  LEFT JOIN public.profiles pr
    ON pr.user_id = rr.user_id
  ORDER BY rr.can_manage_reviewers DESC, pr.username ASC NULLS LAST, rr.user_id ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.lockrow(text, text, text, text, timestamp without time zone)
 RETURNS integer
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	myschema alias for $1;
	mytable alias for $2;
	myrid   alias for $3;
	authid alias for $4;
	expires alias for $5;
	ret int;
	mytoid oid;
	myrec RECORD;

BEGIN

	IF NOT LongTransactionsEnabled() THEN
		RAISE EXCEPTION 'Long transaction support disabled, use EnableLongTransaction() to enable.';
	END IF;

	EXECUTE 'DELETE FROM authorization_table WHERE expires < now()';

	SELECT c.oid INTO mytoid FROM pg_class c, pg_namespace n
		WHERE c.relname = mytable
		AND c.relnamespace = n.oid
		AND n.nspname = myschema;

	-- RAISE NOTICE 'toid: %', mytoid;

	FOR myrec IN SELECT * FROM authorization_table WHERE
		toid = mytoid AND rid = myrid
	LOOP
		IF myrec.authid != authid THEN
			RETURN 0;
		ELSE
			RETURN 1;
		END IF;
	END LOOP;

	EXECUTE 'INSERT INTO authorization_table VALUES ('||
		quote_literal(mytoid::text)||','||quote_literal(myrid)||
		','||quote_literal(expires::text)||
		','||quote_literal(authid) ||')';

	GET DIAGNOSTICS ret = ROW_COUNT;

	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.lockrow(text, text, text, text)
 RETURNS integer
 LANGUAGE sql
 STRICT
AS $function$ SELECT LockRow($1, $2, $3, $4, now()::timestamp+'1:00'); $function$;

CREATE OR REPLACE FUNCTION public.lockrow(text, text, text)
 RETURNS integer
 LANGUAGE sql
 STRICT
AS $function$ SELECT LockRow(current_schema(), $1, $2, $3, now()::timestamp+'1:00'); $function$;

CREATE OR REPLACE FUNCTION public.lockrow(text, text, text, timestamp without time zone)
 RETURNS integer
 LANGUAGE sql
 STRICT
AS $function$ SELECT LockRow(current_schema(), $1, $2, $3, $4); $function$;

CREATE OR REPLACE FUNCTION public.longtransactionsenabled()
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$
DECLARE
	rec RECORD;
BEGIN
	FOR rec IN SELECT oid FROM pg_class WHERE relname = 'authorized_tables'
	LOOP
		return 't';
	END LOOP;
	return 'f';
END;
$function$;

CREATE OR REPLACE FUNCTION public.lookup_dm_image_reservation(p_conversation_id uuid, p_client_message_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_msg public.messages%ROWTYPE;
  v_res public.dm_image_upload_reservations%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL OR p_client_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation or client_message_id';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = p_conversation_id
      AND cm.user_id = v_me
      AND cm.left_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT m.*
  INTO v_msg
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_user_id = v_me
    AND m.client_message_id = p_client_message_id;

  IF FOUND THEN
    IF v_msg.message_kind IS DISTINCT FROM 'image' THEN
      RAISE EXCEPTION 'DM_IMAGE_CLIENT_ID_CONFLICT';
    END IF;
    RETURN jsonb_build_object(
      'already_committed', true,
      'message_id', v_msg.id
    );
  END IF;

  SELECT r.*
  INTO v_res
  FROM public.dm_image_upload_reservations r
  WHERE r.conversation_id = p_conversation_id
    AND r.sender_user_id = v_me
    AND r.client_message_id = p_client_message_id
    AND r.status = 'pending'
    AND r.expires_at > now();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DM_IMAGE_RESERVATION_EXPIRED';
  END IF;

  RETURN jsonb_build_object(
    'already_committed', false,
    'object_path', v_res.object_path
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_company_announcements_seen(p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.company_announcement_reads (announcement_id, user_id, seen_at)
  SELECT DISTINCT x.id, v_uid, now()
  FROM unnest(p_ids[1:5]) AS x(id)
  INNER JOIN public.company_announcements a ON a.id = x.id
  ON CONFLICT (user_id, announcement_id) DO NOTHING;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id uuid, p_seen_through_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_seen_through_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_unread integer;
  v_recount integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  IF (p_seen_through_created_at IS NULL) <> (p_seen_through_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid cursor: created_at and id are both required';
  END IF;

  -- Lock member row before recount (serializes vs send_message unread +1).
  SELECT m.unread_count
  INTO v_unread
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  -- Both null: no mutation (client must not mark-read with nothing seen).
  IF p_seen_through_created_at IS NULL AND p_seen_through_id IS NULL THEN
    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'unread_count', v_unread,
      'updated', false
    );
  END IF;

  SELECT COUNT(*)::integer
  INTO v_recount
  FROM public.messages msg
  WHERE msg.conversation_id = p_conversation_id
    AND msg.sender_user_id <> v_me
    AND (
      msg.created_at > p_seen_through_created_at
      OR (
        msg.created_at = p_seen_through_created_at
        AND msg.id > p_seen_through_id
      )
    );

  UPDATE public.conversation_members m
  SET unread_count = LEAST(m.unread_count, v_recount)
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL
  RETURNING m.unread_count INTO v_unread;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'unread_count', v_unread,
    'updated', true
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_group_up_requests_seen(p_conversation_id uuid, p_through_request_at timestamp with time zone, p_through_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_existing public.group_up_request_view_state%ROWTYPE;
  v_advanced boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL
     OR p_through_request_at IS NULL
     OR p_through_request_id IS NULL THEN
    RAISE EXCEPTION 'Missing mark-seen cursor';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.social_opportunities o
    WHERE o.kind = 'group_up'
      AND o.creator_id = v_me
      AND o.conversation_id = p_conversation_id
  ) THEN
    RAISE EXCEPTION 'Not the Group Up owner';
  END IF;

  -- Validate immutable request identity for this owned conversation.
  -- Status may be pending/accepted/declined/etc.; opportunity need not be active.
  -- Never invent a future watermark — refuse unknown (id, created_at) tuples.
  IF NOT EXISTS (
    SELECT 1
    FROM public.group_up_requests r
    INNER JOIN public.social_opportunities o
      ON o.id = r.opportunity_id
    WHERE r.id = p_through_request_id
      AND r.created_at = p_through_request_at
      AND o.kind = 'group_up'
      AND o.creator_id = v_me
      AND o.conversation_id = p_conversation_id
  ) THEN
    RAISE EXCEPTION 'Invalid mark-seen cursor';
  END IF;

  -- Atomic create/update: concurrent first marks cannot unique-violate.
  -- Stored cursor = later of existing vs supplied; never moves backward.
  -- Does NOT use server MAX(pending.created_at).
  INSERT INTO public.group_up_request_view_state (
    host_user_id,
    conversation_id,
    last_seen_request_at,
    last_seen_request_id,
    updated_at
  )
  VALUES (
    v_me,
    p_conversation_id,
    p_through_request_at,
    p_through_request_id,
    now()
  )
  ON CONFLICT (host_user_id, conversation_id) DO UPDATE
  SET
    last_seen_request_at = EXCLUDED.last_seen_request_at,
    last_seen_request_id = EXCLUDED.last_seen_request_id,
    updated_at = now()
  WHERE
    EXCLUDED.last_seen_request_at > public.group_up_request_view_state.last_seen_request_at
    OR (
      EXCLUDED.last_seen_request_at = public.group_up_request_view_state.last_seen_request_at
      AND EXCLUDED.last_seen_request_id > public.group_up_request_view_state.last_seen_request_id
    )
  RETURNING * INTO v_existing;

  IF FOUND THEN
    v_advanced := true;
  ELSE
    SELECT *
    INTO v_existing
    FROM public.group_up_request_view_state vs
    WHERE vs.host_user_id = v_me
      AND vs.conversation_id = p_conversation_id;
    v_advanced := false;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'advanced', v_advanced,
    'conversation_id', p_conversation_id,
    'last_seen_request_at', v_existing.last_seen_request_at,
    'last_seen_request_id', v_existing.last_seen_request_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_people_deck_seen(p_scope text, p_item_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_scope text := btrim(COALESCE(p_scope, ''));
  v_distinct integer := 0;
  v_affected integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF v_scope NOT IN ('my_plans', 'discover', 'open_plans', 'groups_new') THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;

  IF p_item_ids IS NULL OR cardinality(p_item_ids) = 0 THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_distinct
  FROM (
    SELECT DISTINCT u AS id
    FROM unnest(p_item_ids) AS u
    WHERE u IS NOT NULL
  ) d;

  IF v_distinct = 0 THEN
    RETURN 0;
  END IF;

  IF v_distinct > 50 THEN
    RAISE EXCEPTION
      'mark_people_deck_seen: at most 50 distinct item ids per call (got %)',
      v_distinct;
  END IF;

  -- New insert establishes first-seen.
  -- Conflict inside the 14-day window: leave seen_at unchanged.
  -- Conflict after expiry: restart seen_at for a new 14-day cycle.
  -- ROW_COUNT counts inserted rows + rows that actually updated.
  INSERT INTO public.people_deck_seen (user_id, scope, item_id, seen_at)
  SELECT DISTINCT v_uid, v_scope, x.id, now()
  FROM unnest(p_item_ids) AS x(id)
  WHERE x.id IS NOT NULL
  ON CONFLICT (user_id, scope, item_id)
  DO UPDATE
  SET seen_at = EXCLUDED.seen_at
  WHERE public.people_deck_seen.seen_at < now() - interval '14 days';

  GET DIAGNOSTICS v_affected = ROW_COUNT;
  RETURN v_affected;
END;
$function$;

CREATE OR REPLACE FUNCTION public.normalize_interest_tag_array(p_tags text[])
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_raw text;
  v_token text;
  v_out text[] := '{}'::text[];
  v_seen text[] := '{}'::text[];
  v_input_len int;
BEGIN
  IF p_tags IS NULL THEN
    RETURN '{}'::text[];
  END IF;

  v_input_len := coalesce(cardinality(p_tags), 0);
  IF v_input_len > 200 THEN
    RAISE EXCEPTION 'Too many interest tags (max 200 raw inputs)';
  END IF;

  FOREACH v_raw IN ARRAY p_tags LOOP
    v_token := public.normalize_interest_tag_token(v_raw);
    IF v_token IS NULL THEN
      CONTINUE;
    END IF;
    IF v_token = ANY (v_seen) THEN
      CONTINUE;
    END IF;
    v_seen := array_append(v_seen, v_token);
    v_out := array_append(v_out, v_token);
    IF cardinality(v_out) >= 48 THEN
      EXIT;
    END IF;
  END LOOP;

  RETURN v_out;
END;
$function$;

CREATE OR REPLACE FUNCTION public.normalize_interest_tag_token(p_raw text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v text;
BEGIN
  IF p_raw IS NULL THEN
    RETURN NULL;
  END IF;

  v := lower(btrim(p_raw));
  WHILE left(v, 1) = '#' LOOP
    v := substr(v, 2);
    v := btrim(v);
  END LOOP;

  IF v = '' THEN
    RETURN NULL;
  END IF;

  IF char_length(v) > 24 THEN
    v := left(v, 24);
  END IF;

  RETURN v;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_follow()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  target_user_id UUID;
  follower_user_id UUID;
BEGIN
  IF NEW.status IS DISTINCT FROM 'approved' THEN
    RETURN NEW;
  END IF;

  SELECT user_id INTO target_user_id
  FROM profiles
  WHERE id = NEW.following_id;

  SELECT user_id INTO follower_user_id
  FROM profiles
  WHERE id = NEW.follower_id;

  IF target_user_id IS NOT NULL AND follower_user_id IS NOT NULL THEN
    PERFORM public.create_notification_internal(
      target_user_id,
      follower_user_id,
      'follow',
      'post',
      NEW.follower_id
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_post_followers_on_publish()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.status, '') = 'published' THEN
      PERFORM public.create_post_follower_notifications(NEW.id, NEW.type::text, NEW.author_id);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF COALESCE(NEW.status, '') = 'published'
       AND (OLD.status IS DISTINCT FROM NEW.status) THEN
      PERFORM public.create_post_follower_notifications(NEW.id, NEW.type::text, NEW.author_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_post_like()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  post_author_id UUID;
BEGIN
  SELECT author_id INTO post_author_id
  FROM posts
  WHERE id = NEW.post_id;

  PERFORM public.create_notification_internal(
    post_author_id,
    NEW.user_id,
    'like',
    'post',
    NEW.post_id
  );

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_rsvp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.open_plan_source_is_eligible(p_post_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.posts p
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE p.id = p_post_id
      AND p.type = 'experience'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND (
        auth.uid() IS NULL
        OR NOT public.users_are_blocked_pair(auth.uid(), p.author_id)
      )
      AND (
        (
          COALESCE(p.is_recurring, false) = true
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
            WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
          )
          AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
        )
        OR (
          COALESCE(p.is_recurring, false) = false
          AND (
            NOT EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(
                COALESCE(p.selected_dates, '[]'::jsonb)
              ) AS elem
              WHERE NULLIF(btrim(elem), '') IS NOT NULL
            )
            OR EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(
                COALESCE(p.selected_dates, '[]'::jsonb)
              ) AS elem
              WHERE NULLIF(btrim(elem), '') IS NOT NULL
                AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                  >= (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
            )
          )
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.overlaps_2d(geometry, box2df)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 1
AS $function$SELECT $2 OPERATOR(public.&&) $1;$function$;

CREATE OR REPLACE FUNCTION public.overlaps_geog(geography, gidx)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE STRICT
AS $function$SELECT $2 OPERATOR(public.&&) $1;$function$;

CREATE OR REPLACE FUNCTION public.overlaps_nd(geometry, gidx)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 1
AS $function$SELECT $2 OPERATOR(public.&&&) $1;$function$;

CREATE OR REPLACE FUNCTION public.owner_apply_post_media_edit(p_post_id uuid, p_actor uuid, p_video_edit jsonb, p_media_order jsonb, p_media_order_provided boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_author_id uuid;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post id'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.author_id
  INTO v_author_id
  FROM public.posts p
  WHERE p.id = p_post_id
  FOR UPDATE;

  IF v_author_id IS NULL THEN
    RAISE EXCEPTION 'Post not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_author_id IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'Not authorized'
      USING ERRCODE = '42501';
  END IF;

  PERFORM public._apply_post_media_edit_core(
    p_post_id,
    p_actor,
    p_video_edit,
    p_media_order,
    p_media_order_provided
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.owner_commit_post_media_edit(p_post_id uuid, p_payload jsonb)
 RETURNS TABLE(post jsonb, updated boolean)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_post_row public.posts%ROWTYPE;
  v_video_edit jsonb := NULL;
  v_media_order jsonb := NULL;
  v_media_order_provided boolean := false;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post id'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid payload: expected JSON object'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'video_edit'
     AND jsonb_typeof(p_payload->'video_edit') <> 'null'
  THEN
    v_video_edit := p_payload->'video_edit';
  END IF;

  IF p_payload ? 'media_order' THEN
    v_media_order_provided := true;
    v_media_order := p_payload->'media_order';
  END IF;

  IF v_video_edit IS NULL AND NOT v_media_order_provided THEN
    RAISE EXCEPTION 'Payload requires video_edit and/or media_order'
      USING ERRCODE = '22023';
  END IF;

  PERFORM public.owner_apply_post_media_edit(
    p_post_id,
    v_actor,
    v_video_edit,
    v_media_order,
    v_media_order_provided
  );

  SELECT * INTO v_post_row FROM public.posts p WHERE p.id = p_post_id;

  post := to_jsonb(v_post_row);
  updated := true;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.owner_create_post(p_post_id uuid, p_payload jsonb)
 RETURNS TABLE(post jsonb, created boolean)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_existing public.posts%ROWTYPE;
  v_new_type text;
  v_activity jsonb;
  v_idx int := 0;
  v_post_row public.posts%ROWTYPE;
  v_media_order jsonb := NULL;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post id'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid payload: expected JSON object'
      USING ERRCODE = '22023';
  END IF;

  -- Idempotency / conflict handling (no INSERT → no notification trigger on replay)
  SELECT *
  INTO v_existing
  FROM public.posts p
  WHERE p.id = p_post_id;

  IF FOUND THEN
    IF v_existing.author_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Not authorized to publish with this post id'
        USING ERRCODE = '42501';
    END IF;

    IF coalesce(v_existing.status, '') = 'draft' THEN
      RAISE EXCEPTION 'Post id is reserved by a draft; use a new publish id or publish the draft separately'
        USING ERRCODE = '22023';
    END IF;

    IF coalesce(v_existing.status, '') = 'published' THEN
      post := to_jsonb(v_existing);
      created := false;
      RETURN NEXT;
      RETURN;
    END IF;

    RAISE EXCEPTION 'Post id already exists with unsupported status'
      USING ERRCODE = '22023';
  END IF;

  -- New publish validation (create UI types only)
  v_new_type := lower(coalesce(p_payload->>'type', ''));
  IF v_new_type NOT IN ('experience', 'hangout') THEN
    RAISE EXCEPTION 'Invalid post type for create'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload->>'caption' IS NULL THEN
    RAISE EXCEPTION 'Missing caption'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'media_order' THEN
    IF jsonb_typeof(p_payload->'media_order') = 'null' THEN
      v_media_order := NULL;
    ELSIF jsonb_typeof(p_payload->'media_order') <> 'array' THEN
      RAISE EXCEPTION 'Invalid media_order: expected JSON array'
        USING ERRCODE = '22023';
    ELSIF jsonb_array_length(p_payload->'media_order') > 10 THEN
      RAISE EXCEPTION 'Invalid media_order: exceeds maximum of 10 items'
        USING ERRCODE = '22023';
    ELSE
      v_media_order := p_payload->'media_order';
    END IF;
  END IF;

  -- Reject publish while pre-publish video is still uploading or failed.
  IF EXISTS (
    SELECT 1
    FROM public.post_media pm
    WHERE pm.publish_post_id = p_post_id
      AND pm.owner_user_id = v_actor
      AND pm.post_id IS NULL
      AND pm.video_status IN ('pending', 'uploading')
  ) THEN
    RAISE EXCEPTION 'Video upload is still in progress; wait for upload to finish before publishing'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.post_media pm
    WHERE pm.publish_post_id = p_post_id
      AND pm.owner_user_id = v_actor
      AND pm.post_id IS NULL
      AND pm.video_status = 'failed'
  ) THEN
    RAISE EXCEPTION 'Video upload failed; remove or replace the video before publishing'
      USING ERRCODE = '22023';
  END IF;

  -- ON CONFLICT: concurrent same-UUID requests block on the PK until the winner
  -- commits, then skip insert (DO NOTHING). Only the winning request proceeds to
  -- activity inserts; losers re-load the row and return idempotent success.
  INSERT INTO public.posts (
    id,
    author_id,
    type,
    caption,
    status,
    visibility,
    is_anonymous,
    anonymous_name,
    anonymous_avatar,
    rsvp_capacity,
    selected_dates,
    is_recurring,
    recurrence_days,
    tags,
    rating_enabled,
    media_order
  ) VALUES (
    p_post_id,
    v_actor,
    v_new_type::public.post_type,
    p_payload->>'caption',
    'published',
    coalesce(nullif(p_payload->>'visibility', ''), 'public'),
    false,
    NULL,
    NULL,
    CASE
      WHEN p_payload ? 'rsvp_capacity' AND (p_payload->>'rsvp_capacity') IS NULL
      THEN NULL
      WHEN p_payload ? 'rsvp_capacity'
      THEN (p_payload->>'rsvp_capacity')::integer
      ELSE NULL
    END,
    CASE
      WHEN p_payload ? 'selected_dates'
           AND jsonb_typeof(p_payload->'selected_dates') = 'array'
           AND jsonb_array_length(p_payload->'selected_dates') > 0
      THEN p_payload->'selected_dates'
      ELSE NULL
    END,
    CASE
      WHEN p_payload ? 'is_recurring'
      THEN (p_payload->>'is_recurring')::boolean
      ELSE NULL
    END,
    CASE
      WHEN p_payload ? 'recurrence_days'
           AND jsonb_typeof(p_payload->'recurrence_days') = 'array'
           AND jsonb_array_length(p_payload->'recurrence_days') > 0
      THEN (
        SELECT array_agg(value)
        FROM jsonb_array_elements_text(p_payload->'recurrence_days') AS t(value)
      )
      ELSE NULL
    END,
    CASE
      WHEN p_payload ? 'tags'
           AND jsonb_typeof(p_payload->'tags') = 'array'
           AND jsonb_array_length(p_payload->'tags') > 0
      THEN (
        SELECT array_agg(value)
        FROM jsonb_array_elements_text(p_payload->'tags') AS t(value)
      )
      ELSE NULL
    END,
    CASE
      WHEN p_payload ? 'rating_enabled'
      THEN coalesce((p_payload->>'rating_enabled')::boolean, false)
      ELSE false
    END,
    v_media_order
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING * INTO v_post_row;

  IF NOT FOUND THEN
    SELECT *
    INTO v_existing
    FROM public.posts p
    WHERE p.id = p_post_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Post id conflict could not be resolved'
        USING ERRCODE = '22023';
    END IF;

    IF v_existing.author_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Not authorized to publish with this post id'
        USING ERRCODE = '42501';
    END IF;

    IF coalesce(v_existing.status, '') = 'draft' THEN
      RAISE EXCEPTION 'Post id is reserved by a draft; use a new publish id or publish the draft separately'
        USING ERRCODE = '22023';
    END IF;

    IF coalesce(v_existing.status, '') = 'published' THEN
      post := to_jsonb(v_existing);
      created := false;
      RETURN NEXT;
      RETURN;
    END IF;

    RAISE EXCEPTION 'Post id already exists with unsupported status'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'activities'
     AND jsonb_typeof(p_payload->'activities') = 'array'
     AND jsonb_array_length(p_payload->'activities') > 0
  THEN
    FOR v_activity IN
      SELECT value FROM jsonb_array_elements(p_payload->'activities') AS t(value)
    LOOP
      INSERT INTO public.activities (
        post_id,
        order_idx,
        title,
        activity_type,
        custom_activity,
        location_name,
        location_desc,
        location_url,
        location_notes,
        additional_info,
        tags,
        images,
        section_body
      ) VALUES (
        p_post_id,
        coalesce(
          nullif(v_activity->>'order_idx', '')::integer,
          v_idx
        ),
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
          WHEN v_activity ? 'additional_info'
               AND jsonb_typeof(v_activity->'additional_info') = 'array'
          THEN v_activity->'additional_info'
          ELSE NULL
        END,
        CASE
          WHEN v_activity ? 'tags'
               AND jsonb_typeof(v_activity->'tags') = 'array'
               AND jsonb_array_length(v_activity->'tags') > 0
          THEN (
            SELECT array_agg(value)
            FROM jsonb_array_elements_text(v_activity->'tags') AS t(value)
          )
          ELSE NULL
        END,
        CASE
          WHEN v_activity ? 'images'
               AND jsonb_typeof(v_activity->'images') = 'array'
               AND jsonb_array_length(v_activity->'images') > 0
          THEN (
            SELECT array_agg(value)
            FROM jsonb_array_elements_text(v_activity->'images') AS t(value)
          )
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

CREATE OR REPLACE FUNCTION public.owner_republish_post(p_post_id uuid, p_payload jsonb)
 RETURNS TABLE(post jsonb, updated boolean)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_author_id uuid;
  v_activity jsonb;
  v_idx int := 0;
  v_post_row public.posts%ROWTYPE;
  v_existing_type public.post_type;
  v_existing_selected_dates jsonb;
  v_existing_is_recurring boolean;
  v_existing_recurrence_days text[];
  v_final_selected_dates jsonb;
  v_final_is_recurring boolean;
  v_final_recurrence_days text[];
  v_has_structured boolean;
  v_requested_type text;
  v_final_type public.post_type;
  v_video_edit jsonb := NULL;
  v_media_order jsonb := NULL;
  v_media_order_provided boolean := false;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post id'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid payload: expected JSON object'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    p.author_id,
    p.type,
    p.selected_dates,
    p.is_recurring,
    p.recurrence_days
  INTO
    v_author_id,
    v_existing_type,
    v_existing_selected_dates,
    v_existing_is_recurring,
    v_existing_recurrence_days
  FROM public.posts p
  WHERE p.id = p_post_id
  FOR UPDATE;

  IF v_author_id IS NULL THEN
    RAISE EXCEPTION 'Post not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_author_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Not authorized'
      USING ERRCODE = '42501';
  END IF;

  IF p_payload->>'caption' IS NULL THEN
    RAISE EXCEPTION 'Missing caption'
      USING ERRCODE = '22023';
  END IF;

  -- Final schedule from payload keys when present; else existing row (omit ≠ clear).
  v_final_selected_dates := CASE
    WHEN p_payload ? 'selected_dates'
         AND jsonb_typeof(p_payload->'selected_dates') = 'array'
    THEN (
      SELECT CASE
        WHEN count(*) = 0 THEN NULL
        ELSE jsonb_agg(value)
      END
      FROM jsonb_array_elements_text(p_payload->'selected_dates') AS t(value)
    )
    ELSE v_existing_selected_dates
  END;

  v_final_is_recurring := CASE
    WHEN p_payload ? 'is_recurring'
    THEN (p_payload->>'is_recurring')::boolean
    ELSE v_existing_is_recurring
  END;

  v_final_recurrence_days := CASE
    WHEN p_payload ? 'recurrence_days'
         AND jsonb_typeof(p_payload->'recurrence_days') = 'array'
    THEN (
      SELECT CASE
        WHEN count(*) = 0 THEN NULL
        ELSE array_agg(value)
      END
      FROM jsonb_array_elements_text(p_payload->'recurrence_days') AS t(value)
    )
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
    OR COALESCE(v_final_is_recurring, false) = true
  );

  -- Optional type: omit → preserve (incl. legacy). Switch only experience ↔ hangout.
  IF NOT (p_payload ? 'type') THEN
    v_final_type := v_existing_type;
  ELSE
    v_requested_type := nullif(p_payload->>'type', '');
    IF v_requested_type IS NULL
       OR v_requested_type = v_existing_type::text
    THEN
      v_final_type := v_existing_type;
    ELSE
      IF v_existing_type::text NOT IN ('experience', 'hangout') THEN
        RAISE EXCEPTION 'Post type switching is not supported for this post type'
          USING ERRCODE = '22023';
      END IF;

      IF v_requested_type NOT IN ('experience', 'hangout') THEN
        RAISE EXCEPTION 'Invalid post type for republish'
          USING ERRCODE = '22023';
      END IF;

      IF v_requested_type = 'hangout' AND NOT v_has_structured THEN
        RAISE EXCEPTION 'Event (hangout) requires a structured schedule'
          USING ERRCODE = '22023';
      END IF;

      IF v_requested_type = 'experience' AND v_has_structured THEN
        RAISE EXCEPTION 'Post (experience) cannot have a structured schedule'
          USING ERRCODE = '22023';
      END IF;

      v_final_type := v_requested_type::public.post_type;
    END IF;
  END IF;

  UPDATE public.posts
  SET
    type = v_final_type,
    caption = p_payload->>'caption',
    visibility = coalesce(nullif(p_payload->>'visibility', ''), visibility),
    is_anonymous = false,
    anonymous_name = NULL,
    anonymous_avatar = NULL,
    tags = CASE
      WHEN p_payload ? 'tags' AND jsonb_typeof(p_payload->'tags') = 'array'
      THEN (
        SELECT CASE
          WHEN count(*) = 0 THEN NULL
          ELSE array_agg(value)
        END
        FROM jsonb_array_elements_text(p_payload->'tags') AS t(value)
      )
      ELSE tags
    END,
    selected_dates = CASE
      WHEN p_payload ? 'selected_dates'
           AND jsonb_typeof(p_payload->'selected_dates') = 'array'
      THEN (
        SELECT CASE
          WHEN count(*) = 0 THEN NULL
          ELSE jsonb_agg(value)
        END
        FROM jsonb_array_elements_text(p_payload->'selected_dates') AS t(value)
      )
      ELSE selected_dates
    END,
    rsvp_capacity = CASE
      WHEN p_payload ? 'rsvp_capacity' AND (p_payload->>'rsvp_capacity') IS NULL
      THEN NULL
      WHEN p_payload ? 'rsvp_capacity'
      THEN (p_payload->>'rsvp_capacity')::integer
      ELSE rsvp_capacity
    END,
    is_recurring = CASE
      WHEN p_payload ? 'is_recurring'
      THEN (p_payload->>'is_recurring')::boolean
      ELSE is_recurring
    END,
    recurrence_days = CASE
      WHEN p_payload ? 'recurrence_days'
           AND jsonb_typeof(p_payload->'recurrence_days') = 'array'
      THEN (
        SELECT CASE
          WHEN count(*) = 0 THEN NULL
          ELSE array_agg(value)
        END
        FROM jsonb_array_elements_text(p_payload->'recurrence_days') AS t(value)
      )
      ELSE recurrence_days
    END,
    rating_enabled = CASE
      WHEN p_payload ? 'rating_enabled'
      THEN coalesce((p_payload->>'rating_enabled')::boolean, false)
      ELSE rating_enabled
    END,
    updated_at = now()
  WHERE id = p_post_id
  RETURNING * INTO v_post_row;

  -- Replace activities when payload includes an activities array (including []).
  IF p_payload ? 'activities'
     AND jsonb_typeof(p_payload->'activities') = 'array'
  THEN
    DELETE FROM public.activities WHERE post_id = p_post_id;

    IF jsonb_array_length(p_payload->'activities') > 0
    THEN
    FOR v_activity IN
      SELECT value FROM jsonb_array_elements(p_payload->'activities') AS t(value)
    LOOP
      INSERT INTO public.activities (
        post_id,
        order_idx,
        title,
        activity_type,
        custom_activity,
        location_name,
        location_desc,
        location_url,
        location_notes,
        additional_info,
        tags,
        images,
        section_body
      ) VALUES (
        p_post_id,
        coalesce(
          nullif(v_activity->>'order_idx', '')::integer,
          v_idx
        ),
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
          WHEN v_activity ? 'additional_info'
               AND jsonb_typeof(v_activity->'additional_info') = 'array'
          THEN v_activity->'additional_info'
          ELSE NULL
        END,
        CASE
          WHEN v_activity ? 'tags'
               AND jsonb_typeof(v_activity->'tags') = 'array'
               AND jsonb_array_length(v_activity->'tags') > 0
          THEN (
            SELECT array_agg(value)
            FROM jsonb_array_elements_text(v_activity->'tags') AS t(value)
          )
          ELSE NULL
        END,
        CASE
          WHEN v_activity ? 'images'
               AND jsonb_typeof(v_activity->'images') = 'array'
               AND jsonb_array_length(v_activity->'images') > 0
          THEN (
            SELECT array_agg(value)
            FROM jsonb_array_elements_text(v_activity->'images') AS t(value)
          )
          ELSE NULL
        END,
        nullif(v_activity->>'section_body', '')
      );
      v_idx := v_idx + 1;
    END LOOP;
    END IF;
  END IF;

  -- Optional Edit media commit (same transaction). Omit keys → prior behavior.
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
    PERFORM public.owner_apply_post_media_edit(
      p_post_id,
      v_actor,
      v_video_edit,
      v_media_order,
      v_media_order_provided
    );
    SELECT * INTO v_post_row FROM public.posts p WHERE p.id = p_post_id;
  END IF;

  post := to_jsonb(v_post_row);
  updated := true;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.people_post_occurs_in_addis_range(p_post_id uuid, p_from date, p_to date)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    (p_from IS NULL AND p_to IS NULL)
    OR EXISTS (
      SELECT 1
      FROM public.posts p
      WHERE p.id = p_post_id
        AND (
          (
            COALESCE(p.is_recurring, false) = false
            AND EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
              WHERE NULLIF(btrim(elem), '') IS NOT NULL
                AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                    >= COALESCE(p_from, '-infinity'::date)
                AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                    <= COALESCE(p_to, 'infinity'::date)
            )
          )
          OR (
            COALESCE(p.is_recurring, false) = true
            AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
            AND EXISTS (
              SELECT 1
              FROM generate_series(
                COALESCE(p_from, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date),
                LEAST(
                  COALESCE(p_to, COALESCE(p_from, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date) + 370),
                  COALESCE(p_from, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date) + 370
                ),
                interval '1 day'
              ) AS gs(day)
              WHERE (
                CASE EXTRACT(ISODOW FROM gs.day)::integer
                  WHEN 1 THEN 'MO'
                  WHEN 2 THEN 'TU'
                  WHEN 3 THEN 'WE'
                  WHEN 4 THEN 'TH'
                  WHEN 5 THEN 'FR'
                  WHEN 6 THEN 'SA'
                  ELSE 'SU'
                END
              ) = ANY (
                SELECT upper(btrim(code))
                FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
              )
            )
          )
        )
    );
$function$;

CREATE OR REPLACE FUNCTION public.people_profile_name_matches(p_display_name text, p_username text, p_query text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p_query IS NULL
    OR btrim(p_query) = ''
    OR strpos(lower(coalesce(p_display_name, '')), lower(btrim(p_query))) > 0
    OR strpos(
      lower(ltrim(coalesce(p_username, ''), '@')),
      lower(ltrim(btrim(p_query), '@'))
    ) > 0;
$function$;

CREATE OR REPLACE FUNCTION public.people_source_is_eligible(p_post_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.posts p
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE p.id = p_post_id
      AND p.type = 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND (
        auth.uid() IS NULL
        OR NOT public.users_are_blocked_pair(auth.uid(), p.author_id)
      )
      AND (
        (
          COALESCE(p.is_recurring, false) = true
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
            WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
          )
          AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
        )
        OR (
          COALESCE(p.is_recurring, false) = false
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(btrim(elem), '') IS NOT NULL
              AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
              >= (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
          )
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.pin_group_message(p_conversation_id uuid, p_message_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_dissolved_at timestamptz;
  v_is_admin boolean := false;
  v_history_visible_after timestamptz;
  v_msg public.messages%ROWTYPE;
  v_existing public.conversation_message_pins%ROWTYPE;
  v_pin_count integer := 0;
  v_already boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  IF p_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing message id';
  END IF;

  -- Lock order: conversations first (matches send_message / update_message / dissolve).
  SELECT c.kind, c.dissolved_at
  INTO v_kind, v_dissolved_at
  FROM public.conversations c
  WHERE c.id = p_conversation_id
  FOR UPDATE;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Pins are only supported in group conversations';
  END IF;

  IF v_dissolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Group has been deleted';
  END IF;

  SELECT
    (m.role = 'admin'),
    m.history_visible_after
  INTO v_is_admin, v_history_visible_after
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT m.*
  INTO v_msg
  FROM public.messages m
  WHERE m.id = p_message_id
    AND m.conversation_id = p_conversation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  IF v_history_visible_after IS NOT NULL
     AND v_msg.created_at < v_history_visible_after THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  IF v_msg.message_kind IS DISTINCT FROM 'text'
     AND v_msg.message_kind IS DISTINCT FROM 'image'
     AND v_msg.message_kind IS DISTINCT FROM 'shared_post' THEN
    RAISE EXCEPTION 'This message cannot be pinned';
  END IF;

  -- Idempotent path: already pinned → success without counting toward a new slot.
  SELECT p.*
  INTO v_existing
  FROM public.conversation_message_pins p
  WHERE p.conversation_id = p_conversation_id
    AND p.message_id = p_message_id;

  IF FOUND THEN
    v_already := true;
    SELECT COUNT(*)::integer
    INTO v_pin_count
    FROM public.conversation_message_pins p
    WHERE p.conversation_id = p_conversation_id;

    RETURN jsonb_build_object(
      'conversation_id', p_conversation_id,
      'message_id', p_message_id,
      'pinned_by', v_existing.pinned_by,
      'pinned_at', v_existing.pinned_at,
      'already_pinned', true,
      'pin_count', v_pin_count
    );
  END IF;

  -- Cap under the conversation lock (does NOT touch unread_count or push outbox).
  SELECT COUNT(*)::integer
  INTO v_pin_count
  FROM public.conversation_message_pins p
  WHERE p.conversation_id = p_conversation_id;

  IF v_pin_count >= 5 THEN
    RAISE EXCEPTION 'PIN_LIMIT_REACHED';
  END IF;

  INSERT INTO public.conversation_message_pins (
    conversation_id,
    message_id,
    pinned_by,
    pinned_at
  )
  VALUES (
    p_conversation_id,
    p_message_id,
    v_me,
    now()
  )
  ON CONFLICT (conversation_id, message_id) DO NOTHING
  RETURNING *
  INTO v_existing;

  IF v_existing.message_id IS NULL THEN
    -- Lost a race to another identical pin under the same lock wait path.
    SELECT p.*
    INTO v_existing
    FROM public.conversation_message_pins p
    WHERE p.conversation_id = p_conversation_id
      AND p.message_id = p_message_id;
    v_already := true;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_pin_count
  FROM public.conversation_message_pins p
  WHERE p.conversation_id = p_conversation_id;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'message_id', p_message_id,
    'pinned_by', v_existing.pinned_by,
    'pinned_at', v_existing.pinned_at,
    'already_pinned', v_already,
    'pin_count', v_pin_count
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.populate_geometry_columns(use_typmod boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
DECLARE
	inserted	integer;
	oldcount	integer;
	probed	  integer;
	stale	   integer;
	gcs		 RECORD;
	gc		  RECORD;
	gsrid	   integer;
	gndims	  integer;
	gtype	   text;
	query	   text;
	gc_is_valid boolean;

BEGIN
	SELECT count(*) INTO oldcount FROM public.geometry_columns;
	inserted := 0;

	-- Count the number of geometry columns in all tables and views
	SELECT count(DISTINCT c.oid) INTO probed
	FROM pg_class c,
		 pg_attribute a,
		 pg_type t,
		 pg_namespace n
	WHERE c.relkind IN('r','v','f', 'p')
		AND t.typname = 'geometry'
		AND a.attisdropped = false
		AND a.atttypid = t.oid
		AND a.attrelid = c.oid
		AND c.relnamespace = n.oid
		AND n.nspname NOT ILIKE 'pg_temp%' AND c.relname != 'raster_columns' ;

	-- Iterate through all non-dropped geometry columns
	RAISE DEBUG 'Processing Tables.....';

	FOR gcs IN
	SELECT DISTINCT ON (c.oid) c.oid, n.nspname, c.relname
		FROM pg_class c,
			 pg_attribute a,
			 pg_type t,
			 pg_namespace n
		WHERE c.relkind IN( 'r', 'f', 'p')
		AND t.typname = 'geometry'
		AND a.attisdropped = false
		AND a.atttypid = t.oid
		AND a.attrelid = c.oid
		AND c.relnamespace = n.oid
		AND n.nspname NOT ILIKE 'pg_temp%' AND c.relname != 'raster_columns'
	LOOP

		inserted := inserted + public.populate_geometry_columns(gcs.oid, use_typmod);
	END LOOP;

	IF oldcount > inserted THEN
		stale = oldcount-inserted;
	ELSE
		stale = 0;
	END IF;

	RETURN 'probed:' ||probed|| ' inserted:'||inserted;
END

$function$;

CREATE OR REPLACE FUNCTION public.populate_geometry_columns(tbl_oid oid, use_typmod boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
DECLARE
	gcs		 RECORD;
	gc		  RECORD;
	gc_old	  RECORD;
	gsrid	   integer;
	gndims	  integer;
	gtype	   text;
	query	   text;
	gc_is_valid boolean;
	inserted	integer;
	constraint_successful boolean := false;

BEGIN
	inserted := 0;

	-- Iterate through all geometry columns in this table
	FOR gcs IN
	SELECT n.nspname, c.relname, a.attname, c.relkind
		FROM pg_class c,
			 pg_attribute a,
			 pg_type t,
			 pg_namespace n
		WHERE c.relkind IN('r', 'f', 'p')
		AND t.typname = 'geometry'
		AND a.attisdropped = false
		AND a.atttypid = t.oid
		AND a.attrelid = c.oid
		AND c.relnamespace = n.oid
		AND n.nspname NOT ILIKE 'pg_temp%'
		AND c.oid = tbl_oid
	LOOP

		RAISE DEBUG 'Processing column %.%.%', gcs.nspname, gcs.relname, gcs.attname;

		gc_is_valid := true;
		-- Find the srid, coord_dimension, and type of current geometry
		-- in geometry_columns -- which is now a view

		SELECT type, srid, coord_dimension, gcs.relkind INTO gc_old
			FROM geometry_columns
			WHERE f_table_schema = gcs.nspname AND f_table_name = gcs.relname AND f_geometry_column = gcs.attname;

		IF upper(gc_old.type) = 'GEOMETRY' THEN
		-- This is an unconstrained geometry we need to do something
		-- We need to figure out what to set the type by inspecting the data
			EXECUTE 'SELECT public.ST_srid(' || quote_ident(gcs.attname) || ') As srid, public.GeometryType(' || quote_ident(gcs.attname) || ') As type, public.ST_NDims(' || quote_ident(gcs.attname) || ') As dims ' ||
					 ' FROM ONLY ' || quote_ident(gcs.nspname) || '.' || quote_ident(gcs.relname) ||
					 ' WHERE ' || quote_ident(gcs.attname) || ' IS NOT NULL LIMIT 1;'
				INTO gc;
			IF gc IS NULL THEN -- there is no data so we can not determine geometry type
				RAISE WARNING 'No data in table %.%, so no information to determine geometry type and srid', gcs.nspname, gcs.relname;
				RETURN 0;
			END IF;
			gsrid := gc.srid; gtype := gc.type; gndims := gc.dims;

			IF use_typmod THEN
				BEGIN
					EXECUTE 'ALTER TABLE ' || quote_ident(gcs.nspname) || '.' || quote_ident(gcs.relname) || ' ALTER COLUMN ' || quote_ident(gcs.attname) ||
						' TYPE geometry(' || postgis_type_name(gtype, gndims, true) || ', ' || gsrid::text  || ') ';
					inserted := inserted + 1;
				EXCEPTION
						WHEN invalid_parameter_value OR feature_not_supported THEN
						RAISE WARNING 'Could not convert ''%'' in ''%.%'' to use typmod with srid %, type %: %', quote_ident(gcs.attname), quote_ident(gcs.nspname), quote_ident(gcs.relname), gsrid, postgis_type_name(gtype, gndims, true), SQLERRM;
							gc_is_valid := false;
				END;

			ELSE
				-- Try to apply srid check to column
				constraint_successful = false;
				IF (gsrid > 0 AND postgis_constraint_srid(gcs.nspname, gcs.relname,gcs.attname) IS NULL ) THEN
					BEGIN
						EXECUTE 'ALTER TABLE ONLY ' || quote_ident(gcs.nspname) || '.' || quote_ident(gcs.relname) ||
								 ' ADD CONSTRAINT ' || quote_ident('enforce_srid_' || gcs.attname) ||
								 ' CHECK (ST_srid(' || quote_ident(gcs.attname) || ') = ' || gsrid || ')';
						constraint_successful := true;
					EXCEPTION
						WHEN check_violation THEN
							RAISE WARNING 'Not inserting ''%'' in ''%.%'' into geometry_columns: could not apply constraint CHECK (st_srid(%) = %)', quote_ident(gcs.attname), quote_ident(gcs.nspname), quote_ident(gcs.relname), quote_ident(gcs.attname), gsrid;
							gc_is_valid := false;
					END;
				END IF;

				-- Try to apply ndims check to column
				IF (gndims IS NOT NULL AND postgis_constraint_dims(gcs.nspname, gcs.relname,gcs.attname) IS NULL ) THEN
					BEGIN
						EXECUTE 'ALTER TABLE ONLY ' || quote_ident(gcs.nspname) || '.' || quote_ident(gcs.relname) || '
								 ADD CONSTRAINT ' || quote_ident('enforce_dims_' || gcs.attname) || '
								 CHECK (st_ndims(' || quote_ident(gcs.attname) || ') = '||gndims||')';
						constraint_successful := true;
					EXCEPTION
						WHEN check_violation THEN
							RAISE WARNING 'Not inserting ''%'' in ''%.%'' into geometry_columns: could not apply constraint CHECK (st_ndims(%) = %)', quote_ident(gcs.attname), quote_ident(gcs.nspname), quote_ident(gcs.relname), quote_ident(gcs.attname), gndims;
							gc_is_valid := false;
					END;
				END IF;

				-- Try to apply geometrytype check to column
				IF (gtype IS NOT NULL AND postgis_constraint_type(gcs.nspname, gcs.relname,gcs.attname) IS NULL ) THEN
					BEGIN
						EXECUTE 'ALTER TABLE ONLY ' || quote_ident(gcs.nspname) || '.' || quote_ident(gcs.relname) || '
						ADD CONSTRAINT ' || quote_ident('enforce_geotype_' || gcs.attname) || '
						CHECK (geometrytype(' || quote_ident(gcs.attname) || ') = ' || quote_literal(gtype) || ')';
						constraint_successful := true;
					EXCEPTION
						WHEN check_violation THEN
							-- No geometry check can be applied. This column contains a number of geometry types.
							RAISE WARNING 'Could not add geometry type check (%) to table column: %.%.%', gtype, quote_ident(gcs.nspname),quote_ident(gcs.relname),quote_ident(gcs.attname);
					END;
				END IF;
				 --only count if we were successful in applying at least one constraint
				IF constraint_successful THEN
					inserted := inserted + 1;
				END IF;
			END IF;
		END IF;

	END LOOP;

	RETURN inserted;
END

$function$;

CREATE OR REPLACE FUNCTION public.post_has_nonready_attached_video(p_post_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET row_security TO 'off'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.post_media pm
    WHERE pm.post_id = p_post_id
      AND pm.video_status IN (
        'pending',
        'uploading',
        'processing'
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.post_invite_thread_message(p_thread_id uuid, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_thread public.invite_threads%ROWTYPE;
  v_inv public.invites%ROWTYPE;
  v_other uuid;
  v_viewer_role text;
  v_blocked boolean := false;
  v_body text;
  v_my_used integer;
  v_my_quota integer;
  v_row public.invite_thread_messages%ROWTYPE;
  v_max_body_length integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  v_body := btrim(COALESCE(p_body, ''));

  IF v_body = '' THEN
    RAISE EXCEPTION 'empty_body' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_thread
  FROM public.invite_threads t
  WHERE t.id = p_thread_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'thread_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_thread.thread_kind NOT IN ('personal', 'group') THEN
    RAISE EXCEPTION 'thread_not_chat' USING ERRCODE = '22023';
  END IF;

  v_max_body_length := COALESCE(NULLIF(v_thread.max_body_length, 0), 400);

  IF char_length(v_body) > v_max_body_length THEN
    RAISE EXCEPTION 'body_too_long' USING ERRCODE = '22023';
  END IF;

  IF v_thread.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'thread_closed' USING ERRCODE = '22023';
  END IF;

  IF v_thread.expires_at IS NULL OR v_thread.expires_at <= now() THEN
    RAISE EXCEPTION 'thread_expired' USING ERRCODE = '22023';
  END IF;

  IF v_thread.inviter_user_id = v_uid THEN
    v_viewer_role := 'inviter';
  ELSIF EXISTS (
    SELECT 1
    FROM public.invites i
    WHERE i.thread_id = p_thread_id
      AND i.invitee_id = v_uid
  ) THEN
    v_viewer_role := 'invitee';
  ELSE
    RAISE EXCEPTION 'not_participant' USING ERRCODE = '42501';
  END IF;

  IF v_thread.thread_kind = 'personal' THEN
    SELECT *
    INTO v_inv
    FROM public.invites i
    WHERE i.thread_id = p_thread_id
    ORDER BY i.created_at ASC
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'invite_row_missing' USING ERRCODE = 'P0001';
    END IF;

    IF v_viewer_role = 'inviter' THEN
      v_other := v_inv.invitee_id;
    ELSE
      v_other := v_thread.inviter_user_id;
    END IF;

    v_blocked := COALESCE(public.users_are_blocked_pair(v_uid, v_other), false);
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT v_thread.inviter_user_id AS user_id
        UNION
        SELECT i.invitee_id AS user_id
        FROM public.invites i
        WHERE i.thread_id = p_thread_id
      ) participants
      WHERE participants.user_id <> v_uid
        AND COALESCE(public.users_are_blocked_pair(v_uid, participants.user_id), false)
    )
    INTO v_blocked;
  END IF;

  IF v_blocked THEN
    RAISE EXCEPTION 'blocked_pair' USING ERRCODE = '42501';
  END IF;

  IF v_viewer_role = 'inviter' THEN
    v_my_quota := v_thread.inviter_message_quota;
  ELSE
    v_my_quota := v_thread.invitee_message_quota;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_my_used
  FROM public.invite_thread_messages m
  WHERE m.thread_id = p_thread_id
    AND m.sender_user_id = v_uid;

  IF v_my_used >= v_my_quota THEN
    RAISE EXCEPTION 'message_quota_exceeded' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.invite_thread_messages (
    thread_id,
    sender_user_id,
    body
  ) VALUES (
    p_thread_id,
    v_uid,
    v_body
  )
  RETURNING *
  INTO v_row;

  RETURN jsonb_build_object(
    'message',
    jsonb_build_object(
      'id', v_row.id,
      'thread_id', v_row.thread_id,
      'sender_user_id', v_row.sender_user_id,
      'body', v_row.body,
      'created_at', v_row.created_at
    ),
    'my_messages_used', v_my_used + 1,
    'my_messages_remaining', GREATEST(v_my_quota - v_my_used - 1, 0)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.post_recurrence_covers_addis_day(p_selected_dates jsonb, p_created_at timestamp with time zone, p_is_recurring boolean, p_recurrence_days text[], p_recurrence_ends_on date, p_day date)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_code text;
BEGIN
  IF COALESCE(p_is_recurring, false) IS NOT TRUE THEN
    RETURN false;
  END IF;

  IF p_day IS NULL OR p_recurrence_ends_on IS NULL THEN
    RETURN false;
  END IF;

  IF p_day < (p_recurrence_ends_on - 29) OR p_day > p_recurrence_ends_on THEN
    RETURN false;
  END IF;

  v_code := CASE EXTRACT(ISODOW FROM p_day)::int
    WHEN 1 THEN 'MO'
    WHEN 2 THEN 'TU'
    WHEN 3 THEN 'WE'
    WHEN 4 THEN 'TH'
    WHEN 5 THEN 'FR'
    WHEN 6 THEN 'SA'
    WHEN 7 THEN 'SU'
    ELSE NULL
  END;

  IF v_code IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM unnest(COALESCE(p_recurrence_days, ARRAY[]::text[])) AS rec(code)
    WHERE upper(btrim(rec.code)) = v_code
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.post_recurrence_series_is_open(p_recurrence_ends_on date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    p_recurrence_ends_on IS NOT NULL
    AND (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
        <= p_recurrence_ends_on
    AND (now() AT TIME ZONE 'Africa/Addis_Ababa')::date
        >= (p_recurrence_ends_on - 29);
$function$;

CREATE OR REPLACE FUNCTION public.postgis_constraint_dims(geomschema text, geomtable text, geomcolumn text)
 RETURNS integer
 LANGUAGE sql
 STABLE PARALLEL SAFE STRICT COST 500
AS $function$
SELECT  replace(split_part(s.consrc, ' = ', 2), ')', '')::integer
		 FROM pg_class c, pg_namespace n, pg_attribute a
		 , (SELECT connamespace, conrelid, conkey, pg_get_constraintdef(oid) As consrc
			FROM pg_constraint) AS s
		 WHERE n.nspname = $1
		 AND c.relname = $2
		 AND a.attname = $3
		 AND a.attrelid = c.oid
		 AND s.connamespace = n.oid
		 AND s.conrelid = c.oid
		 AND a.attnum = ANY (s.conkey)
		 AND s.consrc LIKE '%ndims(% = %';
$function$;

CREATE OR REPLACE FUNCTION public.postgis_constraint_srid(geomschema text, geomtable text, geomcolumn text)
 RETURNS integer
 LANGUAGE sql
 STABLE PARALLEL SAFE STRICT COST 500
AS $function$
SELECT replace(replace(split_part(s.consrc, ' = ', 2), ')', ''), '(', '')::integer
		 FROM pg_class c, pg_namespace n, pg_attribute a
		 , (SELECT connamespace, conrelid, conkey, pg_get_constraintdef(oid) As consrc
			FROM pg_constraint) AS s
		 WHERE n.nspname = $1
		 AND c.relname = $2
		 AND a.attname = $3
		 AND a.attrelid = c.oid
		 AND s.connamespace = n.oid
		 AND s.conrelid = c.oid
		 AND a.attnum = ANY (s.conkey)
		 AND s.consrc LIKE '%srid(% = %';
$function$;

CREATE OR REPLACE FUNCTION public.postgis_constraint_type(geomschema text, geomtable text, geomcolumn text)
 RETURNS character varying
 LANGUAGE sql
 STABLE PARALLEL SAFE STRICT COST 500
AS $function$
SELECT  replace(split_part(s.consrc, '''', 2), ')', '')::varchar
		 FROM pg_class c, pg_namespace n, pg_attribute a
		 , (SELECT connamespace, conrelid, conkey, pg_get_constraintdef(oid) As consrc
			FROM pg_constraint) AS s
		 WHERE n.nspname = $1
		 AND c.relname = $2
		 AND a.attname = $3
		 AND a.attrelid = c.oid
		 AND s.connamespace = n.oid
		 AND s.conrelid = c.oid
		 AND a.attnum = ANY (s.conkey)
		 AND s.consrc LIKE '%geometrytype(% = %';
$function$;

CREATE OR REPLACE FUNCTION public.postgis_extensions_upgrade()
 RETURNS text
 LANGUAGE plpgsql
AS $function$
DECLARE
	rec record;
	sql text;
	var_schema text;
	target_version text; -- TODO: optionally take as argument
BEGIN

	FOR rec IN
		SELECT name, default_version, installed_version
		FROM pg_catalog.pg_available_extensions
		WHERE name IN (
			'postgis',
			'postgis_raster',
			'postgis_sfcgal',
			'postgis_topology',
			'postgis_tiger_geocoder'
		)
		ORDER BY length(name) -- this is to make sure 'postgis' is first !
	LOOP --{

		IF target_version IS NULL THEN
			target_version := rec.default_version;
		END IF;

		IF rec.installed_version IS NULL THEN --{
			-- If the support installed by available extension
			-- is found unpackaged, we package it
			IF --{
				 -- PostGIS is always available (this function is part of it)
				 rec.name = 'postgis'

				 -- PostGIS raster is available if type 'raster' exists
				 OR ( rec.name = 'postgis_raster' AND EXISTS (
							SELECT 1 FROM pg_catalog.pg_type
							WHERE typname = 'raster' ) )

				 -- PostGIS SFCGAL is availble if
				 -- 'postgis_sfcgal_version' function exists
				 OR ( rec.name = 'postgis_sfcgal' AND EXISTS (
							SELECT 1 FROM pg_catalog.pg_proc
							WHERE proname = 'postgis_sfcgal_version' ) )

				 -- PostGIS Topology is available if
				 -- 'topology.topology' table exists
				 -- NOTE: watch out for https://trac.osgeo.org/postgis/ticket/2503
				 OR ( rec.name = 'postgis_topology' AND EXISTS (
							SELECT 1 FROM pg_catalog.pg_class c
							JOIN pg_catalog.pg_namespace n ON (c.relnamespace = n.oid )
							WHERE n.nspname = 'topology' AND c.relname = 'topology') )

				 OR ( rec.name = 'postgis_tiger_geocoder' AND EXISTS (
							SELECT 1 FROM pg_catalog.pg_class c
							JOIN pg_catalog.pg_namespace n ON (c.relnamespace = n.oid )
							WHERE n.nspname = 'tiger' AND c.relname = 'geocode_settings') )
			THEN --}{
				-- Force install in same schema as postgis
				SELECT INTO var_schema n.nspname
				  FROM pg_namespace n, pg_proc p
				  WHERE p.proname = 'postgis_full_version'
					AND n.oid = p.pronamespace
				  LIMIT 1;
				IF rec.name NOT IN('postgis_topology', 'postgis_tiger_geocoder')
				THEN
					sql := format(
							  'CREATE EXTENSION %1$I SCHEMA %2$I VERSION unpackaged;'
							  'ALTER EXTENSION %1$I UPDATE TO %3$I',
							  rec.name, var_schema, target_version);
				ELSE
					sql := format(
							 'CREATE EXTENSION %1$I VERSION unpackaged;'
							 'ALTER EXTENSION %1$I UPDATE TO %2$I',
							 rec.name, target_version);
				END IF;
				RAISE NOTICE 'Packaging and updating %', rec.name;
				RAISE DEBUG '%', sql;
				EXECUTE sql;
			ELSE
				RAISE DEBUG 'Skipping % (not in use)', rec.name;
			END IF;
		ELSE -- IF target_version != rec.installed_version THEN --}{
			sql = '';
			-- If logged in as super user
			-- force an update regardless if at target version, no downgrade allowed
			IF (SELECT usesuper FROM pg_user WHERE usename = CURRENT_USER)
						AND pg_catalog.substring(target_version, '[0-9]+\.[0-9]+\.[0-9]+')
								>= pg_catalog.substring(rec.installed_version, '[0-9]+\.[0-9]+\.[0-9]+')
			THEN
				sql = format(
					'UPDATE pg_catalog.pg_extension SET extversion = ''ANY'' WHERE extname = %1$L;'
					'ALTER EXTENSION %1$I UPDATE TO %2$I',
					rec.name, target_version
				);
			-- sandboxed users do standard upgrade
			ELSE
				sql = format(
				'ALTER EXTENSION %1$I UPDATE TO %2$I',
				rec.name, target_version
				);
			END IF;
			RAISE NOTICE 'Updating extension % %',
				rec.name, rec.installed_version;
			RAISE DEBUG '%', sql;
			EXECUTE sql;
		END IF; --}

	END LOOP; --}

	RETURN format(
		'Upgrade to version %s completed, run SELECT postgis_full_version(); for details',
		target_version
	);


END
$function$;

CREATE OR REPLACE FUNCTION public.postgis_full_version()
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
	libver text;
	librev text;
	projver text;
	geosver text;
	sfcgalver text;
	gdalver text := NULL;
	libxmlver text;
	liblwgeomver text;
	dbproc text;
	relproc text;
	fullver text;
	rast_lib_ver text := NULL;
	rast_scr_ver text := NULL;
	topo_scr_ver text := NULL;
	json_lib_ver text;
	protobuf_lib_ver text;
	wagyu_lib_ver text;
	sfcgal_lib_ver text;
	sfcgal_scr_ver text;
	pgsql_scr_ver text;
	pgsql_ver text;
	core_is_extension bool;
BEGIN
	SELECT public.postgis_lib_version() INTO libver;
	SELECT public.postgis_proj_version() INTO projver;
	SELECT public.postgis_geos_version() INTO geosver;
	SELECT public.postgis_libjson_version() INTO json_lib_ver;
	SELECT public.postgis_libprotobuf_version() INTO protobuf_lib_ver;
	SELECT public.postgis_wagyu_version() INTO wagyu_lib_ver;
	SELECT public._postgis_scripts_pgsql_version() INTO pgsql_scr_ver;
	SELECT public._postgis_pgsql_version() INTO pgsql_ver;
	BEGIN
		SELECT public.postgis_gdal_version() INTO gdalver;
	EXCEPTION
		WHEN undefined_function THEN
			RAISE DEBUG 'Function postgis_gdal_version() not found.  Is raster support enabled and rtpostgis.sql installed?';
	END;
	BEGIN
		SELECT public.postgis_sfcgal_full_version() INTO sfcgalver;
		BEGIN
			SELECT public.postgis_sfcgal_scripts_installed() INTO sfcgal_scr_ver;
		EXCEPTION
			WHEN undefined_function THEN
				sfcgal_scr_ver := 'missing';
		END;
	EXCEPTION
		WHEN undefined_function THEN
			RAISE DEBUG 'Function postgis_sfcgal_scripts_installed() not found. Is sfcgal support enabled and sfcgal.sql installed?';
	END;
	SELECT public.postgis_liblwgeom_version() INTO liblwgeomver;
	SELECT public.postgis_libxml_version() INTO libxmlver;
	SELECT public.postgis_scripts_installed() INTO dbproc;
	SELECT public.postgis_scripts_released() INTO relproc;
	SELECT public.postgis_lib_revision() INTO librev;
	BEGIN
		SELECT topology.postgis_topology_scripts_installed() INTO topo_scr_ver;
	EXCEPTION
		WHEN undefined_function OR invalid_schema_name THEN
			RAISE DEBUG 'Function postgis_topology_scripts_installed() not found. Is topology support enabled and topology.sql installed?';
		WHEN insufficient_privilege THEN
			RAISE NOTICE 'Topology support cannot be inspected. Is current user granted USAGE on schema "topology" ?';
		WHEN OTHERS THEN
			RAISE NOTICE 'Function postgis_topology_scripts_installed() could not be called: % (%)', SQLERRM, SQLSTATE;
	END;

	BEGIN
		SELECT postgis_raster_scripts_installed() INTO rast_scr_ver;
	EXCEPTION
		WHEN undefined_function THEN
			RAISE DEBUG 'Function postgis_raster_scripts_installed() not found. Is raster support enabled and rtpostgis.sql installed?';
		WHEN OTHERS THEN
			RAISE NOTICE 'Function postgis_raster_scripts_installed() could not be called: % (%)', SQLERRM, SQLSTATE;
	END;

	BEGIN
		SELECT public.postgis_raster_lib_version() INTO rast_lib_ver;
	EXCEPTION
		WHEN undefined_function THEN
			RAISE DEBUG 'Function postgis_raster_lib_version() not found. Is raster support enabled and rtpostgis.sql installed?';
		WHEN OTHERS THEN
			RAISE NOTICE 'Function postgis_raster_lib_version() could not be called: % (%)', SQLERRM, SQLSTATE;
	END;

	fullver = 'POSTGIS="' || libver;

	IF  librev IS NOT NULL THEN
		fullver = fullver || ' ' || librev;
	END IF;

	fullver = fullver || '"';

	IF EXISTS (
		SELECT * FROM pg_catalog.pg_extension
		WHERE extname = 'postgis')
	THEN
			fullver = fullver || ' [EXTENSION]';
			core_is_extension := true;
	ELSE
			core_is_extension := false;
	END IF;

	IF liblwgeomver != relproc THEN
		fullver = fullver || ' (liblwgeom version mismatch: "' || liblwgeomver || '")';
	END IF;

	fullver = fullver || ' PGSQL="' || pgsql_scr_ver || '"';
	IF pgsql_scr_ver != pgsql_ver THEN
		fullver = fullver || ' (procs need upgrade for use with PostgreSQL "' || pgsql_ver || '")';
	END IF;

	IF  geosver IS NOT NULL THEN
		fullver = fullver || ' GEOS="' || geosver || '"';
	END IF;

	IF  sfcgalver IS NOT NULL THEN
		fullver = fullver || ' SFCGAL="' || sfcgalver || '"';
	END IF;

	IF  projver IS NOT NULL THEN
		fullver = fullver || ' PROJ="' || projver || '"';
	END IF;

	IF  gdalver IS NOT NULL THEN
		fullver = fullver || ' GDAL="' || gdalver || '"';
	END IF;

	IF  libxmlver IS NOT NULL THEN
		fullver = fullver || ' LIBXML="' || libxmlver || '"';
	END IF;

	IF json_lib_ver IS NOT NULL THEN
		fullver = fullver || ' LIBJSON="' || json_lib_ver || '"';
	END IF;

	IF protobuf_lib_ver IS NOT NULL THEN
		fullver = fullver || ' LIBPROTOBUF="' || protobuf_lib_ver || '"';
	END IF;

	IF wagyu_lib_ver IS NOT NULL THEN
		fullver = fullver || ' WAGYU="' || wagyu_lib_ver || '"';
	END IF;

	IF dbproc != relproc THEN
		fullver = fullver || ' (core procs from "' || dbproc || '" need upgrade)';
	END IF;

	IF topo_scr_ver IS NOT NULL THEN
		fullver = fullver || ' TOPOLOGY';
		IF topo_scr_ver != relproc THEN
			fullver = fullver || ' (topology procs from "' || topo_scr_ver || '" need upgrade)';
		END IF;
		IF core_is_extension AND NOT EXISTS (
			SELECT * FROM pg_catalog.pg_extension
			WHERE extname = 'postgis_topology')
		THEN
				fullver = fullver || ' [UNPACKAGED!]';
		END IF;
	END IF;

	IF rast_lib_ver IS NOT NULL THEN
		fullver = fullver || ' RASTER';
		IF rast_lib_ver != relproc THEN
			fullver = fullver || ' (raster lib from "' || rast_lib_ver || '" need upgrade)';
		END IF;
		IF core_is_extension AND NOT EXISTS (
			SELECT * FROM pg_catalog.pg_extension
			WHERE extname = 'postgis_raster')
		THEN
				fullver = fullver || ' [UNPACKAGED!]';
		END IF;
	END IF;

	IF rast_scr_ver IS NOT NULL AND rast_scr_ver != relproc THEN
		fullver = fullver || ' (raster procs from "' || rast_scr_ver || '" need upgrade)';
	END IF;

	IF sfcgal_scr_ver IS NOT NULL AND sfcgal_scr_ver != relproc THEN
		fullver = fullver || ' (sfcgal procs from "' || sfcgal_scr_ver || '" need upgrade)';
	END IF;

	-- Check for the presence of deprecated functions
	IF EXISTS ( SELECT oid FROM pg_catalog.pg_proc WHERE proname LIKE '%_deprecated_by_postgis_%' )
	THEN
		fullver = fullver || ' (deprecated functions exist, upgrade is not complete)';
	END IF;

	RETURN fullver;
END
$function$;

CREATE OR REPLACE FUNCTION public.postgis_scripts_build_date()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$SELECT '2024-09-05 22:13:41'::text AS version$function$;

CREATE OR REPLACE FUNCTION public.postgis_scripts_installed()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$ SELECT trim('3.3.7'::text || $rev$ a0c7967 $rev$) AS version $function$;

CREATE OR REPLACE FUNCTION public.postgis_svn_version()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
	SELECT public._postgis_deprecate(
		'postgis_svn_version', 'postgis_lib_revision', '3.1.0');
	SELECT public.postgis_lib_revision();
$function$;

CREATE OR REPLACE FUNCTION public.postgis_type_name(geomname character varying, coord_dimension integer, use_new_name boolean DEFAULT true)
 RETURNS character varying
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$
	SELECT CASE WHEN $3 THEN new_name ELSE old_name END As geomname
	FROM
	( VALUES
			('GEOMETRY', 'Geometry', 2),
			('GEOMETRY', 'GeometryZ', 3),
			('GEOMETRYM', 'GeometryM', 3),
			('GEOMETRY', 'GeometryZM', 4),

			('GEOMETRYCOLLECTION', 'GeometryCollection', 2),
			('GEOMETRYCOLLECTION', 'GeometryCollectionZ', 3),
			('GEOMETRYCOLLECTIONM', 'GeometryCollectionM', 3),
			('GEOMETRYCOLLECTION', 'GeometryCollectionZM', 4),

			('POINT', 'Point', 2),
			('POINT', 'PointZ', 3),
			('POINTM','PointM', 3),
			('POINT', 'PointZM', 4),

			('MULTIPOINT','MultiPoint', 2),
			('MULTIPOINT','MultiPointZ', 3),
			('MULTIPOINTM','MultiPointM', 3),
			('MULTIPOINT','MultiPointZM', 4),

			('POLYGON', 'Polygon', 2),
			('POLYGON', 'PolygonZ', 3),
			('POLYGONM', 'PolygonM', 3),
			('POLYGON', 'PolygonZM', 4),

			('MULTIPOLYGON', 'MultiPolygon', 2),
			('MULTIPOLYGON', 'MultiPolygonZ', 3),
			('MULTIPOLYGONM', 'MultiPolygonM', 3),
			('MULTIPOLYGON', 'MultiPolygonZM', 4),

			('MULTILINESTRING', 'MultiLineString', 2),
			('MULTILINESTRING', 'MultiLineStringZ', 3),
			('MULTILINESTRINGM', 'MultiLineStringM', 3),
			('MULTILINESTRING', 'MultiLineStringZM', 4),

			('LINESTRING', 'LineString', 2),
			('LINESTRING', 'LineStringZ', 3),
			('LINESTRINGM', 'LineStringM', 3),
			('LINESTRING', 'LineStringZM', 4),

			('CIRCULARSTRING', 'CircularString', 2),
			('CIRCULARSTRING', 'CircularStringZ', 3),
			('CIRCULARSTRINGM', 'CircularStringM' ,3),
			('CIRCULARSTRING', 'CircularStringZM', 4),

			('COMPOUNDCURVE', 'CompoundCurve', 2),
			('COMPOUNDCURVE', 'CompoundCurveZ', 3),
			('COMPOUNDCURVEM', 'CompoundCurveM', 3),
			('COMPOUNDCURVE', 'CompoundCurveZM', 4),

			('CURVEPOLYGON', 'CurvePolygon', 2),
			('CURVEPOLYGON', 'CurvePolygonZ', 3),
			('CURVEPOLYGONM', 'CurvePolygonM', 3),
			('CURVEPOLYGON', 'CurvePolygonZM', 4),

			('MULTICURVE', 'MultiCurve', 2),
			('MULTICURVE', 'MultiCurveZ', 3),
			('MULTICURVEM', 'MultiCurveM', 3),
			('MULTICURVE', 'MultiCurveZM', 4),

			('MULTISURFACE', 'MultiSurface', 2),
			('MULTISURFACE', 'MultiSurfaceZ', 3),
			('MULTISURFACEM', 'MultiSurfaceM', 3),
			('MULTISURFACE', 'MultiSurfaceZM', 4),

			('POLYHEDRALSURFACE', 'PolyhedralSurface', 2),
			('POLYHEDRALSURFACE', 'PolyhedralSurfaceZ', 3),
			('POLYHEDRALSURFACEM', 'PolyhedralSurfaceM', 3),
			('POLYHEDRALSURFACE', 'PolyhedralSurfaceZM', 4),

			('TRIANGLE', 'Triangle', 2),
			('TRIANGLE', 'TriangleZ', 3),
			('TRIANGLEM', 'TriangleM', 3),
			('TRIANGLE', 'TriangleZM', 4),

			('TIN', 'Tin', 2),
			('TIN', 'TinZ', 3),
			('TINM', 'TinM', 3),
			('TIN', 'TinZM', 4) )
			 As g(old_name, new_name, coord_dimension)
	WHERE (upper(old_name) = upper($1) OR upper(new_name) = upper($1))
		AND coord_dimension = $2;
$function$;

CREATE OR REPLACE FUNCTION public.posts_stamp_recurrence_ends_on()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Addis_Ababa')::date;
  v_end date := v_today + 29;
  v_recurring boolean;
  v_has_days boolean;
  v_schedule_changed boolean;
BEGIN
  v_recurring := COALESCE(NEW.is_recurring, false) IS TRUE;
  v_has_days := EXISTS (
    SELECT 1
    FROM unnest(COALESCE(NEW.recurrence_days, ARRAY[]::text[])) AS rec(code)
    WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
  );

  IF TG_OP = 'INSERT' THEN
    IF v_recurring AND v_has_days THEN
      NEW.recurrence_ends_on := v_end;
    ELSE
      NEW.recurrence_ends_on := NULL;
    END IF;
    RETURN NEW;
  END IF;

  v_schedule_changed :=
    NEW.selected_dates IS DISTINCT FROM OLD.selected_dates
    OR NEW.is_recurring IS DISTINCT FROM OLD.is_recurring
    OR NEW.recurrence_days IS DISTINCT FROM OLD.recurrence_days;

  IF NOT v_schedule_changed THEN
    RETURN NEW;
  END IF;

  IF v_recurring AND v_has_days THEN
    NEW.recurrence_ends_on := v_end;
  ELSE
    NEW.recurrence_ends_on := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.profiles_sync_avatar_url()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_photos text[];
  v_photos_empty boolean;
  v_photos_changed boolean;
  v_echo_changed boolean;
  v_avatar_changed boolean;
BEGIN
  -- Normalize accidental NULL array (column is NOT NULL, but keep defensive).
  IF NEW.profile_photos IS NULL THEN
    NEW.profile_photos := '{}'::text[];
  END IF;

  v_photos := NEW.profile_photos;
  v_photos_empty := cardinality(v_photos) = 0;

  IF TG_OP = 'INSERT' THEN
    -- Legacy INSERT: only avatar_url provided; new fields still empty/default.
    IF v_photos_empty
       AND NEW.echo_preset IS NULL
       AND NEW.avatar_url IS NOT NULL
       AND btrim(NEW.avatar_url) <> ''
    THEN
      IF NEW.avatar_url LIKE 'preset:%' THEN
        NEW.echo_preset := NEW.avatar_url;
      ELSE
        NEW.profile_photos := ARRAY[NEW.avatar_url];
      END IF;
    END IF;

    NEW.avatar_url := COALESCE(NEW.profile_photos[1], NEW.echo_preset, NULL);
    RETURN NEW;
  END IF;

  -- UPDATE
  v_photos_changed := NEW.profile_photos IS DISTINCT FROM OLD.profile_photos;
  v_echo_changed := NEW.echo_preset IS DISTINCT FROM OLD.echo_preset;
  v_avatar_changed := NEW.avatar_url IS DISTINCT FROM OLD.avatar_url;

  -- New app (or any write) touching photos/echo: derive avatar_url.
  IF v_photos_changed OR v_echo_changed THEN
    NEW.avatar_url := COALESCE(NEW.profile_photos[1], NEW.echo_preset, NULL);
    RETURN NEW;
  END IF;

  -- Legacy avatar_url-only UPDATE (photos/echo columns not in the SET list).
  IF v_avatar_changed THEN
    IF NEW.avatar_url IS NULL OR btrim(NEW.avatar_url) = '' THEN
      -- Non-destructive clear: keep photos + echo; re-derive display avatar.
      NEW.avatar_url := COALESCE(NEW.profile_photos[1], NEW.echo_preset, NULL);
      RETURN NEW;
    END IF;

    IF NEW.avatar_url LIKE 'preset:%' THEN
      -- Preset switch: store Echo independently; never wipe multi-photo metadata.
      NEW.echo_preset := NEW.avatar_url;
      NEW.avatar_url := COALESCE(NEW.profile_photos[1], NEW.echo_preset, NULL);
      RETURN NEW;
    END IF;

    -- Real-photo avatar_url write from legacy client.
    IF v_photos_empty THEN
      NEW.profile_photos := ARRAY[NEW.avatar_url];
    ELSIF cardinality(NEW.profile_photos) = 1 THEN
      NEW.profile_photos := ARRAY[NEW.avatar_url];
    ELSE
      -- Multi-photo already present: replace primary only; keep Photo 2/3.
      NEW.profile_photos :=
        ARRAY[NEW.avatar_url] || NEW.profile_photos[2:cardinality(NEW.profile_photos)];
    END IF;

    NEW.avatar_url := COALESCE(NEW.profile_photos[1], NEW.echo_preset, NULL);
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_usage_events(p_events jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_batch integer := 20;
  c_daily_cap integer := 50;
  v_uid uuid := auth.uid();
  v_day date;
  v_row record;
  v_elem jsonb;
  v_metric text;
  v_dedupe uuid;
  v_today_count integer;
  v_accepted integer := 0;
  v_deduped integer := 0;
  v_capped integer := 0;
  v_rejected integer := 0;
  v_allowed text[] := ARRAY[
    'app_active',
    'people_visit',
    'tab_discover',
    'tab_duo',
    'tab_plans',
    'tab_groups',
    'duo_express',
    'duo_withdraw',
    'duo_complete',
    'post_detail_open',
    'profile_view',
    'post_save',
    'post_unsave'
  ];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RAISE EXCEPTION 'Invalid payload';
  END IF;

  IF jsonb_array_length(p_events) > c_max_batch THEN
    RAISE EXCEPTION 'Too many events';
  END IF;

  IF jsonb_array_length(p_events) = 0 THEN
    RETURN jsonb_build_object(
      'accepted', 0,
      'deduped', 0,
      'capped', 0,
      'rejected', 0
    );
  END IF;

  -- Serialize this user's ingest so the daily cap check and insert agree.
  PERFORM pg_advisory_xact_lock(hashtext('usage_kpis'), hashtext(v_uid::text));

  v_day := (timezone('utc', now()))::date;

  FOR v_row IN
    SELECT e.value AS event
    FROM jsonb_array_elements(p_events) AS e(value)
  LOOP
    v_elem := v_row.event;

    IF jsonb_typeof(v_elem) IS DISTINCT FROM 'object' THEN
      v_rejected := v_rejected + 1;
      CONTINUE;
    END IF;

    -- Reject identifiers and any key other than metric + dedupe_id.
    -- Those keys are not columns and are not stored.
    IF EXISTS (
      SELECT 1
      FROM jsonb_object_keys(v_elem) AS k(key)
      WHERE k.key NOT IN ('metric', 'dedupe_id')
    ) THEN
      v_rejected := v_rejected + 1;
      CONTINUE;
    END IF;

    v_metric := btrim(COALESCE(v_elem->>'metric', ''));
    IF v_metric <> ALL (v_allowed) THEN
      v_rejected := v_rejected + 1;
      CONTINUE;
    END IF;

    IF NULLIF(btrim(COALESCE(v_elem->>'dedupe_id', '')), '') IS NULL THEN
      v_rejected := v_rejected + 1;
      CONTINUE;
    END IF;

    BEGIN
      v_dedupe := btrim(v_elem->>'dedupe_id')::uuid;
    EXCEPTION
      WHEN invalid_text_representation THEN
        v_rejected := v_rejected + 1;
        CONTINUE;
    END;

    IF EXISTS (
      SELECT 1
      FROM public.usage_ingest_dedupe d
      WHERE d.user_id = v_uid
        AND d.dedupe_id = v_dedupe
    ) THEN
      v_deduped := v_deduped + 1;
      CONTINUE;
    END IF;

    SELECT count(*)::integer
    INTO v_today_count
    FROM public.usage_ingest_dedupe d
    WHERE d.user_id = v_uid
      AND d.metric = v_metric
      AND d.day = v_day;

    IF v_today_count >= c_daily_cap THEN
      v_capped := v_capped + 1;
      CONTINUE;
    END IF;

    INSERT INTO public.usage_ingest_dedupe (user_id, dedupe_id, day, metric)
    VALUES (v_uid, v_dedupe, v_day, v_metric);

    INSERT INTO public.usage_daily (day, metric, event_count)
    VALUES (v_day, v_metric, 1)
    ON CONFLICT (day, metric) DO UPDATE
    SET event_count = public.usage_daily.event_count + 1;

    INSERT INTO public.usage_daily_actors (day, metric, user_id)
    VALUES (v_day, v_metric, v_uid)
    ON CONFLICT (day, metric, user_id) DO NOTHING;

    v_accepted := v_accepted + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'accepted', v_accepted,
    'deduped', v_deduped,
    'capped', v_capped,
    'rejected', v_rejected
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.refresh_post_comment_count(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.posts
  set comment_count = (
    select count(*)::int
    from public.comments
    where post_id = p_post_id
      and is_deleted = false
  )
  where id = p_post_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.refresh_post_like_count(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.posts
  set like_count = (
    select count(*)::int
    from public.post_likes
    where post_id = p_post_id
  )
  where id = p_post_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.refresh_post_rating_aggregates(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.posts
  set
    rating_count = coalesce(r.cnt, 0),
    rating_average = coalesce(r.avg_stars, 0)
  from (
    select
      post_id,
      count(*)::int as cnt,
      round(avg(stars)::numeric, 2) as avg_stars
    from public.post_ratings
    where post_id = p_post_id
    group by post_id
  ) r
  where posts.id = p_post_id;

  update public.posts
  set
    rating_count = 0,
    rating_average = 0
  where id = p_post_id
    and not exists (
      select 1
      from public.post_ratings pr
      where pr.post_id = p_post_id
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.refresh_post_save_count(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.posts
  set save_count = (
    select count(*)::int
    from public.saved_posts
    where post_id = p_post_id
  )
  where id = p_post_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_conversation_member(p_conversation_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_target_role text;
  v_promote uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing user';
  END IF;

  IF p_user_id = v_me THEN
    RAISE EXCEPTION 'Use leave_conversation to leave';
  END IF;

  PERFORM public._lock_group_conversation(p_conversation_id);
  PERFORM public._ensure_group_has_admin(p_conversation_id);
  PERFORM public._assert_active_group_admin(p_conversation_id, v_me);

  SELECT m.role
  INTO v_target_role
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = p_user_id
    AND m.left_at IS NULL;

  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Member not found';
  END IF;

  IF v_target_role = 'admin' THEN
    -- Ensure another admin remains (or promote before remove).
    IF NOT EXISTS (
      SELECT 1
      FROM public.conversation_members m
      WHERE m.conversation_id = p_conversation_id
        AND m.left_at IS NULL
        AND m.role = 'admin'
        AND m.user_id <> p_user_id
    ) THEN
      SELECT m.user_id
      INTO v_promote
      FROM public.conversation_members m
      WHERE m.conversation_id = p_conversation_id
        AND m.left_at IS NULL
        AND m.user_id <> p_user_id
      ORDER BY m.joined_at ASC, m.user_id ASC
      LIMIT 1;

      IF v_promote IS NULL THEN
        RAISE EXCEPTION 'Cannot remove the last member';
      END IF;

      UPDATE public.conversation_members m
      SET role = 'admin'
      WHERE m.conversation_id = p_conversation_id
        AND m.user_id = v_promote
        AND m.left_at IS NULL;
    END IF;
  END IF;

  UPDATE public.conversation_members m
  SET left_at = now()
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = p_user_id
    AND m.left_at IS NULL;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'removed_user_id', p_user_id,
    'member_count', public._count_active_members(p_conversation_id)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rename_group_conversation(p_conversation_id uuid, p_title text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_title text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_title := public._normalize_group_title(p_title);

  PERFORM public._lock_group_conversation(p_conversation_id);
  PERFORM public._ensure_group_has_admin(p_conversation_id);
  PERFORM public._assert_active_group_admin(p_conversation_id, v_me);

  UPDATE public.conversations c
  SET
    title = v_title,
    updated_at = now()
  WHERE c.id = p_conversation_id;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'title', v_title
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.renew_group_up(p_conversation_id uuid, p_description text, p_occurs_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_occurs_time_explicit boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_description_max integer := 200;
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_hist public.social_opportunities%ROWTYPE;
  v_description text;
  v_conv_kind text;
  v_dissolved_at timestamptz;
  v_conv_title text;
  v_conv_description text;
  v_target_conv_id uuid;
  v_stale_id uuid;
  v_discoverable_until timestamptz;
  v_time_explicit boolean;
  v_now timestamptz := now();
  v_creator_active boolean := false;
  v_mint_new boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  SELECT c.kind, c.dissolved_at, c.title, c.description
  INTO v_conv_kind, v_dissolved_at, v_conv_title, v_conv_description
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF NOT FOUND OR v_conv_kind <> 'group' THEN
    RAISE EXCEPTION 'Not a group conversation';
  END IF;

  SELECT *
  INTO v_hist
  FROM public.social_opportunities o
  WHERE o.kind = 'group_up'
    AND o.conversation_id = p_conversation_id
  ORDER BY o.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Group Up history for conversation';
  END IF;

  IF v_hist.creator_id <> v_me THEN
    RAISE EXCEPTION 'Not the Group Up owner';
  END IF;

  IF NOT public.group_up_source_is_eligible(v_hist.source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  v_description := NULLIF(btrim(p_description), '');
  IF v_description IS NULL THEN
    RAISE EXCEPTION 'Description required';
  END IF;
  IF char_length(v_description) > c_description_max THEN
    RAISE EXCEPTION 'Description too long';
  END IF;

  IF p_occurs_at IS NOT NULL AND p_occurs_at <= now() THEN
    RAISE EXCEPTION 'Group Up time must be in the future';
  END IF;

  v_time_explicit :=
    CASE
      WHEN p_occurs_at IS NULL THEN true
      ELSE COALESCE(p_occurs_time_explicit, true)
    END;

  v_discoverable_until :=
    CASE
      WHEN p_occurs_at IS NULL THEN now() + interval '14 days'
      ELSE LEAST(now() + interval '14 days', p_occurs_at)
    END;

  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = v_me
      AND m.left_at IS NULL
  )
  INTO v_creator_active;

  v_mint_new := (v_dissolved_at IS NOT NULL) OR (NOT v_creator_active);

  IF v_mint_new THEN
    PERFORM public._lock_active_group_ups_for_conversation(
      p_conversation_id,
      NULL
    );
    PERFORM public._close_active_group_ups_for_conversation(
      p_conversation_id,
      v_now,
      NULL
    );

    v_target_conv_id := public._create_host_only_group_conversation(
      v_me,
      COALESCE(NULLIF(btrim(v_conv_title), ''), 'Group'),
      COALESCE(v_description, v_conv_description)
    );

    INSERT INTO public.social_opportunities (
      kind,
      source_post_id,
      creator_id,
      conversation_id,
      status,
      description,
      occurs_at,
      occurs_time_explicit,
      discoverable_until
    )
    VALUES (
      'group_up',
      v_hist.source_post_id,
      v_hist.creator_id,
      v_target_conv_id,
      'active',
      v_description,
      p_occurs_at,
      v_time_explicit,
      v_discoverable_until
    )
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
      'opportunity', public._group_up_opportunity_json(v_row)
    );
  END IF;

  v_target_conv_id := p_conversation_id;

  PERFORM 1
  FROM public.social_opportunities o
  WHERE o.kind = 'group_up'
    AND o.conversation_id = v_target_conv_id
    AND o.status = 'active'
  FOR UPDATE;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.kind = 'group_up'
    AND o.conversation_id = v_target_conv_id
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'opportunity', public._group_up_opportunity_json(v_row)
    );
  END IF;

  FOR v_stale_id IN
    UPDATE public.social_opportunities o
    SET status = 'expired',
        closed_at = now()
    WHERE o.kind = 'group_up'
      AND o.conversation_id = v_target_conv_id
      AND o.status = 'active'
    RETURNING o.id
  LOOP
    UPDATE public.group_up_requests r
    SET status = 'closed',
        resolved_at = COALESCE(r.resolved_at, now()),
        updated_at = now()
    WHERE r.opportunity_id = v_stale_id
      AND r.status = 'pending';
  END LOOP;

  INSERT INTO public.social_opportunities (
    kind,
    source_post_id,
    creator_id,
    conversation_id,
    status,
    description,
    occurs_at,
    occurs_time_explicit,
    discoverable_until
  )
  VALUES (
    'group_up',
    v_hist.source_post_id,
    v_hist.creator_id,
    v_target_conv_id,
    'active',
    v_description,
    p_occurs_at,
    v_time_explicit,
    v_discoverable_until
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'opportunity', public._group_up_opportunity_json(v_row)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.report_client_crash(p_source text, p_error_name text, p_message text, p_stack text DEFAULT NULL::text, p_component_stack text DEFAULT NULL::text, p_route text DEFAULT NULL::text, p_page_label text DEFAULT NULL::text, p_platform text DEFAULT NULL::text, p_app_version text DEFAULT NULL::text, p_app_build text DEFAULT NULL::text, p_runtime_summary text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_source text;
  v_platform text;
  v_error_name text;
  v_message text;
  v_stack text;
  v_component_stack text;
  v_route text;
  v_page_label text;
  v_app_version text;
  v_app_build text;
  v_runtime_summary text;
  v_fingerprint text;
  v_deduped boolean;
BEGIN
  v_source := btrim(COALESCE(p_source, ''));
  IF v_source NOT IN (
    'react_boundary',
    'window_error',
    'unhandled_rejection',
    'video_publish'
  ) THEN
    RAISE EXCEPTION 'Invalid source';
  END IF;

  v_platform := btrim(COALESCE(p_platform, ''));
  IF v_platform NOT IN ('web', 'android', 'ios') THEN
    RAISE EXCEPTION 'Invalid platform';
  END IF;

  v_error_name := left(btrim(COALESCE(p_error_name, '')), 100);
  IF v_error_name = '' THEN
    v_error_name := 'Error';
  END IF;

  v_message := left(
    public._client_crash_redact(btrim(COALESCE(p_message, ''))),
    500
  );
  IF btrim(v_message) = '' THEN
    v_message := '(no message)';
  END IF;

  v_stack := NULLIF(
    left(public._client_crash_redact(btrim(COALESCE(p_stack, ''))), 8000),
    ''
  );
  v_component_stack := NULLIF(
    left(public._client_crash_redact(btrim(COALESCE(p_component_stack, ''))), 4000),
    ''
  );
  v_runtime_summary := NULLIF(
    left(public._client_crash_redact(btrim(COALESCE(p_runtime_summary, ''))), 200),
    ''
  );

  v_route := public._client_crash_path_only(p_route);
  v_page_label := NULLIF(left(btrim(COALESCE(p_page_label, '')), 80), '');
  v_app_version := NULLIF(left(btrim(COALESCE(p_app_version, '')), 50), '');
  v_app_build := NULLIF(left(btrim(COALESCE(p_app_build, '')), 50), '');

  v_fingerprint := public._client_crash_fingerprint(
    v_source,
    v_error_name,
    v_message,
    v_stack,
    v_page_label
  );

  INSERT INTO public.client_crash_reports (
    fingerprint,
    source,
    error_name,
    message,
    stack,
    component_stack,
    route,
    page_label,
    platform,
    app_version,
    app_build,
    runtime_summary,
    last_user_id
  ) VALUES (
    v_fingerprint,
    v_source,
    v_error_name,
    v_message,
    v_stack,
    v_component_stack,
    v_route,
    v_page_label,
    v_platform,
    v_app_version,
    v_app_build,
    v_runtime_summary,
    auth.uid()
  )
  ON CONFLICT (fingerprint) DO UPDATE
  SET
    last_seen_at = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN now()
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.last_seen_at
      ELSE now()
    END,
    occurrence_count = CASE
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.occurrence_count
      ELSE public.client_crash_reports.occurrence_count + 1
    END,
    source = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.source
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.source
      ELSE EXCLUDED.source
    END,
    error_name = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.error_name
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.error_name
      ELSE EXCLUDED.error_name
    END,
    message = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.message
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.message
      ELSE EXCLUDED.message
    END,
    stack = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.stack
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.stack
      ELSE EXCLUDED.stack
    END,
    component_stack = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.component_stack
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.component_stack
      ELSE EXCLUDED.component_stack
    END,
    route = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.route
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.route
      ELSE EXCLUDED.route
    END,
    page_label = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.page_label
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.page_label
      ELSE EXCLUDED.page_label
    END,
    platform = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.platform
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.platform
      ELSE EXCLUDED.platform
    END,
    app_version = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.app_version
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.app_version
      ELSE EXCLUDED.app_version
    END,
    app_build = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.app_build
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.app_build
      ELSE EXCLUDED.app_build
    END,
    runtime_summary = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN EXCLUDED.runtime_summary
      WHEN public.client_crash_reports.last_seen_at > (now() - interval '30 seconds')
        THEN public.client_crash_reports.runtime_summary
      ELSE EXCLUDED.runtime_summary
    END,
    last_user_id = COALESCE(
      EXCLUDED.last_user_id,
      public.client_crash_reports.last_user_id
    ),
    status = CASE
      WHEN public.client_crash_reports.status = 'ignored' THEN 'ignored'
      WHEN public.client_crash_reports.status = 'resolved' THEN 'open'
      ELSE public.client_crash_reports.status
    END,
    resolved_at = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN NULL
      ELSE public.client_crash_reports.resolved_at
    END,
    resolved_by_user_id = CASE
      WHEN public.client_crash_reports.status = 'resolved' THEN NULL
      ELSE public.client_crash_reports.resolved_by_user_id
    END
  RETURNING (xmax <> 0) INTO v_deduped;

  RETURN jsonb_build_object(
    'reported', true,
    'deduped', COALESCE(v_deduped, false)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.request_group_up(p_opportunity_id uuid, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_opp public.social_opportunities%ROWTYPE;
  v_post public.posts%ROWTYPE;
  v_req public.group_up_requests%ROWTYPE;
  v_member_count integer;
  v_note text;
  v_created boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing opportunity';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_opp
  FROM public.social_opportunities o
  WHERE o.id = p_opportunity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up not found';
  END IF;

  IF v_opp.kind <> 'group_up'
     OR v_opp.status <> 'active'
     OR v_opp.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Group Up is not available';
  END IF;

  IF NOT public.group_up_source_is_eligible(v_opp.source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  IF v_opp.creator_id = v_me THEN
    RAISE EXCEPTION 'Cannot request your own Group Up';
  END IF;

  SELECT *
  INTO v_post
  FROM public.posts p
  WHERE p.id = v_opp.source_post_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = v_opp.conversation_id
      AND cm.user_id = v_me
      AND cm.left_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Already a group member';
  END IF;

  v_member_count := public._count_active_members(v_opp.conversation_id);
  IF v_member_count >= 200 THEN
    RAISE EXCEPTION 'Group member limit is 200';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_opp.creator_id) THEN
    RAISE EXCEPTION 'Cannot request this Group Up';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_post.author_id) THEN
    RAISE EXCEPTION 'Cannot request this Group Up';
  END IF;

  -- Existing unresolved request (pending or accepted) — no note change, no enqueue
  SELECT *
  INTO v_req
  FROM public.group_up_requests r
  WHERE r.opportunity_id = p_opportunity_id
    AND r.requester_id = v_me
  ORDER BY
    CASE r.status
      WHEN 'pending' THEN 0
      WHEN 'accepted' THEN 1
      WHEN 'declined' THEN 2
      WHEN 'withdrawn' THEN 3
      ELSE 4
    END,
    r.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_req.status = 'pending' OR v_req.status = 'accepted' THEN
      RETURN jsonb_build_object(
        'request', jsonb_build_object(
          'id', v_req.id,
          'opportunity_id', v_req.opportunity_id,
          'status', v_req.status,
          'created_at', v_req.created_at
        )
      );
    END IF;

    IF v_req.status = 'declined' THEN
      RAISE EXCEPTION 'Cannot request this Group Up';
    END IF;
  END IF;

  v_note := NULLIF(btrim(COALESCE(p_note, '')), '');
  IF v_note IS NOT NULL AND char_length(v_note) > 200 THEN
    RAISE EXCEPTION 'Group Up request note is too long';
  END IF;

  BEGIN
    INSERT INTO public.group_up_requests (
      opportunity_id,
      requester_id,
      status,
      note
    )
    VALUES (
      p_opportunity_id,
      v_me,
      'pending',
      v_note
    )
    RETURNING * INTO v_req;
    v_created := true;
  EXCEPTION
    WHEN unique_violation THEN
      -- Race recovery: reuse existing unresolved row — no note update, no enqueue
      SELECT *
      INTO v_req
      FROM public.group_up_requests r
      WHERE r.opportunity_id = p_opportunity_id
        AND r.requester_id = v_me
        AND r.status IN ('pending', 'accepted')
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE;
      END IF;
      v_created := false;
  END;

  IF v_created THEN
    PERFORM public.enqueue_group_up_push(v_req.id, 'request');
    PERFORM public.kick_group_up_push_drain(v_req.id);
  END IF;

  RETURN jsonb_build_object(
    'request', jsonb_build_object(
      'id', v_req.id,
      'opportunity_id', v_req.opportunity_id,
      'status', v_req.status,
      'created_at', v_req.created_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_dm_image_upload(p_conversation_id uuid, p_client_message_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_dissolved_at timestamptz;
  v_low uuid;
  v_high uuid;
  v_other uuid;
  v_mode text;
  v_msg public.messages%ROWTYPE;
  v_res public.dm_image_upload_reservations%ROWTYPE;
  v_messages integer;
  v_pending_here integer;
  v_pending_sender integer;
  v_path text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL OR p_client_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation or client_message_id';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('dm-image:' || v_me::text));

  PERFORM 1
  FROM public.conversation_members cm
  WHERE cm.conversation_id = p_conversation_id
    AND cm.user_id = v_me
    AND cm.left_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT c.kind, c.dissolved_at, c.direct_user_low, c.direct_user_high
  INTO v_kind, v_dissolved_at, v_low, v_high
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind = 'group' THEN
    -- Active membership already locked above. Dissolved groups reject uploads.
    IF v_dissolved_at IS NOT NULL THEN
      RAISE EXCEPTION 'Group has been deleted';
    END IF;
    -- No dm_direct_access_mode / stranger caps for groups.
    v_mode := NULL;
  ELSIF v_kind = 'direct' THEN
    IF v_low IS NULL OR v_high IS NULL THEN
      RAISE EXCEPTION 'Invalid direct conversation';
    END IF;

    IF v_me = v_low THEN
      v_other := v_high;
    ELSIF v_me = v_high THEN
      v_other := v_low;
    ELSE
      RAISE EXCEPTION 'Not a participant of this direct conversation';
    END IF;

    IF public.users_are_blocked_pair(v_me, v_other) THEN
      RAISE EXCEPTION 'Cannot message this user';
    END IF;

    v_mode := public.dm_direct_access_mode(v_me, v_other, p_conversation_id);
    IF v_mode = 'denied' THEN
      RAISE EXCEPTION 'DM_DIRECT_ACCESS_DENIED';
    END IF;
  ELSE
    RAISE EXCEPTION 'DM_IMAGE_DIRECT_ONLY';
  END IF;

  SELECT m.*
  INTO v_msg
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_user_id = v_me
    AND m.client_message_id = p_client_message_id;

  IF FOUND THEN
    IF v_msg.message_kind IS DISTINCT FROM 'image' THEN
      RAISE EXCEPTION 'DM_IMAGE_CLIENT_ID_CONFLICT';
    END IF;
    RETURN jsonb_build_object(
      'already_committed', true,
      'message', jsonb_build_object(
        'id', v_msg.id,
        'conversation_id', v_msg.conversation_id,
        'sender_user_id', v_msg.sender_user_id,
        'body', v_msg.body,
        'client_message_id', v_msg.client_message_id,
        'created_at', v_msg.created_at,
        'message_kind', v_msg.message_kind
      )
    );
  END IF;

  SELECT r.*
  INTO v_res
  FROM public.dm_image_upload_reservations r
  WHERE r.conversation_id = p_conversation_id
    AND r.sender_user_id = v_me
    AND r.client_message_id = p_client_message_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_res.status = 'pending' AND v_res.expires_at > now() THEN
      RETURN jsonb_build_object(
        'already_committed', false,
        'reused', true,
        'object_path', v_res.object_path,
        'authorization_expires_at', v_res.expires_at
      );
    END IF;
    RAISE EXCEPTION 'DM_IMAGE_RESERVATION_EXPIRED';
  END IF;

  SELECT COUNT(*)::integer
  INTO v_messages
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_user_id = v_me
    AND m.message_kind IN ('text', 'shared_post', 'image');

  SELECT COUNT(*)::integer
  INTO v_pending_here
  FROM public.dm_image_upload_reservations r
  WHERE r.conversation_id = p_conversation_id
    AND r.sender_user_id = v_me
    AND r.status = 'pending'
    AND r.expires_at > now();

  SELECT COUNT(*)::integer
  INTO v_pending_sender
  FROM public.dm_image_upload_reservations r
  WHERE r.sender_user_id = v_me
    AND r.status = 'pending'
    AND r.expires_at > now();

  IF COALESCE(v_pending_sender, 0) >= 3 THEN
    RAISE EXCEPTION 'DM_IMAGE_RESERVATION_LIMIT';
  END IF;

  -- Stranger request cap remains direct-only (v_mode = 'request').
  IF v_mode = 'request'
     AND COALESCE(v_messages, 0) + COALESCE(v_pending_here, 0) >= 2 THEN
    RAISE EXCEPTION 'DM_STRANGER_LIMIT_REACHED';
  END IF;

  v_path := 'r/' || replace(gen_random_uuid()::text, '-', '')
    || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO public.dm_image_upload_reservations (
    conversation_id,
    sender_user_id,
    client_message_id,
    object_path,
    status,
    expires_at
  )
  VALUES (
    p_conversation_id,
    v_me,
    p_client_message_id,
    v_path,
    'pending',
    now() + interval '15 minutes'
  )
  RETURNING * INTO v_res;

  RETURN jsonb_build_object(
    'already_committed', false,
    'reused', false,
    'object_path', v_res.object_path,
    'authorization_expires_at', v_res.expires_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_report_reviewer(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_flag boolean;
  v_admins integer;
  v_managers integer;
  v_deleted uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing user';
  END IF;

  PERFORM pg_advisory_xact_lock(872341);

  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT rr.can_manage_reviewers
  INTO v_flag
  FROM public.report_reviewers rr
  WHERE rr.user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 'not_administrator');
  END IF;

  SELECT COUNT(*)::integer,
         COUNT(*) FILTER (WHERE rr.can_manage_reviewers)::integer
  INTO v_admins, v_managers
  FROM public.report_reviewers rr;

  IF v_admins <= 1 THEN
    RAISE EXCEPTION 'Last administrator';
  END IF;

  IF v_flag IS TRUE AND v_managers <= 1 THEN
    RAISE EXCEPTION 'Last admin manager';
  END IF;

  DELETE FROM public.report_reviewers rr
  WHERE rr.user_id = p_user_id
  RETURNING rr.user_id INTO v_deleted;

  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  INSERT INTO public.report_reviewer_audit (action, actor_user_id, target_user_id)
  VALUES ('revoke', v_actor, p_user_id);

  RETURN jsonb_build_object('ok', true, 'status', 'revoked');
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_profiles_for_reviewer_grant(p_username text)
 RETURNS TABLE(user_id uuid, username text, display_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_raw text;
  v_pattern text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_raw := btrim(p_username);
  IF v_raw IS NULL OR char_length(v_raw) < 2 THEN
    RETURN;
  END IF;

  v_pattern := lower(v_raw);
  v_pattern := replace(v_pattern, E'\\', E'\\\\');
  v_pattern := replace(v_pattern, '%', E'\\%');
  v_pattern := replace(v_pattern, '_', E'\\_');
  v_pattern := v_pattern || '%';

  RETURN QUERY
  SELECT pr.user_id, pr.username, pr.display_name
  FROM public.profiles pr
  WHERE pr.deleted_at IS NULL
    AND pr.username IS NOT NULL
    AND lower(pr.username) LIKE v_pattern ESCAPE E'\\'
  ORDER BY lower(pr.username) ASC, pr.user_id ASC
  LIMIT 8;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_client_crash_report_status(p_report_id uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_status text;
  v_id uuid;
  v_out text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT public.is_report_reviewer() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_report_id IS NULL THEN
    RAISE EXCEPTION 'Missing crash report id';
  END IF;

  v_status := btrim(COALESCE(p_status, ''));
  IF v_status NOT IN ('open', 'resolved', 'ignored') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  UPDATE public.client_crash_reports
  SET
    status = v_status,
    resolved_at = CASE
      WHEN v_status IN ('resolved', 'ignored') THEN now()
      ELSE NULL
    END,
    resolved_by_user_id = CASE
      WHEN v_status IN ('resolved', 'ignored') THEN v_actor
      ELSE NULL
    END
  WHERE id = p_report_id
  RETURNING id, status INTO v_id, v_out;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Crash report not found';
  END IF;

  RETURN jsonb_build_object(
    'id', v_id,
    'status', v_out
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_conversation_notifications_muted(p_conversation_id uuid, p_muted boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_muted boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  IF p_muted IS NULL THEN
    RAISE EXCEPTION 'Missing muted flag';
  END IF;

  UPDATE public.conversation_members m
  SET notifications_muted = p_muted
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL
  RETURNING m.notifications_muted INTO v_muted;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'notifications_muted', v_muted
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_my_interest_preferences(p_interested_tags text[] DEFAULT NULL::text[], p_excluded_tags text[] DEFAULT NULL::text[], p_include_untagged boolean DEFAULT NULL::boolean, p_apply_interests_to_people boolean DEFAULT NULL::boolean, p_interest_onboarding_completed boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_interested text[];
  v_excluded text[];
  v_include_untagged boolean;
  v_apply_to_people boolean;
  v_onboarding boolean;
  v_token text;
  v_filtered text[] := '{}'::text[];
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  -- Load current values (or defaults) so partial updates do not clobber unrelated prefs.
  SELECT
    ip.home_interested_tags,
    ip.home_excluded_tags,
    ip.home_include_untagged,
    ip.apply_interests_to_people,
    ip.interest_onboarding_completed
  INTO
    v_interested,
    v_excluded,
    v_include_untagged,
    v_apply_to_people,
    v_onboarding
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND THEN
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_include_untagged := true;
    v_apply_to_people := false;
    v_onboarding := false;
  END IF;

  IF p_interested_tags IS NOT NULL THEN
    v_interested := public.normalize_interest_tag_array(p_interested_tags);
  END IF;

  IF p_excluded_tags IS NOT NULL THEN
    v_excluded := public.normalize_interest_tag_array(p_excluded_tags);
  END IF;

  IF p_include_untagged IS NOT NULL THEN
    v_include_untagged := p_include_untagged;
  END IF;

  IF p_apply_interests_to_people IS NOT NULL THEN
    v_apply_to_people := p_apply_interests_to_people;
  END IF;

  IF p_interest_onboarding_completed IS NOT NULL THEN
    v_onboarding := p_interest_onboarding_completed;
  END IF;

  -- Exclusions always win: drop any interested tag that is also excluded.
  v_filtered := '{}'::text[];
  IF v_interested IS NOT NULL THEN
    FOREACH v_token IN ARRAY v_interested LOOP
      IF v_token IS NULL THEN
        CONTINUE;
      END IF;
      IF v_excluded IS NOT NULL AND v_token = ANY (v_excluded) THEN
        CONTINUE;
      END IF;
      v_filtered := array_append(v_filtered, v_token);
    END LOOP;
  END IF;
  v_interested := coalesce(v_filtered, '{}'::text[]);
  v_excluded := coalesce(v_excluded, '{}'::text[]);

  INSERT INTO public.interest_preferences AS ip (
    user_id,
    home_interested_tags,
    home_excluded_tags,
    home_include_untagged,
    apply_interests_to_people,
    interest_onboarding_completed,
    updated_at
  )
  VALUES (
    v_me,
    v_interested,
    v_excluded,
    v_include_untagged,
    v_apply_to_people,
    v_onboarding,
    now()
  )
  ON CONFLICT (user_id) DO UPDATE
  SET
    home_interested_tags = EXCLUDED.home_interested_tags,
    home_excluded_tags = EXCLUDED.home_excluded_tags,
    home_include_untagged = EXCLUDED.home_include_untagged,
    apply_interests_to_people = EXCLUDED.apply_interests_to_people,
    interest_onboarding_completed = EXCLUDED.interest_onboarding_completed,
    updated_at = now();

  RETURN jsonb_build_object(
    'home_interested_tags', to_jsonb(v_interested),
    'home_excluded_tags', to_jsonb(v_excluded),
    'home_include_untagged', v_include_untagged,
    'apply_interests_to_people', v_apply_to_people,
    'interest_onboarding_completed', v_onboarding
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_p2p_discover_enabled(p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_enabled boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'Missing Discover preference';
  END IF;

  UPDATE public.profiles pr
  SET p2p_discover_enabled = p_enabled
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL
  RETURNING pr.p2p_discover_enabled INTO v_enabled;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  RETURN jsonb_build_object('p2p_discover_enabled', v_enabled);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_post_social_discovery_boost(p_post_id uuid, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_type text;
  v_boosted_at timestamptz;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT public.is_report_reviewer() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing post id';
  END IF;

  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'Missing enabled flag';
  END IF;

  SELECT p.type::text
  INTO v_type
  FROM public.posts p
  WHERE p.id = p_post_id
  FOR UPDATE;

  IF v_type IS NULL THEN
    RAISE EXCEPTION 'Post not found';
  END IF;

  IF v_type <> 'hangout' THEN
    RAISE EXCEPTION 'Only Event posts can be prioritized for social discovery';
  END IF;

  IF p_enabled THEN
    UPDATE public.posts
    SET social_discovery_boosted_at = now()
    WHERE id = p_post_id
    RETURNING social_discovery_boosted_at INTO v_boosted_at;
  ELSE
    UPDATE public.posts
    SET social_discovery_boosted_at = NULL
    WHERE id = p_post_id
    RETURNING social_discovery_boosted_at INTO v_boosted_at;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'post_id', p_post_id,
    'enabled', p_enabled,
    'social_discovery_boosted_at', v_boosted_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  new.updated_at := now();
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.set_updated_at_post_ratings()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.st_affine(geometry, double precision, double precision, double precision, double precision, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1,  $2, $3, 0,  $4, $5, 0,  0, 0, 1,  $6, $7, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_angle(line1 geometry, line2 geometry)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT ST_Angle(St_StartPoint($1), ST_EndPoint($1), St_StartPoint($2), ST_EndPoint($2))$function$;

CREATE OR REPLACE FUNCTION public.st_area(text)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$ SELECT public.ST_Area($1::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_asewkt(text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$ SELECT public.ST_AsEWKT($1::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_asgeojson(text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$ SELECT public.ST_AsGeoJson($1::public.geometry, 9, 0);  $function$;

CREATE OR REPLACE FUNCTION public.st_asgml(text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$ SELECT public._ST_AsGML(2,$1::public.geometry,15,0, NULL, NULL);  $function$;

CREATE OR REPLACE FUNCTION public.st_askml(text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$ SELECT public.ST_AsKML($1::public.geometry, 15);  $function$;

CREATE OR REPLACE FUNCTION public.st_assvg(text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$ SELECT public.ST_AsSVG($1::public.geometry,0,15);  $function$;

CREATE OR REPLACE FUNCTION public.st_astext(text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$ SELECT public.ST_AsText($1::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_asx3d(geom geometry, maxdecimaldigits integer DEFAULT 15, options integer DEFAULT 0)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE COST 500
AS $function$SELECT public._ST_AsX3D(3,$1,$2,$3,'');$function$;

CREATE OR REPLACE FUNCTION public.st_bdmpolyfromtext(text, integer)
 RETURNS geometry
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
DECLARE
	geomtext alias for $1;
	srid alias for $2;
	mline public.geometry;
	geom public.geometry;
BEGIN
	mline := public.ST_MultiLineStringFromText(geomtext, srid);

	IF mline IS NULL
	THEN
		RAISE EXCEPTION 'Input is not a MultiLinestring';
	END IF;

	geom := public.ST_Multi(public.ST_BuildArea(mline));

	RETURN geom;
END;
$function$;

CREATE OR REPLACE FUNCTION public.st_bdpolyfromtext(text, integer)
 RETURNS geometry
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
DECLARE
	geomtext alias for $1;
	srid alias for $2;
	mline public.geometry;
	geom public.geometry;
BEGIN
	mline := public.ST_MultiLineStringFromText(geomtext, srid);

	IF mline IS NULL
	THEN
		RAISE EXCEPTION 'Input is not a MultiLinestring';
	END IF;

	geom := public.ST_BuildArea(mline);

	IF public.GeometryType(geom) != 'POLYGON'
	THEN
		RAISE EXCEPTION 'Input returns more then a single polygon, try using BdMPolyFromText instead';
	END IF;

	RETURN geom;
END;
$function$;

CREATE OR REPLACE FUNCTION public.st_buffer(geom geometry, radius double precision, quadsegs integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$ SELECT public.ST_Buffer($1, $2, CAST('quad_segs='||CAST($3 AS text) as text)) $function$;

CREATE OR REPLACE FUNCTION public.st_buffer(geography, double precision)
 RETURNS geography
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$SELECT public.geography(public.ST_Transform(public.ST_Buffer(public.ST_Transform(public.geometry($1), public._ST_BestSRID($1)), $2), public.ST_SRID($1)))$function$;

CREATE OR REPLACE FUNCTION public.st_buffer(geography, double precision, integer)
 RETURNS geography
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$SELECT public.geography(public.ST_Transform(public.ST_Buffer(public.ST_Transform(public.geometry($1), public._ST_BestSRID($1)), $2, $3), public.ST_SRID($1)))$function$;

CREATE OR REPLACE FUNCTION public.st_buffer(geography, double precision, text)
 RETURNS geography
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$SELECT public.geography(public.ST_Transform(public.ST_Buffer(public.ST_Transform(public.geometry($1), public._ST_BestSRID($1)), $2, $3), public.ST_SRID($1)))$function$;

CREATE OR REPLACE FUNCTION public.st_buffer(text, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$ SELECT public.ST_Buffer($1::public.geometry, $2);  $function$;

CREATE OR REPLACE FUNCTION public.st_buffer(text, double precision, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$ SELECT public.ST_Buffer($1::public.geometry, $2, $3);  $function$;

CREATE OR REPLACE FUNCTION public.st_buffer(text, double precision, text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$ SELECT public.ST_Buffer($1::public.geometry, $2, $3);  $function$;

CREATE OR REPLACE FUNCTION public.st_centroid(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$ SELECT public.ST_Centroid($1::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_coveredby(text, text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$ SELECT public.ST_CoveredBy($1::public.geometry, $2::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_covers(text, text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$ SELECT public.ST_Covers($1::public.geometry, $2::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_distance(text, text)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$ SELECT public.ST_Distance($1::public.geometry, $2::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_distancesphere(geom1 geometry, geom2 geometry)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$select public.ST_distance( public.geography($1), public.geography($2),false)$function$;

CREATE OR REPLACE FUNCTION public.st_dwithin(text, text, double precision)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$ SELECT public.ST_DWithin($1::public.geometry, $2::public.geometry, $3);  $function$;

CREATE OR REPLACE FUNCTION public.st_findextent(text, text, text)
 RETURNS box2d
 LANGUAGE plpgsql
 STABLE PARALLEL SAFE STRICT
AS $function$
DECLARE
	schemaname alias for $1;
	tablename alias for $2;
	columnname alias for $3;
	myrec RECORD;
BEGIN
	FOR myrec IN EXECUTE 'SELECT public.ST_Extent("' || columnname || '") As extent FROM "' || schemaname || '"."' || tablename || '"' LOOP
		return myrec.extent;
	END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.st_findextent(text, text)
 RETURNS box2d
 LANGUAGE plpgsql
 STABLE PARALLEL SAFE STRICT
AS $function$
DECLARE
	tablename alias for $1;
	columnname alias for $2;
	myrec RECORD;

BEGIN
	FOR myrec IN EXECUTE 'SELECT public.ST_Extent("' || columnname || '") As extent FROM "' || tablename || '"' LOOP
		return myrec.extent;
	END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.st_force3d(geom geometry, zvalue double precision DEFAULT 0.0)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Force3DZ($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.st_forcepolygonccw(geometry)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$ SELECT public.ST_Reverse(public.ST_ForcePolygonCW($1)) $function$;

CREATE OR REPLACE FUNCTION public.st_geomcollfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE
	WHEN public.geometrytype(public.ST_GeomFromText($1, $2)) = 'GEOMETRYCOLLECTION'
	THEN public.ST_GeomFromText($1,$2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_geomcollfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE
	WHEN public.geometrytype(public.ST_GeomFromText($1)) = 'GEOMETRYCOLLECTION'
	THEN public.ST_GeomFromText($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_geomcollfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE
	WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'GEOMETRYCOLLECTION'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_geomcollfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE
	WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'GEOMETRYCOLLECTION'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_geomfromgeohash(text, integer DEFAULT NULL::integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE COST 50
AS $function$ SELECT CAST(public.ST_Box2dFromGeoHash($1, $2) AS geometry); $function$;

CREATE OR REPLACE FUNCTION public.st_geomfromgeojson(json)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_GeomFromGeoJson($1::text)$function$;

CREATE OR REPLACE FUNCTION public.st_geomfromgeojson(jsonb)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_GeomFromGeoJson($1::text)$function$;

CREATE OR REPLACE FUNCTION public.st_geomfromgml(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public._ST_GeomFromGML($1, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_geomfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_SetSRID(public.ST_GeomFromWKB($1), $2)$function$;

CREATE OR REPLACE FUNCTION public.st_gmltosql(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public._ST_GeomFromGML($1, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_intersection(geography, geography)
 RETURNS geography
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$SELECT public.geography(public.ST_Transform(public.ST_Intersection(public.ST_Transform(public.geometry($1), public._ST_BestSRID($1, $2)), public.ST_Transform(public.geometry($2), public._ST_BestSRID($1, $2))), public.ST_SRID($1)))$function$;

CREATE OR REPLACE FUNCTION public.st_intersection(text, text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$ SELECT public.ST_Intersection($1::public.geometry, $2::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_intersects(text, text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$ SELECT public.ST_Intersects($1::public.geometry, $2::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_isvalid(geometry, integer)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$SELECT (public.ST_isValidDetail($1, $2)).valid$function$;

CREATE OR REPLACE FUNCTION public.st_isvalidreason(geometry, integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$
	SELECT CASE WHEN valid THEN 'Valid Geometry' ELSE reason END FROM (
		SELECT (public.ST_isValidDetail($1, $2)).*
	) foo
	$function$;

CREATE OR REPLACE FUNCTION public.st_length(text)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$ SELECT public.ST_Length($1::public.geometry);  $function$;

CREATE OR REPLACE FUNCTION public.st_letters(letters text, font json DEFAULT NULL::json)
 RETURNS geometry
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE COST 500
 SET standard_conforming_strings TO 'on'
AS $function$
DECLARE
  letterarray text[];
  letter text;
  geom geometry;
  prevgeom geometry = NULL;
  adjustment float8 = 0.0;
  position float8 = 0.0;
  text_height float8 = 100.0;
  width float8;
  m_width float8;
  spacing float8;
  dist float8;
  wordarr geometry[];
  wordgeom geometry;
  -- geometry has been run through replace(encode(st_astwkb(geom),'base64'), E'\n', '')
  font_default_height float8 = 1000.0;
  font_default json = '{
  "!":"BgACAQhUrgsTFOQCABQAExELiwi5AgAJiggBYQmJCgAOAg4CDAIOBAoEDAYKBgoGCggICAgICAgGCgYKBgoGCgQMBAoECgQMAgoADAIKAAoADAEKAAwBCgMKAQwDCgMKAwoFCAUKBwgHBgcIBwYJBgkECwYJBAsCDQILAg0CDQANAQ0BCwELAwsDCwUJBQkFCQcHBwcHBwcFCQUJBQkFCQMLAwkDCQMLAQkACwEJAAkACwIJAAsCCQQJAgsECQQJBAkGBwYJCAcIBQgHCAUKBQoDDAUKAQwDDgEMAQ4BDg==",
  "&":"BgABAskBygP+BowEAACZAmcAANsCAw0FDwUNBQ0FDQcLBw0HCwcLCQsJCwkLCQkJCwsJCwkLCQ0HCwcNBw8HDQUPBQ8DDwMRAw8DEQERAREBEQERABcAFQIXAhUCEwQVBBMGEwYTBhEIEQgPChEKDwoPDA0MDQwNDgsOCRAJEAkQBxAHEgUSBRQFFAMUAxQBFgEWARgAigEAFAISABICEgQQAhAEEAQQBg4GEAoOCg4MDg4ODgwSDgsMCwoJDAcMBwwFDgUMAw4DDgEOARABDgEQARIBEAASAHgAIAQeBB4GHAgaChoMGA4WDhYQFBISEhISDhQQFAwWDBYKFgoYBhgIGAQYBBgCGgAaABgBGAMYAxYHFgUWCRYJFAsUCxIPEg0SERARDhMOFQwVDBcIGQYbBhsCHQIfAR+dAgAADAAKAQoBCgEIAwgFBgUGBQYHBAUEBwQHAgcCBwIHAAcABwAHAQcBBwMHAwUDBwUFBQUHBQUBBwMJAQkBCQAJAJcBAAUCBQAFAgUEBQIDBAUEAwQDBgMEAQYDBgEGAAgBBgAKSeECAJ8BFi84HUQDQCAAmAKNAQAvExMx",
  "\"":"BgACAQUmwguEAgAAkwSDAgAAlAQBBfACAIACAACTBP8BAACUBA==",
  "''":"BgABAQUmwguEAgAAkwSDAgAAlAQ=",
  "(":"BgABAUOQBNwLDScNKw0rCysLLwsxCTEJMwc1BzcHNwM7AzsDPwE/AEEANwI1AjMEMwIzBjEGLwYvCC0ILQgrCCkKKQonCicMJbkCAAkqCSoHLAksBywFLgcuBS4FMAMwAzADMgEwATQBMgA0ADwCOgI6BDoEOAY4BjYINgg2CjQKMgoyCjIMMAwwDi7AAgA=",
  ")":"BgABAUMQ3Au6AgAOLQwvDC8KMQoxCjEKMwg1CDUGNQY3BDcEOQI5AjkAOwAzATEBMQExAy8DLwMvBS8FLQctBS0HKwktBykJKwkpswIADCYKKAooCioIKggsCC4ILgYwBjAGMgQ0AjQCNAI2ADgAQgFAAz4DPAM8BzgHOAc2CTQJMgsyCzALLg0sDSoNKg==",
  "+":"BgABAQ3IBOwGALcBuAEAANUBtwEAALcB0wEAALgBtwEAANYBuAEAALgB1AEA",
  "/":"BgABAQVCAoIDwAuyAgCFA78LrQIA",
  "4":"BgABAhDkBr4EkgEAEREApwJ/AADxARIR5QIAEhIA9AHdAwAA7ALIA9AG6gIAEREA8QYFqwIAAIIDwwH/AgABxAEA",
  "v":"BgABASDmA5AEPu4CROwBExb6AgAZFdMC0wgUFaECABIU0wLWCBcW+AIAExVE6wEEFQQXBBUEFwQVBBUEFwQVBBUEFwQVBBUEFwQXBBUEFwYA",
  ",":"BgABAWMYpAEADgIOAgwCDgQMBAoGDAYKBgoICAgICAgICAoGCgYKBAoEDAQKBAoCDAIKAgwCCgAKAAwACgEMAQoBCgMMAwoDCgUKBQgFCgUIBwYJCAcGCQYJBAsGCQQLAg0CCwINAg0AAwABAAMAAwADAQMAAwADAAMBBQAFAQcBBwEHAwcBCQMJAQsDCwMLAw0FDQMNBQ8FDwURBxMFEwkTBxcJFwkXswEAIMgBCQYJBgkGBwYJCAcIBQgHCgUKBQoFDAEMAwwBDgEOABA=",
  "-":"BgABAQUq0AMArALEBAAAqwLDBAA=",
  ".":"BgABAWFOrAEADgIOAg4CDgQMBAoGDAYKBgoICAgKCAgIBgoGCgYKBgoEDAQKBAwECgIMAAwCDAAMAAwBCgAMAQoDDAMKAwoDCgUKBQgFCgUIBwgJBgcICQYJBgsGCQQLAg0CDQINAA0ADQENAQ0BCwMNAwkFCwUJBQkHBwcJBwUHBwkFCQUJBQkDCwMJAwsDCQELAAsBCwALAAsCCQALAgkECwQJBAkECQYJBgcGBwgJBgcKBQgHCgUKBQwFCgEOAwwBDgEOAA4=",
  "0":"BgABAoMB+APaCxwAHAEaARoDFgMYBRYFFAcUBxIJEgkQCRALEAsOCwwNDA0MDQoPCg0IDwgPBhEGDwYRBA8EEQIRAhMCEQITABMA4QUAEQETAREBEQMRAxEFEQURBREHDwkPBw8JDwsNCw0LDQ0NDQsNCw8JEQkRCREJEwcTBxUFFQUVAxUDFwEXARkAGQAZAhcCFwQXBBUGEwYTCBMIEQoRCg8KDwoPDA0MDQ4NDgsOCQ4JEAkQBxAHEAUSBRIDEgMSAxIDEgESARQAEgDiBQASAhQCEgISBBIEEgYSBhIGEggQChAIEAoQDBAMDgwODg4ODA4MEgwQChIKEggUCBQIFgYWBBYGGAQYAhgCGgILZIcDHTZBEkMRHTUA4QUeOUITRBIePADiBQ==",
  "2":"BgABAWpUwALUA44GAAoBCAEKAQgDBgMGBQYFBgUEBwQFBAUCBwIHAgUABwAHAAUBBwMFAQcFBQMHBQUHBQcFBwMJAwkBCQELAQsAC68CAAAUAhIAFAISBBQCEgQUBBIEEgYUCBIGEAgSChAKEAoQDBAMDg4ODgwQDBIMEgoSChQIFggWCBgGGAQaAhwCHAIWABQBFgEUARQDFAMSAxQFEgUSBxIHEAkQCRALDgsODQ4NDA8KDwwRCBMKEwgTBhUGFwQXBBcEGwAbABsAHQEftwPJBdIDAACpAhIPzwYAFBIArgI=",
  "1":"BgABARCsBLALAJ0LEhERADcA2QEANwATABQSAOYIpwEAALgCERKEBAASABER",
  "3":"BgABAZ0B/gbEC/sB0QQOAwwBDAMMAwwFCgMKBQoFCgUIBwoFCAcICQgJBgkICQYLCAsECwYLBA0GDwINBA8CDwQRAhECEQITABUCFQAVAH0AEQETAREBEQETAxEDEQURBREFDwcRBw8JDwkNCQ8LDQsNDQsNCw0LDwsPCREJEQcRBxMFFQUVBRUDFwEXARkAGQAZAhkCFwQVBBUEEwYTCBEIEQgRCg0MDwoNDA0OCw4LDgkQCRAHEAkQBRAFEgUSAxIDFAMSAxYBFAEWARYAFqQCAAALAgkCCQQHAgcGBwYHBgUIBQYDCAMIAwYDCAEIAQgACAAIAAgCCAIIAgYCCAQIBAgGBgYEBgQIBAoCCgAKAAwAvAEABgEIAAYBBgMGAwQDBgMEBQQDBAUCBQQFAgUABwIFAJkBAACmAaIB3ALbAgAREQDmAhIRggYA",
  "5":"BgABAaAB0APgBxIAFAESABIBEgMSARADEgMQAxIFEAcOBRAHDgkOCQ4JDgsMCwwLCgsKDQoPCA0IDwgPBhEEEwYTAhMEFwIXABcAiQIAEwETABEBEQMTAxEDDwMRBQ8FDwUPBw8JDQcNCQ0LDQsLCwsNCw0JDwkPCREHEQcTBxMFEwMVAxcDGQEZARkAFwAVAhUCFQQTBBMGEwYRCBEIDwoPCg8KDQwNDA0MCw4LDgkOCRAJEAcOBxAHEgUQBRIDEAMSAxIBEgEUARIAFLgCAAAFAgUABQIFBAUCBQQDBAUEAwYDBgMIAwgBCAEIAQoACAAIAgYACAQGAgQEBgQEBAQGBAQCBgIGAgYCBgIIAAYA4AEABgEIAAYBBgMGAQQDBgMEAwQFBAMCBQQFAgUABwIFAPkBAG+OAQCCBRESAgAAAuYFABMRAK8CjQMAAJ8BNgA=",
  "7":"BgABAQrQBsILhQOvCxQR7wIAEhK+AvYIiwMAAKgCERKwBgA=",
  "6":"BgABAsYBnAOqBxgGFgYYBBYEFgIWABQBFgEUAxQDFAUUBRIFEAcSCRAJEAkOCw4NDgsMDQoPCg8KDwgRCBEGEQYRBBMCEwITAhUAkwIBAAERAREBEQEPAxEFEQMPBREFDwcPBw8HDwkNCQ0LDQsNCwsNCw0LDQkPCQ8JDwcRBxEHEwUTAxMFFQEXAxcBGQAVABUCEwIVBBMEEQYTBhEIEQgPChEKDQoPDA0MDQwNDgsOCxALDgkQCRAHEgcQBxIFEgUSBRIBFAMSARIBFAASAOIFABACEgIQAhIEEAQQBhIGEAYQCBAKEAgOChAMDgwMDA4ODA4MDgwODBAKEAoQChIIEggSBhQGFgYUAhYCGAIYABoAGAEYARYBFgMUBRQFEgUSBxAHEAcQCQ4LDgkMCwwNDA0KDQgPCg0GEQgPBhEEEQQRBBMEEwITAhMCFQIVABWrAgAACgEIAQoBCAEGAwYDBgUGBQQFBAUEBQQFAgUABwIFAAUABwEFAAUBBQMFAwUDBQMFBQMFAwUBBQEHAQkBBwAJAJcBDUbpBDASFi4A4AETLC8SBQAvERUrAN8BFC0yEQQA",
  "8":"BgABA9gB6gPYCxYAFAEUARYBEgMUBRQFEgUSBxIHEAcSCQ4JEAkOCw4LDgsMDQwNCg0KDQoPCg8IDwgPBhEGEQQPBBMCEQIRABMAQwAxAA8BEQEPAREDDwMRAw8FEQUPBxEJDwkPCQ8NDw0PDQ8IBwYHCAcGBwgHBgkGBwYJBgcECQYJBAkGCQQJBAsECwQLBA0CCwINAg8CDwIPAA8AaQATAREBEwERAxEFEQURBREHEQcPBw8JDwkPCw8LDQsNDQ0LCw0LDwsNCQ8JDwcPBw8HEQURAxEFEQMRARMBEwFDABEAEwIRAhEEEQQRBg8GEQgPCA8KDwoPCg0MDQwNDAsOCw4LDgkQCRAJDgkQBxIHEAcSBRADEgMUAxIBFAEUABQAagAOAhAADgIOAg4EDAIOBAwEDAQMBgwECgYMBAoGCAYKBgoGCggKBgoICgYICAoICA0MCwwLDgsOCRAHEAcQBxIFEgUSAxIDEgMSARABEgASADIARAASAhICEgQSAhIGEAYSBhAIEAgQCBAKDgoODA4MDgwMDgwODA4KEAwQCBIKEggSCBQIFAYUBBQEFgQWAhYCGAANT78EFis0EwYANBIYLgC0ARcsMRQFADERGS0AswELogHtAhcuNxA3DRkvALMBGjE6ETYSGDIAtAE=",
  "9":"BgABAsYBpASeBBcFFQUXAxUDFQEVABMCFQITBBMEEwYRBhMGDwgRCg8KDwoNDA0OCwwNDgkQCRAJEAcSBxIFEgUSAxQBFAEUARYAlAICAAISAhICEgQSAhAGEgQQBhIGEAgSCA4IEAoOChAMDAwODAwODA4MEAoOChAKEAgSCBIIFAYUBBQGFgIYBBgCGgAWABYBFAEWAxQDEgUUBRIHEgcQCRIJEAkOCw4LDgsODQwNDA0MDwoPCg8IDwgRCBEGEQYRBhEEEQITAhECEwARAOEFAA8BEQEPAREDDwMPBREFDwUPBw8JDwcNCQ8LDQsLCw0NCw0LDQsNCw8JEQkPCREHEQcTBRMFEwUTARUBFQEXABkAFwIXAhcCFQQTBhMGEQYRCA8IDwgNCg8MCwoLDAsOCQ4JDgkQBxAHEAUQBRIFEgMSAxQDFAEUAxQAFgEWABamAgAACwIJAgkCCQIHBAcEBwYFBgUGAwYDBgMGAQgBBgEIAAgABgIIAgYCBgQGBAYEBgYGBgQIBAgECAIKAgoCCgAMAJgBDUXqBC8RFS0A3wEUKzARBgAwEhYsAOABEy4xEgMA",
  ":":"BgACAWE0rAEADgIOAg4CDgQMBAoGDAYKBgoICAgKCAgIBgoGCgYKBgoEDAQKBAwECgIMAAwCDAAMAAwBCgAMAQoDDAMKAwoDCgUKBQgFCgUIBwgJBgcICQYJBgsGCQQLAg0CDQINAA0ADQENAQ0BCwMNAwkFCwUJBQkHBwcJBwUHBwkFCQUJBQkDCwMJAwsDCQELAAsBCwALAAsCCQALAgkECwQJBAkECQYJBgcGBwgJBgcKBQgHCgUKBQwFCgEOAwwBDgEOAA4BYQDqBAAOAg4CDgIOBAwECgYMBgoGCggICAoICAgGCgYKBgoGCgQMBAoEDAQKAgwADAIMAAwADAEKAAwBCgMMAwoDCgMKBQoFCAUKBQgHCAkGBwgJBgkGCwYJBAsCDQINAg0ADQANAQ0BDQELAw0DCQULBQkFCQcHBwkHBQcHCQUJBQkFCQMLAwkDCwEJAwsACwELAAsACwIJAAsECQILBAkECQQJBgkGBwYHCAkGBwoFCAcKBQoFDAUKAQ4DDAEOAQ4ADg==",
  "x":"BgABARHmAoAJMIMBNLUBNrYBMIQB1AIA9QG/BI4CvwTVAgA5hgFBwAFFxwE1fdUCAI4CwATzAcAE1AIA",
  ";":"BgACAWEslgYADgIOAg4CDgQMBAoGDAYKBgoICAgKCAgIBgoGCgYKBgoEDAQKBAwECgIMAAwCDAAMAAwBCgAMAQoDDAMKAwoDCgUKBQgFCgUIBwgJBgcICQYJBgsGCQQLAg0CDQINAA0ADQENAQ0BCwMNAwkFCwUJBQkHBwcJBwUHBwkFCQUJBQkDCwMJAwsBCQMLAAsBCwALAAsCCQALBAkCCwQJBAkECQYJBgcGBwgJBgcKBQgHCgUKBQwFCgEOAwwBDgEOAA4BYwjxBAAOAg4CDAIOBAwECgYMBgoGCggICAgICAgICgYKBgoECgQMBAoECgIMAgoCDAIKAAoADAAKAQwBCgEKAwwDCgMKBQoFCAUKBQgHBgkIBwYJBgkECwYJBAsCDQILAg0CDQADAAEAAwADAAMBAwADAAMAAwEFAAUBBwEHAQcDBwEJAwkBCwMLAwsDDQUNAw0FDwUPBREHEwUTCRMHFwkXCRezAQAgyAEJBgkGCQYHBgkIBwgFCAcKBQoFCgUMAQwDDAEOAQ4AEA==",
  "=":"BgACAQUawAUA5gHEBAAA5QHDBAABBQC5AgDsAcQEAADrAcMEAA==",
  "B":"BgABA2e2BMQLFgAUARQBFAEUAxIDEgUSBRIFEAcQBxAJDgkOCQ4LDgsMCwwNDA0KDQgNCg0IDwYPBg8GDwQRBBEEEQIRAhMAEwAHAAkABwEHAAkBCQAHAQkBCQEHAQkBCQMJAwcDCQMJAwkFBwUJAwkHCQUHBQkHCQcJBwcHBwkHBwcJBwsHCQUQBQ4FDgcOCQ4JDAkMCwoNCg0IDwgRBhMEFQQXAhcCGwDJAQEvAysFJwklDSMPHREbFRkXFRsTHw8fCyUJJwcrAy0B6wMAEhIAoAsREuYDAAiRAYEElgEAKioSSA1EOR6JAQAA0wEJkAGPBSwSEiwAzAETKikSjwEAAMUCkAEA",
  "A":"BgABAg/KBfIBqQIAN98BEhHzAgAWEuwCngsREvwCABMR8gKdCxIR8QIAFBI54AEFlwGCBk3TA6ABAE3UAwMA",
  "?":"BgACAe4BsgaYCAAZABkBFwEXBRUDEwUTBxEHEQcPCQ8JDQkNCQ0LCwsLCwsLCQsJCwcNBwsHDQcLBQsFDQULAwkFCwMLAwkDCQMBAAABAQABAAEBAQABAAEAAQABAAABAQAAAQEAEwcBAQABAAMBAwADAAUABQAFAAcABwAFAAcABwAFAgcABQAHAAUAW7cCAABcABgBFgAUAhQAFAISAhACEAIQBA4EDgQMBgwGDAYMBgoICgYKCAgKCggICAgKBgoICgYMCAwGDAgOBg4GEAYQBgIAAgIEAAICBAACAgQCBAIKBAoGCAQKBggIBgYICAYIBggGCgQIBAoECAQKAggCCgIKAAgACgAKAAgBCAEKAwgDCAMIAwgFBgMIBQYHBAUGBQQFBAcCBQQHAgcCCQIHAgkCBwAJAgkACQAJAAkBCQAJAQsACQELAQsDCwELAwsDCwMLAwsDCwULAwsFCwMLBV2YAgYECAQKBAwGDAQMBhAIEAYSBhIIEgYUBhIEFgYUBBYEFgQWAhgCFgIYABYAGAAYARgBGAMWBRYHFgcWCRYLFA0IBQYDCAUIBwYFCAcGBwgHBgcICQYJCAkGCQYJCAsGCwYLBgsGDQYNBA0GDQQNBA8EDwQPAg8EEQIRAhEAEQITAWGpBesGAA4CDgIOAg4EDAQKBgwGCgYKCAgICggICAYKBgoGCgYKBAwECgQMBAoCDAAMAgwADAAMAQoADAEKAwwDCgMKAwoFCgUIBQoFCAcICQYHCAkGCQYLBgkECwINAg0CDQANAA0BDQENAQsDDQMJBQsFCQUJBwcHCQcFBwcJBQkFCQUJAwsDCQMLAwkBCwALAQsACwALAgkACwIJBAsECQQJBAkGCQYHBgcICQYHCgUIBwoFCgUMBQoBDgMMAQ4BDgAO",
  "C":"BgABAWmmA4ADAAUCBQAFAgUEBQIDBAUEAwQDBgMEAQYDBgEGAAgBBgDWAgAAwQLVAgATABMCEQITBBEEEQQRBhEIEQgPCA8KDwoNCg0MDQwNDAsOCw4LDgkOCxAHEAkQBxIHEgUSBRIDEgEUARIBFAAUAMIFABQCFAISBBQEEgQSBhIIEggSCBAKEAoQCg4MDgwODA4ODA4MDgwQDA4KEggQChIIEggSBhIGFAQSAhQCEgIUAMYCAADBAsUCAAUABwEFAAUBBQMDAQUDAwMDAwMFAQMDBQEFAAUBBwAFAMEF",
  "L":"BgABAQmcBhISEdkFABIQALQLwgIAAIEJ9AIAAK8C",
  "D":"BgABAkeyBMQLFAAUARIBFAESAxIDEgMSBRIFEAcQBxAHDgkOCQ4LDgsMCwwNDA0KDwoPCg8IDwgRCBEGEwQTBBMEEwIVAhUAFwDBBQAXARcBFwMTAxUDEwUTBxEHEQcPCQ8JDwkNCw0LCwsLDQsNCQ0JDQcPBw8HDwcRBREFEQMRAxEDEwERARMBEwDfAwASEgCgCxES4AMACT6BAxEuKxKLAQAAvwaMAQAsEhIsAMIF",
  "F":"BgABARGABoIJ2QIAAIECsgIAEhIA4QIRErECAACvBBIR5QIAEhIAsgucBQASEgDlAhES",
  "E":"BgABARRkxAuWBQAQEgDlAhES0QIAAP0BtgIAEhIA5wIRFLUCAAD/AfACABISAOUCERLDBQASEgCyCw==",
  "G":"BgABAZsBjgeIAgMNBQ8FDQUNBQ0HCwcNBwsHCwkLCQsJCwsJCwsLCQsJDQkLBw0HDwcNBw8FDwUPAw8DEQMPAxEBEQERARMBEQAXABUCFwIVAhMEFQQTBhMGEwYRCBEIDwoRCg8KDwwNDA0MDQ4LDgkQCRAJEAcQBxIFEgUUBRQDFAMUARYBFgEYAMoFABQCFAASBBQCEgQSBBIEEgYSBhAGEAgQCBAKDgoOCg4MDgwMDgwOChAKEAoSCBIIFAgUBhQEGAYWAhgEGAIaAOoCAAC3AukCAAcABwEFAQUBBQMFAwMFAwUDBQEFAQcBBQEFAQUABwAFAMUFAAUCBwIFAgUCBQQFBAMGBQYDBgUGAwgDBgMIAQgDCAEIAQoBCAEIAAgACgAIAAgCCAIIAggECgQGBAgECAYIBgC6AnEAAJwCmAMAAJcF",
  "H":"BgABARbSB7ILAQAAnwsSEeUCABISAOAE5QEAAN8EEhHlAgASEgCiCxEQ5gIAEREA/QPmAQAAgAQPEOYCABER",
  "I":"BgABAQmuA7ILAJ8LFBHtAgAUEgCgCxMS7gIAExE=",
  "J":"BgABAWuqB7ILALEIABEBEwERAREDEwMRAxEFEQURBw8HEQcPCQ0LDwsNCw0NDQ0LDwsPCxEJEQkTCRMJFQcVBxcFFwMZAxsBGwEbAB8AHQIbAhsEGQYXBhcGFQgTCBMKEwoRDA8KDwwNDA0OCw4LDgkQCRAJEAcQBRIFEgUSAxQDEgESARIBFAESABIAgAEREtoCABERAn8ACQIHBAcEBwYHBgUIBQoDCgMKAwoDDAEKAQwBCgEMAAwACgAMAgoCDAIKBAoECgYKBggGBgYGCAQGBAgCCgAIALIIERLmAgAREQ==",
  "M":"BgACAQRm1gsUABMAAAABE5wIAQDBCxIR5QIAEhIA6gIK5gLVAe0B1wHuAQztAgDhAhIR5QIAEhIAxAsUAPoDtwT4A7YEFgA=",
  "K":"BgABAVXMCRoLBQsDCQMLAwsDCwMLAwsBCwELAQsBCwELAQ0ACwELAAsADQALAg0ACwILAA0CCwILAgsCDQQLBAsECwYNBAsGCwYLCAsGCwgJCgsICQoJCgkMCQwJDAkOCRALEAkQCRKZAdICUQAAiwQSEecCABQSAKALExLoAgAREQC3BEIA+AG4BAEAERKCAwAREdkCzQXGAYUDCA0KDQgJCgkMBwoFDAUMAQwBDgAMAg4CDAQOBAwGDghmlQI=",
  "O":"BgABAoMBsATaCxwAHAEaARoDGgMYBRYFFgcWBxQJEgkSCRILEAsODQ4NDg0MDwoNDA8KDwgPCBEIDwYRBg8GEQQRAhMCEQITABMA0QUAEQETAREBEQMTBREFEQURBxEHDwcRCQ8LDQsPCw0NDQ0NDwsPCw8LEQkTCRMJEwkVBxUHFwUXAxkDGQEbARsAGwAZAhkCGQQXBhcGFQYVCBUIEwoRChEMEQoRDA8MDQ4NDg0OCxAJEAsQCRAHEgcSBxIFFAMSAxIDEgEUARIAEgDSBQASAhQCEgISBBIEEgYSBhIIEggQCBAKEgwODBAMEA4ODg4QDhIMEAwSChQKFAgUCBYIFgYYBBoGGgQcAh4CHgILggGLAylCWxZbFSlBANEFKklcGVwYKkwA0gU=",
  "N":"BgABAQ+YA/oEAOUEEhHVAgASEgC+CxQAwATnBQDIBRMS2AIAExEAzQsRAL8ElgU=",
  "P":"BgABAkqoB5AGABcBFQEVAxMDEwMTBREHEQcRBw8JDwkNCQ0LDQsNCwsNCw0JDQkNCQ8HDwcPBxEFEQURAxEDEQMTAREBEwETAH8AAIMDEhHlAgASEgCgCxES1AMAFAAUARIAFAESAxIDEgMSAxIFEAUQBRAHDgkOCQ4JDgsMCwwNDA0KDQoNCg8IDwgRCBEGEwQTBBUEFQIXAhkAGQCzAgnBAsoCESwrEn8AANUDgAEALBISLgDYAg==",
  "R":"BgABAj9msgsREvYDABQAFAESARQBEgESAxIDEgUSBRAFEAcQBw4JDgkOCQ4LDAsMDQwLCg0KDwoNCA8IDwgPBhEEEwYTAhMEFQIXABcAowIAEwEVARMDEwMTBRMFEQcTBxELEQsRDQ8PDREPEQ0VC8QB/QMSEfkCABQSiQGyA3EAALEDFBHnAgASEgCgCwnCAscFogEALhISLACqAhEsLRKhAQAApQM=",
  "Q":"BgABA4YBvAniAbkB8wGZAYABBQUFAwUFBQUHBQUDBwUFBQcFBQMHBQcDBwUJAwcDCQMJAwkDCQMJAQsDCwMLAQsDCwENAw0BDQEPAA8BDwAPABsAGwIZAhcEGQQXBBUGFQgVCBMIEQoTChEKDwwPDA8ODQ4NDgsQCxAJEAkQBxIHEgUSBRQFFAMUARQDFAEWABYAxgUAEgIUAhICEgQSBBIGEgYSCBIIEAgQChIMDgwQDBAODg4OEA4SDBAMEgoUChQIFAgWCBYGGAQaBhoEHAIeAh4CHAAcARoBGgMaAxgFFgUWBxYHFAkSCRIJEgsQCw4NDg0ODQwPCg0MDwoPCA8IEQgPBhEGDwYRBBECEwIRAhMAEwC7BdgBrwEImQSyAwC6AylAWxZbFSk/AP0BjAK7AQeLAoMCGEc4J0wHVBbvAaYBAEM=",
  "S":"BgABAYMC8gOEBxIFEgUQBxIFEgcSBxIJEgcSCRIJEAkQCRALEAsOCw4NDg0MDQ4PDA0KEQoPChEKEQgRCBMGFQQTBBcCFQAXABkBEwARAREBEQMPAQ8DDwMPAw0DDQUNAw0FCwULBwsFCwUJBwsFCQcHBQkHCQUHBwcHBwUHBwUFBQcHBwUHAwcFEQsRCxMJEwkTBxMFEwUVBRUDFQMVARMBFwEVABUAFQIVAhUCFQQVBBUEEwYVBhMIEwgTCBMIEwgRCBMKEQgRCmK6AgwFDgUMAw4FEAUOBRAFEAUQBRAFEAMSAw4DEAMQAxABEAEOAQ4AEAIMAg4CDgQMBAwGCggKCAoKBgwGDgYQBBACCgAMAAoBCAMKBQgFCAcIBwgJCAsGCQgLCA0IDQgNCA8IDQgPCA8IDwgPChEIDwgPCBEKDwoPDBEMDwwPDg8ODw4NEA0QCxALEgsSCRIHEgcUBRQFGAUYAxgBGgEcAR4CJAYkBiAIIAweDBwQHBAYEhgUFBYUFhQWEBoQGg4aDBwKHAoeBh4GIAQgAiACIgEiASIFIgUiBSAJIgkgCyINZ58CBwQJAgkECwQLAgsECwINBA0CDQQNAg0CDQALAg0ADQANAAsBCwELAQsDCwULBQkFCQcHBwcJBwkFCwMLAw0BDQENAAsCCwQLBAkGCQgJCAkKBwoJCgcMBQoHDAcMBQwF",
  "V":"BgABARG2BM4DXrYEbKwDERL0AgAVEesCnQsSEfsCABQS8QKeCxES8gIAExFuqwNgtQQEAA==",
  "T":"BgABAQskxAv0BgAAtQKVAgAA+wgSEeUCABISAPwImwIAALYC",
  "U":"BgABAW76B7ALAKMIABcBFwMXARUFFQUTBxMHEwkRCREJEQsPDQ0LDw0NDwsPCw8LEQkPCRMJEQcTBxMFEwUVBRUDEwMXARUBFQEXABUAEwIVAhMCFQQTBBUEEwYTBhMIEwgRChEIEQwRDA8MDw4PDg0OCxANEAsSCRIJEgcUBxQHFAMWBRYBGAEYARgApggBAREU9AIAExMAAgClCAALAgkECQQHBAcIBwgHCAUKBQoDCgMKAwwBCgEMAQwADAAMAgoCDAIKAgoECgQKBggGCAYICAYKBAgCCgIMAgwApggAARMU9AIAExM=",
  "X":"BgABARmsCBISEYkDABQSS54BWYICXYkCRZUBEhGJAwAUEtYCzgXVAtIFExKIAwATEVClAVj3AVb0AVKqAREShgMAERHXAtEF2ALNBQ==",
  "W":"BgABARuODcQLERHpAp8LFBHlAgASEnW8A2+7AxIR6wIAFBKNA6ALERKSAwATEdQB7wZigARZ8AIREugCAA8RaKsDYsMDXsoDaqYDExLqAgA=",
  "Y":"BgABARK4BcQLhgMAERHnAvMGAKsEEhHnAgAUEgCsBOkC9AYREoYDABERWOEBUJsCUqICVtwBERI=",
  "Z":"BgABAQmAB8QLnwOBCaADAADBAusGAMgDggmhAwAAwgLGBgA=",
  "`":"BgABAQfqAd4JkQHmAQAOlgJCiAGpAgALiwIA",
  "c":"BgABAW3UA84GBQAFAQUABQEFAwMBBQMDAwMDAwUBAwMFAQUABQEHAAUAnQMABQIFAAUCBQQFAgMEBQQDBAMGAwQBBgMGAQYABgEGAPABABoMAMsCGw7tAQATABMCEwARAhMEEQIPBBEEDwQPBg8IDwYNCA0KDQoNCgsMCwwLDAkOCRAHDgcQBxIFEgUUBRQDFAEWAxgBGAAYAKQDABQCFAISBBQCEgYSBhAGEggQCBAIEAoQCg4MDAwODAwODAwKDgwQCg4IEAgQCBAIEAYSBhIGEgQSAhQCFAIUAOABABwOAM0CGQzbAQA=",
  "a":"BgABApoB8AYCxwF+BwkHCQcJCQkHBwkHBwcJBQkFBwUJBQkFCQMHBQkDCQMJAwcDCQEHAQkBBwEJAQcABwAHAQcABQAHAAUBBQAFABMAEwITAhEEEwQPBBEGDwgPCA0IDwoLCg0KCwwLDAsMCQ4JDgkOBw4HEAcQBRAFEAUSAxADEgESAxIBFAESABQAFAISAhQCEgQSBBIEEgYSBhIIEAgQChAIDgwODA4MDg4MDgwODBAMEAoSCBIKEggUCBQGFgYWBBgEGAIaAhoAcgAADgEMAQoBCgEIAwgDBgUEBQQFBAcCBwIHAgkCCQAJAKsCABcPAMwCHAvCAgAUABYBEgAUARIDFAMQAxIDEAUSBQ4FEAcOCRAJDAkOCwwLDA0MCwoNCg8IDwgPCA8GEQYRBhMEEwIXAhUCFwAZAIMGFwAKmQLqA38ATxchQwgnGiMwD1AMUDYAdg==",
  "b":"BgABAkqmBIIJGAAYARYBFgEUAxQDEgUSBRIFEAcQCQ4HDgkOCw4LDAsMDQoNCg0KDQgPBg8GDwYRBBEEEQQTBBECEwIVAhMAFQD/AgAZARcBFwEXAxUDEwUTBREFEQcPBw8JDwkNCQ0LDQsLCwsNCQ0JDQcPBw8HDwURAxEDEQMTAxMBEwMVARUAFQHPAwAUEgCWCxEY5gIAERkAowKCAQAJOvECESwrEn8AAJsEgAEALBISLgCeAw==",
  "d":"BgABAkryBgDLAXAREQ8NEQ0PDREJDwkRBw8FDwURAw8DDwERAw8BEQEPACMCHwQfCB0MGw4bEhcUFxgVGhEeDSANJAkmBSgDKgEuAIADABYCFAIUAhQCFAQUBBIGEgYSBhAIEAgQCBAKDgoODAwMDAwMDgoOCg4KEAgQCBIGEgYSBhQEFgQWBBYCGAIYAHwAAKQCERrmAgARFwCnCxcADOsCugJGMgDmA3sAKxERLQCfAwolHBUmBSQKBAA=",
  "e":"BgABAqMBigP+AgAJAgkCCQQHBAcGBwYFCAUIBQgDCgMIAQoDCAEKAQoACgAKAAoCCAIKAggECgQIBAgGCAYGBgQIBAoECAIKAAyiAgAAGQEXARcBFwMVBRMFEwURBxEHDwcPCQ8LDQkNCwsNCw0LDQkNBw8JDwcPBQ8FEQURAxEDEwMTAxMBFQAVARcALwIrBCkIJwwlDiESHxQbGBkaFR4TIA0iCyQJKAMqASwAggMAFAIUABIEFAISBBIEEgQSBhIGEAgQCBAIEAoODA4MDgwODgwQDBAKEAoSChIIFAgUCBYGGAQYBhoCGgQcAh4ALgEqAygFJgkkDSANHhEaFRgXFBsSHQ4fDCUIJwQpAi0AGQEXAxcDFQcTBRMJEQkPCw8LDQ0PDQsNDQ8LEQsRCxEJEwkTCRMJEwcTBxUHFQUVBRUHFQUVBRUHFwcVBRUHCs4BkAMfOEUURxEfMwBvbBhAGBwaBiA=",
  "h":"BgABAUHYBJAGAAYBBgAGAQYDBgEEAwYDBAMEBQQDAgUEBQIFAAUCBQB1AAC5BhIT5wIAFhQAlAsRGOYCABEZAKMCeAAYABgBFgEWARQDFAMSBRIFEgUQBxAJDgcOCQ4LDgsMCwwNCg0KDQoNCA8GDwYPBhEEEQQRBBMEEQITAhUCEwAVAO0FFhPnAgAUEgD+BQ==",
  "g":"BgABArkBkAeACQCNCw8ZERkRFxEVExMVERUPFQ8XDRcLGQkZBxsFGwUdAR0BDQALAA0ADQINAAsCDQANAg0CDQILAg0EDQINBA0GDQQNBg0EDQYNCA0GDwgNCA0IDQgPCg0KDwwNDA8MDw4PDqIB7gEQDRALEAkQCQ4JEAcOBw4FDgUOAwwFDgMMAQwBDAEMAQwACgEKAAoACAIIAAgCCAIGAggCBgIGBAYCBgQEAgYEAqIBAQADAAEBAwADAAMABQADAAUAAwAFAAMABQAFAAMABQA3ABMAEwIRAhMCEQQRBBEEEQYRBg8IDwgPCA0KDQoNCg0MCwwLDgsOCQ4JDgkQBxAHEgcSBRIDFAMWAxQBFgEYABgA/gIAFgIWAhQEFgQUBBIGFAgSCBIIEAoSChAKDgwODA4MDg4MDgwODA4KEAgQCBAIEgYSBhIEEgYSBBQCEgIUAhQCOgAQABABDgEQAQ4BEAMOAw4FDgUOBQwFDgcMBQ4HDAkMB4oBUBgACbsCzQYAnAR/AC0RES0AnQMSKy4RgAEA",
  "f":"BgABAUH8A6QJBwAHAAUABwEFAQcBBQEFAwUDBQMDAwMDAwUDAwMFAQUAwQHCAQAWEgDZAhUUwQEAAOMEFhftAgAWFADKCQoSChIKEAoQCg4KDgwOCgwMDAoKDAwMCgwIDAgMCAwIDAYOCAwEDgYMBA4GDAIOBA4CDgQOAg4CDgAOAg4ADgC2AQAcDgDRAhkQowEA",
  "i":"BgACAQlQABISALoIERLqAgAREQC5CBIR6QIAAWELyAoADgIOAgwEDgIKBgwGCgYKCAoGCAgICggIBggGCgYKBAoECgQMBAoCDAIMAgwCDAAMAAwADAEMAQoBDAMKAwoDCgUKBQgFCgUIBwgHCAcICQgJBgkECwQJBA0CCwANAA0ADQELAQ0BCwMJBQsFCQUJBwkFBwcHBwcJBQcFCQUJBQkDCQMLAwkBCwELAQsACwALAAsCCwILAgkCCwIJBAkECQQJBgcGCQYHCAcIBwgHCgUKBQwFCgMMAQwBDgEMAA4=",
  "j":"BgACAWFKyAoADgIOAgwEDgIKBgwGCgYKCAoGCAgICggIBggGCgYKBAoECgQMBAoCDAIMAgwCDAAMAAwADAEMAQoBDAMKAwoDCgUKBQgFCgUIBwgHCAcICQgJBgkECwQJBA0CCwANAA0ADQELAQ0BCwMJBQsFCQUJBwkFBwcHBwcJBQcFCQUJBQkDCQMLAwkBCwELAQsACwALAAsCCwILAgkCCwIJBAkECQQJBgcGCQYHCAcIBwgHCgUKBQwFCgMMAQwBDgEMAA4BO+YCnwwJEQkRCQ8JDwsNCQ0LDQkLCwsJCQsLCQkLBwsHCwcLBwsFCwcNAwsFDQMLBQ0BDQMNAQ0DDQENAQ0ADQENAA0AVwAbDQDSAhoPQgAIAAgABgAIAgYCCAIGAgYEBgQGBAQEBAQEBgQEBAYCBgC4CRES6gIAEREAowo=",
  "k":"BgABARKoA/QFIAC0AYoD5gIAjwK5BJICwwTfAgDDAbIDFwAAnwMSEeUCABISAJILERLmAgAREQCvBQ==",
  "n":"BgABAW1yggmQAU8GBAgEBgQGBgYCCAQGBAYEBgQIAgYECAQGAggEBgIIBAgCCAQIAggCCAIIAgoACAIKAAgCCgAKAgoADAAKAgwAFgAWARQAFAEUAxQDFAMSAxIFEgUQBRIHEAkOBxAJDgsOCwwLDA0MDQoPCA8IEQgRBhEGEwYVBBUEFQIXAhkCGQDtBRQR5QIAFBAA/AUACAEIAQYBCAMGBQQFBgUEBwQFBAcCBwIHAgcCCQIHAAcACQAHAQcABwMHAQUDBwMFAwUFBQUDBQEFAwcBBwAHAPkFEhHjAgASEgDwCBAA",
  "m":"BgABAZoBfoIJigFbDAwMCg4KDggOCA4IDgYQBhAGEAQQBBAEEAISAhACEgAmASQDJAciCyANHhEcFRwXDg4QDBAKEAwQCBAKEggSBhIGEgYSBBQEEgIUAhICFAAUABQBEgEUARIDEgMSAxIFEgUQBxAHEAcQBw4JDgkOCw4LDAsMDQoNCg8KDwgPCBEIEQYRBBMEEwQTAhMCFQAVAP0FEhHlAgASEgCCBgAIAQgBBgEGAwYFBgUEBQQHBAUEBwIHAgcCBwIJAAcABwAJAAcBBwEHAQUBBwMFAwUDBQMDBQMFAwUBBQEHAQcAgQYSEeUCABISAIIGAAgBCAEGAQYDBgUGBQQFBAcEBQQHAgcCBwIHAgkABwAHAAkABwEHAQcBBQEHAwUDBQMFAwMFAwUDBQEFAQcBBwCBBhIR5QIAEhIA8AgYAA==",
  "l":"BgABAQnAAwDrAgASFgDWCxEa6gIAERkA0wsUFw==",
  "y":"BgABAZ8BogeNAg8ZERkRFxEVExMVERUPFQ8XDRcLGQkZBxsFGwUdAR0BDQALAA0ADQINAAsCDQANAg0CDQILAg0EDQINBA0GDQQNBg0EDQYNCA0GDwgNCA0IDQgPCg0KDwwNDA8MDw4PDqIB7gEQDRALEAkQCQ4JEAcOBw4FDgUOAwwFDgMMAQwBDAEMAQwACgEKAAoACAIIAAgCCAIGAggCBgIGBAYCBgQEAgYEAqIBAQADAAEBAwADAAMABQADAAUAAwAFAAMABQAFAAMABQA3ABMAEwIRABECEwQRAg8EEQQPBBEGDwgNCA8IDQgNCg0MDQwLDAkOCw4JDgcQBxAHEgUSBRQFFAMWARgDGAEaABwA9AUTEuQCABEPAP8FAAUCBQAFAgUEBQIDBAUEAwQDBgMEAQYDBgEGAAgBBgCAAQAAvAYREuICABMPAP0K",
  "q":"BgABAmj0A4YJFgAWARQAEgESAxADEAMOAw4FDgUMBQ4HDgcOBwwJDgmeAU4A2QwWGesCABYaAN4DAwADAAMBAwADAAUAAwADAAMABQAFAAUABwAHAQcACQAVABUCFQATAhUCEwQRAhMEEQQRBhEGDwgPCA8IDQoNDA0MCwwLDgkOCRAJEAkQBxIHEgUUBRYDFgMYARoBGgAcAP4CABYCFgIWBBYEFAQSBhQIEggSCBAKEgoQDA4MDgwODg4ODBAMDgwQChIIEAoSCBIGEgYUBhQEFAQWAhYCFgIWAApbkQYSKy4ReAAAjARTEjkRHykJMwDvAg==",
  "p":"BgABAmiCBIYJFgAWARYBFAEWAxQDEgUUBRIFEgcSBxAJEAkQCQ4LDgsOCwwNDA0KDwoPCg8IEQgRCBEGEwQTBhMCFQQVAhUAFQD9AgAbARkBFwMXAxcDEwUTBxMHEQcRCQ8JDQsNCw0LCw0LDQkPCQ0JDwURBxEFEQURAxMDEQMTARUBEwEVARUBFQAJAAcABwAFAAcABQAFAAMAAwADAAUAAwIDAAMAAwIDAADdAxYZ6wIAFhoA2gyeAU0OCgwIDgoMCA4GDgYMBg4GDgQQBBAEEgQUAhQCFgIWAApcoQMJNB8qNxJVEQCLBHgALhISLADwAg==",
  "o":"BgABAoMB8gOICRYAFgEWARQBFgMUAxIDFAUSBRIHEgcQBxAJEAkOCw4LDgsMDQwNCg8KDwoPCg8IEQgRBhMGEwQTBBMCFQIVABcAiwMAFwEVARUDEwMTAxMFEwcRBxEHDwkPCQ8LDQsNCw0NCw0LDwkNCw8HEQkPBxEHEQcRBRMFEwMTAxUDFQEVABUAFQAVAhUCFQITBBMEEwYTBhEGEQgRCA8KDwoPCg0KDQwNDAsOCw4JDgkQCRAJEgcSBxIFFAUUAxQDFgEWARYAFgCMAwAYAhYCFgQUBBQEFAYUCBIIEggQChAKEAwODA4MDg4MDgwQCg4KEgoQChIIEggSBhQGEgYUBBYEFAIWAhYCFgALYv0CHTZBFEMRHTcAjwMcNUITQhIiOACQAw==",
  "r":"BgACAQRigAkQAA8AAAABShAAhAFXDAwODAwKDgoOCBAIDgYQBhAEEAQQBBAEEAISABACEAAQAA4BEAAQARADEAEQAxADEAUSBRIHFAcUCxQLFA0WDVJFsQHzAQsMDQwLCgkICwgLCAkGCQYJBAkGBwIJBAcCBwQHAAcCBwAFAgcABQAHAQUABQEFAQUBBQEDAQUBAwMDAQMDAwEAmwYSEeMCABISAO4IEAA=",
  "u":"BgABAV2KBwGPAVANCQsHDQcNBw0FCwUNBQ0FDQMPAw8DEQMTARMBFQEVABUAFQITABMEEwITBBMEEQQRBhEGDwYRCA8KDQgPCg0MDQwLDAsOCRALDgcQBxIHEgUUBRQFFAMWAxgBGAEYARoA7gUTEuYCABMPAPsFAAcCBwIFBAcCBQYDBgUGAwgDBgMIAQgBCAEIAQoBCAAIAAoACAIIAggCCAIGBAgEBgQGBgYGBAYCBgQIAggACAD6BRES5AIAEREA7wgPAA==",
  "s":"BgABAasC/gLwBQoDCgMMBQ4DDgUOBRAFEAUSBRAHEgcQCRIJEAkSCxALEAsQDRANDg0ODw4PDA8MDwoRChEIEwYTBBcCFQIXABkBGQEXAxcFFQUTBRMHEwcRCREJDwkNCQ8LDQ0LCwsNCw0JDQkPBw8HDwUPBREDEQMRAREDEQETABEBEwARABMADwIRABECEQIRBBMCEwQVBBUEFQYVBhMIFwgVChUKFQxgsAIIAwYDCAMKAQgDCAMKAQoDCgEKAwoBCgMKAQwDCgEKAwoBDAMKAQoBCgEMAQoACgEKAAoBCgAKAQgACgAIAQgABgoECAIKAgoCCgAMAQoBDAUEBwIHBAcEBwIHBAkECQQJBAkECQYLBAkGCwYJBgsGCwYJCAsGCwgJBgsICQgLCAkICwgJCgkKCQoJCgcKCQwHDAcMBwwFDAcMAw4FDAMOAw4BDgMQARAAEAESABIAEgIQAg4CDgIOBA4CDgQMBAwEDAQMBgoECgYKBgoGCgYIBggGCAgIBggGBgYIBgYGBgYGBgYGBAgGBgQIBAYECAQQChIIEggSBhIEEgQSBBQCFAISABQAEgASABIAEgESARIBEAEQAxIDDgMQAxADDgUOBQwDDAMMAwoDCAMIAQYBe6cCAwIDAgUAAwIFAgUCBwIFAgcCBQIHAgUCBwIHAAUCBwIHAgUABwIHAgcABQIHAAcCBwAFAgUABQIFAAUABQIDAAEAAQABAQEAAQEBAQEBAQEBAQEDAQEAAwEBAQMAAwEDAAMBAwADAQMAAwABAQMAAwADAAEAAwIBAAMCAQQDAgE=",
  "t":"BgABAUe8BLACWAAaEADRAhsOaQANAA0ADwINAA0CDQANAg0CDQINBA0CCwYNBA0GCwYNBgsIDQgLCAsKCwgJDAsKCQwJDAkOCQ4HEAcSBxIHEgUUAOAEawAVEQDWAhYTbAAAygIVFOYCABUXAMUCogEAFhQA1QIVEqEBAADzAwIFBAMEBQQDBAMEAwYDBgMGAwYBCAEGAQgBBgEIAAgA",
  "w":"BgABARz8BsAEINYCKNgBERLuAgARD+8B3QgSEc0CABQSW7YCV7UCFBHJAgASEpMC3AgREvACABERmAHxBDDaAVeYAxES7gIAEREo1QE81wIIAA==",
  "z":"BgABAQ6cA9AGuQIAFw8AzAIaC9QFAAAr9wKjBuACABYQAMsCGQyZBgCaA9AG"
   }';
BEGIN

  IF font IS NULL THEN
    font := font_default;
  END IF;

  -- For character spacing, use m as guide size
  geom := ST_GeomFromTWKB(decode(font->>'m', 'base64'));
  m_width := ST_XMax(geom) - ST_XMin(geom);
  spacing := m_width / 12;

  letterarray := regexp_split_to_array(replace(letters, ' ', E'\t'), E'');
  FOREACH letter IN ARRAY letterarray
  LOOP
    geom := ST_GeomFromTWKB(decode(font->>(letter), 'base64'));
    -- Chars are not already zeroed out, so do it now
    geom := ST_Translate(geom, -1 * ST_XMin(geom), 0.0);
    -- unknown characters are treated as spaces
    IF geom IS NULL THEN
      -- spaces are a "quarter m" in width
      width := m_width / 3.5;
    ELSE
      width := (ST_XMax(geom) - ST_XMin(geom));
    END IF;
    geom := ST_Translate(geom, position, 0.0);
    -- Tighten up spacing when characters have a large gap
    -- between them like Yo or To
    adjustment := 0.0;
    IF prevgeom IS NOT NULL AND geom IS NOT NULL THEN
      dist = ST_Distance(prevgeom, geom);
      IF dist > spacing THEN
        adjustment = spacing - dist;
        geom := ST_Translate(geom, adjustment, 0.0);
      END IF;
    END IF;
    prevgeom := geom;
    position := position + width + spacing + adjustment;
    wordarr := array_append(wordarr, geom);
  END LOOP;
  -- apply the start point and scaling options
  wordgeom := ST_CollectionExtract(ST_Collect(wordarr));
  wordgeom := ST_Scale(wordgeom,
                text_height/font_default_height,
                text_height/font_default_height);
  return wordgeom;
END;
$function$;

CREATE OR REPLACE FUNCTION public.st_linefromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1)) = 'LINESTRING'
	THEN public.ST_GeomFromText($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_linefromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1, $2)) = 'LINESTRING'
	THEN public.ST_GeomFromText($1,$2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_linefromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'LINESTRING'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_linefromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'LINESTRING'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_linestringfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'LINESTRING'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_linestringfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'LINESTRING'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_longestline(geom1 geometry, geom2 geometry)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$SELECT public._ST_LongestLine(public.ST_ConvexHull($1), public.ST_ConvexHull($2))$function$;

CREATE OR REPLACE FUNCTION public.st_maxdistance(geom1 geometry, geom2 geometry)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$SELECT public._ST_MaxDistance(public.ST_ConvexHull($1), public.ST_ConvexHull($2))$function$;

CREATE OR REPLACE FUNCTION public.st_mlinefromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE
	WHEN public.geometrytype(public.ST_GeomFromText($1, $2)) = 'MULTILINESTRING'
	THEN public.ST_GeomFromText($1,$2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mlinefromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1)) = 'MULTILINESTRING'
	THEN public.ST_GeomFromText($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mlinefromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'MULTILINESTRING'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mlinefromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'MULTILINESTRING'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpointfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1, $2)) = 'MULTIPOINT'
	THEN ST_GeomFromText($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpointfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1)) = 'MULTIPOINT'
	THEN public.ST_GeomFromText($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpointfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'MULTIPOINT'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpointfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'MULTIPOINT'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpolyfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1, $2)) = 'MULTIPOLYGON'
	THEN public.ST_GeomFromText($1,$2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpolyfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1)) = 'MULTIPOLYGON'
	THEN public.ST_GeomFromText($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpolyfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'MULTIPOLYGON'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_mpolyfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'MULTIPOLYGON'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_multilinefromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'MULTILINESTRING'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_multilinestringfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_MLineFromText($1)$function$;

CREATE OR REPLACE FUNCTION public.st_multilinestringfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_MLineFromText($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.st_multipointfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_MPointFromText($1)$function$;

CREATE OR REPLACE FUNCTION public.st_multipointfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1,$2)) = 'MULTIPOINT'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_multipointfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'MULTIPOINT'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_multipolyfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'MULTIPOLYGON'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_multipolyfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'MULTIPOLYGON'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_multipolygonfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_MPolyFromText($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.st_multipolygonfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_MPolyFromText($1)$function$;

CREATE OR REPLACE FUNCTION public.st_numpatches(geometry)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.ST_GeometryType($1) = 'ST_PolyhedralSurface'
	THEN public.ST_NumGeometries($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_patchn(geometry, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.ST_GeometryType($1) = 'ST_PolyhedralSurface'
	THEN public.ST_GeometryN($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_pointfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1)) = 'POINT'
	THEN public.ST_GeomFromText($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_pointfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1, $2)) = 'POINT'
	THEN public.ST_GeomFromText($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_pointfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'POINT'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_pointfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'POINT'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_polyfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1)) = 'POLYGON'
	THEN public.ST_GeomFromText($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_polyfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromText($1, $2)) = 'POLYGON'
	THEN public.ST_GeomFromText($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_polyfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1, $2)) = 'POLYGON'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_polyfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'POLYGON'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_polygon(geometry, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT public.ST_SetSRID(public.ST_MakePolygon($1), $2)
	$function$;

CREATE OR REPLACE FUNCTION public.st_polygonfromtext(text, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_PolyFromText($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.st_polygonfromtext(text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 500
AS $function$SELECT public.ST_PolyFromText($1)$function$;

CREATE OR REPLACE FUNCTION public.st_polygonfromwkb(bytea, integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1,$2)) = 'POLYGON'
	THEN public.ST_GeomFromWKB($1, $2)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_polygonfromwkb(bytea)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$
	SELECT CASE WHEN public.geometrytype(public.ST_GeomFromWKB($1)) = 'POLYGON'
	THEN public.ST_GeomFromWKB($1)
	ELSE NULL END
	$function$;

CREATE OR REPLACE FUNCTION public.st_rotate(geometry, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1,  cos($2), -sin($2), 0,  sin($2), cos($2), 0,  0, 0, 1,  0, 0, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_rotate(geometry, double precision, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1,  cos($2), -sin($2), 0,  sin($2),  cos($2), 0, 0, 0, 1,	$3 - cos($2) * $3 + sin($2) * $4, $4 - sin($2) * $3 - cos($2) * $4, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_rotate(geometry, double precision, geometry)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1,  cos($2), -sin($2), 0,  sin($2),  cos($2), 0, 0, 0, 1, public.ST_X($3) - cos($2) * public.ST_X($3) + sin($2) * public.ST_Y($3), public.ST_Y($3) - sin($2) * public.ST_X($3) - cos($2) * public.ST_Y($3), 0)$function$;

CREATE OR REPLACE FUNCTION public.st_rotatex(geometry, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1, 1, 0, 0, 0, cos($2), -sin($2), 0, sin($2), cos($2), 0, 0, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_rotatey(geometry, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1,  cos($2), 0, sin($2),  0, 1, 0,  -sin($2), 0, cos($2), 0,  0, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_rotatez(geometry, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Rotate($1, $2)$function$;

CREATE OR REPLACE FUNCTION public.st_scale(geometry, double precision, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Scale($1, public.ST_MakePoint($2, $3, $4))$function$;

CREATE OR REPLACE FUNCTION public.st_scale(geometry, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Scale($1, $2, $3, 1)$function$;

CREATE OR REPLACE FUNCTION public.st_snaptogrid(geometry, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_SnapToGrid($1, 0, 0, $2, $3)$function$;

CREATE OR REPLACE FUNCTION public.st_snaptogrid(geometry, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_SnapToGrid($1, 0, 0, $2, $2)$function$;

CREATE OR REPLACE FUNCTION public.st_symmetricdifference(geom1 geometry, geom2 geometry)
 RETURNS geometry
 LANGUAGE sql
AS $function$SELECT ST_SymDifference(geom1, geom2, -1.0);$function$;

CREATE OR REPLACE FUNCTION public.st_transform(geom geometry, to_proj text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$SELECT public.postgis_transform_geometry($1, proj4text, $2, 0)
	FROM spatial_ref_sys WHERE srid=public.ST_SRID($1);$function$;

CREATE OR REPLACE FUNCTION public.st_transform(geom geometry, from_proj text, to_proj text)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$SELECT public.postgis_transform_geometry($1, $2, $3, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_transform(geom geometry, from_proj text, to_srid integer)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 10000
AS $function$SELECT public.postgis_transform_geometry($1, $2, proj4text, $3)
	FROM spatial_ref_sys WHERE srid=$3;$function$;

CREATE OR REPLACE FUNCTION public.st_translate(geometry, double precision, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1, 1, 0, 0, 0, 1, 0, 0, 0, 1, $2, $3, $4)$function$;

CREATE OR REPLACE FUNCTION public.st_translate(geometry, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Translate($1, $2, $3, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_transscale(geometry, double precision, double precision, double precision, double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT COST 50
AS $function$SELECT public.ST_Affine($1,  $4, 0, 0,  0, $5, 0,
		0, 0, 1,  $2 * $4, $3 * $5, 0)$function$;

CREATE OR REPLACE FUNCTION public.st_voronoilines(g1 geometry, tolerance double precision DEFAULT 0.0, extend_to geometry DEFAULT NULL::geometry)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$ SELECT public._ST_Voronoi(g1, extend_to, tolerance, false) $function$;

CREATE OR REPLACE FUNCTION public.st_voronoipolygons(g1 geometry, tolerance double precision DEFAULT 0.0, extend_to geometry DEFAULT NULL::geometry)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$ SELECT public._ST_Voronoi(g1, extend_to, tolerance, true) $function$;

CREATE OR REPLACE FUNCTION public.strip_data_images(imgs text[])
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
    array(
      select i
      from unnest(coalesce(imgs, array[]::text[])) as t(i)
      where i is not null
        and i <> ''
        and i not like 'data:%'
    ),
    array[]::text[]
  );
$function$;

CREATE OR REPLACE FUNCTION public.submit_report(p_report_kind text, p_reason text, p_details text DEFAULT NULL::text, p_target_post_id uuid DEFAULT NULL::uuid, p_target_profile_id uuid DEFAULT NULL::uuid, p_target_owner_profile_id uuid DEFAULT NULL::uuid, p_post_type text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reporter_user_id uuid;
  v_target_owner_user_id uuid;
  v_target_owner_profile_id uuid;
  v_post_type text;
  v_details text;
  v_report_id uuid;
begin
  v_reporter_user_id := auth.uid();

  if v_reporter_user_id is null then
    raise exception 'not authenticated';
  end if;

  if p_report_kind not in ('post', 'profile') then
    raise exception 'invalid report kind';
  end if;

  if p_reason not in ('spam', 'inappropriate_content', 'harassment', 'false_information', 'other') then
    raise exception 'invalid reason';
  end if;

  v_details := nullif(btrim(p_details), '');
  if v_details is not null and char_length(v_details) > 2000 then
    raise exception 'details too long';
  end if;

  if p_report_kind = 'post' then
    if p_target_post_id is null or p_target_profile_id is not null then
      raise exception 'invalid post report target';
    end if;

    select
      p.author_id,
      pr.id,
      p.type::text
    into
      v_target_owner_user_id,
      v_target_owner_profile_id,
      v_post_type
    from public.posts p
    left join public.profiles pr
      on pr.user_id = p.author_id
    where p.id = p_target_post_id;

    if not found then
      raise exception 'post not found';
    end if;

    if v_target_owner_user_id = v_reporter_user_id then
      raise exception 'cannot report your own content';
    end if;

    insert into public.reports (
      reporter_user_id,
      report_kind,
      target_post_id,
      target_profile_id,
      target_owner_user_id,
      target_owner_profile_id,
      post_type,
      reason,
      details
    )
    values (
      v_reporter_user_id,
      'post',
      p_target_post_id,
      null,
      v_target_owner_user_id,
      coalesce(v_target_owner_profile_id, p_target_owner_profile_id),
      v_post_type,
      p_reason,
      v_details
    )
    returning id into v_report_id;

    return v_report_id;
  end if;

  if p_report_kind = 'profile' then
    if p_target_profile_id is null or p_target_post_id is not null or p_post_type is not null then
      raise exception 'invalid profile report target';
    end if;

    select
      pr.user_id,
      pr.id
    into
      v_target_owner_user_id,
      v_target_owner_profile_id
    from public.profiles pr
    where pr.id = p_target_profile_id;

    if not found then
      raise exception 'profile not found';
    end if;

    if v_target_owner_user_id = v_reporter_user_id then
      raise exception 'cannot report your own profile';
    end if;

    insert into public.reports (
      reporter_user_id,
      report_kind,
      target_post_id,
      target_profile_id,
      target_owner_user_id,
      target_owner_profile_id,
      post_type,
      reason,
      details
    )
    values (
      v_reporter_user_id,
      'profile',
      null,
      p_target_profile_id,
      v_target_owner_user_id,
      v_target_owner_profile_id,
      null,
      p_reason,
      v_details
    )
    returning id into v_report_id;

    return v_report_id;
  end if;

  raise exception 'unsupported report kind';
end;
$function$;

CREATE OR REPLACE FUNCTION public.tg_reject_messages_on_dissolved_group()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.conversations c
    WHERE c.id = NEW.conversation_id
      AND c.kind = 'group'
      AND c.dissolved_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Group has been deleted';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.toggle_invite_interest(p_thread_id uuid, p_interested boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_thread public.invite_threads%rowtype;
  v_existing boolean;
  v_next boolean;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select *
  into v_thread
  from public.invite_threads t
  where t.id = p_thread_id;

  if not found then
    raise exception 'thread_not_found' using errcode = 'P0001';
  end if;

  if v_thread.thread_kind <> 'announcement' then
    raise exception 'thread_not_announcement' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.invites i
    where i.thread_id = p_thread_id
      and i.invitee_id = v_uid
  ) then
    raise exception 'not_invited' using errcode = '42501';
  end if;

  select ii.interested
  into v_existing
  from public.invite_interests ii
  where ii.thread_id = p_thread_id
    and ii.user_id = v_uid;

  v_next := coalesce(p_interested, not coalesce(v_existing, false));

  insert into public.invite_interests (
    thread_id,
    user_id,
    interested,
    created_at,
    updated_at
  )
  values (
    p_thread_id,
    v_uid,
    v_next,
    now(),
    now()
  )
  on conflict (thread_id, user_id)
  do update set
    interested = excluded.interested,
    updated_at = now();

  select count(*)::integer
  into v_count
  from public.invite_interests ii
  where ii.thread_id = p_thread_id
    and ii.interested = true;

  update public.notifications n
  set additional_data =
    coalesce(n.additional_data, '{}'::jsonb)
    || jsonb_build_object(
      'viewer_interested', v_next,
      'interest_count', v_count
    )
  where n.type = 'invite'
    and n.user_id = v_uid
    and n.additional_data->>'thread_id' = p_thread_id::text;

  update public.notifications n
  set additional_data =
    coalesce(n.additional_data, '{}'::jsonb)
    || jsonb_build_object(
      'interest_count', v_count
    ),
    is_read = false
  where n.type = 'invite'
    and n.user_id = v_thread.inviter_user_id
    and n.additional_data->>'thread_id' = p_thread_id::text;

  return jsonb_build_object(
    'thread_id', p_thread_id,
    'viewer_interested', v_next,
    'interest_count', v_count
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.toggle_invite_message_reaction(p_message_id uuid, p_reaction_type text DEFAULT 'thumb_up'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_thread public.invite_threads%ROWTYPE;
  v_inv public.invites%ROWTYPE;
  v_other uuid;
  v_viewer_role text;
  v_blocked boolean := false;
  v_thread_id uuid;
  v_deleted integer;
  v_count integer;
  v_has boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  IF p_reaction_type IS DISTINCT FROM 'thumb_up' THEN
    RAISE EXCEPTION 'invalid_reaction_type' USING ERRCODE = '22023';
  END IF;

  SELECT m.thread_id
  INTO v_thread_id
  FROM public.invite_thread_messages m
  WHERE m.id = p_message_id;

  IF v_thread_id IS NULL THEN
    RAISE EXCEPTION 'message_not_found' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_thread
  FROM public.invite_threads t
  WHERE t.id = v_thread_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'thread_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_thread.thread_kind NOT IN ('personal', 'group') THEN
    RAISE EXCEPTION 'thread_not_chat' USING ERRCODE = '22023';
  END IF;

  IF v_thread.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'thread_closed' USING ERRCODE = '22023';
  END IF;

  IF v_thread.expires_at IS NULL OR v_thread.expires_at <= now() THEN
    RAISE EXCEPTION 'thread_expired' USING ERRCODE = '22023';
  END IF;

  IF v_thread.inviter_user_id = v_uid THEN
    v_viewer_role := 'inviter';
  ELSIF EXISTS (
    SELECT 1
    FROM public.invites i
    WHERE i.thread_id = v_thread_id
      AND i.invitee_id = v_uid
  ) THEN
    v_viewer_role := 'invitee';
  ELSE
    RAISE EXCEPTION 'not_participant' USING ERRCODE = '42501';
  END IF;

  IF v_thread.thread_kind = 'personal' THEN
    SELECT *
    INTO v_inv
    FROM public.invites i
    WHERE i.thread_id = v_thread_id
    ORDER BY i.created_at ASC
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'invite_row_missing' USING ERRCODE = 'P0001';
    END IF;

    IF v_viewer_role = 'inviter' THEN
      v_other := v_inv.invitee_id;
    ELSE
      v_other := v_thread.inviter_user_id;
    END IF;

    v_blocked := COALESCE(public.users_are_blocked_pair(v_uid, v_other), false);
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT v_thread.inviter_user_id AS user_id
        UNION
        SELECT i.invitee_id AS user_id
        FROM public.invites i
        WHERE i.thread_id = v_thread_id
      ) participants
      WHERE participants.user_id <> v_uid
        AND COALESCE(public.users_are_blocked_pair(v_uid, participants.user_id), false)
    )
    INTO v_blocked;
  END IF;

  IF v_blocked THEN
    RAISE EXCEPTION 'blocked_pair' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.invite_message_reactions r
  WHERE r.message_id = p_message_id
    AND r.user_id = v_uid
    AND r.reaction_type = 'thumb_up';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted > 0 THEN
    v_has := false;
  ELSE
    INSERT INTO public.invite_message_reactions (
      message_id,
      user_id,
      reaction_type
    ) VALUES (
      p_message_id,
      v_uid,
      'thumb_up'
    );

    v_has := true;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_count
  FROM public.invite_message_reactions r
  WHERE r.message_id = p_message_id
    AND r.reaction_type = 'thumb_up';

  RETURN jsonb_build_object(
    'message_id', p_message_id,
    'reaction_type', 'thumb_up',
    'reacted', v_has,
    'thumb_up_count', v_count,
    'viewer_has_thumb_up', v_has
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.touch_invite_thread_updated_at_from_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.invite_threads
  set updated_at = now()
  where id = coalesce(new.thread_id, old.thread_id);

  return coalesce(new, old);
end;
$function$;

CREATE OR REPLACE FUNCTION public.touch_invite_thread_updated_at_from_reaction()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_thread_id uuid;
begin
  select m.thread_id
  into v_thread_id
  from public.invite_thread_messages m
  where m.id = coalesce(new.message_id, old.message_id);

  if v_thread_id is not null then
    update public.invite_threads
    set updated_at = now()
    where id = v_thread_id;
  end if;

  return coalesce(new, old);
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_refresh_post_comment_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_post_comment_count(old.post_id);
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.post_id is distinct from new.post_id then
      perform public.refresh_post_comment_count(old.post_id);
    end if;
    perform public.refresh_post_comment_count(new.post_id);
    return new;
  end if;

  perform public.refresh_post_comment_count(new.post_id);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_refresh_post_like_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_post_like_count(old.post_id);
    return old;
  end if;

  perform public.refresh_post_like_count(new.post_id);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_refresh_post_rating_aggregates()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_post_rating_aggregates(old.post_id);
    return old;
  end if;

  perform public.refresh_post_rating_aggregates(new.post_id);

  if tg_op = 'UPDATE' and old.post_id is distinct from new.post_id then
    perform public.refresh_post_rating_aggregates(old.post_id);
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_refresh_post_save_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_post_save_count(old.post_id);
    return old;
  end if;

  perform public.refresh_post_save_count(new.post_id);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trigger_assign_user_number()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    -- Only assign if user_number is NULL (new user)
    IF NEW.user_number IS NULL THEN
        NEW.user_number := assign_user_number();
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.uid()
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ select auth.uid() $function$;

CREATE OR REPLACE FUNCTION public.unlockrows(text)
 RETURNS integer
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	ret int;
BEGIN

	IF NOT LongTransactionsEnabled() THEN
		RAISE EXCEPTION 'Long transaction support disabled, use EnableLongTransaction() to enable.';
	END IF;

	EXECUTE 'DELETE FROM authorization_table where authid = ' ||
		quote_literal($1);

	GET DIAGNOSTICS ret = ROW_COUNT;

	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.unpin_group_message(p_conversation_id uuid, p_message_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_kind text;
  v_dissolved_at timestamptz;
  v_is_admin boolean := false;
  v_deleted integer := 0;
  v_pin_count integer := 0;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation';
  END IF;

  IF p_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing message id';
  END IF;

  SELECT c.kind, c.dissolved_at
  INTO v_kind, v_dissolved_at
  FROM public.conversations c
  WHERE c.id = p_conversation_id
  FOR UPDATE;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind <> 'group' THEN
    RAISE EXCEPTION 'Pins are only supported in group conversations';
  END IF;

  IF v_dissolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Group has been deleted';
  END IF;

  SELECT (m.role = 'admin')
  INTO v_is_admin
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.user_id = v_me
    AND m.left_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  DELETE FROM public.conversation_message_pins p
  WHERE p.conversation_id = p_conversation_id
    AND p.message_id = p_message_id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  SELECT COUNT(*)::integer
  INTO v_pin_count
  FROM public.conversation_message_pins p
  WHERE p.conversation_id = p_conversation_id;

  -- does NOT touch unread_count or push outbox; does not modify messages.
  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'message_id', p_message_id,
    'unpinned', (v_deleted > 0),
    'pin_count', v_pin_count
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_conversations_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_group_details(p_conversation_id uuid, p_title text, p_description text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_title text;
  v_description text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM public._lock_group_conversation(p_conversation_id);
  PERFORM public._ensure_group_has_admin(p_conversation_id);
  PERFORM public._assert_active_group_admin(p_conversation_id, v_me);

  v_title := public._normalize_group_title(p_title);
  v_description := public._normalize_group_description(p_description);

  UPDATE public.conversations c
  SET
    title = v_title,
    description = v_description,
    updated_at = now()
  WHERE c.id = p_conversation_id;

  RETURN jsonb_build_object(
    'conversation_id', p_conversation_id,
    'title', v_title,
    'description', v_description
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_group_up_schedule(p_opportunity_id uuid, p_occurs_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_occurs_time_explicit boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_original_window_end timestamptz;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing opportunity';
  END IF;

  IF p_occurs_at IS NOT NULL AND p_occurs_at <= now() THEN
    RAISE EXCEPTION 'Group Up time must be in the future';
  END IF;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.id = p_opportunity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up not found';
  END IF;

  IF v_row.kind <> 'group_up' THEN
    RAISE EXCEPTION 'Not a Group Up';
  END IF;

  IF v_row.creator_id <> v_me THEN
    RAISE EXCEPTION 'Not the Group Up owner';
  END IF;

  IF v_row.status <> 'active' OR v_row.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Group Up is not active';
  END IF;

  v_original_window_end := v_row.created_at + interval '14 days';

  IF p_occurs_at IS NOT NULL THEN
    UPDATE public.social_opportunities
    SET occurs_at = p_occurs_at,
        occurs_time_explicit = COALESCE(p_occurs_time_explicit, true),
        discoverable_until = LEAST(v_original_window_end, p_occurs_at)
    WHERE id = p_opportunity_id
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.social_opportunities
    SET occurs_at = NULL,
        occurs_time_explicit = true,
        discoverable_until = v_original_window_end
    WHERE id = p_opportunity_id
    RETURNING * INTO v_row;
  END IF;

  RETURN jsonb_build_object(
    'opportunity', public._group_up_opportunity_json(v_row)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_invite_notification_latest_activity_from_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_thread_kind text;
  v_actor_name text;
begin
  select t.thread_kind
  into v_thread_kind
  from public.invite_threads t
  where t.id = new.thread_id;

  select coalesce(nullif(p.display_name, ''), nullif(p.username, ''), 'Someone')
  into v_actor_name
  from public.profiles p
  where p.user_id = new.sender_user_id
  limit 1;

  update public.notifications n
  set
    additional_data =
      coalesce(n.additional_data, '{}'::jsonb)
      || jsonb_build_object(
        'latest_activity_at', new.created_at,
        'latest_activity_type', 'message',
        'latest_preview_text',
          case
            when v_thread_kind = 'group' and n.user_id = new.sender_user_id
              then 'You: ' || left(btrim(new.body), 160)
            when v_thread_kind = 'group'
              then coalesce(v_actor_name, 'Someone') || ': ' || left(btrim(new.body), 160)
            else left(btrim(new.body), 180)
          end,
        'latest_actor_user_id', new.sender_user_id
      ),
    is_read = case
      when n.user_id = new.sender_user_id then n.is_read
      else false
    end
  where n.type = 'invite'
    and n.additional_data->>'thread_id' = new.thread_id::text;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_invite_notification_latest_activity_from_reaction()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_thread_id uuid;
  v_thread_kind text;
  v_actor_name text;
begin
  select m.thread_id
  into v_thread_id
  from public.invite_thread_messages m
  where m.id = new.message_id;

  if v_thread_id is not null then
    select t.thread_kind
    into v_thread_kind
    from public.invite_threads t
    where t.id = v_thread_id;

    select coalesce(nullif(p.display_name, ''), nullif(p.username, ''), 'Someone')
    into v_actor_name
    from public.profiles p
    where p.user_id = new.user_id
    limit 1;

    update public.notifications n
    set
      additional_data =
        coalesce(n.additional_data, '{}'::jsonb)
        || jsonb_build_object(
          'latest_activity_at', new.created_at,
          'latest_activity_type', 'reaction',
          'latest_preview_text',
            case
              when v_thread_kind = 'group' and n.user_id = new.user_id
                then 'You reacted 👍'
              when v_thread_kind = 'group'
                then coalesce(v_actor_name, 'Someone') || ' reacted 👍'
              else 'Reacted 👍'
            end,
          'latest_actor_user_id', new.user_id
        ),
      is_read = case
        when n.user_id = new.user_id then n.is_read
        else false
      end
    where n.type = 'invite'
      and n.additional_data->>'thread_id' = v_thread_id::text;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_invites_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_message(p_message_id uuid, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_body text;
  v_preview text;
  v_msg public.messages%ROWTYPE;
  v_kind text;
  v_dissolved_at timestamptz;
  v_low uuid;
  v_high uuid;
  v_other uuid;
  v_mode text;
  v_member_ok boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing message id';
  END IF;

  -- Same normalization as send_message: trim; reject empty/whitespace-only.
  v_body := btrim(COALESCE(p_body, ''));
  IF length(v_body) = 0 THEN
    RAISE EXCEPTION 'Message body is empty';
  END IF;

  -- Load target once for access checks (kind/ownership/conversation).
  SELECT m.*
  INTO v_msg
  FROM public.messages m
  WHERE m.id = p_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  IF v_msg.sender_user_id <> v_me THEN
    RAISE EXCEPTION 'Only the sender can edit this message';
  END IF;

  IF v_msg.message_kind <> 'text' THEN
    RAISE EXCEPTION 'Only text messages can be edited';
  END IF;

  SELECT
    EXISTS (
      SELECT 1
      FROM public.conversation_members cm
      WHERE cm.conversation_id = v_msg.conversation_id
        AND cm.user_id = v_me
        AND cm.left_at IS NULL
    )
  INTO v_member_ok;

  IF NOT COALESCE(v_member_ok, false) THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT c.kind, c.dissolved_at, c.direct_user_low, c.direct_user_high
  INTO v_kind, v_dissolved_at, v_low, v_high
  FROM public.conversations c
  WHERE c.id = v_msg.conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  -- Dissolved groups reject new inserts via trigger; edits must check explicitly.
  IF v_kind = 'group' AND v_dissolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Group has been deleted';
  END IF;

  IF v_kind = 'direct' THEN
    IF v_low IS NULL OR v_high IS NULL THEN
      RAISE EXCEPTION 'Invalid direct conversation';
    END IF;

    IF v_me = v_low THEN
      v_other := v_high;
    ELSIF v_me = v_high THEN
      v_other := v_low;
    ELSE
      RAISE EXCEPTION 'Not a participant of this direct conversation';
    END IF;

    IF public.users_are_blocked_pair(v_me, v_other) THEN
      RAISE EXCEPTION 'Cannot message this user';
    END IF;

    v_mode := public.dm_direct_access_mode(v_me, v_other, v_msg.conversation_id);

    IF v_mode = 'denied' THEN
      RAISE EXCEPTION 'DM_DIRECT_ACCESS_DENIED';
    END IF;
    -- 'full' and 'request' may edit an already-sent text message (no new-send gate).
  END IF;

  -- Atomic eligibility re-check: ownership + kind + active membership must still hold.
  UPDATE public.messages m
  SET
    body = v_body,
    edited_at = now()
  WHERE m.id = p_message_id
    AND m.sender_user_id = v_me
    AND m.message_kind = 'text'
    AND EXISTS (
      SELECT 1
      FROM public.conversation_members cm
      WHERE cm.conversation_id = m.conversation_id
        AND cm.user_id = v_me
        AND cm.left_at IS NULL
    )
  RETURNING * INTO v_msg;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message is no longer editable';
  END IF;

  -- M4.5A: lock the conversation tip row BEFORE deciding preview.
  -- Coordinates with send_message, which updates this same row in the same
  -- transaction as inserting a newer message. Under READ COMMITTED, a waiting
  -- updater rechecks WHERE after the lock holder commits (EPQ).
  PERFORM 1
  FROM public.conversations c
  WHERE c.id = v_msg.conversation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Cascade / concurrent delete: body edit already applied; skip tip write.
    RETURN jsonb_build_object(
      'message', public.dm_message_client_json(v_msg)
    );
  END IF;

  -- Refresh preview only if this row is still tip by (created_at, id) keyset.
  -- Predicate lives on the UPDATE itself (not a prior unlocked SELECT) so a
  -- concurrent committed newer tip cannot be overwritten after lock wait.
  v_preview := left(v_body, 200);

  UPDATE public.conversations c
  SET
    last_message_preview = v_preview,
    updated_at = now()
  WHERE c.id = v_msg.conversation_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.messages newer
      WHERE newer.conversation_id = c.id
        AND (
          newer.created_at > v_msg.created_at
          OR (
            newer.created_at = v_msg.created_at
            AND newer.id > v_msg.id
          )
        )
    );
  -- Intentionally does NOT change last_message_at / last_message_sender_id.
  -- Intentionally does NOT touch unread_count or push outbox.
  -- 0-row UPDATE when an older message was edited, or a newer tip exists.

  RETURN jsonb_build_object(
    'message', public.dm_message_client_json(v_msg)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_notification_settings_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_pair_up_note(p_source_post_id uuid, p_description text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_description text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing source post';
  END IF;

  v_description := NULLIF(btrim(p_description), '');
  IF v_description IS NOT NULL AND char_length(v_description) > 200 THEN
    RAISE EXCEPTION 'Description too long';
  END IF;

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pair Up not found';
  END IF;

  UPDATE public.social_opportunities
  SET description = v_description
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'opportunity', jsonb_build_object(
      'id', v_row.id,
      'source_post_id', v_row.source_post_id,
      'status', v_row.status,
      'description', v_row.description,
      'discoverable_until', v_row.discoverable_until,
      'created_at', v_row.created_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_push_devices_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_user_activities_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.updategeometrysrid(catalogn_name character varying, schema_name character varying, table_name character varying, column_name character varying, new_srid_in integer)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	myrec RECORD;
	okay boolean;
	cname varchar;
	real_schema name;
	unknown_srid integer;
	new_srid integer := new_srid_in;

BEGIN

	-- Find, check or fix schema_name
	IF ( schema_name != '' ) THEN
		okay = false;

		FOR myrec IN SELECT nspname FROM pg_namespace WHERE text(nspname) = schema_name LOOP
			okay := true;
		END LOOP;

		IF ( okay <> true ) THEN
			RAISE EXCEPTION 'Invalid schema name';
		ELSE
			real_schema = schema_name;
		END IF;
	ELSE
		SELECT INTO real_schema current_schema()::text;
	END IF;

	-- Ensure that column_name is in geometry_columns
	okay = false;
	FOR myrec IN SELECT type, coord_dimension FROM public.geometry_columns WHERE f_table_schema = text(real_schema) and f_table_name = table_name and f_geometry_column = column_name LOOP
		okay := true;
	END LOOP;
	IF (NOT okay) THEN
		RAISE EXCEPTION 'column not found in geometry_columns table';
		RETURN false;
	END IF;

	-- Ensure that new_srid is valid
	IF ( new_srid > 0 ) THEN
		IF ( SELECT count(*) = 0 from spatial_ref_sys where srid = new_srid ) THEN
			RAISE EXCEPTION 'invalid SRID: % not found in spatial_ref_sys', new_srid;
			RETURN false;
		END IF;
	ELSE
		unknown_srid := public.ST_SRID('POINT EMPTY'::public.geometry);
		IF ( new_srid != unknown_srid ) THEN
			new_srid := unknown_srid;
			RAISE NOTICE 'SRID value % converted to the officially unknown SRID value %', new_srid_in, new_srid;
		END IF;
	END IF;

	IF postgis_constraint_srid(real_schema, table_name, column_name) IS NOT NULL THEN
	-- srid was enforced with constraints before, keep it that way.
		-- Make up constraint name
		cname = 'enforce_srid_'  || column_name;

		-- Drop enforce_srid constraint
		EXECUTE 'ALTER TABLE ' || quote_ident(real_schema) ||
			'.' || quote_ident(table_name) ||
			' DROP constraint ' || quote_ident(cname);

		-- Update geometries SRID
		EXECUTE 'UPDATE ' || quote_ident(real_schema) ||
			'.' || quote_ident(table_name) ||
			' SET ' || quote_ident(column_name) ||
			' = public.ST_SetSRID(' || quote_ident(column_name) ||
			', ' || new_srid::text || ')';

		-- Reset enforce_srid constraint
		EXECUTE 'ALTER TABLE ' || quote_ident(real_schema) ||
			'.' || quote_ident(table_name) ||
			' ADD constraint ' || quote_ident(cname) ||
			' CHECK (st_srid(' || quote_ident(column_name) ||
			') = ' || new_srid::text || ')';
	ELSE
		-- We will use typmod to enforce if no srid constraints
		-- We are using postgis_type_name to lookup the new name
		-- (in case Paul changes his mind and flips geometry_columns to return old upper case name)
		EXECUTE 'ALTER TABLE ' || quote_ident(real_schema) || '.' || quote_ident(table_name) ||
		' ALTER COLUMN ' || quote_ident(column_name) || ' TYPE  geometry(' || public.postgis_type_name(myrec.type, myrec.coord_dimension, true) || ', ' || new_srid::text || ') USING public.ST_SetSRID(' || quote_ident(column_name) || ',' || new_srid::text || ');' ;
	END IF;

	RETURN real_schema || '.' || table_name || '.' || column_name ||' SRID changed to ' || new_srid::text;

END;
$function$;

CREATE OR REPLACE FUNCTION public.updategeometrysrid(character varying, character varying, character varying, integer)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	ret  text;
BEGIN
	SELECT public.UpdateGeometrySRID('',$1,$2,$3,$4) into ret;
	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.updategeometrysrid(character varying, character varying, integer)
 RETURNS text
 LANGUAGE plpgsql
 STRICT
AS $function$
DECLARE
	ret  text;
BEGIN
	SELECT public.UpdateGeometrySRID('','',$1,$2,$3) into ret;
	RETURN ret;
END;
$function$;

CREATE OR REPLACE FUNCTION public.users_are_blocked_pair(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN p_a IS NULL OR p_b IS NULL OR p_a = p_b THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.user_blocks ub
      WHERE (ub.blocker_user_id = p_a AND ub.blocked_user_id = p_b)
         OR (ub.blocker_user_id = p_b AND ub.blocked_user_id = p_a)
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.withdraw_discover_pair_up_interest(p_to_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_from public.social_opportunities%ROWTYPE;
  v_from_id uuid;
  v_to_id uuid;
  v_deleted integer := 0;
  v_has_outgoing boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = p_to_opportunity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target opportunity not found';
  END IF;

  IF v_to.kind <> 'pair_up' OR v_to.creator_id = v_me THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = v_to.source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
  ORDER BY o.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not in pool';
  END IF;

  v_from_id := v_from.id;
  v_to_id := v_to.id;

  SELECT EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_from_id
      AND i.to_opportunity_id = v_to_id
      AND i.discover_sourced IS TRUE
  )
  INTO v_has_outgoing;

  IF NOT v_has_outgoing THEN
    IF v_from.discoverable_until <= now()
       OR v_to.discoverable_until <= now()
       OR v_to.status <> 'active' THEN
      RAISE EXCEPTION 'Target is not an active Pair Up';
    END IF;
    RAISE EXCEPTION 'Not a Discover interest';
  END IF;

  PERFORM o.id
  FROM public.social_opportunities o
  WHERE o.id IN (v_from_id, v_to_id)
  ORDER BY o.id
  FOR UPDATE;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.id = v_from_id;

  IF NOT FOUND
     OR v_from.kind <> 'pair_up'
     OR v_from.status <> 'active'
     OR v_from.creator_id <> v_me THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = v_to_id;

  IF NOT FOUND
     OR v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.creator_id = v_me
     OR v_from.source_post_id <> v_to.source_post_id THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_to_id
      AND i.to_opportunity_id = v_from_id
  ) THEN
    RAISE EXCEPTION 'Discover interest is matched';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.discover_pair_up_candidate_pins pin
    WHERE pin.viewer_id = v_me
      AND pin.to_opportunity_id = v_to_id
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_from_id
      AND i.to_opportunity_id = v_to_id
      AND i.discover_sourced IS TRUE
  ) THEN
    RAISE EXCEPTION 'Not a Discover interest';
  END IF;

  DELETE FROM public.social_opportunity_interests i
  WHERE i.from_opportunity_id = v_from_id
    AND i.to_opportunity_id = v_to_id
    AND i.discover_sourced IS TRUE;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'to_opportunity_id', v_to_id,
    'from_opportunity_id', v_from_id,
    'withdrawn', v_deleted > 0
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.withdraw_duo_pair_up_interest(p_to_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_from public.social_opportunities%ROWTYPE;
  v_from_id uuid;
  v_to_id uuid;
  v_deleted integer := 0;
  v_has_outgoing boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = p_to_opportunity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target opportunity not found';
  END IF;

  IF v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.creator_id = v_me THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_to.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = v_to.source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
  ORDER BY o.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not in pool';
  END IF;

  v_from_id := v_from.id;
  v_to_id := v_to.id;

  SELECT EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_from_id
      AND i.to_opportunity_id = v_to_id
      AND i.discover_sourced IS FALSE
  )
  INTO v_has_outgoing;

  IF NOT v_has_outgoing THEN
    IF v_to.discoverable_until <= now()
       OR v_from.discoverable_until <= now()
       OR NOT public.people_source_is_eligible(v_to.source_post_id) THEN
      RAISE EXCEPTION 'Target is not an active Pair Up';
    END IF;
    RAISE EXCEPTION 'Not a Duo interest';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_to.creator_id) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  PERFORM o.id
  FROM public.social_opportunities o
  WHERE o.id IN (v_from_id, v_to_id)
  ORDER BY o.id
  FOR UPDATE;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.id = v_from_id;

  IF NOT FOUND
     OR v_from.kind <> 'pair_up'
     OR v_from.status <> 'active'
     OR v_from.creator_id <> v_me THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = v_to_id;

  IF NOT FOUND
     OR v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.creator_id = v_me
     OR v_from.source_post_id <> v_to.source_post_id THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_to_id
      AND i.to_opportunity_id = v_from_id
  ) THEN
    RAISE EXCEPTION 'Duo interest is matched';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_from_id
      AND i.to_opportunity_id = v_to_id
      AND i.discover_sourced IS TRUE
  ) THEN
    RAISE EXCEPTION 'Not a Duo interest';
  END IF;

  DELETE FROM public.social_opportunity_interests i
  WHERE i.from_opportunity_id = v_from_id
    AND i.to_opportunity_id = v_to_id
    AND i.discover_sourced IS FALSE;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'to_opportunity_id', v_to_id,
    'from_opportunity_id', v_from_id,
    'withdrawn', v_deleted > 0
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.withdraw_group_up_request(p_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_opp public.social_opportunities%ROWTYPE;
  v_req public.group_up_requests%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing opportunity';
  END IF;

  SELECT *
  INTO v_opp
  FROM public.social_opportunities o
  WHERE o.id = p_opportunity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up not found';
  END IF;

  IF v_opp.kind <> 'group_up' THEN
    RAISE EXCEPTION 'Not a Group Up';
  END IF;

  SELECT *
  INTO v_req
  FROM public.group_up_requests r
  WHERE r.opportunity_id = p_opportunity_id
    AND r.requester_id = v_me
  ORDER BY
    CASE r.status
      WHEN 'pending' THEN 0
      WHEN 'accepted' THEN 1
      WHEN 'declined' THEN 2
      ELSE 3
    END,
    r.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group Up request not found';
  END IF;

  IF v_req.status = 'accepted' THEN
    RAISE EXCEPTION 'Cannot withdraw an accepted request';
  END IF;

  IF v_req.status = 'declined' THEN
    RAISE EXCEPTION 'Cannot withdraw a declined request';
  END IF;

  IF v_req.status = 'withdrawn' THEN
    RETURN jsonb_build_object(
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at
      )
    );
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Group Up request is not pending';
  END IF;

  UPDATE public.group_up_requests
  SET status = 'withdrawn',
      resolved_at = now(),
      updated_at = now()
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  RETURN jsonb_build_object(
    'request', jsonb_build_object(
      'id', v_req.id,
      'opportunity_id', v_req.opportunity_id,
      'status', v_req.status,
      'created_at', v_req.created_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.withdraw_open_plan_request(p_opportunity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_opp public.social_opportunities%ROWTYPE;
  v_req public.open_plan_requests%ROWTYPE;
  v_plan_valid boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing opportunity';
  END IF;

  -- 1) Lock opportunity first
  SELECT *
  INTO v_opp
  FROM public.social_opportunities o
  WHERE o.id = p_opportunity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open Plan not found';
  END IF;

  IF v_opp.kind <> 'open_plan' THEN
    RAISE EXCEPTION 'Not an Open Plan';
  END IF;

  -- 2) Lock caller's most relevant unresolved/history request for this opp
  SELECT *
  INTO v_req
  FROM public.open_plan_requests r
  WHERE r.opportunity_id = p_opportunity_id
    AND r.requester_id = v_me
  ORDER BY
    CASE r.status
      WHEN 'pending' THEN 0
      WHEN 'accepted' THEN 1
      ELSE 2
    END,
    r.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Open Plan request not found';
  END IF;

  IF v_req.status = 'accepted' THEN
    RAISE EXCEPTION 'Cannot withdraw an accepted request';
  END IF;

  IF v_req.status = 'withdrawn' THEN
    RETURN jsonb_build_object(
      'request', jsonb_build_object(
        'id', v_req.id,
        'opportunity_id', v_req.opportunity_id,
        'status', v_req.status,
        'created_at', v_req.created_at,
        'updated_at', v_req.updated_at,
        'resolved_at', v_req.resolved_at
      )
    );
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Open Plan request is not pending';
  END IF;

  v_plan_valid :=
    v_opp.status = 'active'
    AND v_opp.discoverable_until > now()
    AND v_opp.occurs_at IS NOT NULL
    AND v_opp.occurs_at > now();

  IF v_plan_valid THEN
    UPDATE public.open_plan_requests
    SET status = 'withdrawn',
        resolved_at = now(),
        updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;
  ELSE
    UPDATE public.open_plan_requests
    SET status = 'closed',
        resolved_at = now(),
        updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;
  END IF;

  RETURN jsonb_build_object(
    'request', jsonb_build_object(
      'id', v_req.id,
      'opportunity_id', v_req.opportunity_id,
      'status', v_req.status,
      'created_at', v_req.created_at,
      'updated_at', v_req.updated_at,
      'resolved_at', v_req.resolved_at
    )
  );
END;
$function$;

SET check_function_bodies = on;
