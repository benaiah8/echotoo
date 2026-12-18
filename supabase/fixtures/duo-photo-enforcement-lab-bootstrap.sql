-- Disposable local lab only. Prepares Duo tables + Connect RPCs for C6B asserts.
-- Assumes C6A helpers already applied. Do not run against production.

-- ---------------------------------------------------------------------------
-- Tables (IF NOT EXISTS — live-compatible minimal shape)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.social_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind = ANY (ARRAY['pair_up'::text, 'group_up'::text, 'open_plan'::text])),
  source_post_id uuid NOT NULL REFERENCES public.posts (id) ON DELETE CASCADE,
  creator_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status = ANY (ARRAY['active'::text, 'closed'::text, 'expired'::text])),
  description text,
  discoverable_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  occurs_at timestamptz,
  conversation_id uuid,
  occurs_time_explicit boolean NOT NULL DEFAULT true
);

CREATE UNIQUE INDEX IF NOT EXISTS social_opportunities_one_active_pair_up
  ON public.social_opportunities (creator_id, source_post_id)
  WHERE kind = 'pair_up' AND status = 'active';

ALTER TABLE public.social_opportunities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.social_opportunities FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.social_opportunity_interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_opportunity_id uuid NOT NULL REFERENCES public.social_opportunities (id) ON DELETE CASCADE,
  to_opportunity_id uuid NOT NULL REFERENCES public.social_opportunities (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  discover_sourced boolean NOT NULL DEFAULT false,
  CONSTRAINT social_opportunity_interests_not_self CHECK (from_opportunity_id <> to_opportunity_id),
  CONSTRAINT social_opportunity_interests_pair_unique UNIQUE (from_opportunity_id, to_opportunity_id)
);

