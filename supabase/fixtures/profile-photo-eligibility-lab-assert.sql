-- Assert C6A eligibility helpers on a disposable local database.
-- Prerequisites: apply 20270117120000_profile_photo_participation_eligibility.sql
-- then profile-photo-eligibility-lab-bootstrap.sql. Do not run against production.

DO $$
DECLARE
  v_owner uuid := '11111111-1111-4111-8111-111111111111';
  v_other uuid := '22222222-2222-4222-8222-222222222222';
  v_own text := '11111111-1111-4111-8111-111111111111/avatar/5faee609-aeb3-4e0c-884f-81e83462c010.webp';
  v_own_b text := '11111111-1111-4111-8111-111111111111/avatar/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp';
  v_own_c text := '11111111-1111-4111-8111-111111111111/avatar/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp';
  v_other_path text := '22222222-2222-4222-8222-222222222222/avatar/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp';
  v_fake text := '11111111-1111-4111-8111-111111111111/avatar/missing-object.webp';
  v_google text := 'https://lh3.googleusercontent.com/a/ACg8ocExampleAvatarToken=s96-c';
  v_echo text := 'preset:owl_07';
  v_https text := 'https://cdn.example.com/face.webp';
  v_photos_before text[];
  v_photos_after text[];
  v_objects_before bigint;
  v_objects_after bigint;
  v_sqlstate text;
  v_msg text;
  v_detail text;
  v_hint text;
