# System overview

EchoToo is a social planning app: a Home feed of Events (hangouts) and Posts (experiences), a People tab (Discover, Today, Duo, Plans, Groups), messaging, profiles, and notifications. Create sits on its own route and does not stay mounted.

## Production identity

**Verified.** The client `VITE_SUPABASE_URL` is `https://otfbgcvxevwtybfltvuf.supabase.co`. That ref is the only project on the connected Supabase account: name “exp platform.”, region `eu-central-1`, Postgres 17.6, status `ACTIVE_HEALTHY` on 6 Dec 2026. There is no second project to treat as staging.

The database timezone is UTC. Calendar “today” is not the database timezone. See [DATA_AND_RANKING.md](DATA_AND_RANKING.md).

## How the pieces meet

The web and Capacitor clients call Supabase with the anon key and the user JWT. Feed and People lists are `SECURITY DEFINER` RPCs, not open table reads. Video files are Bunny. Push delivery is Firebase, fed by outbox tables and `pg_cron`. Maps in the composer are Google and Leaflet. Those clients do not query PostGIS.

Details live in [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) and [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md).

## Scale snapshot (6 Dec 2026)

Aggregates only: about 4,155 auth users, 4,158 profiles, 790 published posts (600 hangouts, 190 experiences), 2,527 active pair-ups, 41 active open plans, 33 active group-ups. `locations` has 0 rows.

## Workstreams these docs support

Geographic eligibility and the next performance pass are **not decided** here. Impact and bypasses: [FEATURE_DEPENDENCIES.md](FEATURE_DEPENDENCIES.md). Current cost: [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md). Readiness: [CURRENT_STATUS.md](CURRENT_STATUS.md).