ALTER TABLE public.social_opportunity_interests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.social_opportunity_interests FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.discover_pair_up_candidate_pins (
  viewer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  to_opportunity_id uuid NOT NULL REFERENCES public.social_opportunities (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (viewer_id, to_opportunity_id)
);

ALTER TABLE public.discover_pair_up_candidate_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.discover_pair_up_candidate_pins FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- people_source_is_eligible (lab install if missing)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.people_source_is_eligible(p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.posts p
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE p.id = p_post_id
      AND p.type::text IN ('hangout', 'experience')
      AND COALESCE(p.status, 'published') = 'published'
      AND public.can_view_post(p.id)
      AND (
        auth.uid() IS NULL
        OR NOT public.users_are_blocked_pair(auth.uid(), p.author_id)
      )
      AND (
        p.type::text <> 'hangout'
        OR COALESCE(p.is_recurring, false) = true
        OR COALESCE(jsonb_array_length(COALESCE(p.selected_dates, '[]'::jsonb)), 0) = 0
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
          WHERE NULLIF(btrim(elem), '') IS NOT NULL
            AND (btrim(elem))::timestamptz >= now()
        )
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.people_source_is_eligible(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.people_source_is_eligible(uuid) TO postgres, service_role;

-- ---------------------------------------------------------------------------
-- Connect wrappers (unchanged live bodies — call join/express)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.connect_discover_pair_up(p_to_opportunity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_target_creator uuid;
  v_source_post_id uuid;
  v_viewer_discover boolean;
  v_target_discover boolean;
  v_join jsonb;
  v_express jsonb;
  v_opportunity jsonb;
  v_interest_from uuid;
  v_interest_to uuid;
  v_stamped integer := 0;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_to_opportunity_id IS NULL THEN
    RAISE EXCEPTION 'Missing target opportunity';
  END IF;

  SELECT * INTO v_to FROM public.social_opportunities o WHERE o.id = p_to_opportunity_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Target opportunity not found'; END IF;

  IF v_to.kind <> 'pair_up' OR v_to.status <> 'active' OR v_to.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;
  IF v_to.creator_id = v_me THEN RAISE EXCEPTION 'Cannot connect with yourself'; END IF;

  v_target_creator := v_to.creator_id;
  v_source_post_id := v_to.source_post_id;

  PERFORM pr.user_id
  FROM public.profiles pr
  WHERE pr.user_id IN (v_me, v_target_creator)
  ORDER BY pr.user_id
  FOR UPDATE;

  SELECT pr.p2p_discover_enabled INTO v_viewer_discover
  FROM public.profiles pr WHERE pr.user_id = v_me AND pr.deleted_at IS NULL;
  IF NOT FOUND OR v_viewer_discover IS NOT TRUE THEN
    RAISE EXCEPTION 'Discover is not enabled';
  END IF;

  SELECT pr.p2p_discover_enabled INTO v_target_discover
  FROM public.profiles pr WHERE pr.user_id = v_target_creator AND pr.deleted_at IS NULL;
  IF NOT FOUND OR v_target_discover IS NOT TRUE THEN
    RAISE EXCEPTION 'Target is not available in Discover';
  END IF;

  IF NOT public.people_source_is_eligible(v_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;
  IF public.users_are_blocked_pair(v_me, v_target_creator) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  v_join := public.join_pair_up(v_source_post_id, NULL);
  v_opportunity := v_join -> 'opportunity';
  IF v_opportunity IS NULL OR jsonb_typeof(v_opportunity) = 'null' THEN
    RAISE EXCEPTION 'Join failed';
  END IF;

  v_express := public.express_pair_up_interest(p_to_opportunity_id);
  v_interest_from := NULLIF(v_express ->> 'from_opportunity_id', '')::uuid;
  v_interest_to := NULLIF(v_express ->> 'to_opportunity_id', '')::uuid;
  IF v_interest_from IS NULL OR v_interest_to IS DISTINCT FROM p_to_opportunity_id THEN
    RAISE EXCEPTION 'Discover interest was not recorded';
  END IF;

  UPDATE public.social_opportunity_interests AS interest
  SET discover_sourced = true
  WHERE interest.from_opportunity_id = v_interest_from
    AND interest.to_opportunity_id = v_interest_to;
  GET DIAGNOSTICS v_stamped = ROW_COUNT;
  IF v_stamped <> 1 THEN
    RAISE EXCEPTION 'Discover interest was not recorded';
  END IF;

  INSERT INTO public.discover_pair_up_candidate_pins (viewer_id, to_opportunity_id)
  VALUES (v_me, p_to_opportunity_id)
  ON CONFLICT (viewer_id, to_opportunity_id) DO NOTHING;

  RETURN jsonb_build_object(
    'opportunity', v_opportunity,
    'from_opportunity_id', v_express ->> 'from_opportunity_id',
    'to_opportunity_id', v_express ->> 'to_opportunity_id',
    'matched', COALESCE((v_express ->> 'matched')::boolean, false)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.connect_discover_pair_up(uuid) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.connect_discover_pair_up(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.connect_profile_pair_up(p_to_opportunity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_to public.social_opportunities%ROWTYPE;
  v_target_creator uuid;
  v_source_post_id uuid;
  v_target_discover boolean;
  v_mine_id uuid;
  v_join jsonb;
  v_express jsonb;
  v_opportunity jsonb;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_to_opportunity_id IS NULL THEN RAISE EXCEPTION 'Missing target opportunity'; END IF;

  SELECT * INTO v_to FROM public.social_opportunities o WHERE o.id = p_to_opportunity_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Target opportunity not found'; END IF;
  IF v_to.kind <> 'pair_up' OR v_to.status <> 'active' OR v_to.discoverable_until <= now() THEN
    RAISE EXCEPTION 'Target is not an active Pair Up';
  END IF;
  IF v_to.creator_id = v_me THEN RAISE EXCEPTION 'Cannot connect with yourself'; END IF;

  v_target_creator := v_to.creator_id;
  v_source_post_id := v_to.source_post_id;

  PERFORM pr.user_id
  FROM public.profiles pr
  WHERE pr.user_id IN (v_me, v_target_creator)
  ORDER BY pr.user_id
  FOR UPDATE;

  SELECT pr.p2p_discover_enabled INTO v_target_discover
  FROM public.profiles pr WHERE pr.user_id = v_target_creator AND pr.deleted_at IS NULL;
  IF NOT FOUND OR v_target_discover IS NOT TRUE THEN
    RAISE EXCEPTION 'Target is not available on Profile';
  END IF;

  IF NOT public.people_source_is_eligible(v_source_post_id) THEN
    RAISE EXCEPTION 'Source is not eligible';
  END IF;
  IF public.users_are_blocked_pair(v_me, v_target_creator) THEN
    RAISE EXCEPTION 'Cannot Pair Up with this user';
  END IF;

  SELECT mine.id INTO v_mine_id
  FROM public.social_opportunities mine
  WHERE mine.kind = 'pair_up'
    AND mine.status = 'active'
    AND mine.discoverable_until > now()
    AND mine.creator_id = v_me
    AND mine.source_post_id = v_source_post_id
  LIMIT 1;

  IF v_mine_id IS NULL THEN
    v_join := public.join_pair_up(v_source_post_id, NULL);
    v_opportunity := v_join -> 'opportunity';
    IF v_opportunity IS NULL OR jsonb_typeof(v_opportunity) = 'null' THEN
      RAISE EXCEPTION 'Join failed';
    END IF;
  ELSE
    v_opportunity := (
      SELECT jsonb_build_object(
        'id', mine.id,
        'source_post_id', mine.source_post_id,
        'status', mine.status,
        'description', mine.description,
        'discoverable_until', mine.discoverable_until,
        'created_at', mine.created_at
      )
      FROM public.social_opportunities mine
      WHERE mine.id = v_mine_id
    );
  END IF;

  v_express := public.express_pair_up_interest(p_to_opportunity_id);

  RETURN jsonb_build_object(
    'opportunity', v_opportunity,
    'from_opportunity_id', v_express ->> 'from_opportunity_id',
    'to_opportunity_id', v_express ->> 'to_opportunity_id',
    'matched', COALESCE((v_express ->> 'matched')::boolean, false)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.connect_profile_pair_up(uuid) FROM PUBLIC, anon;
GRANT ALL ON FUNCTION public.connect_profile_pair_up(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Seed media objects + clear prior lab Duo rows for fixture users
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('media', 'media', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.objects (bucket_id, name, owner)
SELECT v.bucket_id, v.name, v.owner
FROM (
  VALUES
    (
      'media',
      '11111111-1111-4111-8111-111111111111/avatar/5faee609-aeb3-4e0c-884f-81e83462c010.webp',
      '11111111-1111-4111-8111-111111111111'::uuid
    ),
    (
      'media',
      '22222222-2222-4222-8222-222222222222/avatar/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp',
      '22222222-2222-4222-8222-222222222222'::uuid
    ),
    (
      'media',
      '33333333-3333-4333-8333-333333333333/avatar/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webp',
      '33333333-3333-4333-8333-333333333333'::uuid
    )
) AS v(bucket_id, name, owner)
WHERE NOT EXISTS (
  SELECT 1 FROM storage.objects o
  WHERE o.bucket_id = v.bucket_id AND o.name = v.name
);

-- Clean prior lab participation for fixture actors (CASCADE interests/pins)
DELETE FROM public.social_opportunities
WHERE creator_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
);

DELETE FROM public.user_blocks
WHERE blocker_user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
)
OR blocked_user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);

UPDATE public.profiles
SET profile_photos = '{}'::text[],
    p2p_discover_enabled = true
WHERE user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
);

-- Target stranger already in pool on owner hangout source
INSERT INTO public.social_opportunities (
  id, kind, source_post_id, creator_id, status, discoverable_until
) VALUES (
  'a0000000-0000-4000-8000-0000000000aa',
  'pair_up',
  '10000000-0000-4000-8000-000000000001',
  '33333333-3333-4333-8333-333333333333',
  'active',
  now() + interval '14 days'
);

UPDATE public.profiles
SET profile_photos = ARRAY[
  '33333333-3333-4333-8333-333333333333/avatar/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webp'
]::text[]
WHERE user_id = '33333333-3333-4333-8333-333333333333';
