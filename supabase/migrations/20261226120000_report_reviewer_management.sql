-- Admin Management.
-- Adds a manager flag and manager-only grant/revoke RPCs.
-- Does not replace public.is_report_reviewer() and does not promote any row.
-- The first Admin Manager is a separate, explicit operation after this migration.

ALTER TABLE public.report_reviewers
  ADD COLUMN can_manage_reviewers boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.report_reviewers.can_manage_reviewers IS
  'Admin Manager flag. Default false. Grant never sets this true.';

-- ---------------------------------------------------------------------------
-- Manager helper. Zero arguments. Caller identity comes from auth.uid().
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.is_report_reviewer_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.report_reviewers rr
    WHERE rr.user_id = auth.uid()
      AND rr.can_manage_reviewers IS TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_report_reviewer_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_report_reviewer_manager() TO authenticated;

COMMENT ON FUNCTION public.is_report_reviewer_manager() IS
  'True only when auth.uid() has report_reviewers.can_manage_reviewers. Does not grant that flag.';

-- ---------------------------------------------------------------------------
-- Audit. No client table privileges. Managers read it through the list RPC.
-- No foreign keys: deleting an auth user must not erase the history.
-- ---------------------------------------------------------------------------
CREATE TABLE public.report_reviewer_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text NOT NULL,
  actor_user_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_reviewer_audit_action_check CHECK (action = ANY (ARRAY['grant'::text, 'revoke'::text]))
);

CREATE INDEX report_reviewer_audit_created_at_idx
  ON public.report_reviewer_audit (created_at DESC, id DESC);

ALTER TABLE public.report_reviewer_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.report_reviewer_audit FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.report_reviewer_audit IS
  'Grant and revoke history for report_reviewers. Inserts come only from the manager RPCs.';

-- ---------------------------------------------------------------------------
-- Shared authorization for the management RPCs.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.list_report_reviewers()
RETURNS TABLE (
  user_id uuid,
  username text,
  display_name text,
  can_manage_reviewers boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT
    rr.user_id,
    pr.username,
    pr.display_name,
    rr.can_manage_reviewers,
    rr.created_at
  FROM public.report_reviewers rr
  LEFT JOIN public.profiles pr
    ON pr.user_id = rr.user_id
  ORDER BY rr.can_manage_reviewers DESC, pr.username ASC NULLS LAST, rr.user_id ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_report_reviewers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_report_reviewers() TO authenticated;

COMMENT ON FUNCTION public.list_report_reviewers() IS
  'Manager-only administrator list. Profile name and username only.';

CREATE FUNCTION public.search_profiles_for_reviewer_grant(p_username text)
RETURNS TABLE (
  user_id uuid,
  username text,
  display_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_raw text;
  v_pattern text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_raw := btrim(p_username);
  IF v_raw IS NULL OR char_length(v_raw) < 2 THEN
    RETURN;
  END IF;

  -- Escape \, %, and _ before the prefix wildcard. ESCAPE is one backslash.
  v_pattern := lower(v_raw);
  v_pattern := replace(v_pattern, E'\\', E'\\\\');
  v_pattern := replace(v_pattern, '%', E'\\%');
  v_pattern := replace(v_pattern, '_', E'\\_');
  v_pattern := v_pattern || '%';

  RETURN QUERY
  SELECT pr.user_id, pr.username, pr.display_name
  FROM public.profiles pr
  WHERE pr.deleted_at IS NULL
    AND pr.username IS NOT NULL
    AND lower(pr.username) LIKE v_pattern ESCAPE E'\\'
  ORDER BY lower(pr.username) ASC, pr.user_id ASC
  LIMIT 8;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_profiles_for_reviewer_grant(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles_for_reviewer_grant(text) TO authenticated;

COMMENT ON FUNCTION public.search_profiles_for_reviewer_grant(text) IS
  'Manager-only username prefix search of active profiles. At most 8 rows.';

CREATE FUNCTION public.grant_report_reviewer(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_inserted uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing user';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_user_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  -- Same lock as revoke so a grant cannot race a last-admin check.
  PERFORM pg_advisory_xact_lock(872341);

  -- Re-check after the lock. A manager revoked while waiting must not grant.
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  INSERT INTO public.report_reviewers (user_id, can_manage_reviewers)
  VALUES (p_user_id, false)
  ON CONFLICT (user_id) DO NOTHING
  RETURNING report_reviewers.user_id INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'status', 'already_administrator');
  END IF;

  INSERT INTO public.report_reviewer_audit (action, actor_user_id, target_user_id)
  VALUES ('grant', v_actor, p_user_id);

  RETURN jsonb_build_object('ok', true, 'status', 'granted');
END;
$function$;

REVOKE ALL ON FUNCTION public.grant_report_reviewer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_report_reviewer(uuid) TO authenticated;

COMMENT ON FUNCTION public.grant_report_reviewer(uuid) IS
  'Manager-only. Inserts a regular administrator with can_manage_reviewers false. Duplicate insert does not audit.';

CREATE FUNCTION public.revoke_report_reviewer(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_flag boolean;
  v_admins integer;
  v_managers integer;
  v_deleted uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing user';
  END IF;

  PERFORM pg_advisory_xact_lock(872341);

  -- Re-check after the lock. A manager revoked while waiting must not revoke.
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT rr.can_manage_reviewers
  INTO v_flag
  FROM public.report_reviewers rr
  WHERE rr.user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 'not_administrator');
  END IF;

  SELECT COUNT(*)::integer,
         COUNT(*) FILTER (WHERE rr.can_manage_reviewers)::integer
  INTO v_admins, v_managers
  FROM public.report_reviewers rr;

  IF v_admins <= 1 THEN
    RAISE EXCEPTION 'Last administrator';
  END IF;

  IF v_flag IS TRUE AND v_managers <= 1 THEN
    RAISE EXCEPTION 'Last admin manager';
  END IF;

  DELETE FROM public.report_reviewers rr
  WHERE rr.user_id = p_user_id
  RETURNING rr.user_id INTO v_deleted;

  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  INSERT INTO public.report_reviewer_audit (action, actor_user_id, target_user_id)
  VALUES ('revoke', v_actor, p_user_id);

  RETURN jsonb_build_object('ok', true, 'status', 'revoked');
END;
$function$;

REVOKE ALL ON FUNCTION public.revoke_report_reviewer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_report_reviewer(uuid) TO authenticated;

COMMENT ON FUNCTION public.revoke_report_reviewer(uuid) IS
  'Manager-only. Refuses to remove the last administrator or the last Admin Manager. A revoked JWT keeps ordinary app access; reviewer checks fail on the next call.';

CREATE FUNCTION public.list_report_reviewer_audit(p_limit integer)
RETURNS TABLE (
  id uuid,
  action text,
  actor_user_id uuid,
  target_user_id uuid,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_limit integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_report_reviewer_manager() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 50);

  RETURN QUERY
  SELECT a.id, a.action, a.actor_user_id, a.target_user_id, a.created_at
  FROM public.report_reviewer_audit a
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_report_reviewer_audit(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_report_reviewer_audit(integer) TO authenticated;

COMMENT ON FUNCTION public.list_report_reviewer_audit(integer) IS
  'Manager-only grant/revoke history. At most 50 rows.';
