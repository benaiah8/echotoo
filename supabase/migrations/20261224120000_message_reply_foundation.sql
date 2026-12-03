-- M3.2 — Reply-to-message database foundation (DM + group).
-- Local migration only. Do not apply via supabase db push from divergent history
-- without a reviewed production deploy plan.
--
-- Adds reply_to_message_id + server-built reply_snapshot.
-- Does NOT reuse reference_* (typed cards). Does NOT change message_kind.
-- Extends send_message with optional p_reply_to_message_id (DEFAULT NULL)
-- via DROP of the 3-arg identity + CREATE of 4-arg with default (no ambiguous overload).

-- ---------------------------------------------------------------------------
-- 1) Additive columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid NULL,
  ADD COLUMN IF NOT EXISTS reply_snapshot jsonb NULL;

COMMENT ON COLUMN public.messages.reply_to_message_id IS
  'Optional parent message in the same conversation. Cleared on parent delete; snapshot may remain.';
COMMENT ON COLUMN public.messages.reply_snapshot IS
  'Server-built bounded quote {v, message_id, sender_user_id, message_kind, body_excerpt?, attachment_label?}. Never client-authored.';

-- Same-table FK: ON DELETE SET NULL preserves quote UX after parent removal.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'messages_reply_to_message_id_fkey'
      AND conrelid = 'public.messages'::regclass
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_reply_to_message_id_fkey
      FOREIGN KEY (reply_to_message_id)
      REFERENCES public.messages (id)
      ON DELETE SET NULL;
  END IF;
END
$$;

-- reply_to requires a snapshot object. Snapshot may outlive reply_to after SET NULL.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'messages_reply_to_requires_snapshot_check'
      AND conrelid = 'public.messages'::regclass
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_reply_to_requires_snapshot_check
      CHECK (
        reply_to_message_id IS NULL
        OR (
          reply_snapshot IS NOT NULL
          AND jsonb_typeof(reply_snapshot) = 'object'
          AND COALESCE(reply_snapshot ->> 'v', '') = '1'
        )
      );
  END IF;
END
$$;

-- messages_kind_shape_check is unchanged (reference_* still typed-card only).

-- ---------------------------------------------------------------------------
-- 2) Server-built snapshot helper (not granted to clients)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.build_message_reply_snapshot(
  p_target public.messages
)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO public, pg_temp
AS $fn$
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
$fn$;

REVOKE ALL ON FUNCTION public.build_message_reply_snapshot(public.messages)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.build_message_reply_snapshot(public.messages) IS
  'M3.2: bounded reply quote from a messages row. Unicode-safe left(). No storage paths.';

-- Client-facing message JSON (send_message return). Not granted to clients.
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
  'M3.2: send_message return payload shape including reply fields.';

-- ---------------------------------------------------------------------------
-- 3) send_message — drop 3-arg identity, create 4-arg with DEFAULT NULL
--    Existing named/positional 3-arg callers remain valid via the default.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.send_message(uuid, text, uuid);

