-- Disposable local lab only for C6C.
-- Installs minimal Group Up / Open Plan supporting schema + helpers.
-- Eligibility helpers are LAB-SIMPLIFIED (not full production Addis recurrence).
-- Do not run against production.

-- ---------------------------------------------------------------------------
-- Constraints / indexes on social_opportunities
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_opportunities_group_up_conversation_check'
  ) THEN
    ALTER TABLE public.social_opportunities
      ADD CONSTRAINT social_opportunities_group_up_conversation_check
      CHECK ((kind <> 'group_up') OR (conversation_id IS NOT NULL));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_opportunities_open_plan_occurs_at_check'
  ) THEN
    ALTER TABLE public.social_opportunities
      ADD CONSTRAINT social_opportunities_open_plan_occurs_at_check
      CHECK ((kind <> 'open_plan') OR (occurs_at IS NOT NULL));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS social_opportunities_one_active_group_up
  ON public.social_opportunities (creator_id, source_post_id)
  WHERE kind = 'group_up' AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS social_opportunities_one_active_open_plan
  ON public.social_opportunities (creator_id, source_post_id)
  WHERE kind = 'open_plan' AND status = 'active';

-- ---------------------------------------------------------------------------
-- Conversations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  title text,
  created_by uuid,
  direct_user_low uuid,
  direct_user_high uuid,
  last_message_at timestamptz,
  last_message_preview text,
  last_message_sender_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  description text,
  dissolved_at timestamptz,
  CONSTRAINT conversations_description_length_check
    CHECK (description IS NULL OR char_length(description) <= 200)
);

CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id uuid NOT NULL REFERENCES public.conversations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  unread_count integer NOT NULL DEFAULT 0,
  role text NOT NULL DEFAULT 'member',
  notifications_muted boolean NOT NULL DEFAULT false,
  inbox_hidden_at timestamptz,
  history_visible_after timestamptz,
  PRIMARY KEY (conversation_id, user_id),
  CONSTRAINT conversation_members_role_check
    CHECK (role = ANY (ARRAY['admin'::text, 'member'::text]))
);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.conversation_members FROM PUBLIC, anon, authenticated;

-- FK from social_opportunities.conversation_id if missing
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_opportunities_conversation_id_fkey'
  ) THEN
    ALTER TABLE public.social_opportunities
      ADD CONSTRAINT social_opportunities_conversation_id_fkey
      FOREIGN KEY (conversation_id) REFERENCES public.conversations (id) ON DELETE RESTRICT;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL; -- lab may already reference or skip if incompatible
END $$;

-- ---------------------------------------------------------------------------
-- Requests + push outboxes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.group_up_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.social_opportunities (id) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  note text,
  CONSTRAINT group_up_requests_note_len CHECK (note IS NULL OR char_length(note) <= 200),
  CONSTRAINT group_up_requests_status_check
    CHECK (status = ANY (ARRAY['pending','accepted','withdrawn','declined','closed']))
);

CREATE UNIQUE INDEX IF NOT EXISTS group_up_requests_one_unresolved
  ON public.group_up_requests (opportunity_id, requester_id)
  WHERE status = ANY (ARRAY['pending'::text, 'accepted'::text]);

ALTER TABLE public.group_up_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.group_up_requests FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.open_plan_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.social_opportunities (id) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  conversation_id uuid,
  identity_visible_to_host boolean NOT NULL DEFAULT false,
  note text,
  CONSTRAINT open_plan_requests_note_len CHECK (note IS NULL OR char_length(note) <= 200),
  CONSTRAINT open_plan_requests_note_requires_identity
    CHECK (note IS NULL OR identity_visible_to_host IS TRUE),
  CONSTRAINT open_plan_requests_status_check
    CHECK (status = ANY (ARRAY['pending','accepted','withdrawn','declined','closed']))
);

CREATE UNIQUE INDEX IF NOT EXISTS open_plan_requests_one_unresolved
  ON public.open_plan_requests (opportunity_id, requester_id)
  WHERE status = ANY (ARRAY['pending'::text, 'accepted'::text]);

ALTER TABLE public.open_plan_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.open_plan_requests FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.group_up_push_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_kind text NOT NULL,
  recipient_user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  opportunity_id uuid NOT NULL,
  conversation_id uuid,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, event_kind)
);

CREATE TABLE IF NOT EXISTS public.open_plan_request_push_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL,
  request_id uuid NOT NULL UNIQUE,
  opportunity_id uuid NOT NULL,
  source_post_id uuid,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE public.group_up_push_outbox FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.open_plan_request_push_outbox FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Internal helpers (live-compatible minimal)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._normalize_group_title(p_title text)
RETURNS text
LANGUAGE plpgsql IMMUTABLE
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_title text;
BEGIN
  v_title := btrim(COALESCE(p_title, ''));
  IF length(v_title) = 0 THEN
    RAISE EXCEPTION 'Group title is required';
  END IF;
  IF length(v_title) > 80 THEN
    RAISE EXCEPTION 'Group title is too long';
  END IF;
  RETURN v_title;
