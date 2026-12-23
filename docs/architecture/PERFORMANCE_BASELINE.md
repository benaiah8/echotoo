# Performance baseline

Flags are client build inputs. Timings are from `pg_stat_statements` on 6 Dec 2026. Reset time is **unresolved**, so treat the numbers as a cumulative baseline, not today’s rate.

## Production defaults

**Verified** in `src/lib/featureFlags.ts` and the staged-presentation modules.

| Behavior | Default | Rollback, then rebuild |
|---|---|---|
| Combined Discover RPC | On | `VITE_PEOPLE_COMBINED_DISCOVER_RPC=false`. Dual decks remain |
| Home staged presentation | On | No production switch. Three-or-fewer posts, and non-Home feeds, still paint in one pass |
| Discover staged presentation | On | `VITE_DISCOVER_STAGED_PRESENT=false` |
| Combined staged presentation | On | `VITE_COMBINED_STAGED_PRESENT=false` |
| Discover ranking v3 | Off outside Vite dev | Cannot be enabled by a production env var. Local only: dev server and `VITE_PEOPLE_DISCOVER_V3_LOCAL=1` |
| Post likes UI | On | `ENABLE_POST_LIKES` |
| Welcome screen | Skipped | `SKIP_WELCOME_ONBOARDING` |
| Admin campaign push button | On in the client | Edge still checks reviewer JWT. **Unresolved** whether that function is deployed |
| Administrators page | Dev + `MODE=development` only | Hiding it is not authorization |

Deployed Combined `p_window` defaults to 0 even if an old client omitted it. Deployed Discover `p_window` defaults to NULL, which matches the client flag staying off.

## Server cost

**Verified** cumulative means:

| RPC | Calls | Total time | Mean |
|---|---|---|---|
| `list_discover_pair_up_candidates` | 21,449 | 11,095 s | 517 ms |
| `get_feed_with_related_data` | 62,579 | 5,805 s | 93 ms |
| `list_pair_up_candidates` | 4,670 | 172 s | 37 ms |
| `list_combined_discover_candidates` | 182 | 102 s | 561 ms |
| `list_open_plan_candidates` | 1,336 | 26 s | 20 ms |
| `list_group_up_candidates` | 525 | 12 s | 23 ms |

The expensive calls are standalone Discover and Combined. Home is cheaper per call and much more frequent. Combined’s low call count fits a newer path. Adding a predicate belongs on those two functions first if the goal is server time. That is an observation, not a decision to change them.

Largest tables by total size: `spatial_ref_sys` 7.1 MB, `usage_ingest_dedupe` 5.9 MB, `people_deck_seen` 4.4 MB, `usage_daily_actors` 3.9 MB, `profiles` 3.0 MB, `posts` 1.9 MB. Instance CPU and disk headroom were not read.

## Client behavior that affects perceived performance

**Verified.**

- Retained tabs avoid remounting Home, People, Messages, and Profile.
- Ordinary scrolling Post lists no longer start detached list-card `preloadImages` work. Mounted media owns source admission. Build 78 Reference can restore the legacy path for diagnosis only.
- Ordinary list wrappers rest without identity translate or a resting transition. Ordinary list media admits nearby sources, may prepare a directional window ahead, and releases distant sources beyond about three viewports. Hidden retained hosts release those list sources while online.
- Ordinary Post shells use `content-visibility: auto`. Never-seen items use a 36rem fallback. After a near-viewport layout, the shell remembers its occupied height. This is a rendering bound, not a feed virtualizer.
- Document Scroll Home and Full Media Residency remain diagnostic. Local DOM source counts and CSS measurements are not iOS WebContent footprint.
- Staged presentation reveals an accepted page in chunks. Rollback flags above restore a single paint.
- Discover no-growth pauses automatic `loadMore` while `hasMore` is still true, after a bounded retry (`PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX`).
- In-memory data cache cap is 48 entries.
- Production web builds still emit a large main chunk and a separate HLS chunk. Exact sizes move every build. The warning is a size notice, not a failed build.

## Diagnostics

**Verified.** Opt-in `localStorage` flags in a development bundle only: `DBG_TAB_TRANSITION`, `DBG_DISCOVER_LOAD_PRESENT`, `DBG_HOME_RELOAD_SCROLL`, `DBG_FEED_PERF`, `DBG_FEED_PANEL`. `src/lib/echoFeedDebug.ts` installs `__echoDebug` when `import.meta.env.DEV` is true. A production Android WebView build does not turn them on. Normal use does not depend on them.

Android WebView, 8 Dec 2026, selected intervals: DOMContentLoaded 358 ms, People LCP 1.61 s, People INP 65 ms, People CLS 0.78, Home-scroll INP 44 ms, Home-scroll CLS 0.68, Home feed RPC 426 ms end to end. These are the non-regression bars for later UI work. They are not whole-session averages.

## Not decided

Whether the next performance pass targets Discover latency, Combined latency, the JS bundle, or something else. Geographic work that adds a filter to Discover or Combined lands on the slow RPCs above.
