# Read-only check after 20270118120000 and 20270118131000.
# Requires DATABASE_URL in this process. Does not apply a migration or print the URI.
# The Ethiopian tag catalog call is an authenticated API request. This script
# checks that the installed signature has no p_occurs_tz. It does not send that request.
param(
  [Parameter(Mandatory = $true)]
  [string]$ConfirmProject
)

$ErrorActionPreference = "Stop"
$ProjectRef = "otfbgcvxevwtybfltvuf"
$Image = "postgis/postgis:17-3.4"
if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef."
}
if ([string]::IsNullOrWhiteSpace($env:DATABASE_URL)) {
  throw "DATABASE_URL is not set in this process."
}

. (Join-Path $PSScriptRoot "geographic-database-target.ps1")
$target = Test-EchoTooProductionDatabaseUrl $env:DATABASE_URL
$ca = Get-EchoTooSupabaseCa

Write-Host "Connection: $($target.Mode)"
Write-Host "Host: $($target.Host)"
Write-Host "This check is read-only. No migration will be applied."

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This check does not pull an image and does not use host psql."
}

$sql = @'
SET default_transaction_read_only = on;
SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate,
       (SELECT max(version) FROM supabase_migrations.schema_migrations) AS newest,
       (SELECT count(*) FROM supabase_migrations.schema_migrations
         WHERE version = '20270118120000' AND name = 'content_geographic_projection'
           AND statements IS NULL) AS projection_row,
       (SELECT count(*) FROM supabase_migrations.schema_migrations
         WHERE version = '20270118131000' AND name = 'posts_monotonic_updated_at'
           AND statements IS NULL) AS stamp_row;
SELECT p.proname AS posts_stamp_function
FROM pg_trigger t
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE t.tgrelid = 'public.posts'::regclass
  AND t.tgname = 'trg_posts_updated_at'
  AND NOT t.tgisinternal;
SELECT position('clock_timestamp()' IN pg_get_functiondef('public.set_updated_at()'::regprocedure)) AS global_uses_clock,
       position('new.updated_at := now()' IN pg_get_functiondef('public.set_updated_at()'::regprocedure)) > 0 AS global_assigns_now;
SELECT p.proname,
       pg_get_function_result(p.oid) AS result,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec,
       has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('admin_republish_post', 'admin_transfer_post_ownership')
ORDER BY p.proname;
SELECT position('fp.discovery_place_id' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) > 0 AS feed_place,
       position('fp.updated_at' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) > 0 AS feed_stamp,
       position('''discovery_point''' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) = 0 AS feed_hides_point;
SELECT pg_get_function_identity_arguments(p.oid) AS tag_catalog_args,
       position('p_occurs_tz' IN pg_get_function_identity_arguments(p.oid)) = 0 AS catalog_omits_occurs_tz
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'get_bounded_tag_catalog';
'@

$temp = Join-Path $env:TEMP "echotoo-l102-verify.sql"
[System.IO.File]::WriteAllText($temp, $sql)
$env:PGHOST = $target.Host
$env:PGPORT = [string]$target.Port
$env:PGUSER = $target.User
$env:PGDATABASE = $target.Database
$env:PGSSLMODE = $target.SslMode
$env:PGSSLROOTCERT = "/supabase-ca.crt"
$env:PGCONNECT_TIMEOUT = "10"
$env:PGPASSWORD = Get-EchoTooDatabasePassword $env:DATABASE_URL
try {
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${temp}:/check.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /check.sql
  if ($LASTEXITCODE -ne 0) { throw "psql exited $LASTEXITCODE." }
} finally {
  Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}
