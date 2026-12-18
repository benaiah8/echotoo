# Apply only supabase/migrations/20270115143000_profile_location_preference.sql
# and register that version in the same transaction.
#
# Does not open a connection unless -ConfirmApply is present.
# Does not push the migration directory and does not repair other history.
# Does not change discovery_international_release_enabled or
# discovery_international_publishing_enabled.
# DATABASE_URL stays in the process environment. It is not written into the repository.
# Host psql is not required. The client is psql inside postgis/postgis:17-3.4.
# The password is passed to that client through its environment, not as an argument.
# Accepted targets: the direct host, or the session pooler
# aws-1-eu-central-1.pooler.supabase.com:5432 as postgres.otfbgcvxevwtybfltvuf.
# sslmode=verify-full checks the Supabase Root 2021 CA and the server hostname.
#
# After a committed apply, persistence is tested by one signed-in owner in a
# non-development build: set a city, turn Show on profile on, confirm that
# city on their own profile, then turn it off and confirm the public city is
# gone. Read the gates before and after; both stay false. Do not publish a
# post geographically. Development still refuses the write until that refusal
# is lifted in a later change.
param(
  [Parameter(Mandatory = $true)]
  [string]$ConfirmProject,
  [switch]$ConfirmApply
)

$ErrorActionPreference = "Stop"
$ProjectRef = "otfbgcvxevwtybfltvuf"
$Version = "20270115143000"
$MigrationName = "profile_location_preference"
$Image = "postgis/postgis:17-3.4"
$LockTimeout = "5s"

if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef after reading the dashboard project ref."
}

$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$migrationPath = Join-Path $root "supabase\migrations\20270115143000_profile_location_preference.sql"
if (-not (Test-Path -LiteralPath $migrationPath)) {
  throw "Profile location preference migration file is missing."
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
Write-Host "Migration: $Version $MigrationName"
Write-Host "Lock timeout: $LockTimeout"
Write-Host "One private preference table and two owner RPCs. International gates stay untouched."
Write-Host "The schema change and schema_migrations insert commit or roll back together."
Write-Host "This script applies one file and does not push the migration directory."
Write-Host "After commit, test with one signed-in owner in a non-development build. Do not enable international discovery or publishing."

if (-not $ConfirmApply) {
  Write-Host "Plan only. Re-run with -ConfirmApply to connect. No connection was opened."
  exit 0
}

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This procedure does not pull an image and does not use host psql."
}

$migration = [System.IO.File]::ReadAllText($migrationPath)
if ($migration -notmatch "CREATE TABLE public.profile_location_preferences") {
  throw "Migration file is not the profile location preference."
}
if ($migration -match "discovery_international_") {
  throw "Migration file must not change an international discovery gate."
}
if ($migration -match "(?m)^\s*BEGIN\s*;" -or $migration -match "(?m)^\s*COMMIT\s*;") {
  throw "Migration file already contains a transaction boundary."
}

$sql = "BEGIN;`r`nSET LOCAL lock_timeout = '$LockTimeout';`r`n" + $migration + "`r`nINSERT INTO supabase_migrations.schema_migrations (version, name)`r`nVALUES ('$Version', '$MigrationName');`r`nCOMMIT;`r`n"
$temp = Join-Path $env:TEMP "echotoo-$Version-apply.sql"
[System.IO.File]::WriteAllText($temp, $sql)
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
    throw "psql exited $LASTEXITCODE. The transaction was not committed, so the migration was not registered."
  }
} finally {
  Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}
