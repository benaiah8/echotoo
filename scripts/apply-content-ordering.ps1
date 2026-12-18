# Apply only the content projection and the posts monotonic stamp,
# in that order, in one transaction.
#
# Does not open a connection unless -ConfirmApply is present.
# Does not push the migration directory and does not repair other history.
# Does not include the 20270117 photo-participation files.
# Does not change either international gate.
# DATABASE_URL stays in the process environment. It is not written into the repository.
# Host psql is not required. The client is psql inside postgis/postgis:17-3.4.
# The password is passed to that client through its environment, not as an argument.
# Accepted targets: the direct host, or the session pooler
# aws-1-eu-central-1.pooler.supabase.com:5432 as postgres.otfbgcvxevwtybfltvuf.
# sslmode=verify-full checks the Supabase Root 2021 CA and the server hostname.
#
# History rows record version and name only. statements stays null, matching
# the geographic deployments from 20270105120000 through 20270116120000.
# The executed SQL is the two migration files, not a filename placeholder.
#
# After the transaction commits, a second session sends NOTIFY pgrst, 'reload schema'.
# That reload is not inside the migration transaction.
param(
  [Parameter(Mandatory = $true)]
  [string]$ConfirmProject,
  [switch]$ConfirmApply
)

$ErrorActionPreference = "Stop"
$ProjectRef = "otfbgcvxevwtybfltvuf"
$Image = "postgis/postgis:17-3.4"
$LockTimeout = "5s"
$StatementTimeout = "120s"

if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef after reading the dashboard project ref."
}

$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$firstPath = Join-Path $root "supabase\migrations\20270118120000_content_geographic_projection.sql"
$secondPath = Join-Path $root "supabase\migrations\20270118131000_posts_monotonic_updated_at.sql"
if (-not (Test-Path -LiteralPath $firstPath) -or -not (Test-Path -LiteralPath $secondPath)) {
  throw "One of the two approved migration files is missing."
}

$url = $env:DATABASE_URL
if ([string]::IsNullOrWhiteSpace($url)) {
  throw "DATABASE_URL is required in the environment and must not be written into the repository."
}
. (Join-Path $PSScriptRoot "geographic-database-target.ps1")
$target = Test-EchoTooProductionDatabaseUrl $url

Write-Host "Project ref: $ProjectRef"
Write-Host "Connection: $($target.Mode)"
Write-Host "Host: $($target.Host)"
Write-Host "Port: $($target.Port)"
Write-Host "Database: $($target.Database)"
Write-Host "User: $($target.User)"
Write-Host "SSL mode: $($target.SslMode)"
Write-Host "Migrations: 20270118120000 content_geographic_projection, then 20270118131000 posts_monotonic_updated_at"
Write-Host "Lock timeout: $LockTimeout"
Write-Host "Statement timeout for this transaction only: $StatementTimeout"
Write-Host "History records version and name. statements stays null."
Write-Host "This script applies two files and does not push the migration directory."
Write-Host "Both international gates must stay false."

if (-not $ConfirmApply) {
  Write-Host "Plan only. Re-run with -ConfirmApply to connect. No connection was opened."
  exit 0
}

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This procedure does not pull an image and does not use host psql."
}

function Read-ApprovedMigration {
  param([string]$Path, [string]$Needle)
  $text = [System.IO.File]::ReadAllText($Path)
  if ($text -notmatch $Needle) { throw "Migration file failed its identity check: $Path" }
  if ($text -match "20270117") { throw "Migration file names an unrelated 20270117 change: $Path" }
  if ($text -match "discovery_international_") { throw "Migration file must not change an international discovery gate: $Path" }
  if ($text -match "(?m)^\s*BEGIN\s*;" -or $text -match "(?m)^\s*COMMIT\s*;") {
    throw "Migration file already contains a transaction boundary: $Path"
  }
  return $text
}

