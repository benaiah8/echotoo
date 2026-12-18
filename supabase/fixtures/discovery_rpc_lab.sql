-- Isolated lab for geographic discovery RPCs. Synthetic rows only.
-- Apply after the local geographic migrations. Do not run against production.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$ SELECT '11111111-1111-1111-1111-111111111111'::uuid $$;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END
$roles$;

DO $enum$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'post_type') THEN
    CREATE TYPE public.post_type AS ENUM ('experience', 'hangout', 'rendezvous', 'playbook');
  END IF;
END
$enum$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY,
  user_id uuid UNIQUE,
  username text,
  display_name text,
  avatar_url text,
  echo_preset text,
  deleted_at timestamptz,
  is_private boolean DEFAULT false,
  p2p_discover_enabled boolean DEFAULT true,
  bio text,
  profile_photos jsonb
);

CREATE TABLE IF NOT EXISTS public.posts (
  id uuid PRIMARY KEY,
  type public.post_type,
  caption text,
  author_id uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  selected_dates jsonb,
  tags text[],
  is_anonymous boolean DEFAULT false,
  anonymous_name text,
  anonymous_avatar text,
  status text DEFAULT 'published',
  visibility text DEFAULT 'public',
  is_recurring boolean,
  recurrence_days text[],
  recurrence_ends_on date,
  rsvp_capacity integer,
  rating_enabled boolean,
  rating_average numeric,
  rating_count integer,
  like_count integer DEFAULT 0,
  save_count integer DEFAULT 0,
  comment_count integer DEFAULT 0,
  share_count integer DEFAULT 0,
  discovery_pool text,
  discovery_country_code text,
  discovery_place_id integer,
  discovery_point geography(Point, 4326),
  discovery_label text,
  discovery_timezone text,
  social_discovery_boosted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.follows (
  follower_id uuid,
  following_id uuid,
  status text
);
CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id uuid,
  blocked_id uuid,
  blocker_user_id uuid,
  blocked_user_id uuid
);
CREATE TABLE IF NOT EXISTS public.post_media (
  id uuid PRIMARY KEY,
  post_id uuid,
  ready boolean DEFAULT true,
  kind text,
  video_status text
);
CREATE TABLE IF NOT EXISTS public.people_deck_seen (
  viewer_id uuid,
  user_id uuid,
  opportunity_id uuid,
  item_id uuid,
  scope text
);
CREATE TABLE IF NOT EXISTS public.saved_posts (
  post_id uuid,
  user_id uuid
);
CREATE TABLE IF NOT EXISTS public.post_likes (
  post_id uuid,
  user_id uuid
);
CREATE TABLE IF NOT EXISTS public.post_saves (
  post_id uuid,
  user_id uuid
);
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY,
  conversation_id uuid,
  reference_id uuid,
  message_kind text,
  reference_type text
);
CREATE TABLE IF NOT EXISTS public.discover_pair_up_candidate_pins (
  viewer_id uuid,
  to_opportunity_id uuid
);
CREATE TABLE IF NOT EXISTS public.interest_preferences (
  user_id uuid,
  tag text,
  apply_interests_to_people boolean DEFAULT false,
  home_interested_tags text[],
  home_excluded_tags text[]
);
CREATE TABLE IF NOT EXISTS public.social_opportunity_interests (
  from_opportunity_id uuid,
  to_opportunity_id uuid
);
CREATE TABLE IF NOT EXISTS public.activities (
  id uuid PRIMARY KEY,
  post_id uuid,
  title text,
  images text[],
  order_idx integer,
  location_name text,
  location_url text,
  additional_info jsonb
);
CREATE TABLE IF NOT EXISTS public.social_opportunities (
  id uuid PRIMARY KEY,
  source_post_id uuid,
  creator_id uuid,
  kind text,
  status text,
  occurs_at timestamptz,
  occurs_time_explicit boolean DEFAULT true,
  discoverable_until timestamptz,
  created_at timestamptz DEFAULT now(),
  description text,
  conversation_id uuid
);
CREATE TABLE IF NOT EXISTS public.comments (
  id uuid PRIMARY KEY,
  post_id uuid,
  author_id uuid,
  parent_id uuid,
  is_deleted boolean DEFAULT false,
  content text,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY,
  kind text,
  title text,
  description text,
  direct_user_low uuid,
  direct_user_high uuid
);
CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id uuid,
  user_id uuid,
  left_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.group_up_requests (
  id uuid PRIMARY KEY,
  opportunity_id uuid,
  requester_id uuid,
  status text
);
CREATE TABLE IF NOT EXISTS public.open_plan_requests (
  id uuid PRIMARY KEY,
  opportunity_id uuid,
  requester_id uuid,
  status text
);
CREATE TABLE IF NOT EXISTS public.post_demo_engagement (
  post_id uuid
);
CREATE TABLE IF NOT EXISTS public.managed_publishing_cities (
  user_id uuid PRIMARY KEY,
  publishing_place_id integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.admin_post_action_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text,
  target_post_id uuid,
  actor_user_id uuid,
  metadata jsonb,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.geo_places (
  geoname_id integer PRIMARY KEY,
  name text,
  admin1_name text,
  country_code text,
  timezone text,
  point geography(Point, 4326)
);

CREATE OR REPLACE FUNCTION public.users_are_blocked_pair(a uuid, b uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.can_view_post(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.people_source_is_eligible(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.open_plan_source_is_eligible(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.people_profile_name_matches(display_name text, username text, query text)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT query IS NULL OR display_name ILIKE '%' || query || '%' OR username ILIKE '%' || query || '%'
$$;
CREATE OR REPLACE FUNCTION public.post_has_nonready_attached_video(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.group_up_source_is_eligible(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public._count_active_members(p_conversation_id uuid)
RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE OR REPLACE FUNCTION public.normalize_interest_tag_token(p_tag text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(btrim(p_tag)) $$;
CREATE OR REPLACE FUNCTION public.normalize_interest_tag_array(p_tags text[])
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT p_tags $$;
CREATE OR REPLACE FUNCTION public.is_report_reviewer(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.post_recurrence_series_is_open(p_recurrence_ends_on date)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT p_recurrence_ends_on IS NOT NULL
    AND (now() AT TIME ZONE 'Africa/Addis_Ababa')::date <= p_recurrence_ends_on
    AND (now() AT TIME ZONE 'Africa/Addis_Ababa')::date >= (p_recurrence_ends_on - 29)
$$;
CREATE OR REPLACE FUNCTION public.post_recurrence_covers_addis_day(
  p_selected_dates jsonb, p_created_at timestamptz, p_is_recurring boolean,
  p_recurrence_days text[], p_recurrence_ends_on date, p_day date
) RETURNS boolean LANGUAGE plpgsql STABLE AS $function$
DECLARE v_code text;
BEGIN
  IF COALESCE(p_is_recurring, false) IS NOT TRUE THEN RETURN false; END IF;
  IF p_day IS NULL OR p_recurrence_ends_on IS NULL THEN RETURN false; END IF;
  IF p_day < (p_recurrence_ends_on - 29) OR p_day > p_recurrence_ends_on THEN RETURN false; END IF;
  v_code := CASE EXTRACT(ISODOW FROM p_day)::int
    WHEN 1 THEN 'MO' WHEN 2 THEN 'TU' WHEN 3 THEN 'WE' WHEN 4 THEN 'TH'
    WHEN 5 THEN 'FR' WHEN 6 THEN 'SA' ELSE 'SU' END;
  RETURN v_code = ANY (p_recurrence_days);
END;
$function$;
CREATE OR REPLACE FUNCTION public.people_post_occurs_in_addis_range(p_post_id uuid, p_from date, p_to date)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT (p_from IS NULL AND p_to IS NULL) OR EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = p_post_id
      AND COALESCE(p.is_recurring, false) = false
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) elem
        WHERE ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
              BETWEEN COALESCE(p_from, '-infinity'::date) AND COALESCE(p_to, 'infinity'::date)
      )
  ) OR EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = p_post_id
      AND COALESCE(p.is_recurring, false)
      AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
      AND EXISTS (
        SELECT 1 FROM generate_series(COALESCE(p_from, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date),
          LEAST(COALESCE(p_to, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date + 30),
                (now() AT TIME ZONE 'Africa/Addis_Ababa')::date + 30), interval '1 day') gs(day)
        WHERE public.post_recurrence_covers_addis_day(
          p.selected_dates, p.created_at, p.is_recurring, p.recurrence_days, p.recurrence_ends_on, gs.day::date)
      )
  )
$$;
