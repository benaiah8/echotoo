-- Schema-only lab snapshot assembled from production catalog definitions.
-- No rows, credentials, or secrets. Generated for the disposable integration database.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;

DO $enum$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'post_type') THEN
    CREATE TYPE public.post_type AS ENUM ('rendezvous', 'playbook', 'experience', 'hangout');
  END IF;
END
$enum$;

CREATE SEQUENCE IF NOT EXISTS public.interest_tags_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.referral_sources_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.profile_member_no_seq;

CREATE TABLE public.activities (
  id uuid NOT NULL DEFAULT gen_random_uuid(), post_id uuid NOT NULL, order_idx integer NOT NULL, title text, activity_type text, custom_activity text, location_name text, location_desc text, images text[] DEFAULT '{}'::text[], duration text, notes text, created_at timestamp with time zone NOT NULL DEFAULT now(), location_url text, location_notes text, additional_info jsonb, tags text[], section_body text
);

CREATE TABLE public.admin_campaign_sent (
  id uuid NOT NULL DEFAULT gen_random_uuid(), sent_by_user_id uuid NOT NULL, title text NOT NULL, body text NOT NULL, recipient_count integer NOT NULL DEFAULT 0, devices_sent integer NOT NULL DEFAULT 0, post_id uuid, post_type text, target_path text, last_error text, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.admin_post_action_audit (
  id uuid NOT NULL DEFAULT gen_random_uuid(), action text NOT NULL, actor_user_id uuid NOT NULL, target_post_id uuid, old_author_id uuid, new_author_id uuid, metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.app_update_config (
  platform text NOT NULL, latest_version text NOT NULL DEFAULT ''::text, minimum_supported_version text NOT NULL DEFAULT ''::text, update_mode text NOT NULL DEFAULT 'off'::text, title text NOT NULL DEFAULT ''::text, message text NOT NULL DEFAULT ''::text, android_store_url text NOT NULL DEFAULT ''::text, ios_store_url text NOT NULL DEFAULT ''::text, is_active boolean NOT NULL DEFAULT true, updated_at timestamp with time zone NOT NULL DEFAULT now(), updated_by_user_id uuid, latest_build text NOT NULL DEFAULT ''::text, minimum_supported_build text NOT NULL DEFAULT ''::text, store_release_ready boolean NOT NULL DEFAULT false
);

CREATE TABLE public.client_crash_reports (
  id uuid NOT NULL DEFAULT gen_random_uuid(), fingerprint text NOT NULL, first_seen_at timestamp with time zone NOT NULL DEFAULT now(), last_seen_at timestamp with time zone NOT NULL DEFAULT now(), occurrence_count integer NOT NULL DEFAULT 1, status text NOT NULL DEFAULT 'open'::text, source text NOT NULL, error_name text NOT NULL, message text NOT NULL, stack text, component_stack text, route text, page_label text, platform text NOT NULL, app_version text, app_build text, runtime_summary text, last_user_id uuid, resolved_at timestamp with time zone, resolved_by_user_id uuid, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.cloudinary_activity_images_backup (
  activity_id uuid, post_id uuid, images text[], backed_up_at timestamp with time zone
);

CREATE TABLE public.comment_likes (
  id uuid NOT NULL DEFAULT gen_random_uuid(), comment_id uuid NOT NULL, user_id uuid NOT NULL, created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.comment_push_outbox (
  id uuid NOT NULL DEFAULT gen_random_uuid(), recipient_user_id uuid NOT NULL, comment_id uuid NOT NULL, post_id uuid NOT NULL, actor_id uuid NOT NULL, post_type text NOT NULL, body text NOT NULL, status text NOT NULL DEFAULT 'pending'::text, attempts integer NOT NULL DEFAULT 0, devices_sent integer NOT NULL DEFAULT 0, last_error text, processing_at timestamp with time zone, sent_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.comments (
  id uuid NOT NULL DEFAULT gen_random_uuid(), post_id uuid NOT NULL, author_id uuid NOT NULL, parent_id uuid, content text NOT NULL, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now(), is_deleted boolean DEFAULT false, images text[] DEFAULT '{}'::text[]
);

CREATE TABLE public.company_announcement_reads (
  announcement_id uuid NOT NULL, user_id uuid NOT NULL, seen_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.company_announcements (
  id uuid NOT NULL DEFAULT gen_random_uuid(), title text NOT NULL, message text NOT NULL, is_active boolean NOT NULL DEFAULT false, starts_at timestamp with time zone, expires_at timestamp with time zone, created_by uuid, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL, user_id uuid NOT NULL, joined_at timestamp with time zone NOT NULL DEFAULT now(), left_at timestamp with time zone, unread_count integer NOT NULL DEFAULT 0, role text NOT NULL DEFAULT 'member'::text, notifications_muted boolean NOT NULL DEFAULT false, inbox_hidden_at timestamp with time zone, history_visible_after timestamp with time zone
);

CREATE TABLE public.conversation_message_pins (
  conversation_id uuid NOT NULL, message_id uuid NOT NULL, pinned_by uuid NOT NULL, pinned_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.conversations (
  id uuid NOT NULL DEFAULT gen_random_uuid(), kind text NOT NULL, title text, created_by uuid, direct_user_low uuid, direct_user_high uuid, last_message_at timestamp with time zone, last_message_preview text, last_message_sender_id uuid, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now(), description text, dissolved_at timestamp with time zone
);

CREATE TABLE public.discover_pair_up_candidate_pins (
  viewer_id uuid NOT NULL, to_opportunity_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.dm_direct_access_grants (
  id uuid NOT NULL DEFAULT gen_random_uuid(), from_user_id uuid NOT NULL, to_user_id uuid NOT NULL, access_mode text NOT NULL, source_type text NOT NULL, source_id uuid, expires_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.dm_image_objects (
  message_id uuid NOT NULL, object_path text NOT NULL, byte_size integer NOT NULL, content_type text NOT NULL, expires_at timestamp with time zone NOT NULL, expired_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.dm_image_upload_reservations (
  id uuid NOT NULL DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL, sender_user_id uuid NOT NULL, client_message_id uuid NOT NULL, object_path text NOT NULL, status text NOT NULL, expires_at timestamp with time zone NOT NULL, abandoned_at timestamp with time zone, message_id uuid, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.dm_push_outbox (
  id uuid NOT NULL DEFAULT gen_random_uuid(), recipient_user_id uuid NOT NULL, conversation_id uuid NOT NULL, sender_user_id uuid NOT NULL, body text NOT NULL, sender_name text, conversation_kind text, group_name text, status text NOT NULL DEFAULT 'pending'::text, attempts integer NOT NULL DEFAULT 0, devices_sent integer NOT NULL DEFAULT 0, last_error text, processing_at timestamp with time zone, sent_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now(), message_id uuid
);

CREATE TABLE public.edit_staging_gc_outbox (
  post_media_id uuid NOT NULL, bunny_video_id text NOT NULL, claimed_at timestamp with time zone NOT NULL DEFAULT now(), attempt_count integer NOT NULL DEFAULT 0, last_error text, status text NOT NULL DEFAULT 'pending'::text
);

CREATE TABLE public.follows (
  follower_id uuid NOT NULL, following_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), status text NOT NULL DEFAULT 'approved'::text
);

CREATE TABLE public.games (
  id uuid NOT NULL DEFAULT gen_random_uuid(), name text NOT NULL, category text, prompts jsonb DEFAULT '[]'::jsonb, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.geo_admin1_regions (
  country_code text NOT NULL, admin1_code text NOT NULL, name text NOT NULL, ascii_name text NOT NULL, source_revision text NOT NULL
);

CREATE TABLE public.geo_country_boundaries (
  iso_a2 text NOT NULL, name text NOT NULL, boundary geometry(MultiPolygon,4326) NOT NULL, source_revision text NOT NULL, imported_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.geo_places (
  geoname_id integer NOT NULL, name text NOT NULL, ascii_name text NOT NULL, alternate_names text[] NOT NULL DEFAULT '{}'::text[], country_code text NOT NULL, admin1_code text, admin1_name text, point geography(Point,4326) NOT NULL, population bigint NOT NULL DEFAULT 0, timezone text NOT NULL, source_revision text NOT NULL, source_date date, imported_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.geo_tag_scopes (
  tag text NOT NULL, scope_kind text NOT NULL, scope_code text NOT NULL DEFAULT ''::text
);

CREATE TABLE public.group_up_push_outbox (
  id uuid NOT NULL DEFAULT gen_random_uuid(), event_kind text NOT NULL, recipient_user_id uuid NOT NULL, request_id uuid NOT NULL, opportunity_id uuid NOT NULL, conversation_id uuid, body text NOT NULL, status text NOT NULL DEFAULT 'pending'::text, attempts integer NOT NULL DEFAULT 0, devices_sent integer NOT NULL DEFAULT 0, last_error text, processing_at timestamp with time zone, sent_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.group_up_request_view_state (
  host_user_id uuid NOT NULL, conversation_id uuid NOT NULL, last_seen_request_at timestamp with time zone NOT NULL, last_seen_request_id uuid NOT NULL, updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.group_up_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(), opportunity_id uuid NOT NULL, requester_id uuid NOT NULL, status text NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now(), resolved_at timestamp with time zone, note text
);

CREATE TABLE public.interest_preferences (
  user_id uuid NOT NULL, home_interested_tags text[] NOT NULL DEFAULT '{}'::text[], home_excluded_tags text[] NOT NULL DEFAULT '{}'::text[], home_include_untagged boolean NOT NULL DEFAULT true, apply_interests_to_people boolean NOT NULL DEFAULT false, interest_onboarding_completed boolean NOT NULL DEFAULT false, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.interest_tags (
  id integer NOT NULL DEFAULT nextval('interest_tags_id_seq'::regclass), value character varying(50) NOT NULL, label character varying(100) NOT NULL, category character varying(50) DEFAULT 'general'::character varying, display_order integer DEFAULT 0
);

CREATE TABLE public.invite_interests (
  id uuid NOT NULL DEFAULT gen_random_uuid(), thread_id uuid NOT NULL, user_id uuid NOT NULL, interested boolean NOT NULL DEFAULT true, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.invite_message_reactions (
  id uuid NOT NULL DEFAULT gen_random_uuid(), message_id uuid NOT NULL, user_id uuid NOT NULL, reaction_type text NOT NULL DEFAULT 'thumb_up'::text, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.invite_thread_messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(), thread_id uuid NOT NULL, sender_user_id uuid NOT NULL, body text NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.invite_threads (
  id uuid NOT NULL DEFAULT gen_random_uuid(), post_id uuid NOT NULL, inviter_user_id uuid NOT NULL, thread_kind text NOT NULL, expires_at timestamp with time zone, closed_at timestamp with time zone, inviter_message_quota smallint NOT NULL DEFAULT 8, invitee_message_quota smallint NOT NULL DEFAULT 8, max_body_length smallint NOT NULL DEFAULT 400, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.invites (
  id uuid NOT NULL DEFAULT gen_random_uuid(), post_id uuid NOT NULL, inviter_id uuid NOT NULL, invitee_id uuid NOT NULL, status text DEFAULT 'pending'::text, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now(), expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval), note text, thread_id uuid
);

CREATE TABLE public.likes (
  user_id uuid NOT NULL, post_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.locations (
  id uuid NOT NULL DEFAULT gen_random_uuid(), name text NOT NULL, point geography(Point,4326) NOT NULL, notes text, owner_user_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.managed_publishing_cities (
  user_id uuid NOT NULL, publishing_place_id integer NOT NULL, updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL, sender_user_id uuid NOT NULL, body text NOT NULL, client_message_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), message_kind text NOT NULL DEFAULT 'text'::text, reference_type text, reference_id uuid, reference_snapshot jsonb, reply_to_message_id uuid, reply_snapshot jsonb, edited_at timestamp with time zone
);

CREATE TABLE public.notification_settings (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, target_user_id uuid NOT NULL, enabled boolean NOT NULL DEFAULT true, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, actor_id uuid, type text NOT NULL, entity_type text NOT NULL, entity_id uuid NOT NULL, additional_data jsonb DEFAULT '{}'::jsonb, is_read boolean DEFAULT false, created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.open_plan_request_push_outbox (
  id uuid NOT NULL DEFAULT gen_random_uuid(), recipient_user_id uuid NOT NULL, request_id uuid NOT NULL, opportunity_id uuid NOT NULL, source_post_id uuid NOT NULL, body text NOT NULL, status text NOT NULL DEFAULT 'pending'::text, attempts integer NOT NULL DEFAULT 0, devices_sent integer NOT NULL DEFAULT 0, last_error text, processing_at timestamp with time zone, sent_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.open_plan_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(), opportunity_id uuid NOT NULL, requester_id uuid NOT NULL, status text NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now(), resolved_at timestamp with time zone, conversation_id uuid, identity_visible_to_host boolean NOT NULL DEFAULT false, note text
);

CREATE TABLE public.people_deck_seen (
  user_id uuid NOT NULL, scope text NOT NULL, item_id uuid NOT NULL, seen_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.post_demo_engagement (
  post_id uuid NOT NULL, demo_like_count integer NOT NULL DEFAULT 0, demo_save_count integer NOT NULL DEFAULT 0, demo_rating_count integer NOT NULL DEFAULT 0, demo_rating_average numeric(3,2) NOT NULL DEFAULT 0.00, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.post_likes (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, post_id uuid NOT NULL, created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.post_media (
  id uuid NOT NULL DEFAULT gen_random_uuid(), publish_post_id uuid NOT NULL, owner_user_id uuid NOT NULL, post_id uuid, sort_order integer NOT NULL DEFAULT 0, kind text NOT NULL DEFAULT 'video'::text, bunny_video_id text NOT NULL, video_status text NOT NULL DEFAULT 'pending'::text, poster_url text, duration_sec numeric, width integer, height integer, failure_reason text, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.post_ratings (
  id uuid NOT NULL DEFAULT gen_random_uuid(), post_id uuid NOT NULL, user_id uuid NOT NULL, stars integer NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.post_shares (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, post_id uuid NOT NULL, created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.posts (
  id uuid NOT NULL DEFAULT gen_random_uuid(), author_id uuid NOT NULL, type post_type NOT NULL, caption text NOT NULL, duration text, start_at timestamp with time zone, repeat_weekly boolean DEFAULT false, is_anonymous boolean DEFAULT false, tags text[] DEFAULT '{}'::text[], hero_images text[] DEFAULT '{}'::text[], created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now(), visibility text DEFAULT 'public'::text, rsvp_capacity integer, selected_dates jsonb, is_recurring boolean, recurrence_days text[], status text DEFAULT 'published'::text, anonymous_name text, anonymous_avatar text, rating_enabled boolean NOT NULL DEFAULT false, rating_average numeric(3,2) NOT NULL DEFAULT 0, rating_count integer NOT NULL DEFAULT 0, like_count integer NOT NULL DEFAULT 0, save_count integer NOT NULL DEFAULT 0, comment_count integer NOT NULL DEFAULT 0, media_order jsonb, social_discovery_boosted_at timestamp with time zone, recurrence_ends_on date, discovery_place_id integer, discovery_country_code text, discovery_point geography(Point,4326), discovery_label text, discovery_timezone text, discovery_pool text
);

CREATE TABLE public.profile_private (
  user_id uuid NOT NULL, date_of_birth date, gender text, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.profiles (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, username text, display_name text, avatar_url text, bio text, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now(), xp integer NOT NULL DEFAULT 0, last_profile_edit_at timestamp with time zone, last_username_change_at timestamp with time zone, member_no bigint DEFAULT nextval('profile_member_no_seq'::regclass), instagram_url text, tiktok_url text, telegram_url text, selected_tags text[] DEFAULT '{}'::text[], referral_source character varying(100) DEFAULT NULL::character varying, user_number integer, onboarding_completed boolean DEFAULT false, onboarding_step integer DEFAULT 0, is_private boolean NOT NULL DEFAULT false, social_media_public boolean NOT NULL DEFAULT false, deleted_at timestamp with time zone, p2p_discover_enabled boolean NOT NULL DEFAULT true, echo_preset text, profile_photos text[] NOT NULL DEFAULT '{}'::text[]
);

CREATE TABLE public.push_devices (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, token text NOT NULL, platform text NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now(), android_alert_channel text
);

CREATE TABLE public.referral_sources (
  id integer NOT NULL DEFAULT nextval('referral_sources_id_seq'::regclass), value character varying(100) NOT NULL, label character varying(200) NOT NULL, display_order integer DEFAULT 0
);

CREATE TABLE public.report_reviewer_audit (
  id uuid NOT NULL DEFAULT gen_random_uuid(), action text NOT NULL, actor_user_id uuid NOT NULL, target_user_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.report_reviewers (
  user_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), can_manage_reviewers boolean NOT NULL DEFAULT false
);

CREATE TABLE public.reports (
  id uuid NOT NULL DEFAULT gen_random_uuid(), reporter_user_id uuid NOT NULL, report_kind text NOT NULL, target_post_id uuid, target_profile_id uuid, target_owner_user_id uuid NOT NULL, target_owner_profile_id uuid, post_type text, reason text NOT NULL, details text, status text NOT NULL DEFAULT 'open'::text, created_at timestamp with time zone NOT NULL DEFAULT now(), reviewed_at timestamp with time zone, reviewed_by_user_id uuid
);

CREATE TABLE public.reposts (
  user_id uuid NOT NULL, post_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.rsvp_responses (
  id uuid NOT NULL DEFAULT gen_random_uuid(), post_id uuid NOT NULL, user_id uuid NOT NULL, status text NOT NULL DEFAULT 'going'::text, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.rsvps (
  user_id uuid NOT NULL, post_id uuid NOT NULL, status text NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.saved_event_reminder_sent (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, post_id uuid NOT NULL, occurrence_date date NOT NULL, reminder_kind text NOT NULL DEFAULT 'day_before'::text, status text NOT NULL DEFAULT 'pending'::text, attempts integer NOT NULL DEFAULT 0, devices_sent integer NOT NULL DEFAULT 0, last_error text, sent_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.saved_posts (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL, post_id uuid NOT NULL, created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.saves (
  user_id uuid NOT NULL, post_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.social_opportunities (
  id uuid NOT NULL DEFAULT gen_random_uuid(), kind text NOT NULL, source_post_id uuid NOT NULL, creator_id uuid NOT NULL, status text NOT NULL DEFAULT 'active'::text, description text, discoverable_until timestamp with time zone NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), closed_at timestamp with time zone, occurs_at timestamp with time zone, conversation_id uuid, occurs_time_explicit boolean NOT NULL DEFAULT true
);

CREATE TABLE public.social_opportunity_interests (
  id uuid NOT NULL DEFAULT gen_random_uuid(), from_opportunity_id uuid NOT NULL, to_opportunity_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), discover_sourced boolean NOT NULL DEFAULT false
);

CREATE TABLE public.usage_daily (
  day date NOT NULL, metric text NOT NULL, event_count integer NOT NULL DEFAULT 0
);

CREATE TABLE public.usage_daily_actors (
  day date NOT NULL, metric text NOT NULL, user_id uuid NOT NULL
);

CREATE TABLE public.usage_ingest_dedupe (
  user_id uuid NOT NULL, dedupe_id uuid NOT NULL, day date NOT NULL, metric text NOT NULL
);

CREATE TABLE public.user_activities (
  id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid, title text NOT NULL, activity_type text, custom_activity text, location_desc text, tags text[] DEFAULT '{}'::text[], location text, images text[] DEFAULT '{}'::text[], additional_info jsonb DEFAULT '[]'::jsonb, duration text, duration_notes text, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.user_blocks (
  id uuid NOT NULL DEFAULT gen_random_uuid(), blocker_user_id uuid NOT NULL, blocked_user_id uuid NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.user_discovery_preferences (
  user_id uuid NOT NULL, origin text NOT NULL, mode text NOT NULL, country_code text, place_id integer, center geography(Point,4326), radius_m integer NOT NULL DEFAULT 50000, home_place_id integer, timezone text, center_accuracy_m integer, center_updated_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now()
);
