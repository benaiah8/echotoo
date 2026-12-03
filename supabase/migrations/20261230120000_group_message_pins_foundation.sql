-- M6.2 — Group message pinning (database foundation)
-- Additive only. LOCAL migration — do not apply until post-M6.3 pre-deploy review.
--
-- Adds:
--   - UNIQUE (id, conversation_id) on public.messages (composite FK target)
--   - public.conversation_message_pins
--   - public.pin_group_message(uuid, uuid) SECURITY DEFINER
--   - public.unpin_group_message(uuid, uuid) SECURITY DEFINER
--   - public.list_group_message_pins(uuid) SECURITY DEFINER
--
-- Does NOT:
--   - modify send_message / update_message / reply / image RPCs
--   - grant client INSERT/UPDATE/DELETE (or SELECT) on pins
--   - bump unread counts or enqueue push
--   - alter message body / sender / created_at / reply metadata
--   - pin direct conversations
--   - add conversation_message_pins to supabase_realtime (see Realtime note)
--
-- Cross-conversation integrity:
--   Pins reference messages via FOREIGN KEY (message_id, conversation_id)
--   → messages (id, conversation_id). A bare FK to messages(id) alone is
--   insufficient; the composite FK rejects cross-conversation pin rows.
--
-- Five-pin concurrency (M6.2):
--   pin_group_message locks conversations FOR UPDATE (same row send_message /
--   update_message / dissolve touch) BEFORE counting pins and inserting.
--   A concurrent sixth pin waits on the conversation lock, then re-counts.
--   An unlocked COUNT + INSERT is NOT sufficient. Duplicate pins are
--   ON CONFLICT DO NOTHING (idempotent) after the lock.
--
-- Realtime (M6.2 review):
--   Do NOT publish conversation_message_pins yet. Client SELECT is revoked
--   (DEFINER RPCs only). Publishing without a history_visible_after-aware
--   SELECT policy would either deliver no events or leak pin metadata for
--   messages outside a member's visibility window. list_group_message_pins
--   remains the visibility-enforcing read path. Frontend subscriptions are
--   out of scope for M6.2.

-- ---------------------------------------------------------------------------
-- 1) Composite uniqueness on messages (FK target only; id remains PK)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'messages_id_conversation_id_key'
      AND conrelid = 'public.messages'::regclass
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_id_conversation_id_key
      UNIQUE (id, conversation_id);
  END IF;
END $$;

COMMENT ON CONSTRAINT messages_id_conversation_id_key ON public.messages IS
  'M6.2: enables conversation_message_pins composite FK so pin.conversation_id must match message.conversation_id.';

-- ---------------------------------------------------------------------------
-- 2) Pin table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversation_message_pins (
  conversation_id uuid NOT NULL
    REFERENCES public.conversations (id)
    ON DELETE CASCADE,
  message_id uuid NOT NULL,
  pinned_by uuid NOT NULL
    REFERENCES auth.users (id)
    ON DELETE CASCADE,
  pinned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, message_id),
  CONSTRAINT conversation_message_pins_message_same_conversation_fkey
    FOREIGN KEY (message_id, conversation_id)
    REFERENCES public.messages (id, conversation_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS conversation_message_pins_conversation_pinned_at_idx
  ON public.conversation_message_pins (conversation_id, pinned_at DESC, message_id DESC);

ALTER TABLE public.conversation_message_pins ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.conversation_message_pins
  FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.conversation_message_pins IS
  'M6.2: group-only message pins (max 5 enforced in pin_group_message). Writes via SECURITY DEFINER RPCs only. No client grants.';

COMMENT ON COLUMN public.conversation_message_pins.pinned_by IS
  'Admin user_id who created (or last idempotent re-asserted) the pin.';

-- ---------------------------------------------------------------------------
-- 3) pin_group_message — active group admin; max 5; idempotent
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pin_group_message(
  p_conversation_id uuid,
  p_message_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.pin_group_message(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pin_group_message(uuid, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.pin_group_message(uuid, uuid) IS
  'M6.2: active group admin pins an eligible message (text/image/shared_post). Max 5 via conversations FOR UPDATE + count. Idempotent. No unread/push. Does not modify the message row.';

-- ---------------------------------------------------------------------------
-- 4) unpin_group_message — active group admin; missing pin is safe no-op
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.unpin_group_message(
  p_conversation_id uuid,
  p_message_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.unpin_group_message(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unpin_group_message(uuid, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.unpin_group_message(uuid, uuid) IS
  'M6.2: active group admin removes a pin. Missing pin is a safe no-op. No message mutation, unread, or push.';

-- ---------------------------------------------------------------------------
-- 5) list_group_message_pins — active member; history visibility; safe preview
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_group_message_pins(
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

REVOKE ALL ON FUNCTION public.list_group_message_pins(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_group_message_pins(uuid)
  TO authenticated;

COMMENT ON FUNCTION public.list_group_message_pins(uuid) IS
  'M6.2: active group member lists up to 5 pins with safe previews. Enforces history_visible_after. No Storage paths. Order: pinned_at DESC, message_id DESC.';
