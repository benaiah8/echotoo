# Architecture decisions

Only items with evidence are listed as decisions. Ideas for geography or the next performance pass are not decisions.

## Accepted

| Decision | Evidence | Consequence |
|---|---|---|
| URL is the tab source of truth. Home, People, Messages, and Profile stay mounted | `PersistentTabContainer.new.tsx` | Back-navigation restores scroll and state. Notifications mount only while visible |
| Create is a route, not a tab | `Paths.ts`, tab mapper | Leaving Create unmounts it |
| People lists and Home are definer RPCs | Live function flags, 6 Dec 2026 | Table RLS does not by itself describe what a feed returns |
| People opportunity rows are not Data API readable | RLS on, zero policies, on `social_opportunities` and `people_deck_seen` | New client selects against those tables return nothing |
| Combined RPC is the default Discover list. Dual decks remain as rollback | `PEOPLE_COMBINED_DISCOVER_RPC_ENABLED` | `VITE_PEOPLE_COMBINED_DISCOVER_RPC=false` then rebuild |
| Staged presentation defaults on for Home, Discover, and Combined | `VITE_HOME_STAGED_PRESENT`, `VITE_DISCOVER_STAGED_PRESENT`, `VITE_COMBINED_STAGED_PRESENT` | Explicit `false` restores one-shot paint. Rebuild required |
| Discover v3 window is off in production | `peopleDiscoverV3EnabledFor` and deployed `p_window` default NULL | A production env var cannot turn it on |
| Combined always has a window. Server default 0 | `discoverCombined.ts` and deployed default | Refresh advances `p_window` 0..7 |
| Calendar dates for People lists use Africa/Addis_Ababa | `people_post_occurs_in_addis_range` and the functions that call or mention it | Viewer-local “today” is not what those lists use |
| Home ranking contract treats boost as payload and seen-state as a client cycle | `src/lib/homeFeedRankingV2.ts` | Not re-verified against live function source on 6 Dec 2026 |
| Post likes and the admin campaign button are on. Administrators UI is dev-only | `featureFlags.ts` | Server reviewer checks still apply to admin RPCs |
| Date-filtered People lists that still have rows end with Clear filter | `PeopleFilteredEndFooter` and `shouldShowPeopleFilteredEnd` | Duo, Group Yours, and unfiltered lists do not |
| Investigation uses Graphify, ripgrep, ast-grep, then source | `.cursor/rules/graphify.mdc` | Do not load the whole graph |

## Historical notes that are easy to misread

- The tab container’s file comment says five tabs always stay mounted. The notifications code mounts on visibility. The code wins.
- `src/lib/homeFeedRankingV2.ts` records a function-body MD5. That is a past checkpoint, not a 6 Dec 2026 comparison.
- `public.locations` and PostGIS look like a started geo design. The table has 0 rows and no ranking function reads it. Treat it as unused infrastructure, not a product decision to revive it.
- `interest_preferences` exists. Two profiles have a row. Absence of prefs is the normal case. The feed RPC defaults `p_include_untagged` to true.

## Not decided

- Country, market, city, or radius as eligibility.
- Whether a future gate reuses `locations.point`, adds columns, or does something else.
- Whether Addis remains the only calendar zone.
- Which performance target comes first: Discover mean time, Combined mean time, or the JS bundle.
- Whether Playwright or Knip should be added. Current tools cover interactive checks and reachability. See [DEVELOPMENT_WORKFLOW.md](DEVELOPMENT_WORKFLOW.md).
- Tab retention and swipe navigation. The accepted row above records current mounting. It is not a decision to keep that shell.
- Whether `requestManager` and `dataCache` stay. P3.2 evaluates them. P3.1 only stamps session generation onto the existing queue.

## Modernization roadmap

One roadmap. Later phases do not add a second plan. Updated for the P3.1B acceptance pass. Order is unchanged.

### Principles

