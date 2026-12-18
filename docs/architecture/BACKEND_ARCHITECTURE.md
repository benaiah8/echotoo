# Backend architecture

Live project: `otfbgcvxevwtybfltvuf` (see [SYSTEM_OVERVIEW.md](SYSTEM_OVERVIEW.md)). Queried read-only on 6 Dec 2026. Ranking arguments and timings are in [DATA_AND_RANKING.md](DATA_AND_RANKING.md) and [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md).

## Extensions

**Verified.** PostGIS 3.3.7, `pg_cron` 1.6.4, `pg_net` 0.19.5, `pg_stat_statements` 1.11, `pg_trgm` 1.6, `pgcrypto`, `uuid-ossp`, `supabase_vault`. No `pgvector`.

## Security boundary

**Verified.** The client uses the anon key plus the user JWT. List and feed RPCs used by the product are `SECURITY DEFINER`.

RLS is on for product tables. These tables have RLS and **no policies**, so the Data API cannot read them: `social_opportunities`, `social_opportunity_interests`, `people_deck_seen`, `interest_preferences`, Open Plan and Group Up requests, push outboxes, and the usage tables. People data is reached through definer functions.

`posts` has a visible-to-anon-and-authenticated select policy plus an own-row policy. `profiles` has overlapping select policies, including policies for `public`. `profile_private` (date of birth, gender) is owner-only. `spatial_ref_sys` has RLS off. That is the PostGIS catalog, not product content.

**Unresolved.** The exact `USING` expression of every policy was not copied. Policy names and roles were. Do not treat a policy name as the full predicate.

## Accounts

**Verified.** About 4,155 auth users and 4,158 profiles (4,157 not deleted). Profile columns include username, display name, photos, `echo_preset`, `selected_tags`, referral source, onboarding step and completed flag, `is_private`, `social_media_public`, and `p2p_discover_enabled`. Welcome onboarding is skipped in the client (`SKIP_WELCOME_ONBOARDING` in `src/lib/featureFlags.ts`). The database still has onboarding columns.

`report_reviewers` has 2 rows and a self-select policy. Hiding an admin page in the client is not authorization.

## Content tables

**Verified.**

- `posts`: 790 published rows (600 hangouts, 190 experiences). Author is `posts.author_id` → `profiles`. There is no second assigned-author column. `social_discovery_boosted_at` is set on 5 posts. A local migration, not applied to production, adds nullable `discovery_*` columns. Live `posts` still has no place column. The geographic reference import has run only against a disposable local PostGIS container.
- `activities`: place text (`location_name`, `location_desc`, `location_notes`, `location_url`) and `post_id` → `posts`.
- `post_media`: Bunny id, poster, dimensions, status. `owner_user_id` → `auth.users`.
- `social_opportunities`: kind `pair_up` | `open_plan` | `group_up`, status, `source_post_id`, `creator_id`, `occurs_at`, `occurs_time_explicit`, `description`, `discoverable_until`, `conversation_id`.
- `interest_tags`: 24 catalog rows. `interest_preferences`: 2 rows.
- `people_deck_seen`: unseen state. On the order of 22,000 estimated rows. Largest product table after usage dedupe.
- `post_likes` is the live like table. A separate `likes` table estimates at zero rows.

## Storage, realtime, cron

**Verified.**

- Buckets: `media` (public), `dm-images` (private).
- Realtime publication: `messages`, `conversations`, `conversation_members`, `posts`, `comments`, `post_likes`, `notifications`, `follows`, `saved_posts`, `invite_threads`. Not `social_opportunities`.
- Active `cron.job` rows: flush DM, comment, Group Up, and Open Plan request push outboxes every 2 minutes. DM image cleanup every 15 minutes.

**Unresolved.** Edge Function directories in `supabase/functions/` (Bunny, account delete, post delete, saved-event reminders, admin campaign push) were not checked for deployment. Saved-event reminders and admin campaign push have no row in `cron.job`.

## Observability

**Verified.** `pg_stat_statements` is installed. Platform CPU, memory, and disk headroom were not queried. Stats in [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md) are cumulative since the last reset. When that reset happened is **unresolved**.
