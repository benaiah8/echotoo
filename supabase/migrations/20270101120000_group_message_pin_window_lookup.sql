-- M6.5B.3 — Bounded message window for pinned-message navigation
-- Additive only. LOCAL migration — do not apply until pre-deploy review.
--
-- Adds:
--   - public.get_conversation_message_window(uuid, uuid, integer, integer)
--
-- Does NOT:
--   - modify send_message / update_message / list_messages
--   - modify pin/unpin/list pin RPCs
--   - modify image upload/commit/sign RPCs
--   - grant client writes on messages / pins
--   - bump unread or enqueue push
--   - add Realtime publication changes
--
-- Pin validation (v1):
--   Target MUST still exist in conversation_message_pins for the conversation.
--   Removed pins / deleted messages return available=false (no invented rows).
--
-- Visibility:
--   Active group member; group not dissolved; history_visible_after on target
--   and every neighbor. Same message JSON columns as list_messages (incl.
--   image_expires_at / image_expired_at; never object_path).
--
-- Window:
--   Older: (created_at, id) < target, ORDER BY created_at DESC, id DESC, LIMIT
--   Newer: (created_at, id) > target, ORDER BY created_at ASC, id ASC, LIMIT
--   Response messages ordered chronologically ASC. Caps: 0..30 each side.
--
-- Indexes:
--   Uses existing messages_conversation_created_id_desc_idx
--   (conversation_id, created_at DESC, id DESC). No new index required.
--
-- Snapshot:
--   STABLE SECURITY DEFINER; single-statement reads under the caller's
--   transaction snapshot (READ COMMITTED default). Concurrent pin delete /
--   member leave can race — frontend must treat available=false as final.

CREATE OR REPLACE FUNCTION public.get_conversation_message_window(
  p_conversation_id uuid,
  p_message_id uuid,
  p_before_limit integer DEFAULT 15,
  p_after_limit integer DEFAULT 15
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

REVOKE ALL ON FUNCTION public.get_conversation_message_window(uuid, uuid, integer, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_conversation_message_window(uuid, uuid, integer, integer)
  TO authenticated;

COMMENT ON FUNCTION public.get_conversation_message_window(uuid, uuid, integer, integer) IS
  'M6.5B.3: active group member fetches a bounded chronological window around a still-pinned visible message. Caps 0–30 each side. Same row shape as list_messages. available=false when pin/message missing or outside history. No unread/push.';
