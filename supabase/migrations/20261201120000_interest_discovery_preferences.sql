-- Interest Discovery Phase 1 — private preference storage (local only).
-- Do NOT apply during Build without explicit approval.
-- Does not modify feed RPCs, People RPCs, Create, Duo, Group Up, or Profile feeds.
--
-- Phase 3H: store prefs in a dedicated table (not profiles columns).
-- Reason: production grants authenticated/anon table-level SELECT/UPDATE on
-- public.profiles. PostgreSQL docs: column-level REVOKE has no effect while a
-- matching table-level grant remains. A separate table with no client table
-- grants keeps prefs owner-only via SECURITY DEFINER RPCs.

-- ---------------------------------------------------------------------------
-- 1) Private interest preferences table (RPC-only for clients)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.interest_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  home_interested_tags text[] NOT NULL DEFAULT '{}'::text[],
  home_excluded_tags text[] NOT NULL DEFAULT '{}'::text[],
  home_include_untagged boolean NOT NULL DEFAULT true,
  apply_interests_to_people boolean NOT NULL DEFAULT false,
  interest_onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.interest_preferences IS
  'Owner-private Interest Discovery preferences. Client access only via get_my/set_my RPCs.';
COMMENT ON COLUMN public.interest_preferences.home_interested_tags IS
  'Normalized activity tags the owner wants soft-prioritized on Home (OR). Empty = no interest boost.';
COMMENT ON COLUMN public.interest_preferences.home_excluded_tags IS
  'Normalized activity tags hard-excluded from discovery surfaces that honor prefs. Empty = no exclusions.';
COMMENT ON COLUMN public.interest_preferences.home_include_untagged IS
  'When false, untagged posts are excluded from preference-aware discovery. Default true.';
COMMENT ON COLUMN public.interest_preferences.apply_interests_to_people IS
  'When true, People Discover Events/Plans may honor exclusions later. Default false. Duo/Group Up/Profile never use this.';
COMMENT ON COLUMN public.interest_preferences.interest_onboarding_completed IS
  'True after the owner finishes interest onboarding UI. Default false.';

ALTER TABLE public.interest_preferences ENABLE ROW LEVEL SECURITY;

-- Defense in depth: no direct client policies. SECURITY DEFINER RPCs own access.
DROP POLICY IF EXISTS interest_preferences_select_own ON public.interest_preferences;
DROP POLICY IF EXISTS interest_preferences_insert_own ON public.interest_preferences;
DROP POLICY IF EXISTS interest_preferences_update_own ON public.interest_preferences;
DROP POLICY IF EXISTS interest_preferences_delete_own ON public.interest_preferences;

REVOKE ALL ON TABLE public.interest_preferences FROM PUBLIC, anon, authenticated;
-- Intentionally no GRANT to anon/authenticated (RPC-only).

