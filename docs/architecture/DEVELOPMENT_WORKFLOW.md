# Development workflow

The short always-on rule is `.cursor/rules/graphify.mdc`. This file is the longer version. Open it when choosing tools or a release check. Do not paste it into unrelated tasks.

## Which tool

Use one tool, then confirm in source. Do not run the whole set for every question.

| Need | Tool |
|---|---|
| Unfamiliar architecture, who calls whom, blast radius | Graphify: `graphify query`, `graphify path`, `graphify explain`. Skip it for files already known. Do not load `graphify-out/graph.json` or `GRAPH_REPORT.md` |
| Exact string, identifier, or file | Ripgrep |
| Shape of code, similar implementations, collateral call sites | `ast-grep`. Do not use the deprecated `sg` alias |
| When a behavior was introduced | Git history. Read only unless a commit was requested |
| Whether a tool result is actually true | The source file. Required for SQL, dynamic React, and anything the graph marks stale |
| Whether it behaves | Existing Vitest tests, then the running app |

Graphify 0.9.124 watches this repo with `graphify watch`. If `graphify-out/needs_update` is newer than `graph.json`, or the watcher is not running, the graph may be stale.

**Verified 6 Dec 2026.** `ast-grep` 0.51.3 is on `PATH`. `sg` is the same binary and warns. Ripgrep 16.0.0 is installed via WinGet. A bare `rg` in Cursor’s shell is often Cursor’s own 15.1.0, because that directory comes first on `PATH`. Either build can search. Use the WinGet binary when the task depends on 16.

## Ask and Agent

Ask mode is for read-only explanation. Agent mode may edit. Architecture inventory and live database reads stay read-only unless the task explicitly allows a write. Do not commit, push, deploy, or sync native projects unless that task says so.

## Supabase access

The connected account can list projects and run SQL against `otfbgcvxevwtybfltvuf`. That is the client’s production project. Use metadata and aggregates. Do not pull personal rows or secrets. Do not treat `supabase/migrations` as proof of what is deployed. Writes, DDL, and `apply_migration` need an explicit request.

The integration can also list Edge Functions, advisors, and logs. Phase 0C did not use those. Deployment of each function in `supabase/functions/` is **unresolved**.

## Tests and the browser

`npm test` is Vitest. `npm run build` is `tsc -b` and Vite. Prefer a test that exercises behavior over a test that only reads source text.

The Cursor browser can open the dev server, read the page, and click. It does not store a suite. Playwright is not installed. It would matter only when a flow needs a committed browser test. Knip is not installed. Unused-export search overlaps Graphify and ripgrep and false-positives on dynamic and Capacitor entry points.

UI work is not done until the changed flow has been used, or the gap is stated (for example a signed-in feed that was not available).

## Dependency review and regressions

Before editing a shared helper, use Graphify or ast-grep to list callers. Home chip dedupe, overlay video claims, retained-tab navigation, and ranking cache keys are shared. A change that only updates one caller is incomplete when the others share the bug or the contract.

Do not delete a fallback that is a documented rollback (`VITE_*_STAGED_PRESENT=false`, combined RPC false, Discover v3 off). Do not raise timeouts or weaken assertions to make a suite pass.

## Controlled releases

Feature defaults in [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md) change at build time. Shipping a flag change means a new web build and, separately, a native binary if the WebView bundle is updated. Native sync is a distinct step and stays off unless requested.

Database changes ship as migrations against the live project, not by editing old files and assuming they re-run. Phase 0 did not apply SQL.
