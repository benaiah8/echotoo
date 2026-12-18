-- Local only. Do not apply without explicit approval.
-- Phase C6B: Duo initiation mutations require C6A qualifying profile photo.
-- Bodies derived from live production-schema join_pair_up / express_pair_up_interest.
-- Does NOT redefine connect_* wrappers (they call these helpers in-transaction).
-- Does NOT change leave/withdraw/complete/accept/report RPCs.

-- ---------------------------------------------------------------------------
-- join_pair_up
-- Photo assert runs only when creating a NEW active Pair Up (after idempotent
-- early return for an already-active own window).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_pair_up(
  p_source_post_id uuid,
  p_description text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
  v_description text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF p_source_post_id IS NULL THEN
    RAISE EXCEPTION 'Missing source post';
  END IF;

  IF NOT public.people_source_is_eligible(p_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  v_description := NULLIF(btrim(p_description), '');

  SELECT *
  INTO v_row
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = p_source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  -- Idempotent: already-active own Pair Up — no photo required.
  IF FOUND THEN
    RETURN jsonb_build_object(
      'opportunity', jsonb_build_object(
        'id', v_row.id,
        'source_post_id', v_row.source_post_id,
        'status', v_row.status,
        'description', v_row.description,
        'discoverable_until', v_row.discoverable_until,
        'created_at', v_row.created_at
      )
    );
  END IF;

  -- New pool join requires a qualifying uploaded profile photo (C6A).
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();

  UPDATE public.social_opportunities
  SET status = 'expired',
      closed_at = now()
  WHERE creator_id = v_me
    AND source_post_id = p_source_post_id
    AND kind = 'pair_up'
    AND status = 'active'
    AND discoverable_until <= now();

  BEGIN
    INSERT INTO public.social_opportunities (
      kind,
      source_post_id,
      creator_id,
      status,
      description,
      discoverable_until
    )
    VALUES (
      'pair_up',
      p_source_post_id,
      v_me,
      'active',
      v_description,
      now() + interval '14 days'
    )
    RETURNING * INTO v_row;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT *
      INTO v_row
      FROM public.social_opportunities o
      WHERE o.creator_id = v_me
        AND o.source_post_id = p_source_post_id
        AND o.kind = 'pair_up'
        AND o.status = 'active'
        AND o.discoverable_until > now()
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE;
      END IF;
  END;

  RETURN jsonb_build_object(
    'opportunity', jsonb_build_object(
      'id', v_row.id,
      'source_post_id', v_row.source_post_id,
      'status', v_row.status,
      'description', v_row.description,
      'discoverable_until', v_row.discoverable_until,
      'created_at', v_row.created_at
    )
  );
END;
$function$;

ALTER FUNCTION public.join_pair_up(uuid, text) OWNER TO postgres;

COMMENT ON FUNCTION public.join_pair_up(uuid, text) IS
  'Join or refresh an active Pair Up discovery window for auth.uid() + source. New inserts require require_viewer_qualifying_uploaded_profile_photo(); already-active idempotent returns do not.';

REVOKE ALL ON FUNCTION public.join_pair_up(uuid, text) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.join_pair_up(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- express_pair_up_interest
-- Existing interest returns idempotently without photo.
-- First new interest insert requires C6A photo (pool membership alone is not enough).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.express_pair_up_interest(
  p_to_opportunity_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_from public.social_opportunities%ROWTYPE;
  v_from_id uuid;
  v_to_id uuid;
  v_matched boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = p_to_opportunity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target opportunity not found';
  END IF;

  IF v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_to.creator_id = v_me THEN
    RAISE EXCEPTION 'Cannot express interest in yourself';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_to.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.creator_id = v_me
    AND o.source_post_id = v_to.source_post_id
    AND o.kind = 'pair_up'
    AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not in pool';
  END IF;

  IF NOT public.people_source_is_eligible(v_to.source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;

  IF public.users_are_blocked_pair(v_me, v_to.creator_id) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  v_from_id := v_from.id;
  v_to_id := v_to.id;

  PERFORM o.id
  FROM public.social_opportunities o
  WHERE o.id IN (v_from_id, v_to_id)
  ORDER BY o.id
  FOR UPDATE;

  SELECT *
  INTO v_from
  FROM public.social_opportunities o
  WHERE o.id = v_from_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  SELECT *
  INTO v_to
  FROM public.social_opportunities o
  WHERE o.id = v_to_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF v_from.kind <> 'pair_up'
     OR v_from.status <> 'active'
     OR v_from.discoverable_until <= now()
     OR v_from.creator_id <> v_me
     OR v_to.kind <> 'pair_up'
     OR v_to.status <> 'active'
     OR v_to.discoverable_until <= now()
     OR v_from.source_post_id <> v_to.source_post_id
     OR NOT public.people_source_is_eligible(v_to.source_post_id)
     OR public.users_are_blocked_pair(v_me, v_to.creator_id) THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_to.creator_id
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  -- Idempotent: existing outgoing interest — no photo required, no new write.
  IF EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_from_id
      AND i.to_opportunity_id = v_to_id
  ) THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.social_opportunity_interests i
      WHERE i.from_opportunity_id = v_to_id
        AND i.to_opportunity_id = v_from_id
    )
    INTO v_matched;

    RETURN jsonb_build_object(
      'from_opportunity_id', v_from_id,
      'to_opportunity_id', v_to_id,
      'matched', v_matched
    );
  END IF;

  -- New interest requires a qualifying uploaded profile photo (C6A).
  -- Active Pair Up membership alone does not bypass this.
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();

  BEGIN
    INSERT INTO public.social_opportunity_interests (
      from_opportunity_id,
      to_opportunity_id
    )
    VALUES (v_from_id, v_to_id);
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;

  SELECT EXISTS (
    SELECT 1
    FROM public.social_opportunity_interests i
    WHERE i.from_opportunity_id = v_to_id
      AND i.to_opportunity_id = v_from_id
  )
  INTO v_matched;

  RETURN jsonb_build_object(
    'from_opportunity_id', v_from_id,
    'to_opportunity_id', v_to_id,
    'matched', v_matched
  );
END;
$function$;

ALTER FUNCTION public.express_pair_up_interest(uuid) OWNER TO postgres;

COMMENT ON FUNCTION public.express_pair_up_interest(uuid) IS
  'Private directional Pair Up interest. Locks both opportunity rows by id ASC. Existing interest returns without photo; first insert requires require_viewer_qualifying_uploaded_profile_photo(). Does not create a DM.';

REVOKE ALL ON FUNCTION public.express_pair_up_interest(uuid) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.express_pair_up_interest(uuid) TO authenticated, service_role;
