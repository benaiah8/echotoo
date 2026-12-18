# Production database URL checks for the geographic deployment scripts.
# Does not open a connection and does not print the URL or password.
$ErrorActionPreference = "Stop"

function Test-EchoTooProductionDatabaseUrl {
  param([Parameter(Mandatory = $true)][string]$DatabaseUrl)

  $ProjectRef = "otfbgcvxevwtybfltvuf"
  $DirectHost = "db.$ProjectRef.supabase.co"
  $PoolerHost = "aws-1-eu-central-1.pooler.supabase.com"
  $PoolerUser = "postgres.$ProjectRef"

  try {
    $uri = [System.Uri]$DatabaseUrl
  } catch {
    throw "database URL is invalid"
  }
  if ($uri.Scheme -notin @("postgresql", "postgres")) {
    throw "database URL must use the postgresql scheme"
  }
  $port = $uri.Port
  if ($port -eq 6543) {
    throw "transaction pooler port 6543 is not allowed"
  }
  if ($port -lt 1) {
    throw "database port must be explicit"
  }

  $hostName = $uri.Host.ToLowerInvariant()
  $database = $uri.AbsolutePath.TrimStart("/")
  $userInfo = $uri.UserInfo
  $colon = $userInfo.IndexOf(":")
  $user = if ($colon -ge 0) { $userInfo.Substring(0, $colon) } else { $userInfo }
  $user = [uri]::UnescapeDataString($user)

  $sslmode = ""
  foreach ($part in ($uri.Query.TrimStart("?") -split "&")) {
    if ($part.StartsWith("sslmode=")) {
      $sslmode = $part.Substring(8).ToLowerInvariant()
    }
  }
  if ($hostName.EndsWith(".pooler.supabase.com")) {
    if ($hostName -ne $PoolerHost) { throw "unexpected session pooler host" }
    if ($port -ne 5432) { throw "session pooler port must be 5432" }
    if ($database -ne "postgres") { throw "session pooler database must be postgres" }
    if ($user -ne $PoolerUser) { throw "session pooler username must be postgres.otfbgcvxevwtybfltvuf" }
    if ($sslmode -ne "verify-full") {
      throw "production database connections require sslmode=verify-full"
    }
    return [pscustomobject]@{
      Mode = "session-pooler"
      Host = $hostName
      Port = $port
      User = $user
      Database = $database
      SslMode = $sslmode
    }
  }

  if ($hostName.EndsWith(".supabase.co") -or $hostName.EndsWith(".supabase.com")) {
    if ($hostName -ne $DirectHost) { throw "unexpected database host" }
    if ($port -ne 5432) { throw "direct connection port must be 5432" }
    if ($database -ne "postgres") { throw "direct connection database must be postgres" }
    if ($user -ne "postgres") { throw "direct connection username must be postgres" }
    if ($sslmode -ne "verify-full") {
      throw "production database connections require sslmode=verify-full"
    }
    return [pscustomobject]@{
      Mode = "direct"
      Host = $hostName
      Port = $port
      User = $user
      Database = $database
      SslMode = $sslmode
    }
  }

  throw "unexpected database host"
}

function Get-EchoTooDatabasePassword {
  param([Parameter(Mandatory = $true)][string]$DatabaseUrl)
  $uri = [System.Uri]$DatabaseUrl
  $userInfo = $uri.UserInfo
  $colon = $userInfo.IndexOf(":")
  if ($colon -lt 0 -or $colon -ge ($userInfo.Length - 1)) {
    throw "database password is required"
  }
  return [uri]::UnescapeDataString($userInfo.Substring($colon + 1))
}

function Get-EchoTooSupabaseCa {
  $path = Join-Path $PSScriptRoot "certs\supabase-prod-ca-2021.crt"
  if (-not (Test-Path -LiteralPath $path)) {
    throw "Supabase Root 2021 CA is missing."
  }
  $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  $expected = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7"
  if ($hash -ne $expected) {
    throw "Supabase Root 2021 CA fingerprint does not match."
  }
  return (Resolve-Path -LiteralPath $path).Path
}
