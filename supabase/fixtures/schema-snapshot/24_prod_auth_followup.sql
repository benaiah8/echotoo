SELECT user_id::text, publishing_place_id
FROM public.managed_publishing_cities;

SELECT id::text, status, author_id::text, discovery_country_code, discovery_timezone, discovery_pool
FROM public.posts
WHERE id IN (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8',
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7'
)
ORDER BY id;

SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;

SELECT rolname, rolbypassrls
FROM pg_roles
WHERE rolname IN ('anon', 'authenticated', 'service_role', 'postgres');

SELECT column_name
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name = 'posts'
  AND grantee = 'authenticated'
  AND privilege_type = 'UPDATE'
  AND column_name LIKE 'discovery%'
ORDER BY column_name;
