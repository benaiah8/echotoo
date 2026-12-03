-- Local only. Do not apply until separately approved.
--
-- M9.2B — Additive Messaging echo_preset on list RPCs (project otfbgcvxevwtybfltvuf).
--
-- Targets (verified live 2026-11-27 / M9.2A):
--   public.list_my_conversations(integer)
--   public.list_conversation_members(uuid)
--
-- Live bodies already JOIN profiles (aliases pr / p) and return avatar_url.
-- This patches installed function text in place — no new joins, no grant changes,
-- no filter/sort/unread/membership changes. Signatures, SECURITY DEFINER,
-- search_path, and STABLE stay whatever is installed.
--
-- Insertion points (M9.2A):
--   1) list_my_conversations SELECT: pr.echo_preset beside pr.avatar_url
--      (row_to_json includes the column)
--   2) list_my_conversations member_preview: 'echo_preset', p.echo_preset
--      beside 'avatar_url', p.avatar_url
--   3) list_conversation_members subquery: pr.echo_preset beside pr.avatar_url
--   4) list_conversation_members jsonb: 'echo_preset', t.echo_preset
--      beside 'avatar_url', t.avatar_url
--
-- Idempotent: skips needles already present. Fails closed on unexpected bodies.

DO $patch$
DECLARE
  col_ok boolean;
  fn regprocedure;
  def text;
  needle text;
  insertion text;
  hits integer;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'echo_preset'
  )
  INTO col_ok;

  IF NOT col_ok THEN
    RAISE EXCEPTION
      'messaging echo_preset: public.profiles.echo_preset is missing';
  END IF;

  ------------------------------------------------------------------
  -- list_my_conversations(integer)
  ------------------------------------------------------------------
  fn := to_regprocedure('public.list_my_conversations(integer)');
  IF fn IS NULL THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_my_conversations(integer) is not installed';
  END IF;

  IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = fn) IS NOT TRUE THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_my_conversations(integer) is not SECURITY DEFINER';
  END IF;

  def := pg_get_functiondef(fn);

  -- Direct partner peek: pr.avatar_url → also select pr.echo_preset
  IF position('pr.echo_preset' IN def) = 0 THEN
    needle := 'pr.avatar_url';
    hits := (length(def) - length(replace(def, needle, ''))) / length(needle);
    IF hits <> 1 THEN
      RAISE EXCEPTION
        'messaging echo_preset: list_my_conversations has % pr.avatar_url needles, expected 1',
        hits;
    END IF;
    def := replace(def, needle, 'pr.avatar_url, pr.echo_preset');
  END IF;

  -- Group member_preview object
  IF position('''echo_preset'', p.echo_preset' IN def) = 0 THEN
    needle := '''avatar_url'', p.avatar_url';
    hits := (length(def) - length(replace(def, needle, ''))) / length(needle);
    IF hits <> 1 THEN
      RAISE EXCEPTION
        'messaging echo_preset: list_my_conversations has % preview avatar needles, expected 1',
        hits;
    END IF;
    insertion := needle || ', ''echo_preset'', p.echo_preset';
    def := replace(def, needle, insertion);
  END IF;

  EXECUTE def;

  def := pg_get_functiondef(fn);
  IF position('pr.echo_preset' IN def) = 0 THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_my_conversations missing pr.echo_preset after patch';
  END IF;
  IF position('''echo_preset'', p.echo_preset' IN def) = 0 THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_my_conversations missing preview echo_preset after patch';
  END IF;

  ------------------------------------------------------------------
  -- list_conversation_members(uuid)
  ------------------------------------------------------------------
  fn := to_regprocedure('public.list_conversation_members(uuid)');
  IF fn IS NULL THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_conversation_members(uuid) is not installed';
  END IF;

  IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = fn) IS NOT TRUE THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_conversation_members(uuid) is not SECURITY DEFINER';
  END IF;

  def := pg_get_functiondef(fn);

  -- Subquery select list
  IF position('pr.echo_preset' IN def) = 0 THEN
    needle := 'pr.avatar_url';
    hits := (length(def) - length(replace(def, needle, ''))) / length(needle);
    IF hits <> 1 THEN
      RAISE EXCEPTION
        'messaging echo_preset: list_conversation_members has % pr.avatar_url needles, expected 1',
        hits;
    END IF;
    def := replace(def, needle, 'pr.avatar_url, pr.echo_preset');
  END IF;

  -- Member JSON object
  IF position('''echo_preset'', t.echo_preset' IN def) = 0 THEN
    needle := '''avatar_url'', t.avatar_url';
    hits := (length(def) - length(replace(def, needle, ''))) / length(needle);
    IF hits <> 1 THEN
      RAISE EXCEPTION
        'messaging echo_preset: list_conversation_members has % member avatar needles, expected 1',
        hits;
    END IF;
    insertion := needle || ', ''echo_preset'', t.echo_preset';
    def := replace(def, needle, insertion);
  END IF;

  EXECUTE def;

  def := pg_get_functiondef(fn);
  IF position('pr.echo_preset' IN def) = 0 THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_conversation_members missing pr.echo_preset after patch';
  END IF;
  IF position('''echo_preset'', t.echo_preset' IN def) = 0 THEN
    RAISE EXCEPTION
      'messaging echo_preset: list_conversation_members missing t.echo_preset after patch';
  END IF;
END
$patch$;

-- Re-assert existing EXECUTE posture (no expansion). PUBLIC/anon stay without EXECUTE.
REVOKE ALL ON FUNCTION public.list_my_conversations(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_conversations(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.list_conversation_members(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_conversation_members(uuid) TO authenticated;

COMMENT ON FUNCTION public.list_my_conversations(integer) IS
  'Inbox rows; excludes viewer inbox_hidden_at; group member_preview = latest 3 joined (active); group viewer_role = m.role (admin|member), null for direct. Image messages qualify for request classification. Includes profiles.echo_preset for direct partner and member_preview.';

COMMENT ON FUNCTION public.list_conversation_members(uuid) IS
  'Phase 5A: active group members with profile peek; caller must be active member. Includes profiles.echo_preset.';
