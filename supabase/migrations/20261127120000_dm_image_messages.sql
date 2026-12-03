-- Phase 1A: private direct-message images.
-- LOCAL ONLY until explicitly applied. Do not run against production from the app repo.
-- Does not replace send_message or users_are_blocked_pair.
-- Image rows are direct-only. Object keys live off the messages table so
-- Realtime payloads and list_messages do not reveal them.

-- ---------------------------------------------------------------------------
-- 1) Private bucket. No authenticated Storage policies.
--    Signed upload tokens from storage-js last two hours; the reservation
--    window below is the authorization limit, and cleanup deletes late uploads.
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'dm-images',
  'dm-images',
  false,
  1572864,
  ARRAY['image/jpeg', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 2) Object metadata, separate from messages so the path is not a message column.
-- ---------------------------------------------------------------------------
CREATE TABLE public.dm_image_objects (
  message_id uuid PRIMARY KEY REFERENCES public.messages (id) ON DELETE CASCADE,
  object_path text NOT NULL UNIQUE,
  byte_size integer NOT NULL,
  content_type text NOT NULL,
  expires_at timestamptz NOT NULL,
  expired_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dm_image_objects_byte_size_check CHECK (
    byte_size > 0 AND byte_size <= 1572864
  ),
  CONSTRAINT dm_image_objects_content_type_check CHECK (
    content_type IN ('image/jpeg', 'image/webp')
  ),
  CONSTRAINT dm_image_objects_path_check CHECK (object_path ~ '^r/[0-9a-f]{64}$')
);

CREATE INDEX dm_image_objects_unexpired_idx
  ON public.dm_image_objects (expires_at)
  WHERE expired_at IS NULL;

ALTER TABLE public.dm_image_objects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.dm_image_objects FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.dm_image_objects IS
  'Private DM image object. Path is never returned by list_messages. expired_at keeps the message after Storage deletion.';

-- ---------------------------------------------------------------------------
-- 3) Upload reservations. One slot per sender client_message_id.
-- ---------------------------------------------------------------------------
CREATE TABLE public.dm_image_upload_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations (id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  client_message_id uuid NOT NULL,
  object_path text NOT NULL UNIQUE,
  status text NOT NULL,
  expires_at timestamptz NOT NULL,
  abandoned_at timestamptz NULL,
  message_id uuid NULL REFERENCES public.messages (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dm_image_upload_reservations_status_check CHECK (
    status IN ('pending', 'committing', 'committed', 'abandoned')
  ),
  CONSTRAINT dm_image_upload_reservations_path_check CHECK (
    object_path ~ '^r/[0-9a-f]{64}$'
  ),
  CONSTRAINT dm_image_upload_reservations_client_uidx
    UNIQUE (conversation_id, sender_user_id, client_message_id)
);

CREATE INDEX dm_image_upload_reservations_pending_idx
  ON public.dm_image_upload_reservations (conversation_id, sender_user_id)
  WHERE status = 'pending';

CREATE INDEX dm_image_upload_reservations_sender_pending_idx
  ON public.dm_image_upload_reservations (sender_user_id)
  WHERE status = 'pending';

ALTER TABLE public.dm_image_upload_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.dm_image_upload_reservations
  FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.dm_image_upload_reservations IS
  'Short-lived DM image upload slot. Pending rows count toward the request cap. Clients cannot write this table.';

-- ---------------------------------------------------------------------------
-- 4) message_kind image. Text, shared_post, and match_context checks stay.
-- ---------------------------------------------------------------------------
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_kind_shape_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_kind_shape_check CHECK (
    (
      message_kind = 'text'
      AND reference_type IS NULL
      AND reference_id IS NULL
      AND reference_snapshot IS NULL
      AND length(btrim(body)) > 0
    )
    OR (
      message_kind = 'shared_post'
      AND reference_type = 'post'
      AND reference_id IS NOT NULL
      AND reference_snapshot IS NOT NULL
      AND jsonb_typeof(reference_snapshot) = 'object'
    )
    OR (
      message_kind = 'match_context'
      AND reference_type IN ('open_plan_request', 'pair_up_match')
      AND reference_id IS NOT NULL
      AND reference_snapshot IS NOT NULL
      AND jsonb_typeof(reference_snapshot) = 'object'
    )
    OR (
      message_kind = 'image'
      AND reference_type IS NULL
      AND reference_id IS NULL
      AND reference_snapshot IS NULL
      AND length(btrim(body)) = 0
    )
  );

