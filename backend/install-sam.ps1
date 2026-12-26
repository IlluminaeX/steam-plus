# Downloads SamRewritten (GPLv3, https://github.com/PaulCombal/SamRewritten) from its GitHub release and unpacks it into -Target.
# The file must match the known checksum, otherwise nothing is kept.
param([Parameter(Mandatory)][string]$Target)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$url = 'https://github.com/PaulCombal/SamRewritten/releases/download/v1.6.9/SamRewritten-windows-x86_64.zip'
$sha256 = '79be7473b673015b418c3b00bb8762053db5ffdd25db4df905dbe08be36aa854'
$zip = Join-Path ([IO.Path]::GetTempPath()) "steam-plus-sam-$PID.zip"
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
  if ((Get-FileHash -Algorithm SHA256 $zip).Hash -ne $sha256) { throw 'The downloaded file is not the expected one.' }
  New-Item -ItemType Directory -Force $Target | Out-Null
  Expand-Archive -Force $zip $Target
} catch {
  Write-Output $_.Exception.Message
  exit 1
} finally {
  if (Test-Path $zip) { Remove-Item -Force $zip }
}
