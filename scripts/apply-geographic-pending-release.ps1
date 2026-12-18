# Apply the seven pending geographic migrations in one transaction and register
# each version. Does not open a connection unless -ConfirmApply is present.
# Does not apply the migrations already registered through 20270113120000.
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
  @{ Version = "20270114120000"; Name = "discovery_city_search_order"; File = "20270114120000_discovery_city_search_order.sql" },
  @{ Version = "20270115120000"; Name = "publish_draft_with_its_place"; File = "20270115120000_publish_draft_with_its_place.sql" },
  @{ Version = "20270115121000"; Name = "discovery_guard_author_transfer"; File = "20270115121000_discovery_guard_author_transfer.sql" },
  @{ Version = "20270115130000"; Name = "duo_calendar_without_browsing_city"; File = "20270115130000_duo_calendar_without_browsing_city.sql" },
  @{ Version = "20270115140000"; Name = "discovery_legacy_cohort"; File = "20270115140000_discovery_legacy_cohort.sql" },
  @{ Version = "20270115141000"; Name = "discovery_preference_grants"; File = "20270115141000_discovery_preference_grants.sql" },
  @{ Version = "20270115142000"; Name = "profile_public_city"; File = "20270115142000_profile_public_city.sql" }
)

if ($ConfirmProject -ne $ProjectRef) {
  throw "Refusing to continue. Pass -ConfirmProject $ProjectRef after reading the dashboard project ref."
}

$root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
. (Join-Path $PSScriptRoot "geographic-database-target.ps1")
$url = $env:DATABASE_URL
$target = $null
if (-not [string]::IsNullOrWhiteSpace($url)) {
  $target = Test-EchoTooProductionDatabaseUrl $url
} elseif ($ConfirmApply) {
  throw "DATABASE_URL is required in the environment and must not be written into the repository."
}

Write-Host "Project ref: $ProjectRef"
if ($null -eq $target) {
  Write-Host "Connection: not opened. Set DATABASE_URL to print the verified target."
} else {
  Write-Host "Connection: $($target.Mode)"
  Write-Host "Host: $($target.Host)"
  Write-Host "Port: $($target.Port)"
  Write-Host "Database: $($target.Database)"
  Write-Host "User: $($target.User)"
  Write-Host "SSL mode: $($target.SslMode)"
}
Write-Host "Certificate: Supabase Root 2021, verified before connect"
Write-Host "Lock timeout: $LockTimeout"
Write-Host "Statement timeout: $StatementTimeout"
Write-Host "One transaction. These seven pending versions register together or not at all."
Write-Host "Already deployed versions through 20270113120000 are not in this transaction."
foreach ($migration in $Migrations) {
  Write-Host ("Migration: {0} {1}" -f $migration.Version, $migration.Name)
}
Write-Host "Workload: city-search and publishing functions, Duo calendar replacement, one preference row per authentication-backed profile, then nullable profile columns."
Write-Host "Eligible cohort count, read only: profiles whose user_id exists in auth.users, whose created_at is at or before the cutoff, and who have no preference row. Do not use the raw profile count. Profiles with no authentication account are skipped."
Write-Host "user_discovery_preferences and profiles are not in the realtime publication."
Write-Host "International release and publishing gates are not changed. Both stay SELECT false."
Write-Host "Do not enable the geographic client in this step."
Write-Host "Pre-check, read only: both gates false; preference rows 0; anon execute on the preference RPCs true; profile_city absent; these seven versions absent from schema_migrations."
Write-Host "Post-check, read only: both gates false; preference rows equal the eligible authentication-backed cohort, not the raw profile count; anon execute false; authenticated execute true; profile_city present; these seven versions registered once."

if (-not $ConfirmApply) {
  Write-Host "Plan only. Re-run with -ConfirmApply to connect. No connection was opened."
  exit 0
}

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker image $Image is not present. This procedure does not pull an image and does not use host psql."
}

