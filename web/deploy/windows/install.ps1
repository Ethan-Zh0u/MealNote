[CmdletBinding()]
param(
    [string]$InstallRoot = "C:\FitTwinFoodJournal",
    [string]$RepoUrl = "https://github.com/Nitto793/FitTwin_Ressearch.git",
    [string]$Branch = "release/food-journal-web",
    [string]$ExistingEnvPath = "",
    [string]$ExistingRemindersPath = "",
    [string]$ServiceTaskName = "FitTwinFoodJournal-Service",
    [string]$UpdaterTaskName = "FitTwinFoodJournal-Updater"
)

$ErrorActionPreference = "Stop"

# Require administrator privileges to register boot-time Scheduled Tasks.
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run install.ps1 from an elevated PowerShell window (Run as Administrator)."
}

foreach ($tool in @("git", "node", "npm.cmd")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Required command not found in PATH: $tool"
    }
}

$sharedDir = Join-Path $InstallRoot "shared"
$sharedEnv = Join-Path $sharedDir ".env"
$sharedData = Join-Path $sharedDir "data"
$sharedReminders = Join-Path $sharedData "reminders.json"
$scriptsDir = Join-Path $InstallRoot "scripts"
$logsDir = Join-Path $InstallRoot "logs"
$releasesDir = Join-Path $InstallRoot "releases"

New-Item -ItemType Directory -Force -Path $InstallRoot, $sharedDir, $sharedData, $scriptsDir, $logsDir, $releasesDir | Out-Null

# Copy helper scripts into InstallRoot\scripts so Scheduled Tasks use stable paths.
$sourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
foreach ($name in @("run-service.ps1", "update.ps1", "install.ps1")) {
    $src = Join-Path $sourceDir $name
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $scriptsDir $name) -Force
    }
}

# Preserve existing .env and data/reminders.json when migrating.
if ($ExistingEnvPath) {
    if (-not (Test-Path $ExistingEnvPath)) {
        throw "ExistingEnvPath not found: $ExistingEnvPath"
    }
    Copy-Item -Path $ExistingEnvPath -Destination $sharedEnv -Force
    Write-Output "Copied existing .env to $sharedEnv"
}
if ($ExistingRemindersPath -and (Test-Path $ExistingRemindersPath)) {
    Copy-Item -Path $ExistingRemindersPath -Destination $sharedReminders -Force
    Write-Output "Copied existing reminders.json to $sharedReminders"
}

if (-not (Test-Path $sharedEnv)) {
    $exampleEnv = Join-Path (Split-Path -Parent (Split-Path -Parent $sourceDir)) ".env.example"
    if (Test-Path $exampleEnv) {
        Copy-Item -Path $exampleEnv -Destination $sharedEnv
    }
    throw "Created template at $sharedEnv. Fill in DATABASE_URL, SESSION_SECRET, JOURNAL_ORIGIN, JOURNAL_INVITE_CODE, and optional DEEPSEEK_API_KEY / VAPID keys, then re-run install.ps1."
}

$psExe = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$taskPrincipal = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\SYSTEM" -LogonType ServiceAccount -RunLevel Highest

# 1. Boot-time service task.
$serviceAction = New-ScheduledTaskAction `
    -Execute $psExe `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$scriptsDir\run-service.ps1`" -InstallRoot `"$InstallRoot`""
$serviceTrigger = New-ScheduledTaskTrigger -AtStartup
$serviceSettings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
    -TaskName $ServiceTaskName `
    -Action $serviceAction `
    -Trigger $serviceTrigger `
    -Principal $taskPrincipal `
    -Settings $serviceSettings `
    -Description "Runs FitTwin Food Journal web server from $InstallRoot\current" `
    -Force | Out-Null

# 2. Auto-updater task every 5 minutes.
$updaterAction = New-ScheduledTaskAction `
    -Execute $psExe `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$scriptsDir\update.ps1`" -InstallRoot `"$InstallRoot`" -RepoUrl `"$RepoUrl`" -Branch `"$Branch`" -ServiceTaskName `"$ServiceTaskName`""
$updaterTrigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) `
    -RepetitionInterval (New-TimeSpan -Minutes 5) `
    -RepetitionDuration (New-TimeSpan -Days 3650)
$updaterBootTrigger = New-ScheduledTaskTrigger -AtStartup
$updaterSettings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15)

Register-ScheduledTask `
    -TaskName $UpdaterTaskName `
    -Action $updaterAction `
    -Trigger @($updaterTrigger, $updaterBootTrigger) `
    -Principal $taskPrincipal `
    -Settings $updaterSettings `
    -Description "Polls $RepoUrl ($Branch) every 5 minutes and deploys verified builds." `
    -Force | Out-Null

Write-Output "Registered Scheduled Tasks: $ServiceTaskName and $UpdaterTaskName."
Write-Output "Running initial build, health verification, and startup..."

& (Join-Path $scriptsDir "update.ps1") `
    -InstallRoot $InstallRoot `
    -RepoUrl $RepoUrl `
    -Branch $Branch `
    -ServiceTaskName $ServiceTaskName `
    -Force

if ($LASTEXITCODE -ne 0) {
    throw "Initial deployment failed. Check $logsDir\update.log and $logsDir\service-stderr.log."
}

Write-Output "Installation complete."
Write-Output "Active release : $(Join-Path $InstallRoot 'current')"
Write-Output "Logs directory : $logsDir"
