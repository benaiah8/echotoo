-- Local only. Not applied to production.
-- Apply with the home feed geographic migration, before a client can call it.
-- Table-level INSERT and UPDATE still cover every column after a column-level
-- revoke, so the table privileges are replaced with grants on every current
-- posts column except the discovery columns. insertPost and publishDraft name
-- only non-discovery columns. SELECT is unchanged. Policies are unchanged.

REVOKE INSERT, UPDATE ON TABLE public.posts FROM authenticated;

GRANT INSERT (
  id,
  author_id,
  type,
  caption,
  duration,
  start_at,
  repeat_weekly,
  is_anonymous,
  tags,
  hero_images,
  created_at,
  updated_at,
  visibility,
  rsvp_capacity,
  selected_dates,
  is_recurring,
  recurrence_days,
  status,
  anonymous_name,
  anonymous_avatar,
  rating_enabled,
  rating_average,
  rating_count,
  like_count,
  save_count,
  comment_count,
  media_order,
  social_discovery_boosted_at,
  recurrence_ends_on
), UPDATE (
  id,
  author_id,
  type,
  caption,
  duration,
  start_at,
  repeat_weekly,
  is_anonymous,
  tags,
  hero_images,
  created_at,
  updated_at,
  visibility,
  rsvp_capacity,
  selected_dates,
  is_recurring,
  recurrence_days,
  status,
  anonymous_name,
  anonymous_avatar,
  rating_enabled,
  rating_average,
  rating_count,
  like_count,
  save_count,
  comment_count,
  media_order,
  social_discovery_boosted_at,
  recurrence_ends_on
) ON TABLE public.posts TO authenticated;
