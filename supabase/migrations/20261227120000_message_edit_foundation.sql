-- M4.2 / M4.5A — Edit sent text messages (database foundation)
-- Additive only. LOCAL migration — do not apply until post-M4.5A recheck.
--
-- Adds:
--   - public.messages.edited_at (nullable)
--   - public.update_message(uuid, text) SECURITY DEFINER
-- Extends:
--   - public.dm_message_client_json
--   - public.list_messages
--
-- Does NOT:
--   - grant direct UPDATE on messages to clients
--   - bump unread counts or enqueue push
--   - rewrite reply_to_message_id / reply_snapshot
--   - change created_at / id / client_message_id / message_kind
--   - set REPLICA IDENTITY FULL (see Realtime note below)
--   - modify send_message
--
-- Tip preview concurrency (M4.5A):
--   send_message inserts the new tip row and updates conversations tip columns in
--   ONE transaction. update_message therefore:
--     1) locks conversations FOR UPDATE (same row send_message updates), then
--     2) refreshes last_message_preview only via UPDATE … WHERE NOT EXISTS
--        (newer by created_at/id keyset, including equal-timestamp ties).
--   While the edit holds the conversation lock, a concurrent send cannot commit a
--   newer tip (its conversations UPDATE waits). After EPQ / lock wait, the NOT
--   EXISTS predicate is rechecked so a committed newer tip always wins. A bare
--   pre-check without the row lock is NOT sufficient.
--
-- Realtime (M4.2 review):
--   messages is already in the Realtime publication; replica identity = default (PK).
--   Supabase docs require REPLICA IDENTITY FULL mainly for OLD-row delivery and
--   DELETE filters. UPDATE payloads include the full NEW row, and conversation_id
--   is immutable on edit, so conversation_id=eq.<id> filters remain viable without
--   FULL. Frontend UPDATE subscription is out of scope for M4.2.

-- ---------------------------------------------------------------------------
-- 1) Schema
-- ---------------------------------------------------------------------------
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS edited_at timestamptz NULL;

COMMENT ON COLUMN public.messages.edited_at IS
  'M4.2: set when sender edits a text message body via update_message. NULL = never edited.';

-- ---------------------------------------------------------------------------
-- 2) Client JSON — include edited_at (internal helper; not granted to clients)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dm_message_client_json(p_msg public.messages)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO public, pg_temp
AS $fn$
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
$fn$;

REVOKE ALL ON FUNCTION public.dm_message_client_json(public.messages)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.dm_message_client_json(public.messages) IS
  'Client message JSON shape including reply fields and edited_at (M4.2).';

-- ---------------------------------------------------------------------------
-- 3) update_message — sender-only text body edit
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_message(
  p_message_id uuid,
  p_body text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.update_message(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_message(uuid, text)
  TO authenticated;

COMMENT ON FUNCTION public.update_message(uuid, text) IS
  'M4.2/M4.5A: sender edits own text body; sets edited_at. Tip preview via conversations FOR UPDATE + keyset NOT EXISTS. No unread/push. Preserves id/created_at/reply metadata.';

-- ---------------------------------------------------------------------------
-- 4) list_messages — include edited_at (preserve reply/image/history/keyset)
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

REVOKE ALL ON FUNCTION public.list_messages(uuid, integer, timestamptz, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_messages(uuid, integer, timestamptz, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.list_messages(uuid, integer, timestamptz, uuid) IS
  'Newest-first keyset page; history_visible_after; image expiry; reply fields; edited_at (M4.2).';
