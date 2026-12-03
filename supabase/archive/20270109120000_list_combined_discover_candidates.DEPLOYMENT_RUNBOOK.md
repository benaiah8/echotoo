# Combined Discover RPC — isolated deployment runbook

## Hard prohibitions

- **Do not** run `supabase db push` against production.
- **Do not** repair migration history or apply drifted locals (`20270106`–`08`, etc.).
- **Do not** require Vault secrets, `ALTER DATABASE` GUCs, or pgcrypto for Combined cursors.
- **Do not** run destructive validation against production content.

## Why no secret

Combined reuses the **Discover v4** cursor contract already deployed on
`list_discover_pair_up_candidates`: base64url JSON keyset with viewer / window /
filter / pref binding. Rank fields are plaintext in that production cursor today.
Combined only adds `k` + `ko` for cross-kind pagination. No additional privacy
surface vs Events Discover.

## Deploy

1. Apply **only** `supabase/migrations/20270109120000_list_combined_discover_candidates.sql`.
2. Run `supabase/archive/20270109120000_list_combined_discover_candidates.validation.sql`
   (non-destructive).
3. Confirm standalone Discover + Plans RPCs unchanged; Combined auth-only EXECUTE.

## Rollback

```sql
DROP FUNCTION IF EXISTS public.list_combined_discover_candidates(
  integer, text, text, date, date, integer
);
```
