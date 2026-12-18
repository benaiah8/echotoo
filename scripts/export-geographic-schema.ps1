# Schema-only export of the production database.
# Does not open a connection unless -ConfirmExport is present.
# Does not write rows. Does not print the database URL or password.
# DATABASE_URL must already be in this process from
#   . .\scripts\enter-geographic-database-session.ps1
param(
  [Parameter(Mandatory = $true)]
  [string]$ConfirmProject,
  [switch]$ConfirmExport
)

$ErrorActionPreference = "Stop"
$ProjectRef = "otfbgcvxevwtybfltvuf"
$Image = "postgis/postgis:17-3.4"

if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef after reading the dashboard project ref."
}

$url = $env:DATABASE_URL
if ([string]::IsNullOrWhiteSpace($url)) {
  throw "DATABASE_URL is required in the environment and must not be written into the repository."
}
. (Join-Path $PSScriptRoot "geographic-database-target.ps1")
$target = Test-EchoTooProductionDatabaseUrl $url

$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$outDir = Join-Path $root "supabase\fixtures\schema-snapshot"
$outFile = Join-Path $outDir "production-schema.sql"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Write-Host "Project ref: $ProjectRef"
Write-Host "Connection: $($target.Mode)"
Write-Host "Host: $($target.Host)"
Write-Host "Port: $($target.Port)"
Write-Host "Database: $($target.Database)"
Write-Host "User: $($target.User)"
Write-Host "SSL mode: $($target.SslMode)"
Write-Host "Export: schema-only public definitions, no table rows"
Write-Host "Output: supabase/fixtures/schema-snapshot/production-schema.sql"
Write-Host "Excluded schemas: auth data is not dumped; vault, supabase_vault, and pgsodium are excluded."

if (-not $ConfirmExport) {
  Write-Host "Plan only. Re-run with -ConfirmExport to connect. No connection was opened."
  exit 0
}

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This procedure does not pull an image."
}

$ca = Get-EchoTooSupabaseCa
$env:PGHOST = $target.Host
$env:PGPORT = [string]$target.Port
$env:PGUSER = $target.User
$env:PGDATABASE = $target.Database
$env:PGSSLMODE = $target.SslMode
$env:PGSSLROOTCERT = "/supabase-ca.crt"
$env:PGCONNECT_TIMEOUT = "15"
$env:PGPASSWORD = Get-EchoTooDatabasePassword $url
try {
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${outDir}:/out" --entrypoint pg_dump $Image --schema-only --schema=public --no-publications --no-subscriptions --file=/out/production-schema.sql
  if ($LASTEXITCODE -ne 0) {
    throw "pg_dump exited $LASTEXITCODE. No schema file was accepted."
  }
} finally {
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}

Write-Host "Schema-only export finished. It contains no COPY or INSERT of table rows."
