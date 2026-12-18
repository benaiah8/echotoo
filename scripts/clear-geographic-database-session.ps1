# Dot-source to remove temporary geographic database credentials from this process.
if ($MyInvocation.InvocationName -ne ".") {
  throw "Dot-source this script: . .\scripts\clear-geographic-database-session.ps1"
}

foreach ($name in @(
  "DATABASE_URL",
  "PGPASSWORD",
  "PGHOST",
  "PGPORT",
  "PGUSER",
  "PGDATABASE",
  "PGSSLMODE",
  "PGSSLROOTCERT",
  "PGCONNECT_TIMEOUT"
)) {
  Remove-Item "Env:$name" -ErrorAction SilentlyContinue
}

Write-Host "Temporary database credentials were removed from this PowerShell process."
