# Apply 20270121125000_home_local_availability.sql only.
# Does not open a connection unless -ConfirmApply is present.
# Does not push the migration directory and does not change either international gate.
# Apply this before 20270121130000. A later history row blocks that publishing script.
# History records version and name only. statements stays null.
# After commit, a second session runs NOTIFY pgrst, 'reload schema', then a third
# new session reads the function and the gates. The notification alone is not acceptance.
param(
  [Parameter(Mandatory = $true)]
  [string]$ConfirmProject,
  [switch]$ConfirmApply
)

$ErrorActionPreference = "Stop"
$ProjectRef = "otfbgcvxevwtybfltvuf"
$Image = "postgis/postgis:17-3.4"
$Version = "20270121125000"
$Name = "home_local_availability"
$LockTimeout = "5s"
$StatementTimeout = "30s"

if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef after reading the dashboard project ref."
}

$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $root "package.json"))) {
  $root = $PSScriptRoot | Split-Path -Parent
}
. (Join-Path $PSScriptRoot "geographic-database-target.ps1")
$sqlPath = Join-Path $root "supabase\migrations\20270121125000_home_local_availability.sql"
if (-not (Test-Path -LiteralPath $sqlPath)) {
  throw "Migration file is missing."
}
$sql = [System.IO.File]::ReadAllText($sqlPath)
if ($sql -notmatch "local_candidates AS MATERIALIZED") { throw "Migration file failed its identity check." }
if ($sql -notmatch "local_post_count") { throw "Migration file failed its identity check." }
if ($sql -match "discovery_international_release_enabled") { throw "Migration file must not change an international gate." }
if ($sql -match "''discovery_point''") { throw "Migration file must not project discovery_point." }

$url = $env:DATABASE_URL
if ([string]::IsNullOrWhiteSpace($url)) {
  throw "DATABASE_URL is required in the environment and must not be written into the repository."
}
$target = Test-EchoTooProductionDatabaseUrl $url

Write-Host "Project ref: $ProjectRef"
Write-Host "Connection: $($target.Mode)"
Write-Host "Host: $($target.Host)"
Write-Host "Migration: $Version $Name"
Write-Host "Requires discovery gate true, publishing gate false, and history below this version."
Write-Host "History records version and name. statements stays null."
Write-Host "A new session must read the function after NOTIFY. The notification is not proof."

if (-not $ConfirmApply) {
  Write-Host "Plan only. Re-run with -ConfirmApply to connect. No connection was opened."
  exit 0
}

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This procedure does not pull an image and does not use host psql."
}

$guard = @"
DO `$deploy_guard`$
BEGIN
  IF current_database() IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'refusing deploy: database is not postgres';
  END IF;
  IF to_regprocedure('public.echotoo_lab_marker()') IS NOT NULL THEN
    RAISE EXCEPTION 'refusing deploy: this is the disposable lab';
  END IF;
  IF NOT public.discovery_international_release_enabled() THEN
    RAISE EXCEPTION 'refusing deploy: discovery gate is not open';
  END IF;
  IF public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'refusing deploy: publishing gate is open';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE version = '20270121120000'
  ) THEN
    RAISE EXCEPTION 'refusing deploy: discovery activation is not recorded';
  END IF;
  IF EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE version IN ('20270121125000', '20270121130000')
  ) THEN
    RAISE EXCEPTION 'refusing deploy: availability or publishing version is already registered';
  END IF;
  IF (SELECT max(version) FROM supabase_migrations.schema_migrations) < '20270121120000'
     OR (SELECT max(version) FROM supabase_migrations.schema_migrations) >= '20270121125000' THEN
    RAISE EXCEPTION 'refusing deploy: history is not between discovery activation and this version';
  END IF;
  IF position('fp.discovery_place_id' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) = 0 THEN
    RAISE EXCEPTION 'refusing deploy: geographic projection is not installed';
  END IF;
  IF position('local_post_count' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) > 0 THEN
    RAISE EXCEPTION 'refusing deploy: availability counts are already installed';
  END IF;
END
`$deploy_guard`$;
"@

$record = @"
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('$Version', '$Name');

DO `$deploy_check`$
BEGIN
  IF (
    SELECT count(*) FROM supabase_migrations.schema_migrations
    WHERE version = '$Version' AND name = '$Name' AND statements IS NULL
  ) <> 1 THEN
    RAISE EXCEPTION 'deploy did not register $Version once with null statements';
  END IF;
  IF NOT public.discovery_international_release_enabled()
     OR public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'deploy changed an international gate';
  END IF;
END
`$deploy_check`$;
"@

$wrapped = "BEGIN;`r`nSET LOCAL lock_timeout = '$LockTimeout';`r`nSET LOCAL statement_timeout = '$StatementTimeout';`r`nSET LOCAL idle_in_transaction_session_timeout = '30s';`r`n" + $guard + "`r`n" + $sql + "`r`n" + $record + "`r`nCOMMIT;`r`n"
$temp = Join-Path $env:TEMP "echotoo-home-availability-apply.sql"
$notify = Join-Path $env:TEMP "echotoo-home-availability-notify.sql"
$prove = Join-Path $env:TEMP "echotoo-home-availability-prove.sql"
[System.IO.File]::WriteAllText($temp, $wrapped)
[System.IO.File]::WriteAllText($notify, "NOTIFY pgrst, 'reload schema';`r`n")
[System.IO.File]::WriteAllText($prove, @"
SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate,
       position('local_post_count' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) > 0 AS local_posts,
       position('local_upcoming_event_count' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) > 0 AS local_events,
       position('discovery_point' IN pg_get_functiondef('public.get_feed_with_related_data'::regproc)) = 0 AS hides_point,
       (SELECT count(*) FROM supabase_migrations.schema_migrations
         WHERE version = '$Version' AND name = '$Name' AND statements IS NULL) AS history_row;
"@)

$env:PGHOST = $target.Host
$env:PGPORT = [string]$target.Port
$env:PGUSER = $target.User
$env:PGDATABASE = $target.Database
$ca = Get-EchoTooSupabaseCa
$env:PGSSLMODE = $target.SslMode
$env:PGSSLROOTCERT = "/supabase-ca.crt"
$env:PGCONNECT_TIMEOUT = "10"
$env:PGPASSWORD = Get-EchoTooDatabasePassword $url
try {
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${temp}:/apply.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /apply.sql
  if ($LASTEXITCODE -ne 0) { throw "psql exited $LASTEXITCODE. The transaction was not committed. Do not reload the schema." }
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${notify}:/notify.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /notify.sql
  if ($LASTEXITCODE -ne 0) { throw "The migration committed, but the PostgREST reload did not. Do not run the migration again. Reload from a new session, then run the proof read." }
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${prove}:/prove.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /prove.sql
  if ($LASTEXITCODE -ne 0) { throw "The migration committed, but a new session did not read the function. Do not treat the reload notification as proof." }
} finally {
  Remove-Item -LiteralPath $temp, $notify, $prove -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}
