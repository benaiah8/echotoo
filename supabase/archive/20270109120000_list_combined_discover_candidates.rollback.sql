-- ROLLBACK for Combined RPC only. Does not touch Discover/Plans or Vault/pgcrypto.

DROP FUNCTION IF EXISTS public.list_combined_discover_candidates(
  integer,
  text,
  text,
  date,
  date,
  integer
);
