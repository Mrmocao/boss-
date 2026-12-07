$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$stopFlag = Join-Path $projectDir '.local\service\supervisor-stop'
if (Test-Path -LiteralPath $stopFlag) { Remove-Item -LiteralPath $stopFlag -Force }
& (Join-Path $PSScriptRoot 'ensure-recovery.ps1')
