# Dot-source this script from the owner's PowerShell session.
# It asks for the database password with a masked prompt and sets DATABASE_URL
# for this process only. It does not print the password or the URI.
if ($MyInvocation.InvocationName -ne ".") {
  throw "Dot-source this script so the credential stays in your session: . .\scripts\enter-geographic-database-session.ps1"
}

. (Join-Path $PSScriptRoot "geographic-database-target.ps1")
$null = Get-EchoTooSupabaseCa

$ProjectRef = "otfbgcvxevwtybfltvuf"
$User = "postgres.$ProjectRef"
$HostName = "aws-1-eu-central-1.pooler.supabase.com"
$secure = Read-Host -AsSecureString -Prompt "Database password"
if ($null -eq $secure -or $secure.Length -lt 1) {
  throw "Database password is required."
}
$ptr = [IntPtr]::Zero
try {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($secure)
  $password = [Runtime.InteropServices.Marshal]::PtrToStringUni($ptr)
  if ([string]::IsNullOrEmpty($password)) {
    throw "Database password is required."
  }
  $encoded = [uri]::EscapeDataString($password)
  $env:DATABASE_URL = "postgresql://${User}:${encoded}@${HostName}:5432/postgres?sslmode=verify-full"
} finally {
  if ($ptr -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($ptr)
  }
  $password = $null
  $encoded = $null
}

Write-Host "Session pooler credential is set for this PowerShell process only."
Write-Host "Host: $HostName"
Write-Host "Port: 5432"
Write-Host "Database: postgres"
Write-Host "User: $User"
Write-Host "SSL mode: verify-full"
Write-Host "Certificate: Supabase Root 2021 CA"
Write-Host "Clear it with: . .\scripts\clear-geographic-database-session.ps1"
