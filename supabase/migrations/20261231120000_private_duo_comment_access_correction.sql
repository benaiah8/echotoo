-- Duo-origin messages stay in history, previews, unread counts, and the
-- one-comment unique index. They do not by themselves open an in-flight
-- request. Mutual replies, follows, grants, blocks, and ordinary messages
-- keep the checks from 20261127120000_dm_image_messages.sql.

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

REVOKE ALL ON FUNCTION public.dm_direct_access_mode(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.dm_direct_access_mode(uuid, uuid, uuid) IS
  'Private: canonical direct DM access mode denied|request|full. A Duo-origin message does not open an in-flight request. Ordinary messages, mutual replies, follows, and grants are unchanged.';