$first = Read-ApprovedMigration $firstPath "content geographic projection"
$second = Read-ApprovedMigration $secondPath "set_posts_content_updated_at"

$guard = @'
DO $deploy_guard$
BEGIN
  IF current_database() IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'refusing deploy: database is not postgres';
  END IF;
  IF to_regprocedure('public.echotoo_lab_marker()') IS NOT NULL THEN
    RAISE EXCEPTION 'refusing deploy: this is the disposable lab';
  END IF;
  IF public.discovery_international_release_enabled()
     OR public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'refusing deploy: an international gate is open';
  END IF;
  IF (SELECT max(version) FROM supabase_migrations.schema_migrations)
       IS DISTINCT FROM '20270116120000' THEN
    RAISE EXCEPTION 'refusing deploy: newest migration is not 20270116120000';
  END IF;
  IF (SELECT count(*) FROM supabase_migrations.schema_migrations) <> 217 THEN
    RAISE EXCEPTION 'refusing deploy: migration count is not 217';
  END IF;
  IF EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE version IN ('20270118120000', '20270118131000')
  ) THEN
    RAISE EXCEPTION 'refusing deploy: a target version is already registered';
  END IF;
  IF (
    SELECT p.proname
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = 'public.posts'::regclass
      AND t.tgname = 'trg_posts_updated_at'
      AND NOT t.tgisinternal
  ) IS DISTINCT FROM 'set_updated_at' THEN
    RAISE EXCEPTION 'refusing deploy: posts timestamp trigger is not set_updated_at';
  END IF;
END
$deploy_guard$;
'@

$record = @'
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES
  ('20270118120000', 'content_geographic_projection'),
  ('20270118131000', 'posts_monotonic_updated_at');

DO $deploy_check$
BEGIN
  IF public.discovery_international_release_enabled()
     OR public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'deploy opened an international gate';
  END IF;
  IF (
    SELECT count(*) FROM supabase_migrations.schema_migrations
    WHERE version = '20270118120000' AND name = 'content_geographic_projection'
  ) <> 1
  OR (
    SELECT count(*) FROM supabase_migrations.schema_migrations
    WHERE version = '20270118131000' AND name = 'posts_monotonic_updated_at'
  ) <> 1 THEN
    RAISE EXCEPTION 'deploy did not register both versions once';
  END IF;
  IF (
    SELECT count(*) FROM supabase_migrations.schema_migrations
    WHERE version IN ('20270118120000', '20270118131000')
      AND statements IS NOT NULL
  ) <> 0 THEN
    RAISE EXCEPTION 'deploy recorded statement bodies; geographic history leaves statements null';
  END IF;
END
$deploy_check$;
'@

$sql = "BEGIN;`r`nSET LOCAL lock_timeout = '$LockTimeout';`r`nSET LOCAL statement_timeout = '$StatementTimeout';`r`nSET LOCAL idle_in_transaction_session_timeout = '30s';`r`n" + $guard + "`r`n" + $first + "`r`n" + $second + "`r`n" + $record + "`r`nCOMMIT;`r`n"
$temp = Join-Path $env:TEMP "echotoo-l102-apply.sql"
$notify = Join-Path $env:TEMP "echotoo-l102-notify.sql"
[System.IO.File]::WriteAllText($temp, $sql)
[System.IO.File]::WriteAllText($notify, "NOTIFY pgrst, 'reload schema';`r`n")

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
  if ($LASTEXITCODE -ne 0) {
    throw "psql exited $LASTEXITCODE. The transaction was not committed, so neither migration was registered. Do not reload the schema."
  }
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${notify}:/notify.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /notify.sql
  if ($LASTEXITCODE -ne 0) {
    throw "The migration committed, but the PostgREST reload did not. Run scripts/reload-content-ordering-schema.ps1. Do not run the migration again."
  }
} finally {
  Remove-Item -LiteralPath $temp, $notify -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}
