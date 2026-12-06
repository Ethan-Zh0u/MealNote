[CmdletBinding()]
param(
    [string]$InstallRoot = "C:\FitTwinFoodJournal"
)

$ErrorActionPreference = "Stop"

$currentWeb = Join-Path $InstallRoot "current\web"
$sharedEnv = Join-Path $InstallRoot "shared\.env"
$logsDir = Join-Path $InstallRoot "logs"
$pidFile = Join-Path $InstallRoot "service.pid"

if (-not (Test-Path $currentWeb)) {
    throw "Active release web directory not found: $currentWeb"
}
if (-not (Test-Path $sharedEnv)) {
    throw "Shared environment file not found: $sharedEnv"
}

New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

$nodeCmd = Get-Command node.exe -ErrorAction Stop
$stdoutLog = Join-Path $logsDir "service-stdout.log"
$stderrLog = Join-Path $logsDir "service-stderr.log"

$startScript = Join-Path $currentWeb "server\start.js"
$argsList = @("--env-file=$sharedEnv", $startScript)

$proc = Start-Process `
    -FilePath $nodeCmd.Source `
    -ArgumentList $argsList `
    -WorkingDirectory $currentWeb `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog `
    -NoNewWindow `
    -PassThru

Set-Content -Path $pidFile -Value $proc.Id -Encoding ASCII
$proc.WaitForExit()
exit $proc.ExitCode
