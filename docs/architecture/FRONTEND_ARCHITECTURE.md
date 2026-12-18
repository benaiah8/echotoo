# Frontend architecture

Source of truth for navigation is the URL. Server data and ranking live in [DATA_AND_RANKING.md](DATA_AND_RANKING.md). Performance flags live in [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md).

## Routes

**Verified.** `src/router/Paths.ts`.

| Path | Role |
|---|---|
| `/`, `/app` | Home. Native uses `/`. Web interactive Home is `/app` |
| `/people` | People |
| `/messages`, `/messages/:conversationId` | Inbox, then a conversation over the same tab |
| `/u/me`, `/profile`, `/me` | Own profile |
| `/u/:username` | Another profile. Remounts when the username changes |
| `/notifications` | Notifications |
| `/create`, `/create/finalize` | Composer. Not a retained tab |
| `/hangout/:id`, `/experience/:id` | Post detail and public deep links |
| `/internal/*` | Reviewer tools. Administrators UI is development-only |
| `/privacy`, `/terms`, `/delete-account`, and the other policy paths | Public pages |

`getTabFromPath` in `src/router/PersistentTabContainer.new.tsx` maps the URL to `home | people | messages | profile | notifications | other-profile`. Unknown paths fall through to Home.

## Retained tabs

**Verified.** Home, People, Messages, and Profile stay mounted. Visibility is CSS `display`. `activeTab` is computed from the URL. Notifications mount only while that tab is visible (`tabVisible("notifications")`). Create unmounts when left.

`src/lib/retainedTabRoute.tsx` keeps a location snapshot so retained trees can navigate without subscribing to the router on every render.

The file header in `PersistentTabContainer.new.tsx` still says all five core tabs stay mounted. The notifications branch in that same file is the newer behavior. Trust the branch.

## People surfaces

**Verified.** `PeoplePage` holds `dateChoice` (`src/lib/people/peopleSearchFilter.ts`) and applies it only to the active surface. Group Yours does not get the date window.

| Surface | UI | List |
|---|---|---|
| Combined | Default Discover | `list_combined_discover_candidates` when the combined RPC flag is on. Dual decks are the rollback |
| Today | Today chip | Day-scoped Discover and Plans fetches. Not the calendar sheet |
| Events | Discover, type Events | `list_discover_pair_up_candidates` |
| Plans | Open Plans | `list_open_plan_candidates` |
| Duo | My Plans | `list_pair_up_candidates` |
| Groups | New / Yours | `list_group_up_candidates`. Date applies to New only |

A date-filtered Combined, Events, Plans, Group New, or fully exhausted Today list can show the end footer (“You're all caught up” / Clear filter) from `PeopleFilteredEndFooter`. Duo, Group Yours, unfiltered lists, and zero-result panels do not use that footer. Zero results keep their own empty states.

## Client state

**Verified.** Redux (`src/app/store.ts`) holds `user`, `auth`, and `modal`, and syncs `user/setUser` and `user/setToken` across browser tabs. Deck rows, scroll memory, overlay claims, and video ownership live in hooks and module stores. `src/lib/dataCache.ts` keeps 48 in-memory entries.

## Media and gestures

**Verified.** Shared playback is `PublishedMediaSurface` and `PublishedVideoPlayer`. Do Vote, Create a Plan, and the photo prompt claim an overlay pause so a covered video does not keep playing. Home filter chips dedupe the extra click after a physical tap in `HomeTopBar`. People photo and note gestures stay on their own controls.

## Maps in the client

**Verified.** The composer can pick a place through Google (`LocationPickerGoogle`) and Leaflet. Those components collect a place for the post. They do not send a viewer country, city, or radius to the ranking RPCs. The deployed spatial table is described in [DATA_AND_RANKING.md](DATA_AND_RANKING.md).
