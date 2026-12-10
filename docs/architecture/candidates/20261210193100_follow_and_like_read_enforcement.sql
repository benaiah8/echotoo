-- Enforcement candidate. Do not apply as the lasting database state in P3.5C.
-- Realtime delivery of other people's like inserts still depends on broad post_likes SELECT.
-- The isolated test applies these statements inside a transaction and rolls them back.

DROP POLICY IF EXISTS "Users can view all likes" ON public.post_likes;
CREATE POLICY post_likes_select_own
  ON public.post_likes
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS follows_read_all ON public.follows;
DROP POLICY IF EXISTS p_follows_read ON public.follows;
