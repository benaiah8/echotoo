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

One roadmap. Later phases do not add a second plan. Updated for the P3.1A session foundation.

### Principles

- Redux remains the signed-in user record. `src/lib/sessionOwnership.ts` is the generation other subsystems use to drop a stale write. No second auth library.
- A same-user token refresh does not bump the generation and does not clear viewer caches.
- Logout, expiry, and a different user id bump the generation and clear the previous account's viewer stores. Clearing a cache does not cancel the HTTP call. The request result is `SessionSuperseded`, which the Home feed must not treat as an empty success page.
- Guest to first sign-in bumps the generation so an in-flight guest response cannot land as the user, and it keeps an unowned create draft. It does not wipe feed keys that already include the viewer id.
- A database restore is emergency recovery, not a routine rollback.
- Backend cron and HTTP maintenance stays an independently verified track. It is not part of P3.1.
- Release B must still speak a denied result that already-installed native clients understand. Shipping the client interpretation comes before or with the RPC change.
- Ranking and geographic eligibility are unchanged by session isolation. `GEOGRAPHIC_DISCOVERY_RPC_ENABLED` stays false until that workstream is approved.
- Capacitor stays 8.6.3. iOS compile and store release are a separate track from P3.

### Order

1. **P3.1 session ownership.** Done locally. Contract: `getSessionSnapshot()`, `sessionStillOwns(generation)`, `commitIfSessionOwns`. Phase is `uninitialized`, `guest`, or `authenticated`.
2. **P3.2 request result.** Consume that contract. Distinguish uninitialized, loading, valid cache, background revalidation, populated success, empty success, cancelled, failed, and offline. An abort is not an empty page. Do not replace the session module.
3. **P3.3 shared post record.** One post for canonical count, demo adjustment, and viewer like/save. Profile, Saved, Home, detail, and previews read it. Subscriptions and projections stay granular. People opportunities stay a different entity.
4. **P3.4 relationship ownership.** One follow row is authority. A pending request stays pending when notification creation fails. The cache must not show "none" over pending.
5. **P3.5 Release B.** Social privacy and owner-only liked-collection privacy, with the installed-client constraint above.
6. **P3.6 startup and navigation.** Only after tab retention is decided. Measured defects to use: People CLS 0.78, Home-scroll CLS 0.68, fixed 3 s native splash and 600 ms web splash, image delivery. Virtualization is not selected.
7. **P3.7 RPC inventory.** Which of the exposed Data API functions the app calls.
8. **P4** cross-platform verification.

### Still open inside that order

Profile and Saved engagement consistency (P3.3). Private follow requests (P3.4). Loading and empty states (P3.2). Session isolation of stores that are not yet generation-checked at the write (P3.2). Release B (P3.5). Realtime reliability, including the unknown invalid-filter column (do not redesign channels until one redacted table and column is known). Backend efficiency (independent maintenance track). Navigation performance (P3.6, not decided here).

### P3.2 integration contract

Import from `src/lib/sessionOwnership.ts`. Capture `getSessionGeneration()` when a viewer-scoped read starts. Apply the result only when `sessionStillOwns` is still true. `TOKEN_REFRESHED` for the same user keeps the generation, so caches stay. `preservesViewerData` is false for sign-in, logout, expiry, and account change. `isolatePreviousAccount` is true only for logout, expiry, and account change. `runPreviousAccountCleanup` in `src/lib/sessionIsolation.ts` is that cleanup. Do not add a wrapper P3.2 would delete. Remaining gap: follow counts, Profile and Saved lists, and optimistic like/save rows are not yet fenced at every write. The generation and the request-manager rejection are the interim boundary.

### Production defects this roadmap does not close

Home can still show "No posts" when `getPublicFeed` maps an abort to an empty page. Realtime invalid-filter column is unknown. Profile and Saved can disagree on like and save counts. A follow request can look like "none" if the cache wins over the row. Installed native clients still need a Release B denied shape they already understand.

### Security requirements carried forward

Saved and liked list RPCs take identity from `auth.uid()` and return an empty list on mismatch. Do not revoke `users_are_blocked_pair`. Do not change `post_likes` SELECT. Client `create_notification` stays limited to the `follows.ts` shapes. `profile_private` keeps MAINTAIN for the roles that have it. Do not print tokens or client ids. Do not run production SQL from this track.
