# Restores the production definitions captured before this deployment.
# The SQL lives outside the repository because it contains the live function bodies.
# Does not open a connection unless -ConfirmApply is present.
# Does not print DATABASE_URL or the password.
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

$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$rollback = Join-Path (Split-Path -Parent $root) "echotoo-l102-rollback\rollback-content-ordering.sql"
if (-not (Test-Path -LiteralPath $rollback)) {
  throw "Rollback SQL is missing at $rollback"
}

. (Join-Path $PSScriptRoot "geographic-database-target.ps1")
$target = Test-EchoTooProductionDatabaseUrl $env:DATABASE_URL
Write-Host "Connection: $($target.Mode)"
Write-Host "Host: $($target.Host)"
Write-Host "Rollback file: $rollback"
Write-Host "This restores the captured function bodies, the posts trigger, and removes only the two history rows."
Write-Host "After commit, a second session reloads the PostgREST schema cache."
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
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${rollback}:/rollback.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /rollback.sql
  if ($LASTEXITCODE -ne 0) {
    throw "psql exited $LASTEXITCODE. If the transaction aborted, production is unchanged. If it committed, reload the schema before retrying anything."
  }
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${notify}:/notify.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /notify.sql
  if ($LASTEXITCODE -ne 0) {
    throw "Rollback committed, but the PostgREST reload did not. Run scripts/reload-content-ordering-schema.ps1."
  }
} finally {
  Remove-Item -LiteralPath $notify -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}
