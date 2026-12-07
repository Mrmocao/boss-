$ErrorActionPreference = 'Stop'
try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:19339/health' -TimeoutSec 3
    if ($health.app -eq 'boss-recovery') { Write-Output 'Recovery center is running: http://127.0.0.1:19339/'; exit 0 }
} catch { }
$projectDir = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source
$entry = Join-Path $projectDir 'src\recovery-supervisor.mjs'
Start-Process -FilePath $node -ArgumentList @(('"' + $entry + '"')) -WorkingDirectory $projectDir -WindowStyle Hidden | Out-Null
Write-Output 'Recovery center starting: http://127.0.0.1:19339/'