CREATE OR REPLACE FUNCTION public.send_message(
  p_conversation_id uuid,
  p_body text,
  p_client_message_id uuid,
  p_reply_to_message_id uuid DEFAULT NULL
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
  v_kind text;
  v_low uuid;
  v_high uuid;
  v_other uuid;
  v_group_name text;
  v_msg public.messages%ROWTYPE;
  v_inserted boolean := false;
  v_mode text;
  v_push_secret text;
  v_history_visible_after timestamptz;
  v_reply_id uuid := p_reply_to_message_id;
  v_reply_target public.messages%ROWTYPE;
  v_reply_snapshot jsonb := NULL;
  v_target_exists boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_conversation_id IS NULL OR p_client_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing conversation or client_message_id';
  END IF;

  v_body := btrim(COALESCE(p_body, ''));
  IF length(v_body) = 0 THEN
    RAISE EXCEPTION 'Message body is empty';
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

  SELECT c.kind, c.direct_user_low, c.direct_user_high, c.title
  INTO v_kind, v_low, v_high, v_group_name
  FROM public.conversations c
  WHERE c.id = p_conversation_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Conversation not found';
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
  END IF;

  -- Idempotent short-circuit before mutable gates / reply validation.
  -- Retries with the same client_message_id must not create a second row.
  SELECT m.*
  INTO v_msg
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_user_id = v_me
    AND m.client_message_id = p_client_message_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'message', public.dm_message_client_json(v_msg),
      'created', false
    );
  END IF;

  -- Resolve reply target (optional). Snapshot is server-built only.
  IF v_reply_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.messages t WHERE t.id = v_reply_id
    )
    INTO v_target_exists;

    IF NOT v_target_exists THEN
      RAISE EXCEPTION 'Reply target not found';
    END IF;

    SELECT t.*
    INTO v_reply_target
    FROM public.messages t
    WHERE t.id = v_reply_id
      AND t.conversation_id = p_conversation_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Reply target must belong to the same conversation';
    END IF;

    -- Sender must be able to see the target under history_visible_after.
    IF v_history_visible_after IS NOT NULL
       AND v_reply_target.created_at < v_history_visible_after THEN
      RAISE EXCEPTION 'Reply target not visible';
    END IF;

    v_reply_snapshot := public.build_message_reply_snapshot(v_reply_target);
  END IF;

  IF v_kind = 'direct' THEN
    IF public.users_are_blocked_pair(v_me, v_other) THEN
      RAISE EXCEPTION 'Cannot message this user';
    END IF;

    v_mode := public.dm_direct_access_mode(v_me, v_other, p_conversation_id);

    IF v_mode = 'denied' THEN
      RAISE EXCEPTION 'DM_DIRECT_ACCESS_DENIED';
    ELSIF v_mode = 'request' THEN
      PERFORM public.dm_direct_assert_can_send_new(
        p_conversation_id,
        v_me,
        v_other
      );
    END IF;
  END IF;

  INSERT INTO public.messages (
    conversation_id,
    sender_user_id,
    body,
    client_message_id,
    reply_to_message_id,
    reply_snapshot
  )
  VALUES (
    p_conversation_id,
    v_me,
    v_body,
    p_client_message_id,
    v_reply_id,
    v_reply_snapshot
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
      AND m.sender_user_id = v_me
      AND m.client_message_id = p_client_message_id;

    IF v_msg.id IS NULL THEN
      RAISE EXCEPTION 'Failed to resolve message after conflict';
    END IF;
  END IF;

  IF v_inserted THEN
    v_preview := left(v_body, 200);

    UPDATE public.conversations c
    SET
      last_message_at = v_msg.created_at,
      last_message_preview = v_preview,
      last_message_sender_id = v_me,
      updated_at = now()
    WHERE c.id = p_conversation_id
      AND (
        c.last_message_at IS NULL
        OR c.last_message_at <= v_msg.created_at
      );

    IF v_kind IN ('direct', 'group') THEN
      UPDATE public.conversation_members m
      SET inbox_hidden_at = NULL
      WHERE m.conversation_id = p_conversation_id
        AND m.left_at IS NULL
        AND m.inbox_hidden_at IS NOT NULL;
    END IF;

    UPDATE public.conversation_members m
    SET unread_count = m.unread_count + 1
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id <> v_me
      AND m.left_at IS NULL;

    BEGIN
      PERFORM public.enqueue_dm_push_outbox_for_message(
        v_msg.id,
        p_conversation_id,
        v_me,
        v_preview,
        v_kind,
        v_group_name
      );
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'dm_push_outbox enqueue failed for conversation %: %',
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
      ELSE
        RAISE WARNING
          'dm_push drain kick skipped for conversation %: internal_push_secret missing',
          p_conversation_id;
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'dm_push drain kick failed for conversation %: %',
          p_conversation_id,
          SQLERRM;
    END;
  END IF;

  RETURN jsonb_build_object(
    'message', public.dm_message_client_json(v_msg),
    'created', v_inserted
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.send_message(uuid, text, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_message(uuid, text, uuid, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.send_message(uuid, text, uuid, uuid) IS
  'Send text (DM/group). Optional p_reply_to_message_id: same-conversation, history-visible target; server-built reply_snapshot. 3-arg callers use DEFAULT NULL.';

-- ---------------------------------------------------------------------------
-- 4) list_messages — include reply columns (no N+1 parent fetch)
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
  'Newest-first keyset page; history_visible_after; image expiry; reply_to_message_id + reply_snapshot (no parent N+1).';
