-- Production authorization contracts for the local lab.
-- Identities below are synthetic. No production user ids.
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

CREATE OR REPLACE FUNCTION public.is_report_reviewer()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.report_reviewers r
    WHERE r.user_id = auth.uid()
  );
$$;

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_reviewers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS posts_delete_own_v2 ON public.posts;
DROP POLICY IF EXISTS posts_insert_own_v2 ON public.posts;
DROP POLICY IF EXISTS posts_select_own_v2 ON public.posts;
DROP POLICY IF EXISTS posts_select_visible_v2 ON public.posts;
DROP POLICY IF EXISTS posts_update_own_v2 ON public.posts;
DROP POLICY IF EXISTS report_reviewers_select_self ON public.report_reviewers;

CREATE POLICY posts_delete_own_v2 ON public.posts
  FOR DELETE TO authenticated
  USING (author_id = (SELECT auth.uid()));
CREATE POLICY posts_insert_own_v2 ON public.posts
  FOR INSERT TO authenticated
  WITH CHECK (author_id = (SELECT auth.uid()));
CREATE POLICY posts_select_own_v2 ON public.posts
  FOR SELECT TO authenticated
  USING (author_id = (SELECT auth.uid()));
CREATE POLICY posts_select_visible_v2 ON public.posts
  FOR SELECT TO anon, authenticated
  USING (public.can_view_post(id));
CREATE POLICY posts_update_own_v2 ON public.posts
  FOR UPDATE TO authenticated
  USING (author_id = (SELECT auth.uid()))
  WITH CHECK (author_id = (SELECT auth.uid()));
CREATE POLICY report_reviewers_select_self ON public.report_reviewers
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON TABLE public.posts, public.profiles, public.follows, public.user_blocks, public.report_reviewers
  TO anon, authenticated;

ALTER TABLE public.user_discovery_preferences
  ADD CONSTRAINT user_discovery_preferences_pkey PRIMARY KEY (user_id);

INSERT INTO public.profiles (id, user_id, username, display_name)
VALUES (
  '88888888-8888-8888-8888-888888888881',
  '88888888-8888-8888-8888-888888888888',
  'reviewer',
  'Reviewer'
);
INSERT INTO public.report_reviewers (user_id) VALUES ('88888888-8888-8888-8888-888888888888');
