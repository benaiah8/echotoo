# Feature dependencies

This is the blast radius for a future country, market, city, or radius gate. It does not choose that product. Ranking mechanics are in [DATA_AND_RANKING.md](DATA_AND_RANKING.md).

A gate that exists only inside one RPC still leaves every other read path global. Paths below are **confirmed** when the deployed function or client route was inspected and has no location predicate. They are **unresolved** when a second RPC might still filter and that body was not read.

## Confirmed global read paths

These return or open content with no viewer coordinate, country, or city argument today.

| Path | Why it bypasses a list-only gate |
|---|---|
| `get_feed_with_related_data` | Home. No `locations` reference. Arguments are type, tags, search, viewer, dates, friends, interests |
| `list_combined_discover_candidates`, `list_discover_pair_up_candidates`, `list_pair_up_candidates`, `list_open_plan_candidates`, `list_group_up_candidates` | People lists. Date and viewer only |
| `get_home_hangout_occurrence_day_counts`, `get_people_opportunity_day_counts` | Calendar badges. Addis dates, not a market |
| `/hangout/:id` and `/experience/:id` | Direct open. `src/router/Paths.ts`. Not a ranked page |
| `posts` visible select for `anon` and `authenticated` | Table policy, separate from list RPCs |
| Realtime on `posts`, `comments`, `post_likes`, `notifications` | Publication has no geo filter |
| Profile social lists and saved posts | `list_profile_social_opportunities` exists and was not given a location argument in this pass. Saved posts are a follow of `post_id` |
| Push and outbox cron | DM, comment, Group Up, and Open Plan jobs send from ids already stored. No geo column on those outboxes was found |
| `activities` place strings | Display text. Not an eligibility predicate |
| `locations` | Empty, unused by ranking. Reading it from the client is owner-scoped and would not filter the feed |

Search on Home is `p_search`. Search on People is `p_query` plus the date range. Both are text filters on the same global pools.

## Surface-by-surface impact

If eligibility changes, each of these needs an explicit decision. “Untouched” means a geo gate on lists would not implement itself there.

| Area | What exists | If the gate is only on the list RPCs |
|---|---|---|
| Authentication | JWT, anon key, about 4,155 users | Untouched. No home region on the auth user was queried |
| Profiles | `is_private`, tags, `p2p_discover_enabled`, onboarding columns | No country column. Privacy still applies inside whatever set the RPC returns |
| Onboarding | Client skips the welcome screen. DB still has onboarding fields. Interest onboarding flag exists on 2 preference rows | A market question is **not decided** and has nowhere to be stored |
| Posts and Events | `posts` hangout vs experience, author, tags, schedule | Home and detail stay global until their own predicates change |
| Places | Activity text. Composer maps. Empty `locations.point` | Map pins do not define the audience |
| Duo, Plans, Groups | Opportunity kinds and source post | Their list RPCs are global aside from Addis dates. Group Yours ignores the date filter and would also ignore a date-only implementation of geo |
| Search | `p_search`, `p_query`, caption trigram, tags GIN | Searches the same unscoped pool |
| Tags and hashtags | `posts.tags`, profile tags, 24 interest tags. No hashtag table | Tags are not a place |
| Interest preferences | 2 saved rows. Feed default includes untagged | Almost no one has a preference to combine with a market |
| Special notes | `social_opportunities.description` | Rides along with the opportunity. Not a filter |
| Calendar counts | Addis day-count RPCs | Counts would disagree with a geo-filtered list until those RPCs share the predicate |
| Ranking | Window, unseen cursor, interest, follows | Cache identity is user plus those arguments. A new dimension must be part of the identity or pages mix |
| Caches | `dataCache` (48 entries), People filter key, Home feed arguments | Same identity rule |
| Seen state | `people_deck_seen` | Old seen keys refer to the previous global set |
| Privacy and blocks | `is_private`, `user_blocks` | Still required inside a smaller set. They are not a substitute for geo |
| Direct links | Post paths, message paths, `/messages?tab=requests` | Open by id |
| Messaging | Conversations and realtime | Not feed eligibility. A message can point at a post the list would hide |
| Notifications | `notifications` table and realtime | Same |
| Administration | 2 reviewers, 5 boosted posts, audit table | Boost is global on the payload. `src/lib/homeFeedRankingV2.ts` says the boost is not a score term |
| Assigned authorship | `posts.author_id` only | No assigned-account or audience-list table was found |

## Unresolved bypass questions

- Whether post-detail fetches check visibility only, or also call a list helper.
- Whether `list_profile_social_opportunities` embeds Addis or privacy rules the list RPCs do not.
- Whether any Edge Function selects posts for push without going through the list RPCs. The repo contains those functions. Deployment was not checked.
- How Home combines `p_occurs_tz` with the hardcoded Addis string.
