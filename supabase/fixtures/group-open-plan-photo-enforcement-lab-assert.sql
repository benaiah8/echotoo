-- Assert C6C Group Up / Open Plan photo enforcement on disposable local DB.
-- Prerequisites: C6A + C6B + C6C migrations; group-open-plan-photo-enforcement-lab-bootstrap.sql.
-- Do not run against production.

DO $$
DECLARE
  v_owner uuid := '11111111-1111-4111-8111-111111111111';
  v_other uuid := '22222222-2222-4222-8222-222222222222';
  v_target uuid := '33333333-3333-4333-8333-333333333333';
  v_gu_src uuid := '10000000-0000-4000-8000-0000000000c1';
  v_op_src uuid := '10000000-0000-4000-8000-0000000000c2';
  v_gu_target_src uuid := '10000000-0000-4000-8000-0000000000c3';
  v_op_target_src uuid := '10000000-0000-4000-8000-0000000000c4';
  v_own text := '11111111-1111-4111-8111-111111111111/avatar/5faee609-aeb3-4e0c-884f-81e83462c010.webp';
  v_other_path text := '22222222-2222-4222-8222-222222222222/avatar/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp';
  v_fake text := '11111111-1111-4111-8111-111111111111/avatar/missing-object.webp';
  v_google text := 'https://lh3.googleusercontent.com/a/ACg8ocExampleAvatarToken=s96-c';
  v_echo text := 'preset:owl_07';
  v_create jsonb;
  v_req jsonb;
  v_gu_opp uuid;
  v_op_opp uuid;
  v_target_gu uuid;
  v_target_op uuid;
  v_req_id uuid;
  v_sqlstate text;
  v_msg text;
  v_detail text;
  v_hint text;
  v_ops_before bigint;
  v_ops_after bigint;
  v_reqs_before bigint;
  v_reqs_after bigint;
  v_push_before bigint;
  v_push_after bigint;
  v_conv_before bigint;
  v_conv_after bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);

  -- =========================================================================
  -- 19: grants / no unintended public execute on require helper
  -- =========================================================================
  IF has_function_privilege('anon', 'public.create_group_up(uuid, text, text, timestamptz, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.request_group_up(uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.create_open_plan(uuid, timestamptz, text, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.request_open_plan(uuid, boolean, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'case 19 failed: anon EXECUTE granted';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.create_group_up(uuid, text, text, timestamptz, boolean)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.request_open_plan(uuid, boolean, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'case 19 failed: authenticated EXECUTE missing';
  END IF;
  IF has_function_privilege('authenticated', 'public.require_viewer_qualifying_uploaded_profile_photo()', 'EXECUTE') THEN
    RAISE EXCEPTION 'case 19 failed: require helper exposed to authenticated';
  END IF;

  -- Seed target Group Up / Open Plan owned by stranger (with photo)
  PERFORM set_config('request.jwt.claim.sub', v_target::text, true);
  v_create := public.create_group_up(v_gu_target_src, 'Target GU', 'target group description', NULL, true);
  v_target_gu := NULLIF(v_create -> 'opportunity' ->> 'id', '')::uuid;
  v_create := public.create_open_plan(v_op_target_src, now() + interval '3 days', 'target plan', true);
  v_target_op := NULLIF(v_create -> 'opportunity' ->> 'id', '')::uuid;
  IF v_target_gu IS NULL OR v_target_op IS NULL THEN
    RAISE EXCEPTION 'target seed failed';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);

  -- =========================================================================
  -- 1–2 / 11–12 / 18: Group Up create rejected
  -- =========================================================================
  SELECT count(*) INTO v_ops_before FROM public.social_opportunities WHERE creator_id = v_owner AND kind = 'group_up';
  SELECT count(*) INTO v_conv_before FROM public.conversations WHERE created_by = v_owner;

  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.create_group_up(v_gu_src, 'Lab GU', 'desc', NULL, true);
    RAISE EXCEPTION 'case 1 failed: zero-photo GU create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT,
      v_detail = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
    IF v_sqlstate IS DISTINCT FROM 'P0001' OR v_msg IS DISTINCT FROM 'profile_photo_required'
       OR v_detail IS DISTINCT FROM 'profile_photo_required'
       OR v_hint IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'case 1/18 failed: % / % / % / %', v_sqlstate, v_msg, v_detail, v_hint;
    END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_google] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.create_group_up(v_gu_src, 'Lab GU', 'desc', NULL, true);
    RAISE EXCEPTION 'case 2a failed: Google GU create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_echo] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.create_group_up(v_gu_src, 'Lab GU', 'desc', NULL, true);
    RAISE EXCEPTION 'case 2b failed: Echo GU create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_fake] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.create_group_up(v_gu_src, 'Lab GU', 'desc', NULL, true);
    RAISE EXCEPTION 'case 11 failed: fake path GU create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  UPDATE public.profiles SET profile_photos = ARRAY[v_other_path] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.create_group_up(v_gu_src, 'Lab GU', 'desc', NULL, true);
    RAISE EXCEPTION 'case 12 failed: other-user path GU create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;

  SELECT count(*) INTO v_ops_after FROM public.social_opportunities WHERE creator_id = v_owner AND kind = 'group_up';
  SELECT count(*) INTO v_conv_after FROM public.conversations WHERE created_by = v_owner;
  IF v_ops_after <> v_ops_before OR v_conv_after <> v_conv_before THEN
    RAISE EXCEPTION 'case 16a failed: partial GU create side effects';
  END IF;

  -- =========================================================================
  -- 3 / 13: valid / mixed photo GU create
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_google, v_own] WHERE user_id = v_owner;
  v_create := public.create_group_up(v_gu_src, 'Lab GU', 'desc for group', NULL, true);
  v_gu_opp := NULLIF(v_create -> 'opportunity' ->> 'id', '')::uuid;
  IF v_gu_opp IS NULL THEN RAISE EXCEPTION 'case 3/13 failed: GU create'; END IF;

  -- Idempotent reuse without photo
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_create := public.create_group_up(v_gu_src, 'Lab GU ignored', 'desc ignored', NULL, true);
  IF NULLIF(v_create -> 'opportunity' ->> 'id', '')::uuid IS DISTINCT FROM v_gu_opp THEN
    RAISE EXCEPTION 'case 14a failed: GU idempotent reuse changed id';
  END IF;

  -- =========================================================================
  -- 4 / 6: no-photo GU request rejected; no push
  -- =========================================================================
  SELECT count(*) INTO v_reqs_before FROM public.group_up_requests WHERE requester_id = v_owner;
  SELECT count(*) INTO v_push_before FROM public.group_up_push_outbox;
  BEGIN
    PERFORM public.request_group_up(v_target_gu, 'hi');
    RAISE EXCEPTION 'case 4 failed: zero-photo GU request succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'case 4 failed: unexpected %', v_msg;
    END IF;
  END;
  SELECT count(*) INTO v_reqs_after FROM public.group_up_requests WHERE requester_id = v_owner;
  SELECT count(*) INTO v_push_after FROM public.group_up_push_outbox;
  IF v_reqs_after <> v_reqs_before OR v_push_after <> v_push_before THEN
    RAISE EXCEPTION 'case 6/16b failed: GU request/push partials';
  END IF;

  -- =========================================================================
  -- Valid GU request then 5: idempotent without photo
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_req := public.request_group_up(v_target_gu, 'please');
  v_req_id := NULLIF(v_req -> 'request' ->> 'id', '')::uuid;
  IF v_req_id IS NULL THEN RAISE EXCEPTION 'GU request setup failed'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.group_up_push_outbox WHERE request_id = v_req_id AND event_kind = 'request'
  ) THEN
    RAISE EXCEPTION 'case 6 inverse failed: expected push on new request';
  END IF;

  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  SELECT count(*) INTO v_push_before FROM public.group_up_push_outbox;
  v_req := public.request_group_up(v_target_gu, 'ignored');
  IF NULLIF(v_req -> 'request' ->> 'id', '')::uuid IS DISTINCT FROM v_req_id THEN
    RAISE EXCEPTION 'case 5 failed: GU request idempotent id changed';
  END IF;
  SELECT count(*) INTO v_push_after FROM public.group_up_push_outbox;
  IF v_push_after <> v_push_before THEN
    RAISE EXCEPTION 'case 5 failed: idempotent GU request re-enqueued push';
  END IF;

  -- =========================================================================
  -- 7: no-photo Open Plan create rejected
  -- =========================================================================
  SELECT count(*) INTO v_ops_before FROM public.social_opportunities WHERE creator_id = v_owner AND kind = 'open_plan';
  BEGIN
    PERFORM public.create_open_plan(v_op_src, now() + interval '2 days', 'plan', true);
    RAISE EXCEPTION 'case 7 failed: zero-photo OP create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN RAISE; END IF;
  END;
  SELECT count(*) INTO v_ops_after FROM public.social_opportunities WHERE creator_id = v_owner AND kind = 'open_plan';
  IF v_ops_after <> v_ops_before THEN
    RAISE EXCEPTION 'case 16c failed: partial OP create';
  END IF;

  -- =========================================================================
  -- 8: valid-photo OP create
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_create := public.create_open_plan(v_op_src, now() + interval '2 days', 'plan', true);
  v_op_opp := NULLIF(v_create -> 'opportunity' ->> 'id', '')::uuid;
  IF v_op_opp IS NULL THEN RAISE EXCEPTION 'case 8 failed'; END IF;

  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_create := public.create_open_plan(v_op_src, now() + interval '5 days', 'ignored', true);
  IF NULLIF(v_create -> 'opportunity' ->> 'id', '')::uuid IS DISTINCT FROM v_op_opp THEN
    RAISE EXCEPTION 'case 14b failed: OP idempotent reuse';
  END IF;

  -- =========================================================================
  -- 9: no-photo OP request rejected
  -- =========================================================================
  SELECT count(*) INTO v_reqs_before FROM public.open_plan_requests WHERE requester_id = v_owner;
  SELECT count(*) INTO v_push_before FROM public.open_plan_request_push_outbox;
  BEGIN
    PERFORM public.request_open_plan(v_target_op, true, 'note');
    RAISE EXCEPTION 'case 9 failed: zero-photo OP request succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'case 9 failed: unexpected %', v_msg;
    END IF;
  END;
  SELECT count(*) INTO v_reqs_after FROM public.open_plan_requests WHERE requester_id = v_owner;
  SELECT count(*) INTO v_push_after FROM public.open_plan_request_push_outbox;
  IF v_reqs_after <> v_reqs_before OR v_push_after <> v_push_before THEN
    RAISE EXCEPTION 'case 16d failed: OP request/push partials';
  END IF;

  -- =========================================================================
  -- 10: valid then idempotent OP request without photo
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_req := public.request_open_plan(v_target_op, true, 'hello');
  v_req_id := NULLIF(v_req -> 'request' ->> 'id', '')::uuid;
  IF v_req_id IS NULL THEN RAISE EXCEPTION 'OP request setup failed'; END IF;

  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  SELECT count(*) INTO v_push_before FROM public.open_plan_request_push_outbox;
  v_req := public.request_open_plan(v_target_op, false, NULL);
  IF NULLIF(v_req -> 'request' ->> 'id', '')::uuid IS DISTINCT FROM v_req_id THEN
    RAISE EXCEPTION 'case 10 failed: OP request idempotent';
  END IF;
  SELECT count(*) INTO v_push_after FROM public.open_plan_request_push_outbox;
  IF v_push_after <> v_push_before THEN
    RAISE EXCEPTION 'case 10 failed: idempotent OP request re-enqueued';
  END IF;

  -- =========================================================================
  -- 14/15: existing memberships accessible; withdraw/cancel outside photo gate
  -- =========================================================================
  IF NOT EXISTS (
    SELECT 1 FROM public.conversation_members cm
    JOIN public.social_opportunities o ON o.conversation_id = cm.conversation_id
    WHERE o.id = v_gu_opp AND cm.user_id = v_owner AND cm.left_at IS NULL
  ) THEN
    RAISE EXCEPTION 'case 14c failed: host membership missing';
  END IF;

  -- Withdraw pending GU request without photo
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  PERFORM public.withdraw_group_up_request(v_target_gu);

  -- Cancel own OP without photo
  PERFORM public.cancel_open_plan(v_op_opp);

  -- =========================================================================
  -- 17: source eligibility + block still work (with photo)
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  BEGIN
    PERFORM public.create_group_up('10000000-0000-4000-8000-000000000004', 'x', 'desc', NULL, true);
    RAISE EXCEPTION 'case 17a failed: draft source accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'Source is not eligible' THEN
      RAISE EXCEPTION 'case 17a failed: got %', v_msg;
    END IF;
  END;

  INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
  VALUES (v_owner, v_target)
  ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING;

  -- Recreate target GU after prior withdraw (target still has photo)
  -- Use existing v_target_gu opportunity (still active)
  BEGIN
    PERFORM public.request_group_up(v_target_gu, NULL);
    RAISE EXCEPTION 'case 17b failed: blocked GU request succeeded';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    -- Live order: source eligibility (includes author block) may fire before
    -- the explicit creator-block RAISE. Either proves block gates remain intact.
    IF v_msg IS DISTINCT FROM 'Cannot request this Group Up'
       AND v_msg IS DISTINCT FROM 'Source is not eligible' THEN
      RAISE EXCEPTION 'case 17b failed: got %', v_msg;
    END IF;
  END;

  DELETE FROM public.user_blocks
  WHERE blocker_user_id = v_owner AND blocked_user_id = v_target;

  -- =========================================================================
  -- 20: no duplicate helper / uses C6A assert only
  -- (source-tested; runtime: require exists once)
  -- =========================================================================
  IF (
    SELECT count(*) FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'require_viewer_qualifying_uploaded_profile_photo'
  ) <> 1 THEN
    RAISE EXCEPTION 'case 20 failed: unexpected require helper overloads';
  END IF;

  RAISE NOTICE 'C6C Group Up / Open Plan photo enforcement lab assertions passed';
END;
$$;
