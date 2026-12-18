-- Local only. Do not apply without explicit approval.
-- Phase C6C: Group Up + Open Plan initiation mutations require C6A photo.
-- Bodies derived from live production-schema create/request RPCs.
-- Does NOT redefine accept/decline/withdraw/leave/cancel or ranking RPCs.
-- Does NOT modify C6A or C6B migrations.

-- ---------------------------------------------------------------------------
-- create_group_up
-- Photo assert after idempotent active+live-conversation return; before new
-- conversation / opportunity creation side effects.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_group_up(
  p_source_post_id uuid,
  p_title text,
  p_description text,
  p_occurs_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_occurs_time_explicit boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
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

    -- Idempotent: active Group Up with live conversation — no photo required.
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

  -- New Group Up opportunity / membership requires qualifying photo (C6A).
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();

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

ALTER FUNCTION public.create_group_up(uuid, text, text, timestamptz, boolean) OWNER TO postgres;

COMMENT ON FUNCTION public.create_group_up(uuid, text, text, timestamptz, boolean) IS
  'Create or reuse active Group Up. New inserts require require_viewer_qualifying_uploaded_profile_photo(); active live-conversation reuse does not.';

REVOKE ALL ON FUNCTION public.create_group_up(uuid, text, text, timestamptz, boolean) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.create_group_up(uuid, text, text, timestamptz, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- request_group_up
-- Photo assert after pending/accepted idempotent return; before new insert/push.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_group_up(
  p_opportunity_id uuid,
  p_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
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

  -- New request requires qualifying photo (C6A).
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();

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

ALTER FUNCTION public.request_group_up(uuid, text) OWNER TO postgres;

COMMENT ON FUNCTION public.request_group_up(uuid, text) IS
  'Requester Join for Group Up. Pending/accepted reuse skips photo; new pending INSERT requires require_viewer_qualifying_uploaded_profile_photo() then push enqueue.';

REVOKE ALL ON FUNCTION public.request_group_up(uuid, text) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.request_group_up(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- create_open_plan
-- Photo assert after active reuse return; before expire/insert.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_open_plan(
  p_source_post_id uuid,
  p_occurs_at timestamp with time zone,
  p_description text DEFAULT NULL::text,
  p_occurs_time_explicit boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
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

  -- Idempotent: user-facing active Open Plan — no photo required.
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

  -- New Open Plan requires qualifying photo (C6A).
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();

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

ALTER FUNCTION public.create_open_plan(uuid, timestamptz, text, boolean) OWNER TO postgres;

COMMENT ON FUNCTION public.create_open_plan(uuid, timestamptz, text, boolean) IS
  'Create or reuse user-facing active Open Plan. New inserts require require_viewer_qualifying_uploaded_profile_photo(); active reuse does not.';

REVOKE ALL ON FUNCTION public.create_open_plan(uuid, timestamptz, text, boolean) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.create_open_plan(uuid, timestamptz, text, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- request_open_plan
-- Photo assert after pending/accepted reuse; before new insert/push.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_open_plan(
  p_opportunity_id uuid,
  p_identity_visible_to_host boolean DEFAULT false,
  p_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_opp public.social_opportunities%ROWTYPE;
  v_req public.open_plan_requests%ROWTYPE;
  v_created boolean := false;
  v_push_secret text;
  v_identity_visible boolean := COALESCE(p_identity_visible_to_host, false);
  v_note text;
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
    RAISE EXCEPTION 'Open Plan not found';
  END IF;

  IF v_opp.kind <> 'open_plan'
     OR v_opp.status <> 'active'
     OR v_opp.discoverable_until <= now()
     OR v_opp.occurs_at IS NULL
     OR v_opp.occurs_at <= now() THEN
    RAISE EXCEPTION 'Open Plan is not available';
  END IF;

  IF v_opp.creator_id = v_me THEN
    RAISE EXCEPTION 'Cannot request your own Open Plan';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_opp.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_opp.creator_id) THEN
    RAISE EXCEPTION 'Cannot request this Open Plan';
  END IF;

  IF NOT public.open_plan_source_is_eligible(v_opp.source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  SELECT *
  INTO v_req
  FROM public.open_plan_requests r
  WHERE r.opportunity_id = p_opportunity_id
    AND r.requester_id = v_me
    AND r.status IN ('pending', 'accepted')
  ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END
  LIMIT 1
  FOR UPDATE;

  -- Idempotent unresolved request — no photo, no notify, no note change.
  IF FOUND THEN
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

  -- New request requires qualifying photo (C6A).
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();

  v_note := NULLIF(btrim(COALESCE(p_note, '')), '');
  IF v_note IS NOT NULL AND char_length(v_note) > 200 THEN
    RAISE EXCEPTION 'Open Plan request note is too long';
  END IF;
  IF v_note IS NOT NULL AND v_identity_visible IS NOT TRUE THEN
    RAISE EXCEPTION 'Open Plan request note requires identity visibility';
  END IF;

  BEGIN
    INSERT INTO public.open_plan_requests (
      opportunity_id,
      requester_id,
      status,
      identity_visible_to_host,
      note
    )
    VALUES (
      p_opportunity_id,
      v_me,
      'pending',
      v_identity_visible,
      v_note
    )
    RETURNING * INTO v_req;
    v_created := true;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT *
      INTO v_req
      FROM public.open_plan_requests r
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
    PERFORM public.enqueue_open_plan_request_push(v_req.id);

    BEGIN
      SELECT ds.decrypted_secret
      INTO v_push_secret
      FROM vault.decrypted_secrets ds
      WHERE ds.name = 'internal_push_secret'
      LIMIT 1;

      IF v_push_secret IS NOT NULL AND btrim(v_push_secret) <> '' THEN
        PERFORM net.http_post(
          url := 'https://otfbgcvxevwtybfltvuf.supabase.co/functions/v1/send-open-plan-request-push',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-internal-push-secret', btrim(v_push_secret)
          ),
          body := '{"drain_outbox":true,"limit":25}'::jsonb
        );
      ELSE
        RAISE WARNING
          'open_plan_request push drain kick skipped for request %: internal_push_secret missing',
          v_req.id;
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'open_plan_request push drain kick failed for request %: %',
          v_req.id,
          SQLERRM;
    END;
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

ALTER FUNCTION public.request_open_plan(uuid, boolean, text) OWNER TO postgres;

COMMENT ON FUNCTION public.request_open_plan(uuid, boolean, text) IS
  'I''m down: create or reuse pending/accepted Open Plan request. Unresolved reuse skips photo; new insert requires require_viewer_qualifying_uploaded_profile_photo().';

REVOKE ALL ON FUNCTION public.request_open_plan(uuid, boolean, text) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.request_open_plan(uuid, boolean, text) TO authenticated, service_role;
