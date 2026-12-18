-- Assert C6B Duo photo enforcement on disposable local DB.
-- Prerequisites: C6A + C6B migrations applied; duo-photo-enforcement-lab-bootstrap.sql.
-- Do not run against production.

DO $$
DECLARE
  v_owner uuid := '11111111-1111-4111-8111-111111111111';
  v_other uuid := '22222222-2222-4222-8222-222222222222';
  v_target uuid := '33333333-3333-4333-8333-333333333333';
  v_source uuid := '10000000-0000-4000-8000-000000000001';
  v_draft uuid := '10000000-0000-4000-8000-000000000004';
  v_target_opp uuid := 'a0000000-0000-4000-8000-0000000000aa';
  v_own text := '11111111-1111-4111-8111-111111111111/avatar/5faee609-aeb3-4e0c-884f-81e83462c010.webp';
  v_other_path text := '22222222-2222-4222-8222-222222222222/avatar/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp';
  v_fake text := '11111111-1111-4111-8111-111111111111/avatar/missing-object.webp';
  v_google text := 'https://lh3.googleusercontent.com/a/ACg8ocExampleAvatarToken=s96-c';
  v_echo text := 'preset:owl_07';
  v_join jsonb;
  v_express jsonb;
  v_connect jsonb;
  v_opp_id uuid;
  v_from_id uuid;
  v_sqlstate text;
  v_msg text;
  v_detail text;
  v_hint text;
  v_ops_before bigint;
  v_ops_after bigint;
  v_ints_before bigint;
  v_ints_after bigint;
  v_pins_before bigint;
  v_pins_after bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);

  -- =========================================================================
  -- 1–5: new join rejected for non-qualifying photos
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.join_pair_up(v_source, NULL);
    RAISE EXCEPTION 'case 1 failed: zero-photo join succeeded';
  EXCEPTION
    WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT,
        v_detail = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
      IF v_sqlstate IS DISTINCT FROM 'P0001' OR v_msg IS DISTINCT FROM 'profile_photo_required'
         OR v_detail IS DISTINCT FROM 'profile_photo_required'
         OR v_hint IS DISTINCT FROM 'profile_photo_required' THEN
        RAISE EXCEPTION 'case 1/15 failed: bad error % / % / % / %', v_sqlstate, v_msg, v_detail, v_hint;
      END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_google] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.join_pair_up(v_source, NULL);
    RAISE EXCEPTION 'case 2 failed: Google-only join succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_echo] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.join_pair_up(v_source, NULL);
    RAISE EXCEPTION 'case 3 failed: Echo-only join succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_fake] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.join_pair_up(v_source, NULL);
    RAISE EXCEPTION 'case 4 failed: fake path join succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_other_path] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.join_pair_up(v_source, NULL);
    RAISE EXCEPTION 'case 5 failed: other-user path join succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  IF EXISTS (
    SELECT 1 FROM public.social_opportunities
    WHERE creator_id = v_owner AND source_post_id = v_source AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'cases 1-5 failed: partial opportunity created';
  END IF;

  -- =========================================================================
  -- 6: valid photo permits join
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_join := public.join_pair_up(v_source, 'lab note');
  v_opp_id := NULLIF(v_join -> 'opportunity' ->> 'id', '')::uuid;
  IF v_opp_id IS NULL THEN
    RAISE EXCEPTION 'case 6 failed: join returned no opportunity';
  END IF;

  -- =========================================================================
  -- 7: existing active Pair Up idempotent without photo
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_join := public.join_pair_up(v_source, 'ignored on idempotent');
  IF NULLIF(v_join -> 'opportunity' ->> 'id', '')::uuid IS DISTINCT FROM v_opp_id THEN
    RAISE EXCEPTION 'case 7 failed: idempotent join changed opportunity id';
  END IF;
  IF (SELECT count(*) FROM public.social_opportunities
      WHERE creator_id = v_owner AND source_post_id = v_source AND status = 'active') <> 1 THEN
    RAISE EXCEPTION 'case 7 failed: duplicate active opportunities';
  END IF;

  -- =========================================================================
  -- 8 / 10: zero-photo new interest rejected (already in pool)
  -- =========================================================================
  SELECT count(*) INTO v_ints_before FROM public.social_opportunity_interests;
  BEGIN
    PERFORM public.express_pair_up_interest(v_target_opp);
    RAISE EXCEPTION 'case 8/10 failed: zero-photo new interest succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT,
      v_detail = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' OR v_sqlstate IS DISTINCT FROM 'P0001' THEN
      RAISE EXCEPTION 'case 8 failed: % %', v_sqlstate, v_msg;
    END IF;
  END;
  SELECT count(*) INTO v_ints_after FROM public.social_opportunity_interests;
  IF v_ints_after <> v_ints_before THEN
    RAISE EXCEPTION 'case 8 failed: partial interest insert';
  END IF;

  -- =========================================================================
  -- Valid interest then 9: existing-interest retry without photo
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_express := public.express_pair_up_interest(v_target_opp);
  v_from_id := NULLIF(v_express ->> 'from_opportunity_id', '')::uuid;
  IF v_from_id IS DISTINCT FROM v_opp_id THEN
    RAISE EXCEPTION 'case interest setup failed: from id mismatch';
  END IF;

  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_express := public.express_pair_up_interest(v_target_opp);
  IF NULLIF(v_express ->> 'from_opportunity_id', '')::uuid IS DISTINCT FROM v_from_id
     OR NULLIF(v_express ->> 'to_opportunity_id', '')::uuid IS DISTINCT FROM v_target_opp THEN
    RAISE EXCEPTION 'case 9 failed: idempotent interest shape changed';
  END IF;
  IF (SELECT count(*) FROM public.social_opportunity_interests
      WHERE from_opportunity_id = v_from_id AND to_opportunity_id = v_target_opp) <> 1 THEN
    RAISE EXCEPTION 'case 9 failed: duplicate interest rows';
  END IF;

  -- =========================================================================
  -- 11: zero-photo Discover Connect — no partial state
  -- =========================================================================
  DELETE FROM public.social_opportunity_interests
  WHERE from_opportunity_id = v_from_id OR to_opportunity_id = v_from_id;
  DELETE FROM public.discover_pair_up_candidate_pins WHERE viewer_id = v_owner;
  -- Expire owner opportunity so Connect must create a NEW join (photo required)
  UPDATE public.social_opportunities
  SET status = 'expired', closed_at = now()
  WHERE id = v_opp_id;
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;

  SELECT count(*) INTO v_ops_before FROM public.social_opportunities WHERE creator_id = v_owner;
  SELECT count(*) INTO v_ints_before FROM public.social_opportunity_interests;
  SELECT count(*) INTO v_pins_before FROM public.discover_pair_up_candidate_pins WHERE viewer_id = v_owner;

  BEGIN
    PERFORM public.connect_discover_pair_up(v_target_opp);
    RAISE EXCEPTION 'case 11 failed: zero-photo discover connect succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'case 11 failed: unexpected %', v_msg;
    END IF;
  END;

  SELECT count(*) INTO v_ops_after FROM public.social_opportunities WHERE creator_id = v_owner AND status = 'active';
  SELECT count(*) INTO v_ints_after FROM public.social_opportunity_interests;
  SELECT count(*) INTO v_pins_after FROM public.discover_pair_up_candidate_pins WHERE viewer_id = v_owner;
  IF v_ops_after <> 0 OR v_ints_after <> v_ints_before OR v_pins_after <> v_pins_before THEN
    RAISE EXCEPTION 'case 11 failed: partial state ops=% ints=% pins=%',
      v_ops_after, v_ints_after, v_pins_after;
  END IF;

  -- =========================================================================
  -- 12: zero-photo Profile Connect — no partial state
  -- =========================================================================
  BEGIN
    PERFORM public.connect_profile_pair_up(v_target_opp);
    RAISE EXCEPTION 'case 12 failed: zero-photo profile connect succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'case 12 failed: unexpected %', v_msg;
    END IF;
  END;
  IF EXISTS (
    SELECT 1 FROM public.social_opportunities
    WHERE creator_id = v_owner AND status = 'active'
  ) OR EXISTS (
    SELECT 1 FROM public.social_opportunity_interests i
    JOIN public.social_opportunities o ON o.id = i.from_opportunity_id
    WHERE o.creator_id = v_owner
  ) THEN
    RAISE EXCEPTION 'case 12 failed: partial profile-connect state';
  END IF;

  -- =========================================================================
  -- 13: valid-photo Connect preserves success path
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_connect := public.connect_discover_pair_up(v_target_opp);
  IF NULLIF(v_connect ->> 'to_opportunity_id', '')::uuid IS DISTINCT FROM v_target_opp THEN
    RAISE EXCEPTION 'case 13 failed: discover connect result';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.discover_pair_up_candidate_pins
    WHERE viewer_id = v_owner AND to_opportunity_id = v_target_opp
  ) THEN
    RAISE EXCEPTION 'case 13 failed: missing discover pin';
  END IF;

  -- Profile connect idempotent interest path (already interested)
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_connect := public.connect_profile_pair_up(v_target_opp);
  IF NULLIF(v_connect ->> 'to_opportunity_id', '')::uuid IS DISTINCT FROM v_target_opp THEN
    RAISE EXCEPTION 'case 13b failed: profile connect idempotent interest';
  END IF;

  -- =========================================================================
  -- 14: source eligibility + block still work
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.join_pair_up(v_draft, NULL);
    RAISE EXCEPTION 'case 14a failed: draft source accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'Source is not eligible' THEN
      RAISE EXCEPTION 'case 14a failed: expected source ineligible, got %', v_msg;
    END IF;
  END;

  INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
  VALUES (v_owner, v_target)
  ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING;

  -- Ensure owner in pool for express block check
  IF NOT EXISTS (
    SELECT 1 FROM public.social_opportunities
    WHERE creator_id = v_owner AND source_post_id = v_source
      AND kind = 'pair_up' AND status = 'active' AND discoverable_until > now()
  ) THEN
    PERFORM public.join_pair_up(v_source, NULL);
  END IF;

  BEGIN
    -- New interest to blocked target (delete prior interest first)
    DELETE FROM public.social_opportunity_interests i
    USING public.social_opportunities o
    WHERE i.from_opportunity_id = o.id AND o.creator_id = v_owner
      AND i.to_opportunity_id = v_target_opp;
    PERFORM public.express_pair_up_interest(v_target_opp);
    RAISE EXCEPTION 'case 14b failed: blocked express succeeded';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'Cannot Pair Up with this user' THEN
      RAISE EXCEPTION 'case 14b failed: expected block error, got %', v_msg;
    END IF;
  END;

  DELETE FROM public.user_blocks
  WHERE blocker_user_id = v_owner AND blocked_user_id = v_target;

  -- =========================================================================
  -- 16: photo rejection leaves no conversations/notifications (none created by Duo)
  -- Covered by ops/ints/pins checks above.
  -- =========================================================================

  -- =========================================================================
  -- 17: unrestricted existing Duo ops — join idempotent + interest idempotent still work
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  -- Re-create interest after block cleanup
  v_express := public.express_pair_up_interest(v_target_opp);
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_join := public.join_pair_up(v_source, NULL);
  v_express := public.express_pair_up_interest(v_target_opp);
  IF v_join -> 'opportunity' IS NULL OR v_express ->> 'from_opportunity_id' IS NULL THEN
    RAISE EXCEPTION 'case 17 failed: idempotent duo ops broke without photo';
  END IF;

  -- Grants preserved for authenticated
  IF NOT has_function_privilege('authenticated', 'public.join_pair_up(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.express_pair_up_interest(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated EXECUTE grants missing on Duo RPCs';
  END IF;

  RAISE NOTICE 'C6B Duo profile-photo enforcement lab assertions passed';
END;
$$;