-- ---------------------------------------------------------------------------
-- 2) Tag normalization helpers (match create-flow: trim, lower, strip #, cap 24)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_interest_tag_token(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v text;
BEGIN
  IF p_raw IS NULL THEN
    RETURN NULL;
  END IF;

  v := lower(btrim(p_raw));
  WHILE left(v, 1) = '#' LOOP
    v := substr(v, 2);
    v := btrim(v);
  END LOOP;

  IF v = '' THEN
    RETURN NULL;
  END IF;

  IF char_length(v) > 24 THEN
    v := left(v, 24);
  END IF;

  RETURN v;
END;
$function$;

REVOKE ALL ON FUNCTION public.normalize_interest_tag_token(text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_interest_tag_token(text)
  TO authenticated;

COMMENT ON FUNCTION public.normalize_interest_tag_token(text) IS
  'Normalize one activity tag token: trim, lowercase, strip leading #, max 24 chars. Empty → NULL.';

CREATE OR REPLACE FUNCTION public.normalize_interest_tag_array(p_tags text[])
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_raw text;
  v_token text;
  v_out text[] := '{}'::text[];
  v_seen text[] := '{}'::text[];
  v_input_len int;
BEGIN
  IF p_tags IS NULL THEN
    RETURN '{}'::text[];
  END IF;

  v_input_len := coalesce(cardinality(p_tags), 0);
  IF v_input_len > 200 THEN
    RAISE EXCEPTION 'Too many interest tags (max 200 raw inputs)';
  END IF;

  FOREACH v_raw IN ARRAY p_tags LOOP
    v_token := public.normalize_interest_tag_token(v_raw);
    IF v_token IS NULL THEN
      CONTINUE;
    END IF;
    IF v_token = ANY (v_seen) THEN
      CONTINUE;
    END IF;
    v_seen := array_append(v_seen, v_token);
    v_out := array_append(v_out, v_token);
    IF cardinality(v_out) >= 48 THEN
      EXIT;
    END IF;
  END LOOP;

  RETURN v_out;
END;
$function$;

REVOKE ALL ON FUNCTION public.normalize_interest_tag_array(text[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_interest_tag_array(text[])
  TO authenticated;

COMMENT ON FUNCTION public.normalize_interest_tag_array(text[]) IS
  'Normalize/dedupe interest tag arrays. Max 200 raw inputs; keeps first 48 unique tokens. Empty array valid.';

-- ---------------------------------------------------------------------------
-- 3) Owner-only getter (defaults when no row yet)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_interest_preferences()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_interested text[] := '{}'::text[];
  v_excluded text[] := '{}'::text[];
  v_include_untagged boolean := true;
  v_apply_to_people boolean := false;
  v_onboarding boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Require an active profile for the session user (same gate as prior Phase 1).
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  SELECT
    ip.home_interested_tags,
    ip.home_excluded_tags,
    ip.home_include_untagged,
    ip.apply_interests_to_people,
    ip.interest_onboarding_completed
  INTO
    v_interested,
    v_excluded,
    v_include_untagged,
    v_apply_to_people,
    v_onboarding
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND THEN
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_include_untagged := true;
    v_apply_to_people := false;
    v_onboarding := false;
  END IF;

  RETURN jsonb_build_object(
    'home_interested_tags', to_jsonb(coalesce(v_interested, '{}'::text[])),
    'home_excluded_tags', to_jsonb(coalesce(v_excluded, '{}'::text[])),
    'home_include_untagged', coalesce(v_include_untagged, true),
    'apply_interests_to_people', coalesce(v_apply_to_people, false),
    'interest_onboarding_completed', coalesce(v_onboarding, false)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_interest_preferences()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_interest_preferences()
  TO authenticated;

COMMENT ON FUNCTION public.get_my_interest_preferences() IS
  'Owner-only read of interest discovery preferences. Anonymous denied. Missing row → safe defaults. Does not expose prefs via profiles.';

-- ---------------------------------------------------------------------------
-- 4) Owner-only setter (NULL arg = leave field unchanged; '{}' clears arrays)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_my_interest_preferences(
  p_interested_tags text[] DEFAULT NULL,
  p_excluded_tags text[] DEFAULT NULL,
  p_include_untagged boolean DEFAULT NULL,
  p_apply_interests_to_people boolean DEFAULT NULL,
  p_interest_onboarding_completed boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_interested text[];
  v_excluded text[];
  v_include_untagged boolean;
  v_apply_to_people boolean;
  v_onboarding boolean;
  v_token text;
  v_filtered text[] := '{}'::text[];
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

  -- Load current values (or defaults) so partial updates do not clobber unrelated prefs.
  SELECT
    ip.home_interested_tags,
    ip.home_excluded_tags,
    ip.home_include_untagged,
    ip.apply_interests_to_people,
    ip.interest_onboarding_completed
  INTO
    v_interested,
    v_excluded,
    v_include_untagged,
    v_apply_to_people,
    v_onboarding
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND THEN
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_include_untagged := true;
    v_apply_to_people := false;
    v_onboarding := false;
  END IF;

  IF p_interested_tags IS NOT NULL THEN
    v_interested := public.normalize_interest_tag_array(p_interested_tags);
  END IF;

  IF p_excluded_tags IS NOT NULL THEN
    v_excluded := public.normalize_interest_tag_array(p_excluded_tags);
  END IF;

  IF p_include_untagged IS NOT NULL THEN
    v_include_untagged := p_include_untagged;
  END IF;

  IF p_apply_interests_to_people IS NOT NULL THEN
    v_apply_to_people := p_apply_interests_to_people;
  END IF;

  IF p_interest_onboarding_completed IS NOT NULL THEN
    v_onboarding := p_interest_onboarding_completed;
  END IF;

  -- Exclusions always win: drop any interested tag that is also excluded.
  v_filtered := '{}'::text[];
  IF v_interested IS NOT NULL THEN
    FOREACH v_token IN ARRAY v_interested LOOP
      IF v_token IS NULL THEN
        CONTINUE;
      END IF;
      IF v_excluded IS NOT NULL AND v_token = ANY (v_excluded) THEN
        CONTINUE;
      END IF;
      v_filtered := array_append(v_filtered, v_token);
    END LOOP;
  END IF;
  v_interested := coalesce(v_filtered, '{}'::text[]);
  v_excluded := coalesce(v_excluded, '{}'::text[]);

  INSERT INTO public.interest_preferences AS ip (
    user_id,
    home_interested_tags,
    home_excluded_tags,
    home_include_untagged,
    apply_interests_to_people,
    interest_onboarding_completed,
    updated_at
  )
  VALUES (
    v_me,
    v_interested,
    v_excluded,
    v_include_untagged,
    v_apply_to_people,
    v_onboarding,
    now()
  )
  ON CONFLICT (user_id) DO UPDATE
  SET
    home_interested_tags = EXCLUDED.home_interested_tags,
    home_excluded_tags = EXCLUDED.home_excluded_tags,
    home_include_untagged = EXCLUDED.home_include_untagged,
    apply_interests_to_people = EXCLUDED.apply_interests_to_people,
    interest_onboarding_completed = EXCLUDED.interest_onboarding_completed,
    updated_at = now();

  RETURN jsonb_build_object(
    'home_interested_tags', to_jsonb(v_interested),
    'home_excluded_tags', to_jsonb(v_excluded),
    'home_include_untagged', v_include_untagged,
    'apply_interests_to_people', v_apply_to_people,
    'interest_onboarding_completed', v_onboarding
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.set_my_interest_preferences(
  text[], text[], boolean, boolean, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_interest_preferences(
  text[], text[], boolean, boolean, boolean
) TO authenticated;

COMMENT ON FUNCTION public.set_my_interest_preferences(
  text[], text[], boolean, boolean, boolean
) IS
  'Owner-only write of interest discovery preferences. NULL args leave fields unchanged; empty arrays clear. Normalizes tags, dedupes, exclusions win over interests. Upserts private interest_preferences row only.';