BEGIN
  -- ---------------------------------------------------------------------------
  -- Grants: no public/anon/authenticated execute (oracle / authz safety)
  -- ---------------------------------------------------------------------------
  IF has_function_privilege(
       'anon',
       'public.viewer_has_qualifying_uploaded_profile_photo(uuid)',
       'EXECUTE'
     )
     OR has_function_privilege(
       'public',
       'public.viewer_has_qualifying_uploaded_profile_photo(uuid)',
       'EXECUTE'
     )
     OR has_function_privilege(
       'authenticated',
       'public.viewer_has_qualifying_uploaded_profile_photo(uuid)',
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'eligibility execute was granted too broadly';
  END IF;

  IF has_function_privilege(
       'authenticated',
       'public.require_viewer_qualifying_uploaded_profile_photo()',
       'EXECUTE'
     )
     OR has_function_privilege(
       'anon',
       'public.require_viewer_qualifying_uploaded_profile_photo()',
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'require helper execute was granted too broadly';
  END IF;

  SELECT profile_photos INTO v_photos_before
  FROM public.profiles WHERE user_id = v_owner;
  SELECT count(*) INTO v_objects_before FROM storage.objects WHERE bucket_id = 'media';

  -- 1. No / empty profile photo
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 1/2 failed: empty photos qualified';
  END IF;

  -- 3. Google only
  UPDATE public.profiles SET profile_photos = ARRAY[v_google] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 3 failed: Google photo qualified';
  END IF;

  -- 4. Echo only
  UPDATE public.profiles SET profile_photos = ARRAY[v_echo] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 4 failed: Echo preset qualified';
  END IF;

  -- 5. Arbitrary HTTPS
  UPDATE public.profiles SET profile_photos = ARRAY[v_https] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 5 failed: HTTPS photo qualified';
  END IF;

  -- 6. Fake own managed path, no object
  UPDATE public.profiles SET profile_photos = ARRAY[v_fake] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 6 failed: missing object qualified';
  END IF;

  -- 7. Another user's real managed path
  UPDATE public.profiles SET profile_photos = ARRAY[v_other_path] WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 7 failed: other-user path qualified';
  END IF;

  -- 8. One valid own uploaded object
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 8 failed: valid upload did not qualify';
  END IF;

  -- 9. Mixed Google + valid own upload
  UPDATE public.profiles
  SET profile_photos = ARRAY[v_google, v_own]
  WHERE user_id = v_owner;
  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 9 failed: mixed Google + upload did not qualify';
  END IF;

  -- 10. Two or three valid uploads
  UPDATE public.profiles
  SET profile_photos = ARRAY[v_own, v_own_b]
  WHERE user_id = v_owner;
  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 10a failed: two uploads did not qualify';
  END IF;
  UPDATE public.profiles
  SET profile_photos = ARRAY[v_own, v_own_b, v_own_c]
  WHERE user_id = v_owner;
  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 10b failed: three uploads did not qualify';
  END IF;

  -- 11. Malformed / traversal
  UPDATE public.profiles
  SET profile_photos = ARRAY[v_owner::text || '/avatar/../secret.webp']
  WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 11a failed: traversal path qualified';
  END IF;
  UPDATE public.profiles
  SET profile_photos = ARRAY[v_owner::text || '/avatar/nested/file.webp']
  WHERE user_id = v_owner;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 11b failed: nested path qualified';
  END IF;

  -- 12. Deleted/missing object (rename away — local Storage protect_delete blocks DELETE)
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 12 setup failed: object should qualify before removal';
  END IF;
  UPDATE storage.objects
  SET name = v_own || '.removed'
  WHERE bucket_id = 'media'
    AND name = v_own;
  IF public.viewer_has_qualifying_uploaded_profile_photo(v_owner) THEN
    RAISE EXCEPTION 'case 12 failed: deleted object still qualified';
  END IF;
  -- Restore object name for later checks
  UPDATE storage.objects
  SET name = v_own
  WHERE bucket_id = 'media'
    AND name = v_own || '.removed';

  -- 14. Unauthenticated require → authentication required
  PERFORM set_config('request.jwt.claim.sub', '', true);
  BEGIN
    PERFORM public.require_viewer_qualifying_uploaded_profile_photo();
    RAISE EXCEPTION 'case 14 failed: unauthenticated require succeeded';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL; -- 42501
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      IF v_sqlstate IS DISTINCT FROM '42501'
         OR v_msg IS DISTINCT FROM 'authentication required' THEN
        RAISE EXCEPTION 'case 14 failed: expected 42501 authentication required, got % %',
          v_sqlstate, v_msg;
      END IF;
  END;

  -- 15. Authenticated without qualifying photo → profile_photo_required shape
  UPDATE public.profiles SET profile_photos = '{}'::text[] WHERE user_id = v_owner;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  BEGIN
    PERFORM public.require_viewer_qualifying_uploaded_profile_photo();
    RAISE EXCEPTION 'case 15 failed: require succeeded without photo';
  EXCEPTION
    WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS
        v_sqlstate = RETURNED_SQLSTATE,
        v_msg = MESSAGE_TEXT,
        v_detail = PG_EXCEPTION_DETAIL,
        v_hint = PG_EXCEPTION_HINT;
      IF v_sqlstate IS DISTINCT FROM 'P0001'
         OR v_msg IS DISTINCT FROM 'profile_photo_required'
         OR v_detail IS DISTINCT FROM 'profile_photo_required'
         OR v_hint IS DISTINCT FROM 'profile_photo_required' THEN
        RAISE EXCEPTION 'case 15 failed: bad error shape % / % / % / %',
          v_sqlstate, v_msg, v_detail, v_hint;
      END IF;
  END;

  -- Require succeeds with qualifying photo
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();

  -- 13. Non-owner: authenticated cannot execute parameterized eligibility oracle
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      PERFORM public.viewer_has_qualifying_uploaded_profile_photo(v_other);
      RAISE EXCEPTION 'case 13 failed: authenticated executed eligibility for another user';
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate IS DISTINCT FROM '42501' THEN
          RAISE EXCEPTION 'case 13 failed: expected privilege error, got % %',
            v_sqlstate, v_msg;
        END IF;
    END;
    EXECUTE 'RESET ROLE';
  END;

  -- 16. No unintended mutation side effects from eligibility/require reads
  -- (photos may have been set by this assert script; object count restored)
  SELECT count(*) INTO v_objects_after FROM storage.objects WHERE bucket_id = 'media';
  IF v_objects_after < 4 THEN
    RAISE EXCEPTION 'case 16 failed: media objects missing after restore (got %)',
      v_objects_after;
  END IF;

  -- Eligibility/require themselves must not INSERT/UPDATE/DELETE — verified by
  -- calling with a fixed photo row and confirming the row is unchanged.
  UPDATE public.profiles SET profile_photos = ARRAY[v_own] WHERE user_id = v_owner;
  SELECT profile_photos INTO v_photos_before
  FROM public.profiles WHERE user_id = v_owner;
  SELECT count(*) INTO v_objects_before FROM storage.objects WHERE bucket_id = 'media';
  PERFORM public.viewer_has_qualifying_uploaded_profile_photo(v_owner);
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM public.require_viewer_qualifying_uploaded_profile_photo();
  SELECT profile_photos INTO v_photos_after
  FROM public.profiles WHERE user_id = v_owner;
  SELECT count(*) INTO v_objects_after FROM storage.objects WHERE bucket_id = 'media';
  IF v_photos_after IS DISTINCT FROM v_photos_before
     OR v_objects_after IS DISTINCT FROM v_objects_before THEN
    RAISE EXCEPTION 'case 16 failed: eligibility/require mutated profile or storage';
  END IF;

  RAISE NOTICE 'C6A profile-photo eligibility lab assertions passed';
END;
$$;
