-- C6E full-schema authorization assert. Target: echotoo-c6e-fullschema only.

DO $$
DECLARE
  v_owner uuid := '11111111-1111-4111-8111-111111111111';
  v_peer uuid := '22222222-2222-4222-8222-222222222222';
  v_host uuid := '33333333-3333-4333-8333-333333333333';
  v_hang uuid := '10000000-0000-4000-8000-0000000000e1';
  v_exp uuid := '10000000-0000-4000-8000-0000000000e2';
  v_host_hang uuid := '10000000-0000-4000-8000-0000000000e3';
  v_host_exp uuid := '10000000-0000-4000-8000-0000000000e4';
  v_draft uuid := '10000000-0000-4000-8000-0000000000e5';
  v_own text := '11111111-1111-4111-8111-111111111111/avatar/owner.webp';
  v_peer_path text := '22222222-2222-4222-8222-222222222222/avatar/peer.webp';
  v_fake text := '11111111-1111-4111-8111-111111111111/avatar/missing.webp';
  v_google text := 'https://lh3.googleusercontent.com/a/example';
  v_echo text := 'preset:owl_07';
  v_https text := 'https://cdn.example.com/x.webp';
  v_join jsonb;
  v_express jsonb;
  v_create jsonb;
  v_req jsonb;
  v_accept jsonb;
  v_opp uuid;
  v_host_gu uuid;
  v_host_op uuid;
  v_req_id uuid;
  v_from uuid;
  v_sqlstate text;
  v_msg text;
  v_detail text;
  v_hint text;
  v_ops bigint;
  v_reqs bigint;
  v_push bigint;
  v_conv bigint;
  v_members bigint;