- Redux remains the signed-in user record. `App.tsx` is the only writer of that record and of the session generation. Feature listeners may follow the same Supabase event for their own work. They are not a second cleanup owner. A late `getSession()` on the tab bar and auth route is ignored once the generation has moved.
- A same-user token refresh or same-user sign-in does not bump the generation and does not clear viewer caches.
- Logout, expiry, and a different user id bump the generation. In-memory viewer stores clear before Redux is updated. Feed keys include the generation, and a late feed delete keeps the current generation.
- An owned create draft is parked for that auth user on logout and account change, one draft per account, at most three accounts, and the existing seven-day TTL. The next account cannot read it. Signing back in restores it. A guest draft is claimed by the account that signs in. An unowned draft is deleted on logout so it cannot attach to a later account. Explicit draft discard still deletes the active draft and that account's parked copy.
- Guest to first sign-in bumps the generation so an in-flight guest response cannot land as the user. It does not wipe feed keys for the new generation.
- A database restore is emergency recovery, not a routine rollback.
- Backend cron and HTTP maintenance stays an independently verified track.
- Release B must still speak a denied result that already-installed native clients understand. Shipping the client interpretation comes before or with the RPC change.
- Ranking and geographic eligibility are unchanged by session isolation. `GEOGRAPHIC_DISCOVERY_RPC_ENABLED` stays false until that workstream is approved.
- Capacitor stays 8.6.3. iOS compile and the store release stay outside P3. Native build reproducibility stays in the security backlog.

### Order

1. **P3.1 session ownership.** Accepted locally. The session generation, parked drafts, synchronous viewer cleanup, and session-owned `requestManager` work are the contract below. Request ownership was pulled into this phase because a queued or deduped call could otherwise run as the next account.
2. **P3.2 request result.** `requestOutcome` is the transport contract. Home, Created, Saved, and other-profile post lists use it, so cancellation and supersession throw instead of becoming an empty page. A network failure may keep cached rows. Authorization failures do not. A visible feed replaces one cancelled or superseded load that still owns the surface. It does not back off those, or an authentication or authorization failure. Follow status, profile fetch, RSVP list application, and like or save reconciliation check the session generation before they write. Concurrency stays 5 and the memory cap stays 48 until queue wait and eviction are measured. Still open: direct reads that never enter this contract, comment thread state beyond the People composer, and priority changes. Do not replace session ownership.
3. **P3.3 shared post record.** `postEngagement.ts` is the display contract. Canonical `like_count` is the post aggregate. Effective count is that aggregate plus the experience demo adjustment. Home, Created, detail, Saved, and liked now use that expression. Production version `20261209015734` (`collection_effective_like_count`) stays as deployed. Saved membership is separate from the bookmark. A successful save or unsave that still owns the session bumps `collectionMembership` for that viewer. A hidden Saved list does not fetch. The next time it is visible, one request replaces the loaded window in `saved_at` order. A failed refresh stays dirty and retries once when the list is shown again. A confirmed empty snapshot is kept. The unused `saved_posts_cache` path is gone, and a save no longer clears the Home feed cache. Created publish and prepend are unchanged. P3.3 stays open until an owner account sees a second saved post on Saved and the same effective like count as Home. These collection functions still do not apply the block-pair check; that stays in P3.5. Comment threads stay local to the open post.
4. **P3.4 relationship ownership.** The follows row is the relationship. Incoming pending requests are one viewer-scoped snapshot in `incomingFollowRequests.ts`. Messages → Requests is the only actionable list, in the existing mixed order. Each follow request is one compact row: the person on the left, the words “Follow request,” and a check and an X on the right. The Requests dot stays on while one is unresolved and is not part of the numeric unread count. The current client does not create a pending follow-request notification. Activities, its unread count, and its bell do not include a pending follow request. An approved or declined follow notice can still appear. Older installed clients may still create pending notices; this client excludes them on read and does not delete stored rows. A declined row is not turned into a new request. Approving a request counts only when the updated follows row comes back as approved. A profile that already cached pending asks the server again when it is shown, focused, or hears the follows update. The recipient does not write the sender’s `notification_settings`. The owner’s two-account runtime trace confirmed direction, one pending row, one Requests row, one approval, sender Realtime update, and Following. That trace did not reproduce an identity mismatch, so `my_profile_id` is not recorded as the cause. `getViewerId()` can still return `my_profile_id` without checking that it belongs to `auth.uid()`; that review stays in P3.5. No production SQL. Broad follows read policies and block-pair visibility stay in P3.5.
5. **P3.5 Release B.** Social privacy and owner-only liked-collection privacy, with the installed-client constraint above. Also review `getViewerId()` trusting `my_profile_id` without proving it belongs to the signed-in auth user. That was not the reproduced follow-request failure.
6. **P3.6 startup and navigation.** Only after tab retention is decided. Measured defects to use: People CLS 0.78, Home-scroll CLS 0.68, fixed 3 s native splash and 600 ms web splash, image delivery. Virtualization is not selected. Mandatory scroll acceptance: when Home loads the next page, the new posts appear at the current reading position and the loading skeletons move down. The viewport must not stay pinned to the bottom skeletons so the owner has to scroll up to find the new posts. Investigate browser and WebView scroll anchoring, skeleton replacement, ProgressiveFeed append, incremental rendering, pagination boundaries, scroll containers, programmatic restoration, and native overscroll. Do not disable scroll anchoring without that investigation. Preserve prefetch before the bottom, stable reading position, no unwanted jumps, independent retained-tab scroll positions, a hard reload of Home starting at the top, ranking, unseen-first, and web plus native behavior.
7. **P3.7 RPC inventory.** Which of the exposed Data API functions the app calls. Backend efficiency and database simplification stay on the independent maintenance track, then this inventory. Pending follow-request notices are excluded by the Activities query. If that JSON predicate is slow, a generated column belongs here, not in a follow-request migration. Profile search relevance is part of that pass. `searchProfiles` matches `username` and `display_name` with a substring `ilike`, then orders by `display_name` ascending, so a search for “ben” can list Aben and Abenezer before a name that starts with Ben. Evaluate exact, display-name prefix, word prefix, username relevance, substring, case normalization, backend ranking, pagination, and indexes. A candidate order is exact, then name prefix, then word prefix, then username, then substring. That order is not approved.
8. **P4** cross-platform verification, after Capacitor iOS verification. Store release stays independent.

