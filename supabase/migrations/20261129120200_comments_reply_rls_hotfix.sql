-- Hotfix: qualify outer comments.* columns in comments_insert_own_visible
-- parent EXISTS subquery. Unqualified parent_id/post_id previously bound to
-- the subquery alias and rejected all valid replies.
-- Replaces ONLY the INSERT policy. Does not touch SELECT/UPDATE/DELETE or triggers.

DROP POLICY IF EXISTS comments_insert_own_visible ON public.comments;

CREATE POLICY comments_insert_own_visible ON public.comments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND comments.author_id = auth.uid()
    AND public.can_view_post(comments.post_id)
    AND (
      comments.parent_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.comments parent
        WHERE parent.id = comments.parent_id
          AND parent.post_id = comments.post_id
          AND COALESCE(parent.is_deleted, false) = false
      )
    )
  );
