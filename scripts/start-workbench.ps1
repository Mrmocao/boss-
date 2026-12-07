param(
    [switch]$NoBrowser,
    [int]$TimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'
$startService = Join-Path $PSScriptRoot 'start-service.ps1'
$workbenchUrl = 'http://127.0.0.1:19336/'
$healthUrl = 'http://127.0.0.1:19336/health'

Write-Host 'Starting BOSS recruiting workbench...' -ForegroundColor Cyan
& $startService

$ready = $false
$deadline = [DateTime]::UtcNow.AddSeconds([Math]::Max(5, $TimeoutSeconds))
while ([DateTime]::UtcNow -lt $deadline) {
    try {
        $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
        if ($health.app -eq 'boss-recruiting-service') {
            $ready = $true
            break
        }
    } catch { }
    Start-Sleep -Seconds 1
}

if (-not $ready) {
    throw "The workbench did not become ready within $TimeoutSeconds seconds. Open http://127.0.0.1:19339/ for recovery status."
}

Write-Host "Workbench is ready: $workbenchUrl" -ForegroundColor Green
if (-not $NoBrowser) {
    Start-Process $workbenchUrl | Out-Null
}
