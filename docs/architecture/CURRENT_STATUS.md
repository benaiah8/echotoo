# Current status

As of 6 Dec 2026. Definitions of verified and unresolved are in [README.md](README.md).

## In place

- Frontend map of routes, retained tabs, People surfaces, and client state. [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md)
- Live schema, RLS boundary, extensions, storage, realtime, and cron names. [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md)
- Ranking RPC signatures, Addis helper, empty PostGIS `locations`, interest-preference counts. [DATA_AND_RANKING.md](DATA_AND_RANKING.md)
- Cumulative RPC timings and rollback flags. [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md)
- Toolchain: Graphify watcher, ast-grep 0.51.3, ripgrep 16 behind Cursor’s `rg` on `PATH`. [DEVELOPMENT_WORKFLOW.md](DEVELOPMENT_WORKFLOW.md)
- Filtered People end footer is implemented in the client. It is not a geographic feature.

The initial performance cycle’s defaults (combined RPC, staged presentation, Discover v3 off) are still the ones in source. This pass did not re-run the full Vitest suite or a production build.

## Knowledge gaps

- Live bodies of `get_feed_with_related_data` beyond “contains Addis, does not call the shared helper, does not mention `locations`”.
- Post-detail and profile-list predicates.
- Which Edge Functions are deployed. Saved-event reminders and admin campaign push have no `cron.job` row.
- When `pg_stat_statements` was last reset. No CPU, memory, or disk reading.
- Full RLS predicate text.
- Whether any row stores a country or city under a column name this pass did not pattern-match. The pattern covered lat, lng, geo, location, place, city, country, region, coord, address, timezone. `posts` has no such column. `activities` has location text only.

## Readiness

**Geographic workstream.** The empty foundation and the reference import are deployed on `otfbgcvxevwtybfltvuf`. Verified 7 Dec 2026: `geo_places` 237,637, `geo_admin1_regions` 3,924, `geo_country_boundaries` 239, all revision `geonames-2026-12-05+ne-5.1.1`. `pg_total_relation_size` is 128,671,744 + 516,096 + 6,455,296 bytes (129.36 MiB). RLS is on, with no policies and no `anon` or `authenticated` grants. `user_discovery_preferences` has 0 rows. All 790 posts are `et_legacy`, with no geographic fields. The deployed discovery functions are unchanged. `20270112120000` through `20270112160000` and `20270112135000` are local and not deployed. `20270112135000` must apply before the feed. Same-zone recurrence for a non-Addis zone uses the inlined weekday predicate. Addis/Addis still calls `post_recurrence_covers_addis_day`. Cross-zone recurrence converts only the one or two event-local dates that overlap the discovery day. The integration lab is `supabase/fixtures/schema-snapshot/`, assembled from a read-only catalog of table, function, and index definitions. It loads no production rows. `discovery_rpc_lab.sql` is an older incomplete fixture. Home adds followed normal posts to the geographic candidates before ranking. Events, calendars, and tag counts stay geographic. A normal post defaults to a confirmed device city, and a browsing city does not become the content place. Verified 8 Dec 2026: production migration history contains `20270110120000` and `20270111120000` only, and `get_feed_with_related_data` still has the 14-argument signature. `is_report_reviewer()` is zero-argument. The lab installs that body, the production `auth.uid()` claim reader, and the posts and reviewer policies. A full schema-only `pg_dump` still needs the owner session and is not a substitute for this catalog. `scripts/apply-geographic-release.ps1` plans the seven-file transaction and does not connect unless `-ConfirmApply` is set. International discovery is hard-disabled by `discovery_international_release_enabled()`. The client does not send geographic arguments while `GEOGRAPHIC_DISCOVERY_RPC_ENABLED` is false. The shared location selector is visible in local dev builds and hidden in production builds. `20270113120000` adds the local content-place write, managed publishing cities, and a closed international publishing gate. The publishing client flag is false. Event wall times convert to UTC in the content timezone when that path is on. Historical Ethiopian timestamps stay as stored. `public.locations` is unchanged.

**Performance workstream.** Ready to aim at measured means: Discover about 517 ms, Combined about 561 ms, Home about 93 ms. Client rollback switches are documented. A bundle-size number from a fresh build was not taken in this pass. Platform headroom is unknown, so a Postgres-only change should still be checked against the dashboard before it is treated as capacity work.

Neither workstream is implemented by these documents.

## Session modernization

The single roadmap is [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md) under "Modernization roadmap". P3.1A adds a session generation in `src/lib/sessionOwnership.ts`. Same-user token refresh does not clear viewer caches. Logout, expiry, and account switch do. This status note does not replace the geographic readiness paragraph above.

Android WebView measurements from 8 Dec 2026, used as a non-regression baseline: 46 initial requests, 40.3 kB transferred with caching, 6.6 MB resources, DOMContentLoaded 358 ms, network finish 6.56 s, Home feed RPC 426 ms. People: LCP 1.61 s, INP 65 ms, CLS 0.78. Home scroll: INP 44 ms, CLS 0.68. Selected intervals, not a whole-session average. No native cold-start or long-session heap was measured. Production builds do not enable `DBG_*` flags; those require a development bundle.
