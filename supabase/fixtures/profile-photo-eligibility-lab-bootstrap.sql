-- Disposable local lab only (e.g. supabase_db_echotoo-security-local).
-- Uses existing fixture auth users / profiles. Do not run against production.
-- Avoids storage.objects DELETE (protect_delete trigger; role cannot assume storage admin).

INSERT INTO storage.buckets (id, name, public)
VALUES ('media', 'media', true)
ON CONFLICT (id) DO NOTHING;

-- Owner auth uid = 11111111-... (fixture_owner)
-- Other auth uid = 22222222-... (fixture_follower)

INSERT INTO storage.objects (bucket_id, name, owner)
SELECT v.bucket_id, v.name, v.owner
FROM (
  VALUES
    (
      'media',
      '22222222-2222-4222-8222-222222222222/avatar/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp',
      '22222222-2222-4222-8222-222222222222'::uuid
    ),
    (
      'media',
      '11111111-1111-4111-8111-111111111111/avatar/5faee609-aeb3-4e0c-884f-81e83462c010.webp',
      '11111111-1111-4111-8111-111111111111'::uuid
    ),
    (
      'media',
      '11111111-1111-4111-8111-111111111111/avatar/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp',
      '11111111-1111-4111-8111-111111111111'::uuid
    ),
    (
      'media',
      '11111111-1111-4111-8111-111111111111/avatar/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp',
      '11111111-1111-4111-8111-111111111111'::uuid
    )
) AS v(bucket_id, name, owner)
WHERE NOT EXISTS (
  SELECT 1
  FROM storage.objects o
  WHERE o.bucket_id = v.bucket_id
    AND o.name = v.name
);

-- Clean leftover probe rename from prior experiments
UPDATE storage.objects
SET name = 'lab-probe-obj-renamed-done'
WHERE bucket_id = 'media'
  AND name = 'lab-probe-obj-renamed';

UPDATE public.profiles
SET profile_photos = '{}'::text[]
WHERE user_id IN (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);

UPDATE public.profiles
SET profile_photos = ARRAY[
  '22222222-2222-4222-8222-222222222222/avatar/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp'
]::text[]
WHERE user_id = '22222222-2222-4222-8222-222222222222';
