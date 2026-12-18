# Data and ranking

Table ownership and RLS are in [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md). This file is how rows become a feed.

## What eligibility is today

**Verified** on the deployed functions. A list is constrained by viewer identity, profile privacy, the follow graph, blocks, interest tag arguments, opportunity status, `discoverable_until`, and an Addis calendar range. No deployed list function mentions `locations` or `st_dwithin`.

## Calendar

**Verified.** Database timezone is UTC.

`people_post_occurs_in_addis_range(post_id, from, to)` hardcodes Africa/Addis_Ababa. These deployed functions call it: `list_combined_discover_candidates`, `list_discover_pair_up_candidates`, `list_pair_up_candidates`.

These functions mention `Africa/Addis_Ababa` in their own bodies: `get_feed_with_related_data`, `get_home_hangout_occurrence_day_counts`, `get_people_opportunity_day_counts`, `list_open_plan_candidates`, `list_group_up_candidates`. Home’s function does **not** call the shared helper. It also accepts `p_occurs_tz`.

**Unresolved.** Which branch of `get_feed_with_related_data` wins when `p_occurs_tz` is set and the body also contains the Addis string. The function body was not copied.

Client date bounds are `peopleDateBounds` in `src/lib/people/peopleSearchFilter.ts`. Today’s chip is a day fetch, not the calendar sheet. Group Yours does not send a date window.

## Ranking RPCs

**Verified** signatures and defaults on 6 Dec 2026. All are `SECURITY DEFINER`.

| RPC | Defaults that matter |
|---|---|
| `get_feed_with_related_data` | limit 12, offset 0, friends-only false, `p_include_untagged` true. Accepts type, tags, search, viewer, `p_occurs_on`, `p_occurs_tz`, date range, interest tags |
| `list_combined_discover_candidates` | limit 20, `p_window` default 0. Also cursor, query, date range |
| `list_discover_pair_up_candidates` | limit 20, `p_window` default NULL |
| `list_pair_up_candidates` | source post, limit, offset, query, date range. No window |
| `list_open_plan_candidates` | limit, cursor, date range |
| `list_group_up_candidates` | limit, cursor, query, date range, source kind |
| `get_my_interest_preferences` | no arguments |

**Historical, still accurate for the client.** `src/lib/featureFlags.ts`: Discover ranking v3 (`p_window` on the events RPC) is off unless Vite dev and `VITE_PEOPLE_DISCOVER_V3_LOCAL=1`. Omitting the argument matches the deployed NULL default. Combined always sends `p_window` 0..7 from `src/api/services/discoverCombined.ts`. A refresh with a null cursor advances that window. The server default is already 0.

**Historical client contract, not a live SQL dump.** `src/lib/homeFeedRankingV2.ts` describes event-first For You: one interest match, hard exclusion of Not Interested, seen/unseen as a client cycle, and `social_discovery_boosted_at` as payload rather than a vertical score. The MD5 in that file is a note, not a check against the database on 6 Dec 2026.

People unseen-first and creator rotation are cursor fields. The client stores seen ids in `people_deck_seen` and must not recycle a deck until `hasMore` is false. Discover no-growth can pause automatic paging while `hasMore` stays true (`src/lib/people/matchDeckNavigation.ts`).

## Tags, notes, authorship

**Verified.** Tags are `posts.tags` (text array) plus `profiles.selected_tags` and `interest_preferences` arrays. There is no hashtag table. The People note is `social_opportunities.description`. Authorship is `posts.author_id`. Admin distribution is the boost timestamp on 5 posts, not a second author and not a city list.

Interest preferences exist and are almost unused: 2 rows against about 4,158 profiles. The tag catalog has 24 rows.

## PostGIS and maps

**Verified.** PostGIS 3.3.7 is installed. The only product geography column is `public.locations.point` (`geography(Point)`), with name, notes, and `owner_user_id`. The table has 0 rows and a GiST index `idx_locations_point`. Owner RLS policies exist. No list RPC reads the table.

Google (`LocationPickerGoogle`) and Leaflet are composer UI. They are not a deployed radius search.

**Deployed foundation.** `supabase/migrations/20270110120000_geographic_foundation.sql` is registered once as `geographic_foundation`. Production has `geo_places`, `geo_admin1_regions`, `geo_country_boundaries`, private `user_discovery_preferences`, `managed_publishing_cities`, `geo_tag_scopes`, and nullable `posts.discovery_*` columns. Client grants are revoked and RLS has no policies. List RPCs do not read these objects. `public.locations` stays as it is. The earlier local container `echotoo-geo-l51e` was PostgreSQL 17.0 and PostGIS 3.4.3 and has been removed. Production remains PostgreSQL 17.6 and PostGIS 3.3.7.