END;
$function$;

CREATE OR REPLACE FUNCTION public._normalize_group_description(p_description text)
RETURNS text
LANGUAGE plpgsql IMMUTABLE
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_description text;
BEGIN
  IF p_description IS NULL THEN RETURN NULL; END IF;
  v_description := btrim(p_description);
  IF length(v_description) = 0 THEN RETURN NULL; END IF;
  IF length(v_description) > 200 THEN
    RAISE EXCEPTION 'Group description is too long';
  END IF;
  RETURN v_description;
END;
$function$;

CREATE OR REPLACE FUNCTION public._group_up_opportunity_json(o public.social_opportunities)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path TO public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', o.id,
    'source_post_id', o.source_post_id,
    'creator_id', o.creator_id,
    'conversation_id', o.conversation_id,
    'status', o.status,
    'description', o.description,
    'occurs_at', o.occurs_at,
    'occurs_time_explicit', o.occurs_time_explicit,
    'discoverable_until', o.discoverable_until,
    'created_at', o.created_at,
    'closed_at', o.closed_at
  );
$function$;

CREATE OR REPLACE FUNCTION public._count_active_members(p_conversation_id uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
  SELECT COUNT(*)::integer
  FROM public.conversation_members m
  WHERE m.conversation_id = p_conversation_id
    AND m.left_at IS NULL;
$function$;

CREATE OR REPLACE FUNCTION public._create_host_only_group_conversation(
  p_creator_id uuid,
  p_title text,
  p_description text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_title text;
  v_description text;
  v_conv_id uuid;
BEGIN
  IF p_creator_id IS NULL THEN RAISE EXCEPTION 'Missing creator'; END IF;
  v_title := public._normalize_group_title(p_title);
  v_description := public._normalize_group_description(p_description);
  INSERT INTO public.conversations (kind, title, description, created_by)
  VALUES ('group', v_title, v_description, p_creator_id)
  RETURNING id INTO v_conv_id;
  INSERT INTO public.conversation_members (
    conversation_id, user_id, role, unread_count, joined_at
  ) VALUES (v_conv_id, p_creator_id, 'admin', 0, now())
  ON CONFLICT (conversation_id, user_id) DO UPDATE
  SET left_at = NULL, role = 'admin', unread_count = 0, joined_at = now();
  RETURN v_conv_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._lock_active_group_ups_for_conversation(
  p_conversation_id uuid,
  p_creator_id uuid DEFAULT NULL::uuid
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  IF p_conversation_id IS NULL THEN RETURN; END IF;
  PERFORM 1
  FROM public.social_opportunities o
  WHERE o.kind = 'group_up'
    AND o.conversation_id = p_conversation_id
    AND o.status = 'active'
    AND (p_creator_id IS NULL OR o.creator_id = p_creator_id)
  FOR UPDATE;
END;
$function$;

CREATE OR REPLACE FUNCTION public._close_active_group_ups_for_conversation(
  p_conversation_id uuid,
  p_now timestamptz DEFAULT now(),
  p_creator_id uuid DEFAULT NULL::uuid
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_opp_id uuid;
BEGIN
  IF p_conversation_id IS NULL THEN RETURN; END IF;
  FOR v_opp_id IN
    UPDATE public.social_opportunities o
    SET status = 'closed', closed_at = p_now
    WHERE o.kind = 'group_up'
      AND o.conversation_id = p_conversation_id
      AND o.status = 'active'
      AND (p_creator_id IS NULL OR o.creator_id = p_creator_id)
    RETURNING o.id
  LOOP
    UPDATE public.group_up_requests r
    SET status = 'closed',
        resolved_at = COALESCE(r.resolved_at, p_now),
        updated_at = p_now
    WHERE r.opportunity_id = v_opp_id AND r.status = 'pending';
  END LOOP;
END;
$function$;

-- LAB-SIMPLIFIED eligibility (not full production recurrence/Addis rules).
CREATE OR REPLACE FUNCTION public.group_up_source_is_eligible(p_post_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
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
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND (
        auth.uid() IS NULL
        OR NOT public.users_are_blocked_pair(auth.uid(), p.author_id)
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.open_plan_source_is_eligible(p_post_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.posts p
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE p.id = p_post_id
      AND p.type::text = 'experience'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND (
        auth.uid() IS NULL
        OR NOT public.users_are_blocked_pair(auth.uid(), p.author_id)
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.group_up_source_is_eligible(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.open_plan_source_is_eligible(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_group_up_push(p_request_id uuid, p_event_kind text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_recipient uuid;
  v_opportunity_id uuid;
  v_conversation_id uuid;
  v_body text;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'Missing request'; END IF;
  IF p_event_kind = 'request' THEN
    SELECT o.creator_id, o.id, o.conversation_id
    INTO v_recipient, v_opportunity_id, v_conversation_id
    FROM public.group_up_requests r
    JOIN public.social_opportunities o ON o.id = r.opportunity_id
    WHERE r.id = p_request_id AND r.status = 'pending' AND o.kind = 'group_up';
    v_body := 'Someone wants to join your group.';
  ELSE
    RAISE EXCEPTION 'Invalid Group Up push event kind: %', p_event_kind;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Group Up request not found for push enqueue'; END IF;
  INSERT INTO public.group_up_push_outbox (
    event_kind, recipient_user_id, request_id, opportunity_id, conversation_id, body
  ) VALUES (
    p_event_kind, v_recipient, p_request_id, v_opportunity_id, NULL, v_body
  )
  ON CONFLICT (request_id, event_kind) DO NOTHING;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kick_group_up_push_drain(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  -- Lab: no Edge Function kick.
  RETURN;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_open_plan_request_push(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_recipient uuid;
  v_opportunity_id uuid;
  v_source_post_id uuid;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'Missing request'; END IF;
  SELECT o.creator_id, o.id, o.source_post_id
  INTO v_recipient, v_opportunity_id, v_source_post_id
  FROM public.open_plan_requests r
  JOIN public.social_opportunities o ON o.id = r.opportunity_id
  WHERE r.id = p_request_id AND r.status = 'pending' AND o.kind = 'open_plan';
  IF NOT FOUND THEN RAISE EXCEPTION 'Open Plan request not found for push enqueue'; END IF;
  INSERT INTO public.open_plan_request_push_outbox (
    recipient_user_id, request_id, opportunity_id, source_post_id
  ) VALUES (v_recipient, p_request_id, v_opportunity_id, v_source_post_id)
  ON CONFLICT (request_id) DO NOTHING;
END;
$function$;

-- Lab-only withdraw stubs for case 15 (outside photo restriction).
CREATE OR REPLACE FUNCTION public.withdraw_group_up_request(p_opportunity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_req public.group_up_requests%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE public.group_up_requests r
  SET status = 'withdrawn', resolved_at = now(), updated_at = now()
  WHERE r.opportunity_id = p_opportunity_id
    AND r.requester_id = v_me
    AND r.status = 'pending'
  RETURNING * INTO v_req;
  IF NOT FOUND THEN RAISE EXCEPTION 'Group Up request not found'; END IF;
  RETURN jsonb_build_object('request', jsonb_build_object('id', v_req.id, 'status', v_req.status));
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_open_plan(p_opportunity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_row public.social_opportunities%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE public.social_opportunities o
  SET status = 'closed', closed_at = now()
  WHERE o.id = p_opportunity_id
    AND o.creator_id = v_me
    AND o.kind = 'open_plan'
    AND o.status = 'active'
  RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Open Plan not found'; END IF;
  RETURN jsonb_build_object('opportunity', jsonb_build_object('id', v_row.id, 'status', v_row.status));
END;
$function$;

-- ---------------------------------------------------------------------------
-- Seed posts + media + clean prior C6C rows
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
  SELECT 1 FROM storage.objects o WHERE o.bucket_id = v.bucket_id AND o.name = v.name
);

-- Lab posts authored by non-private users
INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, selected_dates, is_recurring
) VALUES
  (
    '10000000-0000-4000-8000-0000000000c1',
    '11111111-1111-4111-8111-111111111111',
    'hangout',
    'C6C owner hangout',
    'published',
    'public',
    jsonb_build_array((now() + interval '7 days')::text),
    false
  ),
  (
    '10000000-0000-4000-8000-0000000000c2',
    '11111111-1111-4111-8111-111111111111',
    'experience',
    'C6C owner experience',
    'published',
    'public',
    '[]'::jsonb,
    false
  ),
  (
    '10000000-0000-4000-8000-0000000000c3',
    '33333333-3333-4333-8333-333333333333',
    'hangout',
    'C6C stranger hangout',
    'published',
    'public',
    jsonb_build_array((now() + interval '7 days')::text),
    false
  ),
  (
    '10000000-0000-4000-8000-0000000000c4',
    '33333333-3333-4333-8333-333333333333',
    'experience',
    'C6C stranger experience',
    'published',
    'public',
    '[]'::jsonb,
    false
  )
ON CONFLICT (id) DO UPDATE
SET status = EXCLUDED.status,
    visibility = EXCLUDED.visibility,
    selected_dates = EXCLUDED.selected_dates,
    author_id = EXCLUDED.author_id;

-- Clean prior lab participation for fixture actors
DELETE FROM public.group_up_push_outbox
WHERE recipient_user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
);
DELETE FROM public.open_plan_request_push_outbox
WHERE recipient_user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
);
DELETE FROM public.group_up_requests
WHERE requester_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);
DELETE FROM public.open_plan_requests
WHERE requester_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);
DELETE FROM public.social_opportunities
WHERE creator_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
)
AND kind IN ('group_up', 'open_plan');

UPDATE public.profiles
SET profile_photos = '{}'::text[]
WHERE user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);

UPDATE public.profiles
SET profile_photos = ARRAY[
  '33333333-3333-4333-8333-333333333333/avatar/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webp'
]::text[]
WHERE user_id = '33333333-3333-4333-8333-333333333333';

DELETE FROM public.user_blocks
WHERE blocker_user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
)
OR blocked_user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);