COMMENT ON COLUMN public.messages.message_kind IS
  'text | shared_post | match_context | image.';

DROP INDEX IF EXISTS public.messages_conversation_sender_qualifying_idx;
CREATE INDEX messages_conversation_sender_qualifying_idx
  ON public.messages (conversation_id, sender_user_id)
  WHERE message_kind IN ('text', 'shared_post', 'image');

-- ---------------------------------------------------------------------------
-- 5) Magic-byte classifier. MIME is not sufficient.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dm_image_magic_format(p_prefix bytea)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.dm_image_magic_format(bytea)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.dm_image_require_service_role()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  IF coalesce(auth.role(), '') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.dm_image_require_service_role()
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6) Qualifying kinds include image. send_message is unchanged and calls
--    dm_direct_assert_can_send_new, so pending reservations hold a request slot
--    for text as well.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dm_direct_access_mode(
  p_from_user_id uuid,
  p_to_user_id uuid,
  p_conversation_id uuid
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_pa uuid;
  v_pb uuid;
  v_target_private boolean;
  v_from_has_qualifying boolean := false;
  v_to_has_qualifying boolean := false;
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
     AND COALESCE(v_from_has_qualifying, false)
     AND NOT COALESCE(v_to_has_qualifying, false) THEN
    RETURN 'request';
  END IF;

  RETURN 'denied';
END;
$function$;

REVOKE ALL ON FUNCTION public.dm_direct_access_mode(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.dm_direct_access_mode(uuid, uuid, uuid) IS
  'Private: canonical direct DM access mode denied|request|full for from→to. Image messages qualify like text and shared_post.';

CREATE OR REPLACE FUNCTION public.dm_direct_assert_can_send_new(
  p_conversation_id uuid,
  p_sender uuid,
  p_other uuid
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.dm_direct_assert_can_send_new(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.dm_direct_assert_can_send_new(uuid, uuid, uuid) IS
  'FOR UPDATE sender membership. Request cap counts text, shared_post, image, and live image reservations.';

-- ---------------------------------------------------------------------------
-- 7) Reserve. Locks the sender, then the membership row, before counting.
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

  SELECT c.kind, c.direct_user_low, c.direct_user_high
  INTO v_kind, v_low, v_high
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_kind IS DISTINCT FROM 'direct' THEN
    RAISE EXCEPTION 'DM_IMAGE_DIRECT_ONLY';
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
  'Direct-only image upload slot. Locks the sender and membership row. Returns an unguessable path. Does not upload bytes.';

CREATE OR REPLACE FUNCTION public.lookup_dm_image_reservation(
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

REVOKE ALL ON FUNCTION public.lookup_dm_image_reservation(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_dm_image_reservation(uuid, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.lookup_dm_image_reservation(uuid, uuid) IS
  'Caller-owned live image reservation path, or already_committed. No other user''s path.';

-- ---------------------------------------------------------------------------
-- 8) Commit. Service role only. The Edge Function downloads the object and
--    passes the leading bytes; this function checks those bytes and the
--    stored object size. Upsert is not available here.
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
  v_low uuid;
  v_high uuid;
  v_other uuid;
  v_mode text;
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

  PERFORM 1
  FROM public.conversation_members cm
  WHERE cm.conversation_id = p_conversation_id
    AND cm.user_id = p_sender_user_id
    AND cm.left_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this conversation';
  END IF;

  SELECT c.kind, c.direct_user_low, c.direct_user_high
  INTO v_kind, v_low, v_high
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS DISTINCT FROM 'direct' THEN
    RAISE EXCEPTION 'DM_IMAGE_DIRECT_ONLY';
  END IF;

  IF p_sender_user_id = v_low THEN
    v_other := v_high;
  ELSIF p_sender_user_id = v_high THEN
    v_other := v_low;
  ELSE
    RAISE EXCEPTION 'Not a participant of this direct conversation';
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
      PERFORM public.enqueue_dm_push_outbox_for_message(
        v_msg.id,
        p_conversation_id,
        p_sender_user_id,
        'Photo',
        'direct',
        NULL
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
  'Service-role image commit. Idempotent on client_message_id. Preview and push body are Photo. No object path in the result.';

-- An image message must gain its object row in the same transaction.
CREATE OR REPLACE FUNCTION public.dm_image_message_requires_object()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.dm_image_message_requires_object()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS dm_image_message_requires_object ON public.messages;
CREATE CONSTRAINT TRIGGER dm_image_message_requires_object
  AFTER INSERT ON public.messages
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.dm_image_message_requires_object();

-- ---------------------------------------------------------------------------
-- 9) Download authorization. Same visibility as list_messages: active member
--    and history_visible_after. Blocks do not hide existing message rows.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_dm_image_sign_targets(
  p_user_id uuid,
  p_message_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.list_dm_image_sign_targets(uuid, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_dm_image_sign_targets(uuid, uuid[])
  TO service_role;

COMMENT ON FUNCTION public.list_dm_image_sign_targets(uuid, uuid[]) IS
  'Service-role path lookup for members who can already read the image message. Expired rows return no path.';

-- ---------------------------------------------------------------------------
-- 10) list_messages adds expiry fields only. No object path.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_messages(
  p_conversation_id uuid,
  p_limit integer DEFAULT 20,
  p_before_created_at timestamptz DEFAULT NULL,
  p_before_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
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
      m.message_kind,
      m.reference_type,
      m.reference_id,
      m.reference_snapshot,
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

REVOKE ALL ON FUNCTION public.list_messages(uuid, integer, timestamptz, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_messages(uuid, integer, timestamptz, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.list_messages(uuid, integer, timestamptz, uuid) IS
  'Newest-first keyset page; respects viewer history_visible_after cutoff when set. Image rows include expiry timestamps and no object path.';

-- ---------------------------------------------------------------------------
-- 11) Inbox request classification and access snapshot count image messages
--     and, for the send cap, live reservations.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_direct_messaging_access(
  p_conversation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.get_direct_messaging_access(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_direct_messaging_access(uuid)
  TO authenticated;

COMMENT ON FUNCTION public.get_direct_messaging_access(uuid) IS
  'Direct DM access snapshot. Request cap counts image messages and live image reservations.';

CREATE OR REPLACE FUNCTION public.list_my_conversations(
  p_limit integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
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
      pr.avatar_url,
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
                'avatar_url', p.avatar_url,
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

REVOKE ALL ON FUNCTION public.list_my_conversations(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_conversations(integer) TO authenticated;

COMMENT ON FUNCTION public.list_my_conversations(integer) IS
  'Inbox rows; excludes viewer inbox_hidden_at; group member_preview = latest 3 joined (active); group viewer_role = m.role (admin|member), null for direct. Image messages qualify for request classification.';

-- ---------------------------------------------------------------------------
-- 12) Cleanup selection and completion. Storage deletion is done by the
--     Edge Function through the Storage API before completion is recorded.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_dm_image_cleanup(
  p_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.claim_dm_image_cleanup(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_dm_image_cleanup(integer)
  TO service_role;

COMMENT ON FUNCTION public.claim_dm_image_cleanup(integer) IS
  'Service-role list of expired image objects and abandoned upload paths. Does not delete Storage objects.';

CREATE OR REPLACE FUNCTION public.complete_dm_image_cleanup(
  p_message_ids uuid[],
  p_reservation_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.complete_dm_image_cleanup(uuid[], uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_dm_image_cleanup(uuid[], uuid[])
  TO service_role;

COMMENT ON FUNCTION public.complete_dm_image_cleanup(uuid[], uuid[]) IS
  'Records confirmed Storage API deletion. Keeps the message row and sets Photo expired on the inbox preview when that photo is still the latest message. Drops an abandoned reservation only when its id was removed or confirmed missing and the two-hour upload token is dead.';

-- Every 15 minutes. Abandoned reservations stay queued until a confirmed
-- Storage removal happens after the two-hour signed-upload token is dead.
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  PERFORM cron.unschedule(j.jobid)
  FROM cron.job j
  WHERE j.jobname = 'dm-image-cleanup';
EXCEPTION
  WHEN undefined_table THEN
    RAISE NOTICE 'pg_cron.job missing; skip unschedule for dm-image-cleanup';
  WHEN OTHERS THEN
    RAISE NOTICE 'cron unschedule skipped for dm-image-cleanup: %', SQLERRM;
END $$;

SELECT cron.schedule(
  'dm-image-cleanup',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://otfbgcvxevwtybfltvuf.supabase.co/functions/v1/dm-image-cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-internal-push-secret', (
        SELECT btrim(ds.decrypted_secret)
        FROM vault.decrypted_secrets ds
        WHERE ds.name = 'internal_push_secret'
        LIMIT 1
      )
    ),
    body := '{"limit":40}'::jsonb
  );
  $$
);
