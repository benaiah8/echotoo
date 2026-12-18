# Apply the seven local geographic migrations in one transaction and register
# each version. Does not open a connection unless -ConfirmApply is present.
# Does not push the migration directory. Does not print the database URL.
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
$Migrations = @(
  @{ Version = "20270112120000"; Name = "discovery_geography_eligibility"; File = "20270112120000_discovery_geography_eligibility.sql" },
  @{ Version = "20270112130000"; Name = "discovery_column_write_lock"; File = "20270112130000_discovery_column_write_lock.sql" },
  @{ Version = "20270112135000"; Name = "discovery_occurrence_zones"; File = "20270112135000_discovery_occurrence_zones.sql" },
  @{ Version = "20270112140000"; Name = "home_feed_discovery_geography"; File = "20270112140000_home_feed_discovery_geography.sql" },
  @{ Version = "20270112150000"; Name = "discovery_consumer_geography"; File = "20270112150000_discovery_consumer_geography.sql" },
  @{ Version = "20270112160000"; Name = "discovery_location_service"; File = "20270112160000_discovery_location_service.sql" },
  @{ Version = "20270113120000"; Name = "geographic_content_publishing"; File = "20270113120000_geographic_content_publishing.sql" }
)

if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef after reading the dashboard project ref."
}

$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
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
Write-Host "Lock timeout: $LockTimeout"
Write-Host "Statement timeout: $StatementTimeout"
Write-Host "One transaction. These seven versions register together or not at all."
foreach ($migration in $Migrations) {
  Write-Host ("Migration: {0} {1}" -f $migration.Version, $migration.Name)
}
Write-Host "International release and publishing gates stay SELECT false."
Write-Host "Client flags stay false until a separate verification enables them."

if (-not $ConfirmApply) {
  Write-Host "Plan only. Re-run with -ConfirmApply to connect. No connection was opened."
  exit 0
}

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This procedure does not pull an image and does not use host psql."
}

$body = New-Object System.Text.StringBuilder
[void]$body.AppendLine("BEGIN;")
[void]$body.AppendLine("SET LOCAL lock_timeout = '$LockTimeout';")
[void]$body.AppendLine("SET LOCAL statement_timeout = '$StatementTimeout';")
foreach ($migration in $Migrations) {
  $path = Join-Path $root ("supabase\migrations\" + $migration.File)
  if (-not (Test-Path -LiteralPath $path)) {
    throw "Missing migration $($migration.File)"
  }
  $text = [System.IO.File]::ReadAllText($path)
  if ($text -match "(?m)^\s*BEGIN\s*;" -or $text -match "(?m)^\s*COMMIT\s*;") {
    throw "$($migration.File) contains its own transaction boundary."
  }
  if ($migration.Version -eq "20270112120000" -and $text -notmatch "SELECT false;") {
    throw "Discovery release gate is not closed."
  }
  if ($migration.Version -eq "20270113120000" -and $text -notmatch "SELECT false;") {
    throw "Publishing release gate is not closed."
  }
  [void]$body.AppendLine($text)
  [void]$body.AppendLine("INSERT INTO supabase_migrations.schema_migrations (version, name)")
  [void]$body.AppendLine("VALUES ('$($migration.Version)', '$($migration.Name)');")
}
[void]$body.AppendLine("COMMIT;")

$temp = Join-Path $env:TEMP "echotoo-geographic-release-apply.sql"
[System.IO.File]::WriteAllText($temp, $body.ToString())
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
  docker run --rm --env PGHOST --env PGPORT --env PGUSER --env PGDATABASE --env PGPASSWORD --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT -v "${ca}:/supabase-ca.crt:ro" -v "${temp}:/apply.sql:ro" --entrypoint psql $Image -v ON_ERROR_STOP=1 -f /apply.sql
  if ($LASTEXITCODE -ne 0) {
    throw "psql exited $LASTEXITCODE. The transaction was not committed, so none of the seven versions were registered."
  }
} finally {
  Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD, Env:PGHOST, Env:PGPORT, Env:PGUSER, Env:PGDATABASE, Env:PGSSLMODE, Env:PGSSLROOTCERT, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
}

Write-Host "Seven geographic migrations committed and registered."
