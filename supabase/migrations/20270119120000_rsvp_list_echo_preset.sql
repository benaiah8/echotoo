-- Local only. Do not apply without explicit approval.
--
-- Arch-5B.2a — Additive echo_preset on get_rsvp_list_with_profiles participant JSON.
--
-- Latest prior body: 20260816235025_activities_rsvp_can_view_post.sql
-- (no later Geographic rewrite of this function).
--
-- Preserves: args, jsonb return, SECURITY DEFINER, search_path, can_view_post
-- gate, profiles join, ordering by created_at DESC, status/timestamps, grants.

CREATE OR REPLACE FUNCTION public.get_rsvp_list_with_profiles(
  p_post_id uuid,
  p_viewer_user_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result JSONB;
  v_users JSONB;
  v_current_user_status TEXT;
BEGIN
  -- p_viewer_user_id is retained for call-site compatibility; identity uses auth.uid().
  IF p_post_id IS NULL OR NOT public.can_view_post(p_post_id) THEN
    RETURN jsonb_build_object(
      'users', '[]'::jsonb,
      'currentUserStatus', NULL
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'username', p.username,
        'display_name', p.display_name,
        'avatar_url', p.avatar_url,
        'echo_preset', p.echo_preset,
        'status', r.status,
        'created_at', r.created_at
      ) ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_users
  FROM rsvp_responses r
  INNER JOIN profiles p ON p.user_id = r.user_id AND p.deleted_at IS NULL
  WHERE r.post_id = p_post_id;

  IF auth.uid() IS NOT NULL THEN
    SELECT r.status
    INTO v_current_user_status
    FROM rsvp_responses r
    WHERE r.post_id = p_post_id
      AND r.user_id = auth.uid()
    LIMIT 1;
  END IF;

  v_result := jsonb_build_object(
    'users', COALESCE(v_users, '[]'::jsonb),
    'currentUserStatus', v_current_user_status
  );

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_rsvp_list_with_profiles(uuid, uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_rsvp_list_with_profiles(uuid, uuid)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.get_rsvp_list_with_profiles(uuid, uuid) IS
  'RSVP participant list with compact profile identity (avatar_url + echo_preset). Gated by can_view_post.';
