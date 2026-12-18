# Sends NOTIFY pgrst, 'reload schema' on the production project.
# Use this when apply-content-ordering.ps1 committed and the reload command failed.
# Does not apply a migration.
param(
  [Parameter(Mandatory = $true)]
  [string]$ConfirmProject,
  [switch]$ConfirmApply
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
Write-Host "Connection: $($target.Mode)"
Write-Host "Host: $($target.Host)"
Write-Host "This command only reloads the PostgREST schema cache."
if (-not $ConfirmApply) {
  Write-Host "Plan only. Re-run with -ConfirmApply to connect. No connection was opened."
  exit 0
}
docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present."
}
$notify = Join-Path $env:TEMP "echotoo-l102-notify.sql"
[System.IO.File]::WriteAllText($notify, "NOTIFY pgrst, 'reload schema';`r`n")
$env:PGHOST = $target.Host
$env:PGPORT = [string]$target.Port
$env:PGUSER = $target.User
$env:PGDATABASE = $target.Database
$ca = Get-EchoTooSupabaseCa
$env:PGSSLMODE = $target.SslMode
$env:PGSSLROOTCERT = "/supabase-ca.crt"
$env:PGCONNECT_TIMEOUT = "10"
$env:PGPASSWORD = Get-EchoTooDatabasePassword $env:DATABASE_URL
try {
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${notify}:/notify.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /notify.sql
  if ($LASTEXITCODE -ne 0) { throw "psql exited $LASTEXITCODE. The schema cache was not reloaded." }
} finally {
  Remove-Item -LiteralPath $notify -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}