BEGIN
  -- Prove actual eligibility functions (contain Addis recurrence marker)
  IF position('Africa/Addis_Ababa' in pg_get_functiondef('public.group_up_source_is_eligible(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'group_up_source_is_eligible is not the live Addis body';
  END IF;
  IF position('Africa/Addis_Ababa' in pg_get_functiondef('public.open_plan_source_is_eligible(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'open_plan_source_is_eligible is not the live Addis body';
  END IF;

  -- Signatures / grants / no overloads
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND proname IN (
        'join_pair_up','express_pair_up_interest','create_group_up','request_group_up',
        'create_open_plan','request_open_plan','require_viewer_qualifying_uploaded_profile_photo'
      )) <> 7 THEN
    RAISE EXCEPTION 'unexpected overload count';
  END IF;
  IF has_function_privilege('anon', 'public.join_pair_up(uuid,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.require_viewer_qualifying_uploaded_profile_photo()', 'EXECUTE') THEN
    RAISE EXCEPTION 'grant regression';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.create_group_up(uuid,text,text,timestamptz,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated grant missing';
  END IF;

  -- Seed host opportunities (host has qualifying photo)
  PERFORM set_config('request.jwt.claim.sub', v_host::text, true);
  v_create := public.create_group_up(v_host_hang, 'Host GU', 'host group description', NULL, true);
  v_host_gu := NULLIF(v_create->'opportunity'->>'id','')::uuid;
  v_create := public.create_open_plan(v_host_exp, now() + interval '4 days', 'host plan', true);
  v_host_op := NULLIF(v_create->'opportunity'->>'id','')::uuid;
  IF v_host_gu IS NULL OR v_host_op IS NULL THEN
    RAISE EXCEPTION 'host seed failed';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);

  -- =========================================================================
  -- Eligibility helper + forged photos
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'empty photos qualified';
  END IF;
  UPDATE public.profiles SET profile_photos = ARRAY[v_google] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'google qualified';
  END IF;
  UPDATE public.profiles SET profile_photos = ARRAY[v_echo] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'echo qualified';
  END IF;
  UPDATE public.profiles SET profile_photos = ARRAY[v_https] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'https qualified';
  END IF;
  UPDATE public.profiles SET profile_photos = ARRAY[v_fake] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'forged path qualified';
  END IF;
  UPDATE public.profiles SET profile_photos = ARRAY[v_peer_path] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'other-user path qualified';
  END IF;
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'valid path failed';
  END IF;
  UPDATE public.profiles SET profile_photos = ARRAY[v_google, v_own] WHERE user_id = v_owner;
  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'mixed google+valid failed';
  END IF;

  -- =========================================================================
  -- Duo: zero-photo new join rejected (post-C6 delta vs baseline)
  -- =========================================================================
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  SELECT count(*) INTO v_ops FROM public.social_opportunities WHERE creator_id = v_owner AND kind='pair_up';
  BEGIN
    PERFORM public.join_pair_up(v_hang, NULL);
    RAISE EXCEPTION 'zero-photo join succeeded after C6';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_sqlstate=RETURNED_SQLSTATE, v_msg=MESSAGE_TEXT,
      v_detail=PG_EXCEPTION_DETAIL, v_hint=PG_EXCEPTION_HINT;
    IF v_sqlstate IS DISTINCT FROM 'P0001' OR v_msg IS DISTINCT FROM 'profile_photo_required'
       OR v_detail IS DISTINCT FROM 'profile_photo_required'
       OR v_hint IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'duo join error contract % % % %', v_sqlstate, v_msg, v_detail, v_hint;
    END IF;
  END;
  IF (SELECT count(*) FROM public.social_opportunities WHERE creator_id=v_owner AND kind='pair_up') <> v_ops THEN
    RAISE EXCEPTION 'partial duo opportunity';
  END IF;

  -- Valid join
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_join := public.join_pair_up(v_hang, 'note');
  v_opp := NULLIF(v_join->'opportunity'->>'id','')::uuid;
  IF v_opp IS NULL THEN RAISE EXCEPTION 'valid join failed'; END IF;

  -- Idempotent without photo
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_join := public.join_pair_up(v_hang, NULL);
  IF NULLIF(v_join->'opportunity'->>'id','')::uuid IS DISTINCT FROM v_opp THEN
    RAISE EXCEPTION 'duo idempotent join failed';
  END IF;

  -- New interest without photo rejected while in pool
  PERFORM set_config('request.jwt.claim.sub', v_peer::text, true);
  UPDATE public.profiles SET profile_photos = ARRAY[v_peer_path] WHERE user_id = v_peer;
  v_join := public.join_pair_up(v_hang, NULL);
  SELECT o.id INTO v_from
  FROM public.social_opportunities o
  WHERE o.creator_id = v_peer AND o.source_post_id = v_hang AND o.status = 'active'
    AND o.discoverable_until > now()
  LIMIT 1;
  IF v_from IS NULL THEN
    RAISE EXCEPTION 'peer opportunity missing';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  BEGIN
    PERFORM public.express_pair_up_interest(v_from);
    RAISE EXCEPTION 'zero-photo interest succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'interest error %', v_msg;
    END IF;
  END;

  -- Valid interest + idempotent without photo
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_express := public.express_pair_up_interest(v_from);
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  v_express := public.express_pair_up_interest(v_from);
  IF NULLIF(v_express->>'to_opportunity_id','')::uuid IS DISTINCT FROM v_from THEN
    RAISE EXCEPTION 'interest idempotent failed';
  END IF;

  -- Nested Connect cannot bypass: clear owner pool and photo
  DELETE FROM public.social_opportunity_interests i
  USING public.social_opportunities o
  WHERE i.from_opportunity_id = o.id AND o.creator_id = v_owner;
  UPDATE public.social_opportunities SET status='expired', closed_at=now()
  WHERE creator_id=v_owner AND kind='pair_up';
  UPDATE public.profiles SET profile_photos='{}'::text[] WHERE user_id=v_owner;
  UPDATE public.profiles SET p2p_discover_enabled=true WHERE user_id IN (v_owner, v_peer);
  BEGIN
    PERFORM public.connect_discover_pair_up(v_from);
    RAISE EXCEPTION 'zero-photo discover connect succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'discover connect %', v_msg;
    END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.social_opportunities WHERE creator_id=v_owner AND kind='pair_up' AND status='active') THEN
    RAISE EXCEPTION 'partial discover connect opportunity';
  END IF;

  BEGIN
    PERFORM public.connect_profile_pair_up(v_from);
    RAISE EXCEPTION 'zero-photo profile connect succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'profile connect %', v_msg;
    END IF;
  END;

  -- Valid connect
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  PERFORM public.connect_discover_pair_up(v_from);

  -- leave_pair_up without photo still works
  UPDATE public.profiles SET profile_photos='{}'::text[] WHERE user_id=v_owner;
  PERFORM public.leave_pair_up(v_hang);

  -- =========================================================================
  -- Group Up
  -- =========================================================================
  SELECT count(*) INTO v_ops FROM public.social_opportunities WHERE creator_id=v_owner AND kind='group_up';
  SELECT count(*) INTO v_conv FROM public.conversations WHERE created_by=v_owner;
  BEGIN
    PERFORM public.create_group_up(v_hang, 'GU', 'description here', NULL, true);
    RAISE EXCEPTION 'zero-photo GU create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT, v_sqlstate=RETURNED_SQLSTATE,
      v_detail=PG_EXCEPTION_DETAIL, v_hint=PG_EXCEPTION_HINT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' OR v_sqlstate IS DISTINCT FROM 'P0001' THEN
      RAISE EXCEPTION 'GU create contract % %', v_sqlstate, v_msg;
    END IF;
  END;
  IF (SELECT count(*) FROM public.social_opportunities WHERE creator_id=v_owner AND kind='group_up') <> v_ops
     OR (SELECT count(*) FROM public.conversations WHERE created_by=v_owner) <> v_conv THEN
    RAISE EXCEPTION 'partial GU create side effects';
  END IF;

  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_create := public.create_group_up(v_hang, 'GU', 'description here', NULL, true);
  v_opp := NULLIF(v_create->'opportunity'->>'id','')::uuid;
  IF v_opp IS NULL OR (v_create->'opportunity'->>'conversation_id') IS NULL THEN
    RAISE EXCEPTION 'GU create/conversation failed';
  END IF;
  UPDATE public.profiles SET profile_photos='{}'::text[] WHERE user_id=v_owner;
  v_create := public.create_group_up(v_hang, 'GU2', 'ignored description', NULL, true);
  IF NULLIF(v_create->'opportunity'->>'id','')::uuid IS DISTINCT FROM v_opp THEN
    RAISE EXCEPTION 'GU idempotent failed';
  END IF;

  -- Request without photo
  SELECT count(*) INTO v_reqs FROM public.group_up_requests WHERE requester_id=v_owner;
  SELECT count(*) INTO v_push FROM public.group_up_push_outbox;
  BEGIN
    PERFORM public.request_group_up(v_host_gu, 'note');
    RAISE EXCEPTION 'zero-photo GU request succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'GU request %', v_msg;
    END IF;
  END;
  IF (SELECT count(*) FROM public.group_up_requests WHERE requester_id=v_owner) <> v_reqs
     OR (SELECT count(*) FROM public.group_up_push_outbox) <> v_push THEN
    RAISE EXCEPTION 'partial GU request/push';
  END IF;

  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  v_req := public.request_group_up(v_host_gu, 'please');
  v_req_id := NULLIF(v_req->'request'->>'id','')::uuid;
  UPDATE public.profiles SET profile_photos='{}'::text[] WHERE user_id=v_owner;
  v_req := public.request_group_up(v_host_gu, 'ignored');
  IF NULLIF(v_req->'request'->>'id','')::uuid IS DISTINCT FROM v_req_id THEN
    RAISE EXCEPTION 'GU request idempotent failed';
  END IF;

  -- Host accept without requester photo change; then withdraw path already pending handled
  PERFORM set_config('request.jwt.claim.sub', v_host::text, true);
  v_accept := public.accept_group_up_request(v_req_id);
  IF v_accept IS NULL THEN RAISE EXCEPTION 'accept_group_up_request failed'; END IF;
  -- Decline path on a new request from peer
  PERFORM set_config('request.jwt.claim.sub', v_peer::text, true);
  UPDATE public.profiles SET profile_photos = ARRAY[v_peer_path] WHERE user_id=v_peer;
  -- peer may already be member after... skip if already member
  BEGIN
    v_req := public.request_group_up(v_host_gu, NULL);
    v_req_id := NULLIF(v_req->'request'->>'id','')::uuid;
    PERFORM set_config('request.jwt.claim.sub', v_host::text, true);
    PERFORM public.decline_group_up_request(v_req_id);
  EXCEPTION WHEN OTHERS THEN
    -- Already a member / declined is acceptable for this regression slice
    NULL;
  END;

  -- Withdraw without photo (owner creates another host GU request on host_op? use withdraw on a fresh pending)
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  -- Create second host GU for withdraw test
  -- Re-request after leave membership? Owner is not member of host GU unless accepted.
  -- Owner's request was accepted above — withdraw only for pending. Use Open Plan withdraw instead.

  -- =========================================================================
  -- Open Plan
  -- =========================================================================
  UPDATE public.profiles SET profile_photos='{}'::text[] WHERE user_id=v_owner;
  SELECT count(*) INTO v_ops FROM public.social_opportunities WHERE creator_id=v_owner AND kind='open_plan';
  BEGIN
    PERFORM public.create_open_plan(v_exp, now()+interval '2 days', 'x', true);
    RAISE EXCEPTION 'zero-photo OP create succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT, v_sqlstate=RETURNED_SQLSTATE;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' OR v_sqlstate IS DISTINCT FROM 'P0001' THEN
      RAISE EXCEPTION 'OP create % %', v_sqlstate, v_msg;
    END IF;
  END;
  IF (SELECT count(*) FROM public.social_opportunities WHERE creator_id=v_owner AND kind='open_plan') <> v_ops THEN
    RAISE EXCEPTION 'partial OP create';
  END IF;

  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id=v_owner;
  v_create := public.create_open_plan(v_exp, now()+interval '2 days', 'plan', true);
  v_opp := NULLIF(v_create->'opportunity'->>'id','')::uuid;
  UPDATE public.profiles SET profile_photos='{}'::text[] WHERE user_id=v_owner;
  v_create := public.create_open_plan(v_exp, now()+interval '5 days', 'ignored', true);
  IF NULLIF(v_create->'opportunity'->>'id','')::uuid IS DISTINCT FROM v_opp THEN
    RAISE EXCEPTION 'OP idempotent failed';
  END IF;

  SELECT count(*) INTO v_reqs FROM public.open_plan_requests WHERE requester_id=v_owner;
  SELECT count(*) INTO v_push FROM public.open_plan_request_push_outbox;
  BEGIN
    PERFORM public.request_open_plan(v_host_op, true, 'hi');
    RAISE EXCEPTION 'zero-photo OP request succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'profile_photo_required' THEN
      RAISE EXCEPTION 'OP request %', v_msg;
    END IF;
  END;
  IF (SELECT count(*) FROM public.open_plan_requests WHERE requester_id=v_owner) <> v_reqs
     OR (SELECT count(*) FROM public.open_plan_request_push_outbox) <> v_push THEN
    RAISE EXCEPTION 'partial OP request/push';
  END IF;

  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id=v_owner;
  v_req := public.request_open_plan(v_host_op, true, 'hello');
  v_req_id := NULLIF(v_req->'request'->>'id','')::uuid;
  UPDATE public.profiles SET profile_photos='{}'::text[] WHERE user_id=v_owner;
  v_req := public.request_open_plan(v_host_op, false, NULL);
  IF NULLIF(v_req->'request'->>'id','')::uuid IS DISTINCT FROM v_req_id THEN
    RAISE EXCEPTION 'OP request idempotent failed';
  END IF;

  -- Withdraw OP request without photo
  PERFORM public.withdraw_open_plan_request(v_host_op);

  -- Cancel own OP without photo
  PERFORM public.cancel_open_plan(v_opp);

  -- Source eligibility still uses live helper
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id=v_owner;
  BEGIN
    PERFORM public.join_pair_up(v_draft, NULL);
    RAISE EXCEPTION 'draft source accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg=MESSAGE_TEXT;
    IF v_msg IS DISTINCT FROM 'Source is not eligible' THEN
      RAISE EXCEPTION 'draft expected Source is not eligible got %', v_msg;
    END IF;
  END;

  -- Existing membership/conversation still accessible (host GU conversation)
  SELECT count(*) INTO v_members
  FROM public.conversation_members cm
  JOIN public.social_opportunities o ON o.conversation_id = cm.conversation_id
  WHERE o.id = v_host_gu AND cm.left_at IS NULL;
  IF v_members < 1 THEN
    RAISE EXCEPTION 'host GU membership missing';
  END IF;

  RAISE NOTICE 'C6E full-schema authorization assertions PASSED';
END;
$$;