$body = New-Object System.Text.StringBuilder
[void]$body.AppendLine("DO `$preflight`$")
[void]$body.AppendLine("DECLARE")
[void]$body.AppendLine("  eligible integer;")
[void]$body.AppendLine("  orphans integer;")
[void]$body.AppendLine("  existing integer;")
[void]$body.AppendLine("BEGIN")
[void]$body.AppendLine("  IF public.discovery_international_release_enabled() OR public.discovery_international_publishing_enabled() THEN")
[void]$body.AppendLine("    RAISE EXCEPTION 'international gate is open';")
[void]$body.AppendLine("  END IF;")
[void]$body.AppendLine("  SELECT count(*) INTO existing FROM public.user_discovery_preferences;")
[void]$body.AppendLine("  IF existing <> 0 THEN")
[void]$body.AppendLine("    RAISE EXCEPTION 'preference rows already exist';")
[void]$body.AppendLine("  END IF;")
[void]$body.AppendLine("  SELECT count(*) INTO eligible")
[void]$body.AppendLine("  FROM public.profiles p")
[void]$body.AppendLine("  WHERE EXISTS (SELECT 1 FROM auth.users account WHERE account.id = p.user_id);")
[void]$body.AppendLine("  SELECT count(*) INTO orphans")
[void]$body.AppendLine("  FROM public.profiles p")
[void]$body.AppendLine("  WHERE NOT EXISTS (SELECT 1 FROM auth.users account WHERE account.id = p.user_id);")
[void]$body.AppendLine("  RAISE NOTICE 'eligible authentication-backed profiles: %; profiles without an authentication account: %', eligible, orphans;")
[void]$body.AppendLine("END `$preflight`$;")
[void]$body.AppendLine("BEGIN;")
[void]$body.AppendLine("SET LOCAL lock_timeout = '$LockTimeout';")
[void]$body.AppendLine("SET LOCAL statement_timeout = '$StatementTimeout';")
[void]$body.AppendLine("DO `$guard`$ BEGIN")
[void]$body.AppendLine("  IF NOT (SELECT public.discovery_international_release_enabled() = false AND public.discovery_international_publishing_enabled() = false) THEN")
[void]$body.AppendLine("    RAISE EXCEPTION 'international gate is open';")
[void]$body.AppendLine("  END IF;")
[void]$body.AppendLine("END `$guard`$;")
foreach ($migration in $Migrations) {
  $path = Join-Path $root ("supabase\migrations\" + $migration.File)
  if (-not (Test-Path -LiteralPath $path)) {
    throw "Missing migration $($migration.File)"
  }
  $text = [System.IO.File]::ReadAllText($path)
  if ($text -match "(?m)^\s*BEGIN\s*;" -or $text -match "(?m)^\s*COMMIT\s*;") {
    throw "$($migration.File) contains its own transaction boundary."
  }
  if ($text -match "(?m)^\s*SELECT true\s*;") {
    throw "$($migration.File) opens a gate with SELECT true. Gates must stay closed."
  }
  [void]$body.AppendLine($text)
  [void]$body.AppendLine("INSERT INTO supabase_migrations.schema_migrations (version, name)")
  [void]$body.AppendLine("VALUES ('$($migration.Version)', '$($migration.Name)');")
}
[void]$body.AppendLine("DO `$guard`$ BEGIN")
[void]$body.AppendLine("  IF NOT (SELECT public.discovery_international_release_enabled() = false AND public.discovery_international_publishing_enabled() = false) THEN")
[void]$body.AppendLine("    RAISE EXCEPTION 'international gate was opened';")
[void]$body.AppendLine("  END IF;")
[void]$body.AppendLine("END `$guard`$;")
[void]$body.AppendLine("COMMIT;")

$temp = Join-Path $env:TEMP "echotoo-geographic-pending-apply.sql"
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

Write-Host "Seven pending geographic migrations committed and registered. Gates were checked false before commit."
