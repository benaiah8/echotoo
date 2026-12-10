-- Additive secure interfaces. Isolated database only.
-- Does not revoke users_are_blocked_pair or table SELECT.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.security_local_marker WHERE name = 'echotoo-security-local'
  ) THEN
    RAISE EXCEPTION 'refusing to run outside the isolated security database';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.viewer_block_status(p_target uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR p_target IS NULL OR p_target = auth.uid() THEN 'visible'
    WHEN EXISTS (
      SELECT 1
      FROM public.user_blocks ub
      WHERE ub.blocker_user_id = p_target
        AND ub.blocked_user_id = auth.uid()
    ) THEN 'hidden'
    ELSE 'visible'
  END;
$function$;

CREATE OR REPLACE FUNCTION public.profile_social_links(p_profile_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_private boolean;
  v_flag boolean;
  v_ig text;
  v_tt text;
  v_tg text;
BEGIN
  SELECT user_id,
         COALESCE(is_private, false),
         COALESCE(social_media_public, false),
         instagram_url,
         tiktok_url,
         telegram_url
  INTO v_owner, v_private, v_flag, v_ig, v_tt, v_tg
  FROM public.profiles
  WHERE id = p_profile_id
    AND deleted_at IS NULL;

  IF v_owner IS NULL THEN
    RETURN jsonb_build_object('instagram_url', NULL, 'tiktok_url', NULL, 'telegram_url', NULL);
  END IF;

  -- p_profile_id is profiles.id. The owner is profiles.user_id, compared with auth.uid().
  -- The owner always receives their own links, including a private profile
  -- whose social_media_public flag is false.
  IF v_uid IS NOT NULL AND v_uid = v_owner THEN
    RETURN jsonb_build_object(
      'instagram_url', v_ig,
      'tiktok_url', v_tt,
      'telegram_url', v_tg
    );
  END IF;

  IF v_uid IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.user_blocks ub
       WHERE ub.blocker_user_id = v_owner
         AND ub.blocked_user_id = v_uid
     ) THEN
    RETURN jsonb_build_object('instagram_url', NULL, 'tiktok_url', NULL, 'telegram_url', NULL);
  END IF;

  -- Public profiles show links. A private profile shows them only when
  -- social_media_public is true.
  IF v_private AND NOT v_flag THEN
    RETURN jsonb_build_object('instagram_url', NULL, 'tiktok_url', NULL, 'telegram_url', NULL);
  END IF;

  RETURN jsonb_build_object(
    'instagram_url', v_ig,
    'tiktok_url', v_tt,
    'telegram_url', v_tg
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_follow_list_with_profiles(p_profile_id uuid, p_mode text, p_viewer_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_users JSONB;
BEGIN
  -- Labels use the signed-in user only when the supplied id matches.
  -- Null and mismatched ids stay unlabeled. Membership is unchanged.
  IF auth.uid() IS NOT NULL
     AND p_viewer_user_id IS NOT NULL
     AND p_viewer_user_id = auth.uid() THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = auth.uid() AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  WITH follow_list AS (
    SELECT DISTINCT
      profile.id,
      profile.user_id,
      profile.username,
      profile.display_name,
      profile.avatar_url,
      follow_relationship.created_at as follow_created_at,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 'none'
        WHEN v_viewer_profile_id = profile.id THEN 'self'
        WHEN viewer_follows_target.follower_id IS NOT NULL AND viewer_follows_target.status = 'approved'
             AND target_follows_viewer.follower_id IS NOT NULL AND target_follows_viewer.status = 'approved'
        THEN 'friends'
        WHEN viewer_follows_target.follower_id IS NOT NULL AND viewer_follows_target.status = 'approved'
        THEN 'following'
        WHEN viewer_follows_target.follower_id IS NOT NULL AND viewer_follows_target.status = 'pending'
        THEN 'pending'
        ELSE 'none'
      END as viewer_follow_status
    FROM follows follow_relationship
    INNER JOIN profiles profile ON
      ((p_mode = 'followers' AND profile.id = follow_relationship.follower_id)
       OR (p_mode = 'following' AND profile.id = follow_relationship.following_id))
      AND profile.deleted_at IS NULL
    LEFT JOIN follows viewer_follows_target ON
      viewer_follows_target.follower_id = v_viewer_profile_id
      AND viewer_follows_target.following_id = profile.id
    LEFT JOIN follows target_follows_viewer ON
      target_follows_viewer.follower_id = profile.id
      AND target_follows_viewer.following_id = v_viewer_profile_id
    WHERE
      ((p_mode = 'followers' AND follow_relationship.following_id = p_profile_id)
       OR (p_mode = 'following' AND follow_relationship.follower_id = p_profile_id))
      AND follow_relationship.status = 'approved'
    ORDER BY follow_relationship.created_at DESC
    LIMIT p_limit
    OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', id,
      'user_id', user_id,
      'username', username,
      'display_name', display_name,
      'avatar_url', avatar_url,
      'viewer_follow_status', viewer_follow_status
    ) ORDER BY follow_created_at DESC
  )
  INTO v_users
  FROM follow_list;

  v_result := jsonb_build_object(
    'users', COALESCE(v_users, '[]'::jsonb),
    'count', jsonb_array_length(COALESCE(v_users, '[]'::jsonb))
  );

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.viewer_block_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.viewer_block_status(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.profile_social_links(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profile_social_links(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_follow_list_with_profiles(uuid, text, uuid, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_follow_list_with_profiles(uuid, text, uuid, integer, integer) TO anon, authenticated, service_role;

COMMIT;
