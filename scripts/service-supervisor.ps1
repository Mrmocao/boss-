param([string]$ProjectDir = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$node = (Get-Command node -ErrorAction Stop).Source
& $node (Join-Path $ProjectDir 'src\recovery-supervisor.mjs')
exit $LASTEXITCODE