**Imported reference data.** Production revision `geonames-2026-12-05+ne-5.1.1` is GeoNames `cities500` and `admin1CodesASCII` (Last-Modified 5 Dec 2026, CC BY 4.0) plus Natural Earth 1:10m admin-0 countries 5.1.1 (public domain, file dated 13 May 2022). The files stay in ignored `.geo-datasets/` and are not part of the frontend build. Verified counts on 7 Dec 2026: 237,637 places, 3,924 admin-1 regions, 239 country polygons. `pg_total_relation_size` is 128,671,744, 516,096, and 6,455,296 bytes, 135,643,136 bytes together (129.36 MiB). Every boundary is valid, geographic indexes are valid, and no place points at a missing admin-1 row.

Thirteen Natural Earth features have neither `ISO_A2` nor `ISO_A2_EH` as an alpha-2 code (Somaliland, Northern Cyprus, and other disputed or unassigned polygons). They are reported and not given a guessed code. France, Norway, Kosovo, and Taiwan use `ISO_A2_EH`. Features that share a code, such as Australia and its outlying islands, are merged into one multipolygon. GeoNames codes `BQ`, `CC`, `CX`, `GF`, `GP`, `MQ`, `RE`, `SJ`, `TK`, and `YT` have cities but no separate Natural Earth country polygon. 182 cities have no boundary row, and 4,891 city points sit outside their 1:10m polygon, mostly on simplified coasts. Suva is 1.4 km outside the Fiji polygon. Addis Ababa, Awasa (the GeoNames name for Hawassa), Las Vegas, and New York City are inside. Henderson is 20.5 km from Las Vegas. Reno is 555 km away and New York City is 3,593 km away.

**Data scopes.** Global facts stay global: the platform has no city-scoped member total. Profile `member_no` is a personal serial, and on 7 Dec 2026 its maximum was 6,912 while `auth.users` had 4,195 rows, `profiles` 4,198, one profile with `deleted_at`, three profiles without an auth user, and no auth user banned or deleted. Distinct `member_no` values equal the profile count, so the gap under 6,912 is unused numbers, not a second population. Geographic scope is Home, Events, Discover, Duo, Open Plans, new Group Up, search, recommendations, calendars, and local tag counts. Personal scope is saved posts, messages, follows, joined groups, and a direct post the viewer is allowed to open. `list_pair_up_candidates` stays a read of one known source. Discovery SQL still dates unclassified rows in `Africa/Addis_Ababa`, which keeps historical Ethiopian events on their current days.

**Time zones.** `src/lib/timeZones.ts` separates the event zone, the discovery zone, the device zone, `Africa/Addis_Ababa`, and UTC. Home and People date filters take the discovery zone from the shared location identity. A legacy identity still sends `Africa/Addis_Ababa`. A wall time is converted to UTC in the event zone. A missing spring-forward minute moves forward. A repeated fall-back minute keeps the earlier instant. A weekly local hour stays on that hour across a daylight-saving change. An event instant is then tested against the discovery day's UTC window. Stored Ethiopian timestamps are not rewritten. `applyPublishingSchedule` returns the create-flow array while `GEOGRAPHIC_PUBLISHING_RPC_ENABLED` is false. `20270112135000` adds `instant_on_discovery_day`, `recurrence_hits_discovery_day`, and `schedule_event_in_place`. The recurrence helper calls `post_recurrence_covers_addis_day` when both zones are `Africa/Addis_Ababa`. Any other same-zone pair uses `recurrence_covers_local_day`, which is the same weekday window without a per-minute conversion. Cross-zone checks stay on the one or two overlapping local dates. `recurrence_hits_discovery_day` does that conversion in a small plpgsql body so a request does not rebuild a per-row SQL plan. Same-zone calls do not enter it. People list and calendar functions take `p_occurs_tz` with default `Africa/Addis_Ababa`, so existing callers stay on the Addis path. `list_pair_up_candidates` is unchanged. `set_post_discovery_place` can replace `selected_dates` from a wall clock through `schedule_event_in_place`, and a verified row rejects a direct schedule update. A different event zone checks only the event-local dates overlapping that discovery day. Home feed date filters and the Home calendar use those helpers. People, Open Plans, and Group Up date filters use `p_occurs_tz`, which defaults to `Africa/Addis_Ababa`. `schedule_event_in_place` reads `geo_places.timezone` and rejects a client instant that does not match. `20270113120000` is the local write path. It accepts only a place id, and the function copies the other discovery fields. A client-supplied country, coordinate, label, or timezone is not an argument. International publication stays closed: a non-ET place may sit on a draft, and a trigger rejects a published non-ET row even through `publishDraft` or a direct status update. `set_managed_publishing_city` updates the editorial default and writes `set_publishing_city` to `admin_post_action_audit`. It does not move existing posts. The client flag `GEOGRAPHIC_PUBLISHING_RPC_ENABLED` is false, so production publishes with the current payload. Event dates are still stored as the writer sent them. The place timezone is kept for the next scheduling group, and international event publication stays closed until that group interprets local times in the place timezone.

