-- Unapplied. Marks accounts that already exist when this migration first runs
-- as the inherited Ethiopian discovery cohort. A later run keeps that same
-- cutoff, so accounts created afterward are not classified as established.
-- Existing preference rows, including a confirmed city, are left unchanged.
-- No coordinates are written.
-- profiles.user_id is not a foreign key, so a profile can outlive its
-- authentication account. Preferences reference auth.users, and those
-- orphaned profiles are skipped. A valid soft-deleted profile is included.
-- A user deleted while this statement runs still fails the foreign key and
-- rolls the release back. The retry then skips that account.

CREATE TABLE IF NOT EXISTS public.discovery_legacy_cohort (
  id boolean PRIMARY KEY DEFAULT true,
  closed_at timestamptz NOT NULL,
  CONSTRAINT discovery_legacy_cohort_one_row CHECK (id)
);

ALTER TABLE public.discovery_legacy_cohort ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.discovery_legacy_cohort FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.discovery_legacy_cohort IS
  'Private cutoff for the inherited Ethiopian discovery cohort. Not a user location.';

INSERT INTO public.discovery_legacy_cohort (id, closed_at)
SELECT true, now()
WHERE NOT EXISTS (SELECT 1 FROM public.discovery_legacy_cohort);

INSERT INTO public.user_discovery_preferences (
  user_id, origin, mode, radius_m
)
SELECT p.user_id, 'legacy_addis', 'auto', 50000
FROM public.profiles p
JOIN auth.users account ON account.id = p.user_id
CROSS JOIN public.discovery_legacy_cohort cohort
WHERE p.created_at <= cohort.closed_at
  AND NOT EXISTS (
    SELECT 1
    FROM public.user_discovery_preferences existing
    WHERE existing.user_id = p.user_id
  );
