# Read-only authentication check through the reviewed session pooler or direct host.
# Requires DATABASE_URL in this process. Does not apply a migration or print the URI.
#
# pg_stat_ssl describes the connection Postgres accepted. Supavisor terminates
# client TLS, then opens its own connection to Postgres, so that view can say
# ssl=false while the client-to-pooler session is encrypted. psql \conninfo is
# the client-side report. sslmode=verify-full checks the pinned Supabase Root
# 2021 CA and the server hostname. The same CA is mounted for the migration
# and the reference import.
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
Write-Host "Port: $($target.Port)"
Write-Host "Database: $($target.Database)"
Write-Host "User: $($target.User)"
Write-Host "Client SSL mode: $($target.SslMode)"
Write-Host "Certificate verification: Supabase Root 2021 CA and hostname"
Write-Host "Connect timeout: 10s"
Write-Host "This check is read-only. No migration will be applied."

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This check does not pull an image and does not use host psql."
}

$sql = @"
\conninfo
SET default_transaction_read_only = on;
SELECT current_database() AS database,
       current_user AS role;
SELECT ssl AS backend_ssl,
       version AS backend_ssl_version,
       cipher AS backend_ssl_cipher
FROM pg_stat_ssl
WHERE pid = pg_backend_pid();
SELECT (to_regclass('public.posts') IS NOT NULL) AS posts_present,
       (to_regclass('public.geo_places') IS NULL) AS geo_places_absent,
       EXISTS (
         SELECT 1 FROM supabase_migrations.schema_migrations
         WHERE version = '20270110120000'
       ) AS geo_migration_registered,
       (SELECT max(version) FROM supabase_migrations.schema_migrations) AS latest_migration;
"@
$temp = Join-Path $env:TEMP "echotoo-geo-auth-check.sql"
[System.IO.File]::WriteAllText($temp, $sql)
$env:PGHOST = $target.Host
$env:PGPORT = [string]$target.Port
$env:PGUSER = $target.User
$env:PGDATABASE = $target.Database
$env:PGSSLMODE = $target.SslMode
$env:PGSSLROOTCERT = "/supabase-ca.crt"
$env:PGCONNECT_TIMEOUT = "10"
$env:PGPASSWORD = Get-EchoTooDatabasePassword $env:DATABASE_URL
$dockerArgs = @(
  "run", "--rm",
  "--env", "PGHOST",
  "--env", "PGPORT",
  "--env", "PGUSER",
  "--env", "PGDATABASE",
  "--env", "PGPASSWORD",
  "--env", "PGSSLMODE",
  "--env", "PGSSLROOTCERT",
  "--env", "PGCONNECT_TIMEOUT",
  "-v", "${ca}:/supabase-ca.crt:ro",
  "-v", "${temp}:/check.sql:ro",
  "--entrypoint", "psql", $Image, "-v", "ON_ERROR_STOP=1", "-f", "/check.sql"
)
try {
  $output = & docker @dockerArgs 2>&1 | Out-String
  Write-Host $output
  if ($LASTEXITCODE -ne 0) {
    throw "psql exited $LASTEXITCODE. No migration was applied."
  }
  if ($output -notmatch "SSL connection \(protocol:") {
    throw "Client-to-pooler connection is not using TLS. pg_stat_ssl is the pooler-to-Postgres hop and is not this check."
  }
  Write-Host "Client-to-pooler TLS: present. The line above beginning with SSL connection is psql's own connection report."
  Write-Host "Backend SSL is reported separately as backend_ssl. False there does not mean the client session was plaintext."
} finally {
  Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGCONNECT_TIMEOUT, Env:PGSSLROOTCERT -ErrorAction SilentlyContinue
}