**Legacy classification, deployed.** `20270111120000` / `legacy_ethiopian_discovery_pool` is registered. It sets `discovery_pool` to `et_legacy` only where that pool and every other discovery field are null. `src/api/services/posts.ts` `insertPost` still omits discovery fields, so a current client leaves `discovery_pool` null. There is no trigger that classifies a later insert.

**Discovery eligibility, local only.** `20270112120000` holds the shared predicates, `resolve_active_discovery`, and `discovery_candidate_post_ids`. The candidate function is SQL, so PostgreSQL 17 can inline its `UNION ALL`. A direct join of that function used the spatial index in 24 ms on 47,000 rows. The same logic behind `EXISTS` took 85 ms. A plpgsql wrapper stayed a Function Scan and was not used. `discovery_international_release_enabled()` returns false. A client argument or session setting cannot change it. `20270112140000` joins the Home feed to that function before scoring and pagination. A normal post from an approved follow is added with `UNION` on that same candidate set, except for Events, Today, and date ranges. Drafts stay out. Verified posts outside Ethiopia join that follow branch only while `discovery_international_release_enabled()` is true. Calendar counts and the tag catalog keep the geographic candidate function alone. `get_bounded_tag_catalog` also returns a tag whose `geo_tag_scopes` row is global or matches the discovery country, admin-1, or city, with a count only from eligible local posts. Global starter tokens stay in the catalog. `20270112150000` does the same for Home calendar counts, People calendar counts, Combined Discover, standalone Discover and Duo, Open Plans, Group Up, and the bounded tag catalog. `list_pair_up_candidates` remains a read for one known source post. Home date filters and the Home calendar use `20270112135000`. That file sorts before the feed. Addis/Addis recurrence still calls `post_recurrence_covers_addis_day`. People, Open Plans, and Group Up date filters remain Addis civil dates. The client sends the shared discovery zone, which is that same zone for a legacy identity. `getAvailableTags` reads the bounded catalog. Saved posts, direct posts, messages, and joined groups are not discovery lists.

On 50,000 synthetic rows, a legacy filter added about 0.7 ms to a 6.8 ms scan. An Ethiopian `OR` took 126.9 ms without the spatial index. The inlined `UNION ALL` join took 24.2 ms and used both discovery indexes. An international 50 km query took 1.9 ms.

`src/lib/discoveryIdentity.ts` stores one 0.01-degree center. The cache key and the RPC use that same center. `GEOGRAPHIC_DISCOVERY_RPC_ENABLED` is on for `npm run dev` and `npm run build`. Those clients send the shared discovery identity. The deployed functions still default a missing identity to legacy. Both international gates stay false, so an international scope stays closed. A non-legacy identity returns an empty discovery result instead of the unscoped Ethiopian RPC. Legacy cache keys are unchanged. The location selector is one component on the Home filter row and the People header. Standard builds show it. Geographic profile, preference, and publish writes follow `GEOGRAPHIC_RELEASE_PERSISTENCE_ENABLED` in both the development server and a production build. A chosen place is stored per account once those writes are allowed. A denied GPS reading does not replace it, and an unresolved place does not return to Addis. A location change refreshes the visible Home or People surface and leaves an inactive surface until it is shown. `20270112160000` is deployed. It adds city search, including alternate names, country resolution, and private preference RPCs. The preference functions reject a missing `auth.uid()`.

**Discovery writes.** `20270112130000` is deployed. It revokes table `INSERT` and `UPDATE` on `posts` and grants them back on every current non-discovery column. Anon and authenticated retain `SELECT` on the discovery columns. They have no `INSERT` or `UPDATE` on those columns. `insertPost` and `publishDraft` do not name the discovery columns. The seven geographic files were applied in one transaction with `scripts/apply-geographic-release.ps1`. `posts_guard_discovery_write` is security definer so it can read the revoked write-guard table, and publishing calls the zero-argument `is_report_reviewer()`. Both gates remain `SELECT false`.

Rollback of the feed function, before any verified international post exists, is the deployed body above. After international posts exist, do not restore the unrestricted function. Keep the legacy and Ethiopian fence.

The foundation and reference import have been run. `--allow-rejections` does not authorize a production write. Do not run the import again for this revision.

Rollback of the empty schema is the `DROP` list in the foundation migration header, only while no post or preference references a place. Do not drop `geo_places` after a post points at it. Legacy classification rollback is a null `discovery_pool` on `et_legacy` rows whose other discovery fields are null, and only before another writer uses that pool.

**Next geographic feed correction.** Performance has approved scope-aware feed ownership. The client change that follows the API work in `20270116120000_search_discovery_cities_plan.sql` has to keep these contracts: typed request outcomes; scope-aware ownership; generation fencing; valid cache reuse; independent scroll viewports; preserved progressive presentation; backend-consumed pagination offsets; separate viewing history and scope-specific browsing-cycle completion. That change does not alter Duo or personal resources. Both international gates stay false until a later release decision.
