-- The sender can read their own Duo comment when the recipient is private and
-- ordinary DM mode stays denied. This does not write membership, grants,
-- unread counts, or notifications, and it does not change who can send.

CREATE OR REPLACE FUNCTION public.get_my_duo_comment(
  p_post_id uuid,
  p_other_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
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

REVOKE ALL ON FUNCTION public.get_my_duo_comment(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_duo_comment(uuid, uuid)
  TO authenticated;

COMMENT ON FUNCTION public.get_my_duo_comment(uuid, uuid) IS
  'Read the caller''s own Duo comment for one source post and one other user. A private recipient does not block that read when the caller is still an active member and can view the post. Does not create a conversation, restore membership, or grant DM access. Returns status sent, absent, or unavailable.';
