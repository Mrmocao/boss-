$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$ensureScript = Join-Path $PSScriptRoot 'ensure-recovery.ps1'
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $ensureScript + '"') -WorkingDirectory $projectDir
$logon = New-ScheduledTaskTrigger -AtLogOn -User $identity
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
$task = New-ScheduledTask -Action $action -Trigger @($logon,$repeat) -Settings $settings -Principal $principal
Register-ScheduledTask -TaskName 'BossRecruitingRecovery' -InputObject $task -Force | Out-Null
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcut = Join-Path $desktop '招聘工作台.url'
[System.IO.File]::WriteAllText($shortcut,"[InternetShortcut]`r`nURL=http://127.0.0.1:19339/`r`n",[System.Text.UTF8Encoding]::new($false))
& $ensureScript
Write-Output 'Installed: logon startup, one-minute guardian check, desktop recovery shortcut.'
