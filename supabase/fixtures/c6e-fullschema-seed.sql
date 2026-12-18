-- C6E disposable seed for echotoo-c6e-fullschema only. No production rows.

INSERT INTO storage.buckets (id, name, public)
VALUES ('media', 'media', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.users (id) VALUES
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444')
ON CONFLICT DO NOTHING;

INSERT INTO public.profiles (id, user_id, username, display_name, is_private, p2p_discover_enabled, profile_photos)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'c6e_owner', 'C6E Owner', false, true, '{}'::text[]
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    '22222222-2222-4222-8222-222222222222',
    'c6e_peer', 'C6E Peer', false, true, '{}'::text[]
  ),
  (
    '33333333-3333-4333-8333-333333333333',
    '33333333-3333-4333-8333-333333333333',
    'c6e_host', 'C6E Host', false, true,
    ARRAY['33333333-3333-4333-8333-333333333333/avatar/host.webp']::text[]
  ),
  (
    '44444444-4444-4444-8444-444444444444',
    '44444444-4444-4444-8444-444444444444',
    'c6e_blocked', 'C6E Blocked', false, true, '{}'::text[]
  )
ON CONFLICT (id) DO UPDATE
SET is_private = EXCLUDED.is_private,
    p2p_discover_enabled = EXCLUDED.p2p_discover_enabled,
    profile_photos = EXCLUDED.profile_photos;

-- Future Addis hangout day for Group Up / Duo source eligibility
INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, is_recurring, selected_dates
) VALUES
  (
    '10000000-0000-4000-8000-0000000000e1',
    '11111111-1111-4111-8111-111111111111',
    'hangout',
    'C6E owner hangout',
    'published',
    'public',
    false,
    jsonb_build_array(
      to_char(
        ((now() AT TIME ZONE 'Africa/Addis_Ababa')::date + 7)
          + time '12:00',
        'YYYY-MM-DD"T"HH24:MI:SS"Z"'
      )
    )
  ),
  (
    '10000000-0000-4000-8000-0000000000e2',
    '11111111-1111-4111-8111-111111111111',
    'experience',
    'C6E owner experience undated',
    'published',
    'public',
    false,
    '[]'::jsonb
  ),
  (
    '10000000-0000-4000-8000-0000000000e3',
    '33333333-3333-4333-8333-333333333333',
    'hangout',
    'C6E host hangout',
    'published',
    'public',
    false,
    jsonb_build_array(
      to_char(
        ((now() AT TIME ZONE 'Africa/Addis_Ababa')::date + 10)
          + time '12:00',
        'YYYY-MM-DD"T"HH24:MI:SS"Z"'
      )
    )
  ),
  (
    '10000000-0000-4000-8000-0000000000e4',
    '33333333-3333-4333-8333-333333333333',
    'experience',
    'C6E host experience undated',
    'published',
    'public',
    false,
    '[]'::jsonb
  ),
  (
    '10000000-0000-4000-8000-0000000000e5',
    '11111111-1111-4111-8111-111111111111',
    'hangout',
    'C6E draft hangout',
    'draft',
    'public',
    false,
    '[]'::jsonb
  )
ON CONFLICT (id) DO UPDATE
SET status = EXCLUDED.status,
    visibility = EXCLUDED.visibility,
    selected_dates = EXCLUDED.selected_dates,
    author_id = EXCLUDED.author_id,
    type = EXCLUDED.type;

INSERT INTO storage.objects (bucket_id, name, owner)
SELECT v.bucket_id, v.name, v.owner
FROM (
  VALUES
    (
      'media',
      '11111111-1111-4111-8111-111111111111/avatar/owner.webp',
      '11111111-1111-4111-8111-111111111111'::uuid
    ),
    (
      'media',
      '22222222-2222-4222-8222-222222222222/avatar/peer.webp',
      '22222222-2222-4222-8222-222222222222'::uuid
    ),
    (
      'media',
      '33333333-3333-4333-8333-333333333333/avatar/host.webp',
      '33333333-3333-4333-8333-333333333333'::uuid
    )
) AS v(bucket_id, name, owner)
WHERE NOT EXISTS (
  SELECT 1 FROM storage.objects o
  WHERE o.bucket_id = v.bucket_id AND o.name = v.name
);

-- Sanity: actual eligibility helpers (not stubs)
DO $$
DECLARE
  v_gu boolean;
  v_op boolean;
  v_people boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  v_people := public.people_source_is_eligible('10000000-0000-4000-8000-0000000000e1');
  v_gu := public.group_up_source_is_eligible('10000000-0000-4000-8000-0000000000e1');
  v_op := public.open_plan_source_is_eligible('10000000-0000-4000-8000-0000000000e2');
  IF NOT v_people OR NOT v_gu OR NOT v_op THEN
    RAISE EXCEPTION 'seed eligibility failed people=% gu=% op=%', v_people, v_gu, v_op;
  END IF;
  -- Prove live eligibility body (not lab-simplified) by checking Addis recurrence helper exists
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'post_recurrence_series_is_open'
  ) THEN
    RAISE EXCEPTION 'missing post_recurrence_series_is_open';
  END IF;
  RAISE NOTICE 'C6E seed eligibility OK people=% gu=% op=%', v_people, v_gu, v_op;
END $$;
