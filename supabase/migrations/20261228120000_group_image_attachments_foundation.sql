-- M5.2 — Group image attachments (backend foundation)
-- Additive only. LOCAL migration — do not apply in this phase.
--
-- Extends:
--   - public.reserve_dm_image_upload(uuid, uuid)
--   - public.commit_dm_image_message(uuid, uuid, uuid, text, integer)
--
-- Allows conversation kind = 'group' for authorized active members while
-- preserving the full direct-message access / stranger / block path.
--
-- Does NOT:
--   - create tables, buckets, or Storage policies
--   - change object path format (r/<64 hex>)
--   - change Edge Function request/response contracts
--   - grant clients direct Storage or table write access
--   - modify send_message, reply, or edit RPCs
--   - alter list_dm_image_sign_targets (already membership-based)

-- ---------------------------------------------------------------------------
-- 1) reserve_dm_image_upload — direct unchanged; groups via membership + dissolved
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_dm_image_upload(
  p_conversation_id uuid,
  p_client_message_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.reserve_dm_image_upload(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_dm_image_upload(uuid, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.reserve_dm_image_upload(uuid, uuid) IS
  'M5.2: Image upload slot for direct (full DM gates) or group (active member, not dissolved). Locks sender + membership. Returns unguessable path. No byte upload.';

-- ---------------------------------------------------------------------------
-- 2) commit_dm_image_message — group support + correct push kind/title
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commit_dm_image_message(
  p_sender_user_id uuid,
  p_conversation_id uuid,
  p_client_message_id uuid,
  p_magic_prefix_b64 text,
  p_byte_size integer
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_prefix bytea;
  v_format text;
  v_kind text;
  v_dissolved_at timestamptz;
  v_low uuid;
  v_high uuid;
  v_other uuid;
  v_mode text;
  v_group_name text;
  v_msg public.messages%ROWTYPE;
  v_res public.dm_image_upload_reservations%ROWTYPE;
  v_meta jsonb;
  v_stored_size bigint;
  v_stored_mime text;
  v_inserted boolean := false;
  v_push_secret text;
BEGIN
  PERFORM public.dm_image_require_service_role();

  IF p_sender_user_id IS NULL
     OR p_conversation_id IS NULL
     OR p_client_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing image commit arguments';
  END IF;

  IF p_byte_size IS NULL OR p_byte_size <= 0 OR p_byte_size > 1572864 THEN
    RAISE EXCEPTION 'DM_IMAGE_UNSUPPORTED_FORMAT';
  END IF;

  BEGIN
    v_prefix := decode(p_magic_prefix_b64, 'base64');
  EXCEPTION
    WHEN OTHERS THEN
      RAISE EXCEPTION 'DM_IMAGE_UNSUPPORTED_FORMAT';
  END;

  v_format := public.dm_image_magic_format(v_prefix);
  IF v_format IS NULL THEN
    RAISE EXCEPTION 'DM_IMAGE_UNSUPPORTED_FORMAT';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('dm-image:' || p_sender_user_id::text));

  -- Revalidate active membership at commit (fails if left after reserve).
  PERFORM 1
  FROM public.conversation_members cm
  WHERE cm.conversation_id = p_conversation_id
    AND cm.user_id = p_sender_user_id
    AND cm.left_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT c.kind, c.dissolved_at, c.direct_user_low, c.direct_user_high, c.title
  INTO v_kind, v_dissolved_at, v_low, v_high, v_group_name
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind = 'group' THEN
    IF v_dissolved_at IS NOT NULL THEN
      RAISE EXCEPTION 'Group has been deleted';
    END IF;
    v_mode := NULL;
  ELSIF v_kind = 'direct' THEN
    IF v_low IS NULL OR v_high IS NULL THEN
      RAISE EXCEPTION 'Invalid direct conversation';
    END IF;

    IF p_sender_user_id = v_low THEN
      v_other := v_high;
    ELSIF p_sender_user_id = v_high THEN
      v_other := v_low;
    ELSE
      RAISE EXCEPTION 'Not a participant of this direct conversation';
    END IF;
  ELSE
    RAISE EXCEPTION 'DM_IMAGE_DIRECT_ONLY';
  END IF;

  SELECT m.*
  INTO v_msg
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_user_id = p_sender_user_id
    AND m.client_message_id = p_client_message_id;

  IF FOUND THEN
    IF v_msg.message_kind IS DISTINCT FROM 'image' THEN
      RAISE EXCEPTION 'DM_IMAGE_CLIENT_ID_CONFLICT';
    END IF;
    RETURN jsonb_build_object(
      'message', jsonb_build_object(
        'id', v_msg.id,
        'conversation_id', v_msg.conversation_id,
        'sender_user_id', v_msg.sender_user_id,
        'body', v_msg.body,
        'client_message_id', v_msg.client_message_id,
        'created_at', v_msg.created_at,
        'message_kind', v_msg.message_kind
      ),
      'created', false
    );
  END IF;

  IF v_kind = 'direct' THEN
    IF public.users_are_blocked_pair(p_sender_user_id, v_other) THEN
      RAISE EXCEPTION 'Cannot message this user';
    END IF;

    v_mode := public.dm_direct_access_mode(
      p_sender_user_id,
      v_other,
      p_conversation_id
    );
    IF v_mode = 'denied' THEN
      RAISE EXCEPTION 'DM_DIRECT_ACCESS_DENIED';
    END IF;
  END IF;

  SELECT r.*
  INTO v_res
  FROM public.dm_image_upload_reservations r
  WHERE r.conversation_id = p_conversation_id
    AND r.sender_user_id = p_sender_user_id
    AND r.client_message_id = p_client_message_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_res.status IS DISTINCT FROM 'pending'
     OR v_res.expires_at <= now() THEN
    -- A concurrent commit may have won the reservation lock.
    SELECT m.*
    INTO v_msg
    FROM public.messages m
    WHERE m.conversation_id = p_conversation_id
      AND m.sender_user_id = p_sender_user_id
      AND m.client_message_id = p_client_message_id;

    IF FOUND THEN
      IF v_msg.message_kind = 'image' THEN
        RETURN jsonb_build_object(
          'message', jsonb_build_object(
            'id', v_msg.id,
            'conversation_id', v_msg.conversation_id,
            'sender_user_id', v_msg.sender_user_id,
            'body', v_msg.body,
            'client_message_id', v_msg.client_message_id,
            'created_at', v_msg.created_at,
            'message_kind', v_msg.message_kind
          ),
          'created', false
        );
      END IF;
      RAISE EXCEPTION 'DM_IMAGE_CLIENT_ID_CONFLICT';
    END IF;

    RAISE EXCEPTION 'DM_IMAGE_RESERVATION_EXPIRED';
  END IF;

  -- Reservation is always scoped to (conversation, sender, client_message_id).
  IF v_res.conversation_id IS DISTINCT FROM p_conversation_id
     OR v_res.sender_user_id IS DISTINCT FROM p_sender_user_id THEN
    RAISE EXCEPTION 'DM_IMAGE_RESERVATION_EXPIRED';
  END IF;

  UPDATE public.dm_image_upload_reservations r
  SET status = 'committing', updated_at = now()
  WHERE r.id = v_res.id;

  IF v_mode = 'request' THEN
    PERFORM public.dm_direct_assert_can_send_new(
      p_conversation_id,
      p_sender_user_id,
      v_other
    );
  END IF;

  SELECT o.metadata
  INTO v_meta
  FROM storage.objects o
  WHERE o.bucket_id = 'dm-images'
    AND o.name = v_res.object_path;

  IF v_meta IS NULL THEN
    RAISE EXCEPTION 'DM_IMAGE_OBJECT_NOT_READY';
  END IF;

  v_stored_size := COALESCE(
    NULLIF(v_meta->>'size', '')::bigint,
    NULLIF(v_meta->>'contentLength', '')::bigint
  );
  v_stored_mime := lower(COALESCE(
    v_meta->>'mimetype',
    v_meta->>'contentType',
    ''
  ));

  IF v_stored_size IS NULL
     OR v_stored_size <> p_byte_size
     OR v_stored_size > 1572864 THEN
    RAISE EXCEPTION 'DM_IMAGE_UNSUPPORTED_FORMAT';
  END IF;

  IF v_stored_mime <> v_format THEN
    RAISE EXCEPTION 'DM_IMAGE_UNSUPPORTED_FORMAT';
  END IF;

  INSERT INTO public.messages (
    conversation_id,
    sender_user_id,
    body,
    client_message_id,
    message_kind
  )
  VALUES (
    p_conversation_id,
    p_sender_user_id,
    '',
    p_client_message_id,
    'image'
  )
  ON CONFLICT (conversation_id, sender_user_id, client_message_id) DO NOTHING
  RETURNING * INTO v_msg;

  IF FOUND THEN
    v_inserted := true;
  ELSE
    SELECT m.*
    INTO v_msg
    FROM public.messages m
    WHERE m.conversation_id = p_conversation_id
      AND m.sender_user_id = p_sender_user_id
      AND m.client_message_id = p_client_message_id;

    IF v_msg.id IS NULL OR v_msg.message_kind IS DISTINCT FROM 'image' THEN
      RAISE EXCEPTION 'DM_IMAGE_CLIENT_ID_CONFLICT';
    END IF;
  END IF;

  IF v_inserted THEN
    INSERT INTO public.dm_image_objects (
      message_id,
      object_path,
      byte_size,
      content_type,
      expires_at
    )
    VALUES (
      v_msg.id,
      v_res.object_path,
      p_byte_size,
      v_format,
      v_msg.created_at + interval '14 days'
    );

    UPDATE public.dm_image_upload_reservations r
    SET
      status = 'committed',
      message_id = v_msg.id,
      updated_at = now()
    WHERE r.id = v_res.id;

    UPDATE public.conversations c
    SET
      last_message_at = v_msg.created_at,
      last_message_preview = 'Photo',
      last_message_sender_id = p_sender_user_id,
      updated_at = now()
    WHERE c.id = p_conversation_id
      AND (
        c.last_message_at IS NULL
        OR c.last_message_at <= v_msg.created_at
      );

    UPDATE public.conversation_members m
    SET inbox_hidden_at = NULL
    WHERE m.conversation_id = p_conversation_id
      AND m.left_at IS NULL
      AND m.inbox_hidden_at IS NOT NULL;

    UPDATE public.conversation_members m
    SET unread_count = m.unread_count + 1
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id <> p_sender_user_id
      AND m.left_at IS NULL;

    BEGIN
      -- M5.2: pass actual conversation kind + group title (direct keeps NULL title).
      PERFORM public.enqueue_dm_push_outbox_for_message(
        v_msg.id,
        p_conversation_id,
        p_sender_user_id,
        'Photo',
        v_kind,
        CASE WHEN v_kind = 'group' THEN v_group_name ELSE NULL END
      );
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'dm_push_outbox enqueue failed for image conversation %: %',
          p_conversation_id,
          SQLERRM;
    END;

    BEGIN
      SELECT ds.decrypted_secret
      INTO v_push_secret
      FROM vault.decrypted_secrets ds
      WHERE ds.name = 'internal_push_secret'
      LIMIT 1;

      IF v_push_secret IS NOT NULL AND btrim(v_push_secret) <> '' THEN
        PERFORM net.http_post(
          url := 'https://otfbgcvxevwtybfltvuf.supabase.co/functions/v1/send-dm-push',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-internal-push-secret', btrim(v_push_secret)
          ),
          body := '{"drain_outbox":true,"limit":25}'::jsonb
        );
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'dm_push drain kick failed for image conversation %: %',
          p_conversation_id,
          SQLERRM;
    END;
  ELSE
    UPDATE public.dm_image_upload_reservations r
    SET
      status = 'committed',
      message_id = v_msg.id,
      updated_at = now()
    WHERE r.id = v_res.id
      AND r.status IS DISTINCT FROM 'committed';
  END IF;

  RETURN jsonb_build_object(
    'message', jsonb_build_object(
      'id', v_msg.id,
      'conversation_id', v_msg.conversation_id,
      'sender_user_id', v_msg.sender_user_id,
      'body', v_msg.body,
      'client_message_id', v_msg.client_message_id,
      'created_at', v_msg.created_at,
      'message_kind', v_msg.message_kind
    ),
    'created', v_inserted
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.commit_dm_image_message(uuid, uuid, uuid, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_dm_image_message(uuid, uuid, uuid, text, integer)
  TO service_role;

COMMENT ON FUNCTION public.commit_dm_image_message(uuid, uuid, uuid, text, integer) IS
  'M5.2: Service-role image commit for direct or group. Idempotent on client_message_id. Push uses real conversation kind/title. No object path in the result.';
