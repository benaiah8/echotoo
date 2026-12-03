-- Comment RLS: replace permissive ALL policy with command-specific policies.
-- LOCAL ONLY until explicitly applied. Does not change notify_comment or comment count triggers.
-- Version 20261129120100 sorts after 20261129120000_discover_creator_rotation.sql.
--
-- INSERT: authenticated author only; must can_view_post(post_id); reply parent same post & not soft-deleted.
-- SELECT: author always sees own rows; others require can_view_post(post_id).
-- UPDATE: own rows only; identity fields immutable via BEFORE UPDATE trigger.
-- DELETE: own rows only (client soft-deletes via UPDATE; hard DELETE kept for ownership parity).
-- service_role continues to bypass RLS (relforcerowsecurity remains off).

ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all comment operations" ON public.comments;
DROP POLICY IF EXISTS comments_select_via_post ON public.comments;
DROP POLICY IF EXISTS comments_insert_own_visible ON public.comments;
DROP POLICY IF EXISTS comments_update_own ON public.comments;
DROP POLICY IF EXISTS comments_delete_own ON public.comments;

-- ---------------------------------------------------------------------------
-- Immutable identity on UPDATE (author_id / post_id / parent_id)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comments_enforce_immutable_keys()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  IF NEW.author_id IS DISTINCT FROM OLD.author_id
     OR NEW.post_id IS DISTINCT FROM OLD.post_id
     OR NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    RAISE EXCEPTION 'Comment identity fields are immutable'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_comments_enforce_immutable_keys ON public.comments;
CREATE TRIGGER trg_comments_enforce_immutable_keys
  BEFORE UPDATE ON public.comments
  FOR EACH ROW
  EXECUTE FUNCTION public.comments_enforce_immutable_keys();

COMMENT ON FUNCTION public.comments_enforce_immutable_keys() IS
  'Rejects UPDATEs that change comments.author_id, post_id, or parent_id.';

REVOKE ALL ON FUNCTION public.comments_enforce_immutable_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.comments_enforce_immutable_keys() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- SELECT — authors always see their own comments; others need can_view_post
-- ---------------------------------------------------------------------------
CREATE POLICY comments_select_via_post ON public.comments
  FOR SELECT
  USING (
    author_id = auth.uid()
    OR public.can_view_post(post_id)
  );

-- ---------------------------------------------------------------------------
-- INSERT — own author_id, visible post, valid non-deleted same-post parent
-- ---------------------------------------------------------------------------
CREATE POLICY comments_insert_own_visible ON public.comments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND author_id = auth.uid()
    AND public.can_view_post(post_id)
    AND (
      parent_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.comments parent
        WHERE parent.id = parent_id
          AND parent.post_id = post_id
          AND COALESCE(parent.is_deleted, false) = false
      )
    )
  );

-- ---------------------------------------------------------------------------
-- UPDATE — author may edit/soft-delete own comments (identity locked by trigger)
-- ---------------------------------------------------------------------------
CREATE POLICY comments_update_own ON public.comments
  FOR UPDATE
  TO authenticated
  USING (author_id = auth.uid())
  WITH CHECK (author_id = auth.uid());

-- ---------------------------------------------------------------------------
-- DELETE — author may hard-delete own comments (client uses soft-delete UPDATE)
-- ---------------------------------------------------------------------------
CREATE POLICY comments_delete_own ON public.comments
  FOR DELETE
  TO authenticated
  USING (author_id = auth.uid());
