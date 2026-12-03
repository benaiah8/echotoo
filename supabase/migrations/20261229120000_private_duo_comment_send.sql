-- One Duo comment to the owner of an eligible active pair_up, including a
-- private creator. Does not change get_or_create_direct_conversation,
-- send_shared_post_message, profile privacy, or ordinary Share.
-- A departed member is not rejoined. The same client_message_id returns the
-- stored Duo comment only when the recipient, post, and origin match.
--
-- send_shared_post_message cannot be reused for this case. It raises
-- DM_DIRECT_ACCESS_DENIED before the Duo check. A temporary access grant would
-- make the private recipient generally messageable. This function authorizes
-- the one send, then inserts the same origin-duo shared_post and calls the
-- existing enqueue_dm_push_outbox_for_message helper. A later RAISE aborts the
-- transaction, so a failed send does not keep a conversation created here.
-- It does not write dm_direct_access_grants or pair-up interest.

CREATE OR REPLACE FUNCTION public.send_duo_comment(
  p_recipient_user_id uuid,
  p_source_post_id uuid,
  p_note text,
  p_client_message_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_note text;
  v_low uuid;
  v_high uuid;
  v_conv_id uuid;
  v_created boolean := false;
  v_mode text;
  v_recipient_private boolean := false;
  v_post_type text;
  v_snapshot jsonb;
  v_msg public.messages%ROWTYPE;
  v_inserted boolean := false;
  v_inbox_preview text;
  v_push_preview text;
  v_constraint text;
  v_push_secret text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_recipient_user_id IS NULL
     OR p_source_post_id IS NULL
     OR p_client_message_id IS NULL THEN
    RAISE EXCEPTION 'Missing recipient, post, or client_message_id';
  END IF;

  IF p_recipient_user_id = v_me THEN
    RAISE EXCEPTION 'Cannot message this user';
  END IF;

  v_note := btrim(COALESCE(p_note, ''));
  IF char_length(v_note) > 200 THEN
    RAISE EXCEPTION 'Note is too long';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_recipient_user_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF public.users_are_blocked_pair(v_me, p_recipient_user_id) THEN
    RAISE EXCEPTION 'Cannot message this user';
  END IF;

  -- Same Discover gate the candidate list uses for the viewer and the creator.
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
      AND pr.p2p_discover_enabled IS TRUE
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_recipient_user_id
      AND pr.deleted_at IS NULL
      AND pr.p2p_discover_enabled IS TRUE
  ) THEN
    RAISE EXCEPTION 'DUO_COMMENT_NOT_AVAILABLE';
  END IF;

  -- Active, unexpired opportunity owned by the recipient. No interest write.
  IF NOT EXISTS (
    SELECT 1
    FROM public.social_opportunities o
    WHERE o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.creator_id = p_recipient_user_id
      AND o.source_post_id = p_source_post_id
      AND o.discoverable_until > now()
  ) THEN
    RAISE EXCEPTION 'DUO_COMMENT_NOT_AVAILABLE';
  END IF;

  IF NOT public.people_source_is_eligible(p_source_post_id) THEN
    RAISE EXCEPTION 'DUO_COMMENT_NOT_AVAILABLE';
  END IF;

  IF NOT public.can_view_post_as(v_me, p_source_post_id)
     OR NOT public.can_view_post_as(p_recipient_user_id, p_source_post_id) THEN
    RAISE EXCEPTION 'DUO_COMMENT_NOT_AVAILABLE';
  END IF;

  SELECT p.type::text
  INTO v_post_type
  FROM public.posts p
  WHERE p.id = p_source_post_id;

  IF v_post_type IS DISTINCT FROM 'hangout' THEN
    RAISE EXCEPTION 'DUO_COMMENT_NOT_AVAILABLE';
  END IF;

  IF v_me < p_recipient_user_id THEN
    v_low := v_me;
    v_high := p_recipient_user_id;
  ELSE
    v_low := p_recipient_user_id;
    v_high := v_me;
  END IF;

  SELECT c.id
  INTO v_conv_id
  FROM public.conversations c
  WHERE c.kind = 'direct'
    AND c.direct_user_low = v_low
    AND c.direct_user_high = v_high;

  -- Authorization is complete. A new conversation and its message commit together.
  -- An existing departed member is not written back to active.
  IF v_conv_id IS NULL THEN
    INSERT INTO public.conversations (
      kind,
      created_by,
      direct_user_low,
      direct_user_high
    )
    VALUES ('direct', v_me, v_low, v_high)
    ON CONFLICT (direct_user_low, direct_user_high) DO NOTHING
    RETURNING id INTO v_conv_id;

    IF v_conv_id IS NOT NULL THEN
      v_created := true;
      INSERT INTO public.conversation_members (conversation_id, user_id)
      VALUES
        (v_conv_id, v_me),
        (v_conv_id, p_recipient_user_id);
    ELSE
      SELECT c.id
      INTO v_conv_id
      FROM public.conversations c
      WHERE c.kind = 'direct'
        AND c.direct_user_low = v_low
        AND c.direct_user_high = v_high;
    END IF;
  END IF;

  IF v_conv_id IS NULL THEN
    RAISE EXCEPTION 'Failed to resolve direct conversation';
  END IF;

  IF NOT v_created THEN
    SELECT m.*
    INTO v_msg
    FROM public.messages m
    WHERE m.conversation_id = v_conv_id
      AND m.sender_user_id = v_me
      AND m.client_message_id = p_client_message_id
      AND m.message_kind = 'shared_post'
      AND m.reference_type = 'post'
      AND m.reference_id = p_source_post_id
      AND m.reference_snapshot->>'origin' = 'duo';

    IF FOUND THEN
      RETURN jsonb_build_object(
        'message', jsonb_build_object(
          'id', v_msg.id,
          'conversation_id', v_msg.conversation_id,
          'sender_user_id', v_msg.sender_user_id,
          'body', v_msg.body,
          'client_message_id', v_msg.client_message_id,
          'created_at', v_msg.created_at,
          'message_kind', v_msg.message_kind,
          'reference_type', v_msg.reference_type,
          'reference_id', v_msg.reference_id,
          'reference_snapshot', v_msg.reference_snapshot
        ),
        'created', false,
        'conversation_created', false
      );
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE m.conversation_id = v_conv_id
        AND m.sender_user_id = v_me
        AND m.client_message_id = p_client_message_id
    ) THEN
      RAISE EXCEPTION 'client_message_id does not match this Duo comment';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.conversation_members cm
      WHERE cm.conversation_id = v_conv_id
        AND cm.user_id IN (v_me, p_recipient_user_id)
        AND cm.left_at IS NOT NULL
    ) OR (
      SELECT count(*)
      FROM public.conversation_members cm
      WHERE cm.conversation_id = v_conv_id
        AND cm.user_id IN (v_me, p_recipient_user_id)
        AND cm.left_at IS NULL
    ) < 2 THEN
      RAISE EXCEPTION 'DUO_COMMENT_NOT_AVAILABLE';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE m.conversation_id = v_conv_id
        AND m.sender_user_id = v_me
        AND m.message_kind = 'shared_post'
        AND m.reference_type = 'post'
        AND m.reference_id = p_source_post_id
        AND m.reference_snapshot->>'origin' = 'duo'
    ) THEN
      RAISE EXCEPTION 'DUO_COMMENT_ALREADY_SENT';
    END IF;
  END IF;

  SELECT COALESCE(pr.is_private, false)
  INTO v_recipient_private
  FROM public.profiles pr
  WHERE pr.user_id = p_recipient_user_id
    AND pr.deleted_at IS NULL;

  v_mode := public.dm_direct_access_mode(v_me, p_recipient_user_id, v_conv_id);

  IF v_mode = 'denied' AND NOT COALESCE(v_recipient_private, false) THEN
    RAISE EXCEPTION 'DM_DIRECT_ACCESS_DENIED';
  ELSIF v_mode = 'request' THEN
    PERFORM public.dm_direct_assert_can_send_new(v_conv_id, v_me, p_recipient_user_id);
  END IF;

  v_snapshot := jsonb_build_object(
    'v', 1,
    'post_type', v_post_type,
    'origin', 'duo'
  );

  BEGIN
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
      v_conv_id,
      v_me,
      v_note,
      p_client_message_id,
      'shared_post',
      'post',
      p_source_post_id,
      v_snapshot
    )
    ON CONFLICT (conversation_id, sender_user_id, client_message_id) DO NOTHING
    RETURNING * INTO v_msg;

    IF FOUND THEN
      v_inserted := true;
    END IF;
  EXCEPTION
    WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint = 'messages_duo_comment_per_post_uniq' THEN
        RAISE EXCEPTION 'DUO_COMMENT_ALREADY_SENT';
      END IF;
      RAISE;
  END;

  IF NOT v_inserted THEN
    SELECT m.*
    INTO v_msg
    FROM public.messages m
    WHERE m.conversation_id = v_conv_id
      AND m.sender_user_id = v_me
      AND m.client_message_id = p_client_message_id
      AND m.message_kind = 'shared_post'
      AND m.reference_type = 'post'
      AND m.reference_id = p_source_post_id
      AND m.reference_snapshot->>'origin' = 'duo';

    IF v_msg.id IS NULL THEN
      RAISE EXCEPTION 'client_message_id does not match this Duo comment';
    END IF;
  END IF;

  IF v_inserted THEN
    v_push_preview := 'Sent you a Duo comment';
    IF length(v_note) > 0 THEN
      v_inbox_preview := left('Duo comment · ' || v_note, 200);
    ELSE
      v_inbox_preview := 'Duo comment';
    END IF;

    UPDATE public.conversations c
    SET
      last_message_at = v_msg.created_at,
      last_message_preview = v_inbox_preview,
      last_message_sender_id = v_me,
      updated_at = now()
    WHERE c.id = v_conv_id
      AND (
        c.last_message_at IS NULL
        OR c.last_message_at <= v_msg.created_at
      );

    UPDATE public.conversation_members m
    SET inbox_hidden_at = NULL
    WHERE m.conversation_id = v_conv_id
      AND m.left_at IS NULL
      AND m.inbox_hidden_at IS NOT NULL;

    UPDATE public.conversation_members m
    SET unread_count = m.unread_count + 1
    WHERE m.conversation_id = v_conv_id
      AND m.user_id <> v_me
      AND m.left_at IS NULL;

    BEGIN
      PERFORM public.enqueue_dm_push_outbox_for_message(
        v_msg.id,
        v_conv_id,
        v_me,
        v_push_preview,
        'direct',
        NULL
      );
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'dm_push_outbox enqueue failed for conversation %: %',
          v_conv_id,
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
          'dm_push drain kick failed for conversation %: %',
          v_conv_id,
          SQLERRM;
    END;
  END IF;

  RETURN jsonb_build_object(
    'message', jsonb_build_object(
      'id', v_msg.id,
      'conversation_id', v_msg.conversation_id,
      'sender_user_id', v_msg.sender_user_id,
      'body', v_msg.body,
      'client_message_id', v_msg.client_message_id,
      'created_at', v_msg.created_at,
      'message_kind', v_msg.message_kind,
      'reference_type', v_msg.reference_type,
      'reference_id', v_msg.reference_id,
      'reference_snapshot', v_msg.reference_snapshot
    ),
    'created', v_inserted,
    'conversation_created', v_created
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.send_duo_comment(uuid, uuid, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_duo_comment(uuid, uuid, text, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.send_duo_comment(uuid, uuid, text, uuid) IS
  'One Duo comment on the recipient''s active eligible pair_up. Private creators are allowed for this send only. Does not grant DM access, connect, or express interest.';
