# Apply one international gate. Does not open a connection unless -ConfirmApply is present.
# Does not push the migration directory. Does not change the client persistence flag.
# History records version and name only. statements stays null.
# After commit, a second session runs NOTIFY pgrst, 'reload schema', then a third
# new session reads the function. The notification alone is not acceptance.
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("discovery", "publishing")]
  [string]$Gate,
  [Parameter(Mandatory = $true)]
  [string]$ConfirmProject,
  [switch]$ConfirmApply
)

$ErrorActionPreference = "Stop"
$ProjectRef = "otfbgcvxevwtybfltvuf"
$Image = "postgis/postgis:17-3.4"
$LockTimeout = "5s"
$StatementTimeout = "30s"

if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef after reading the dashboard project ref."
}

$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $root "geographic-database-target.ps1")
if ($Gate -eq "discovery") {
  $version = "20270121120000"
  $name = "international_discovery_release_gate"
  $fileName = "20270121120000_international_discovery_release_gate.sql"
  $needle = "discovery_international_release_enabled"
} else {
  $version = "20270121130000"
  $name = "international_publishing_gate"
  $fileName = "20270121130000_international_publishing_gate.sql"
  $needle = "discovery_international_publishing_enabled"
}

$sqlPath = Join-Path $PSScriptRoot $fileName
if (-not (Test-Path -LiteralPath $sqlPath)) {
  throw "Migration file is missing: $fileName"
}
$sql = [System.IO.File]::ReadAllText($sqlPath)
if ($sql -notmatch [regex]::Escape($needle)) { throw "Migration file failed its identity check." }
if ($sql -match "SELECT false") { throw "Activation file must not close the gate." }
if ($sql -notmatch "SELECT true") { throw "Activation file must select true." }

$url = $env:DATABASE_URL
if ([string]::IsNullOrWhiteSpace($url)) {
  throw "DATABASE_URL is required in the environment and must not be written into the repository."
}
$target = Test-EchoTooProductionDatabaseUrl $url

Write-Host "Project ref: $ProjectRef"
Write-Host "Connection: $($target.Mode)"
Write-Host "Host: $($target.Host)"
Write-Host "Port: $($target.Port)"
Write-Host "Database: $($target.Database)"
Write-Host "User: $($target.User)"
Write-Host "SSL mode: $($target.SslMode)"
Write-Host "Gate: $Gate"
Write-Host "Migration: $version $name"
Write-Host "Lock timeout: $LockTimeout"
Write-Host "Statement timeout: $StatementTimeout"
Write-Host "History records version and name. statements stays null."
Write-Host "Persistence flag is not changed by this script."
Write-Host "A new session must read the function after NOTIFY. The notification is not proof."

if (-not $ConfirmApply) {
  Write-Host "Plan only. Re-run with -ConfirmApply to connect. No connection was opened."
  exit 0
}

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This procedure does not pull an image and does not use host psql."
}

$priorGate = if ($Gate -eq "discovery") { "false" } else { "true" }
$guard = @"
DO `$deploy_guard`$
BEGIN
  IF current_database() IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'refusing deploy: database is not postgres';
  END IF;
  IF to_regprocedure('public.echotoo_lab_marker()') IS NOT NULL THEN
    RAISE EXCEPTION 'refusing deploy: this is the disposable lab';
  END IF;
  IF public.discovery_international_release_enabled() IS DISTINCT FROM $priorGate THEN
    RAISE EXCEPTION 'refusing deploy: discovery gate is not $priorGate';
  END IF;
  IF public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'refusing deploy: publishing gate is already open';
  END IF;
  IF EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '$version'
  ) THEN
    RAISE EXCEPTION 'refusing deploy: $version is already registered';
  END IF;
  IF (SELECT max(version) FROM supabase_migrations.schema_migrations) >= '$version' THEN
    RAISE EXCEPTION 'refusing deploy: history is already at or past $version';
  END IF;
END
`$deploy_guard`$;
"@

$record = @"
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('$version', '$name');

DO `$deploy_check`$
BEGIN
  IF (
    SELECT count(*) FROM supabase_migrations.schema_migrations
    WHERE version = '$version' AND name = '$name' AND statements IS NULL
  ) <> 1 THEN
    RAISE EXCEPTION 'deploy did not register $version once with null statements';
  END IF;
END
`$deploy_check`$;
"@

$wrapped = "BEGIN;`r`nSET LOCAL lock_timeout = '$LockTimeout';`r`nSET LOCAL statement_timeout = '$StatementTimeout';`r`nSET LOCAL idle_in_transaction_session_timeout = '30s';`r`n" + $guard + "`r`n" + $sql + "`r`n" + $record + "`r`nCOMMIT;`r`n"
$temp = Join-Path $env:TEMP "echotoo-l121-apply-$Gate.sql"
$notify = Join-Path $env:TEMP "echotoo-l121-notify.sql"
$prove = Join-Path $env:TEMP "echotoo-l121-prove.sql"
[System.IO.File]::WriteAllText($temp, $wrapped)
[System.IO.File]::WriteAllText($notify, "NOTIFY pgrst, 'reload schema';`r`n")
[System.IO.File]::WriteAllText($prove, "SELECT public.discovery_international_release_enabled() AS release_gate, public.discovery_international_publishing_enabled() AS publish_gate;`r`n")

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
    throw "psql exited $LASTEXITCODE. The transaction was not committed. Do not reload the schema."
  }
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${notify}:/notify.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /notify.sql
  if ($LASTEXITCODE -ne 0) {
    throw "The migration committed, but the PostgREST reload did not. Do not run the migration again. Reload from a new session, then run the proof read."
  }
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${prove}:/prove.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /prove.sql
  if ($LASTEXITCODE -ne 0) {
    throw "The migration committed, but a new session did not read the gates. Do not treat the reload notification as proof."
  }
} finally {
  Remove-Item -LiteralPath $temp, $notify, $prove -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}