### Still open inside that order

Saved membership now reconciles when the list is visible. The remaining P3.3 check is still the detailed cross-surface pass. P3.4’s two-account path is accepted: one pending row, one Requests row, approval of that row, and Following on the sender. Pending follow requests are not Activities items. The Requests dot stays while one is unresolved. A declined request is not automatically sent again. `my_profile_id` ownership stays a P3.5 review and is not the recorded cause. Collection block-pair visibility and the broad follows read policies stay with Release B (P3.5). Home, Created, Saved, and other-profile lists use the shared transport contract. People discovery, messages, activities, comments, and the remaining direct Supabase reads still need it where they do not already go through `requestManager`. Realtime invalid-filter column, unknown until one redacted table and column is known (do not redesign channels). Startup, rendering, navigation, and Home bottom-skeleton scroll anchoring (P3.6, tab retention not decided). Native build reproducibility (security backlog). Capacitor iOS verification and store releases (outside this app sequence).

### P3.2 integration contract

Capture `getSessionGeneration()` when viewer-scoped work is submitted. `requestManager` already does. `unwrapOwnedRequest` and `viewerListFromResult` turn a manager result into a payload, cached rows on a network failure, or a thrown error. A thrown cancellation is not an empty list. A visible surface may replace one cancelled or superseded load. It does not back off authentication or authorization failures. Feed cache keys omit the process-local generation. `clearFeedCache` keeps a key written for the current generation, including one written while the clear is still finishing. Like, save, follow-status, and profile writes check the captured generation before they publish. Direct reads that still skip this contract need the same check. Do not replace `sessionOwnership.ts`.

### Production defects this roadmap does not close

Home no longer turns an aborted optimized-feed request into an empty page. A real authoritative empty page can still show "No posts". A startup cancellation that still owns the visible feed is replaced once. Realtime invalid-filter column is unknown. Saved and liked return the same effective like count as Home. Saved membership reconciles on the next visible visit. The owner still has to confirm both on a real account. A pending private follow is a Requests row, not an Activities row. Save count stays off those responses and off the card. Home can leave the viewport on the bottom loading skeletons after the next page loads; that is a P3.6 acceptance requirement. The People comment composer closes when the auth user changes. An open post's comment thread is still local component state. Installed native clients still need a Release B denied shape they already understand. Parked draft media is local to the device and is not a server copy.

### Security requirements carried forward

Saved and liked list RPCs take identity from `auth.uid()` and return an empty list on mismatch. Do not revoke `users_are_blocked_pair`. Do not change `post_likes` SELECT. Client `create_notification` stays limited to the `follows.ts` shapes. `profile_private` keeps MAINTAIN for the roles that have it. Do not print tokens or client ids. Do not run production SQL from this track.
