-- Local only. Do not apply without explicit approval.
-- Phase C6A: shared authoritative profile-photo eligibility helpers.
-- Does NOT wire social participation RPCs. Does NOT change profiles RLS or storage policies.

-- ---------------------------------------------------------------------------
-- Path predicate (internal): canonical own managed avatar object key
-- Mirrors client isManagedProfilePhotoStoragePath for `{uid}/avatar/{file}`.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_canonical_own_avatar_object_path(
  p_user_id uuid,
  p_path text
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_path text;
  v_prefix text;
  v_rest text;
BEGIN
  IF p_user_id IS NULL OR p_path IS NULL THEN
    RETURN false;
  END IF;

  v_path := btrim(p_path);
  IF v_path = '' THEN
    RETURN false;
  END IF;

  -- Echo preset tokens
  IF lower(v_path) LIKE 'preset:%' THEN
    RETURN false;
  END IF;

  -- Absolute / protocol URLs (Google OAuth, HTTPS, public CDN URLs, etc.)
  IF v_path ~* '^[a-z][a-z0-9+.-]*:' THEN
    RETURN false;
  END IF;

  IF left(v_path, 2) = '//' OR left(v_path, 1) = '/' THEN
    RETURN false;
  END IF;

  IF position('..' IN v_path) > 0
     OR position(E'\\' IN v_path) > 0
     OR position('?' IN v_path) > 0
     OR position('#' IN v_path) > 0 THEN
    RETURN false;
  END IF;

  v_prefix := p_user_id::text || '/avatar/';
  IF left(v_path, char_length(v_prefix)) IS DISTINCT FROM v_prefix THEN
    RETURN false;
  END IF;

  v_rest := substr(v_path, char_length(v_prefix) + 1);
  IF v_rest IS NULL OR v_rest = '' THEN
    RETURN false;
  END IF;
  IF left(v_rest, 1) = '/' THEN
    RETURN false;
  END IF;
  -- Single object filename only (no nested folders / traversal)
  IF position('/' IN v_rest) > 0 OR position('..' IN v_rest) > 0 THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$function$;

COMMENT ON FUNCTION public.is_canonical_own_avatar_object_path(uuid, text) IS
  'Internal path predicate: own {user_id}/avatar/{filename} managed key. Not a public RPC.';

REVOKE ALL ON FUNCTION public.is_canonical_own_avatar_object_path(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_canonical_own_avatar_object_path(uuid, text)
  TO postgres, service_role;

-- ---------------------------------------------------------------------------
-- Eligibility: at least one profile_photos entry that is a canonical own
-- avatar path AND exists as an object in the media storage bucket.
-- Trusted DB state only. Parameterized for reuse by future DEFINER RPCs.
-- EXECUTE withheld from anon/authenticated to avoid a cross-user photo oracle.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.viewer_has_qualifying_uploaded_profile_photo(
  p_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_photos text[];
  v_path text;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT p.profile_photos
    INTO v_photos
  FROM public.profiles p
  WHERE p.user_id = p_user_id
  LIMIT 1;

  IF v_photos IS NULL OR cardinality(v_photos) = 0 THEN
    RETURN false;
  END IF;

  FOREACH v_path IN ARRAY v_photos
  LOOP
    IF v_path IS NULL THEN
      CONTINUE;
    END IF;

    IF NOT public.is_canonical_own_avatar_object_path(p_user_id, v_path) THEN
      CONTINUE;
    END IF;

    -- Indexed lookup on storage.objects (bucket_id, name). No HTTP/CDN.
    -- No invented MIME/extension gate (preserve historical upload shapes).
    IF EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'media'
        AND o.name = btrim(v_path)
    ) THEN
      RETURN true;
    END IF;
  END LOOP;

  RETURN false;
END;
$function$;

COMMENT ON FUNCTION public.viewer_has_qualifying_uploaded_profile_photo(uuid) IS
  'Authoritative eligibility: own managed avatar path present in profiles.profile_photos and storage.objects (media). Internal helper for future participation RPCs. Local C6A — not wired to mutations yet.';

REVOKE ALL ON FUNCTION public.viewer_has_qualifying_uploaded_profile_photo(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viewer_has_qualifying_uploaded_profile_photo(uuid)
  TO postgres, service_role;

-- ---------------------------------------------------------------------------
-- Caller-bound assertion for future mutation RPCs.
-- Uses auth.uid() only — callers cannot substitute another UUID.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.require_viewer_qualifying_uploaded_profile_photo()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.viewer_has_qualifying_uploaded_profile_photo(v_uid) THEN
    RAISE EXCEPTION 'profile_photo_required'
      USING ERRCODE = 'P0001',
            DETAIL = 'profile_photo_required',
            HINT = 'profile_photo_required';
  END IF;
END;
$function$;

COMMENT ON FUNCTION public.require_viewer_qualifying_uploaded_profile_photo() IS
  'Raises profile_photo_required (P0001) when auth.uid() lacks a qualifying uploaded profile photo. Caller-bound; no user-id argument. For future participation RPCs only.';

REVOKE ALL ON FUNCTION public.require_viewer_qualifying_uploaded_profile_photo()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.require_viewer_qualifying_uploaded_profile_photo()
  TO postgres, service_role;
