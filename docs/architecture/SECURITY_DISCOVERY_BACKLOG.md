# Security discovery backlog

Recorded with the Capacitor 8.6.3 worktree. The modernization sequence lives only in [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md). This file does not reorder it.

The untracked architecture notes on the main checkout were left in place.

## Native build reproducibility

`android/` is gitignored, so a clone cannot rebuild the Play binary from Git alone. The iOS project is committed. Signing files (`*.keystore`, `keystore.properties`) stay untracked. `google-services.json` lives only in the local Android tree.

Custom Android code that is not in Git includes the application class, the Firebase messaging service, the alert channel, EchoPhoto, EchoVideo prepare, EchoVideo upload, and EchoVideo crash diagnostics, plus the Media3 and OkHttp pins in the app Gradle file. `applicationId` is `com.echotoo.app`. `versionName` 2.4 and `versionCode` 26 are local. Release signing is loaded only when `keystore.properties` exists.

A later reproducible-build pass can commit the custom Android source and Gradle pins, keep generating `capacitor.build.gradle` and plugin settings with `cap sync`, and continue to exclude the keystore, `keystore.properties`, `google-services.json`, and `local.properties`. That pass is not this upgrade.

## Data API exposure

Confirmed by the owner in the Supabase dashboard. Do not change these settings from this note.

- 622 of 797 functions are exposed.
- 5 of 75 tables are exposed.
- The exposed schemas are `public` and `graphql_public`.
- `net` is not exposed.
- Automatically expose new tables is enabled.

Still to inventory, without a new restructuring project:

- Database function and table inventory.
- Extension-owned functions versus application-owned functions.
- Active RPCs versus legacy RPCs.
- Duplicate database business logic.
- Internal functions versus functions that are callable from outside.
- Explicit Data API exposure.
- The automatic table-exposure policy.

## Preserved modernization requirements

Profile and Saved engagement consistency, canonical post data, shared engagement, follow persistence, incoming private follow requests, authentication and session isolation, secure cache ownership, Release B privacy, geographic coordination, native navigation performance, Supabase resource efficiency, migration history reconciliation, bounded cron retention, HTTP response space reuse, empty-outbox checks that still reclaim expired processing claims, saved-event reminders left disabled until QA, and the Realtime invalid-filter review.
