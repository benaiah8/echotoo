# EchoToo architecture index

Read this index, then open **one** document. Do not load the whole set.

Verified through Phase 0A (frontend source), Phase 0B (local tools), and Phase 0C (live Supabase, 6 Dec 2026). Local SQL files are not evidence of what is deployed.

| Question | Document |
|---|---|
| What the product is, and which project is production | [SYSTEM_OVERVIEW.md](SYSTEM_OVERVIEW.md) |
| Routes, retained tabs, client state, media | [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) |
| Tables, RLS, auth, storage, realtime, cron | [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) |
| What a geographic gate would touch, and which reads can skip it | [FEATURE_DEPENDENCIES.md](FEATURE_DEPENDENCIES.md) |
| Content model, ranking RPCs, Addis, PostGIS, maps | [DATA_AND_RANKING.md](DATA_AND_RANKING.md) |
| Flags, rollback, RPC timings, known limits | [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md) |
| Graphify, ripgrep, ast-grep, Git, Ask/Agent, tests, releases | [DEVELOPMENT_WORKFLOW.md](DEVELOPMENT_WORKFLOW.md) |
| Decisions already made, versus ideas not decided, and the single modernization roadmap | [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md) |
| What is true now, gaps, readiness of the next two workstreams | [CURRENT_STATUS.md](CURRENT_STATUS.md) |

Labels used in these documents:

- **Verified** — seen in current frontend source or returned by a read-only query on project `otfbgcvxevwtybfltvuf`.
- **Historical** — a past implementation choice recorded in source comments or contracts. Not a new decision.
- **Unresolved** — not established by those passes.
- **Not decided** — a future product or engineering choice. These docs do not make it.
