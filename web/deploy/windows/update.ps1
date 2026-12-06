[CmdletBinding()]
param(
    [string]$InstallRoot = "C:\FitTwinFoodJournal",
    [string]$RepoUrl = "https://github.com/Nitto793/FitTwin_Ressearch.git",
    [string]$Branch = "release/food-journal-web",
    [string]$ServiceTaskName = "FitTwinFoodJournal-Service",
    [int]$KeepReleases = 3,
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$repoDir = Join-Path $InstallRoot "repo"
$releasesDir = Join-Path $InstallRoot "releases"
$sharedDir = Join-Path $InstallRoot "shared"
$sharedEnv = Join-Path $sharedDir ".env"
$sharedData = Join-Path $sharedDir "data"
$currentLink = Join-Path $InstallRoot "current"
$scriptsDir = Join-Path $InstallRoot "scripts"
$logsDir = Join-Path $InstallRoot "logs"
$logFile = Join-Path $logsDir "update.log"
$lockFile = Join-Path $InstallRoot "update.lock"
$activeCommitFile = Join-Path $InstallRoot "active-commit.txt"
$previousFile = Join-Path $InstallRoot "previous.txt"
$pidFile = Join-Path $InstallRoot "service.pid"

New-Item -ItemType Directory -Force -Path $releasesDir, $sharedDir, $sharedData, $scriptsDir, $logsDir | Out-Null

function Write-Log {
    param([string]$Message)
    $stamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$stamp] $Message"
    Add-Content -Path $logFile -Value $line -Encoding UTF8
    Write-Output $line
}

function Get-ConfiguredPort {
    param([string]$EnvPath)
    if (Test-Path $EnvPath) {
        foreach ($line in Get-Content -Path $EnvPath -Encoding UTF8) {
            $trimmed = $line.Trim()
            if ($trimmed -match '^PORT\s*=\s*(\d+)$') {
                return [int]$Matches[1]
            }
        }
    }
    return 8787
}

function Remove-JunctionSafe {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) {
        return
    }
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        [System.IO.Directory]::Delete($Path, $false)
    } else {
        throw "Refusing to unlink non-junction path: $Path"
    }
}

function Set-Junction {
    param([string]$LinkPath, [string]$TargetPath)
    if (Test-Path -LiteralPath $LinkPath) {
        Remove-JunctionSafe -Path $LinkPath
    }
    New-Item -ItemType Junction -Path $LinkPath -Target $TargetPath | Out-Null
}

function Get-JunctionTarget {
    param([string]$LinkPath)
    if (-not (Test-Path -LiteralPath $LinkPath)) {
        return $null
    }
    $item = Get-Item -LiteralPath $LinkPath -Force
    if ($item.Target) {
        if ($item.Target -is [array]) { return $item.Target[0] }
        return $item.Target
    }
    return $null
}

function Remove-ReleaseDirSafe {
    param([string]$ReleasePath)
    if (-not (Test-Path -LiteralPath $ReleasePath)) {
        return
    }
    $dataJunction = Join-Path $ReleasePath "web\data"
    if (Test-Path -LiteralPath $dataJunction) {
        $item = Get-Item -LiteralPath $dataJunction -Force
        if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
            [System.IO.Directory]::Delete($dataJunction, $false)
        }
    }
    Remove-Item -LiteralPath $ReleasePath -Recurse -Force
}

function Stop-JournalService {
    param([string]$TaskName, [string]$PidPath)
    try {
        $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        if ($task -and $task.State -eq "Running") {
            Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        }
    } catch {
        Write-Log "Warning stopping task $TaskName : $($_.Exception.Message)"
    }

    if (Test-Path $PidPath) {
        $rawPid = (Get-Content -Path $PidPath -ErrorAction SilentlyContinue | Select-Object -First 1)
        if ($rawPid -and ($rawPid -match '^\d+$')) {
            $procId = [int]$rawPid
            $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
            if ($proc -and $proc.ProcessName -eq "node") {
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
                $proc.WaitForExit(5000) | Out-Null
            }
        }
    }
    Start-Sleep -Seconds 2
}

function Start-JournalService {
    param([string]$TaskName)
    Start-ScheduledTask -TaskName $TaskName
}

function Test-JournalHealth {
    param([int]$Port, [int]$TimeoutSeconds = 30)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $homeUrl = "http://127.0.0.1:$Port/"
    $configUrl = "http://127.0.0.1:$Port/api/auth/config"

    while ((Get-Date) -lt $deadline) {
        try {
            $homeResp = Invoke-WebRequest -Uri $homeUrl -UseBasicParsing -TimeoutSec 5
            $configResp = Invoke-WebRequest -Uri $configUrl -UseBasicParsing -TimeoutSec 5
            if ($homeResp.StatusCode -eq 200 -and $configResp.StatusCode -eq 200) {
                $htmlOk = ($homeResp.Content -match '<!doctype html>|<html')
                $cfg = $configResp.Content | ConvertFrom-Json
                $cfgOk = ($null -ne $cfg) -and ($cfg.PSObject.Properties.Name -contains "inviteRequired")
                if ($htmlOk -and $cfgOk) {
                    return $true
                }
            }
        } catch {
            Start-Sleep -Seconds 2
            continue
        }
        Start-Sleep -Seconds 2
    }
    return $false
}

# Prevent overlapping updater runs.
if (Test-Path $lockFile) {
    $lockPid = (Get-Content -Path $lockFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($lockPid -and ($lockPid -match '^\d+$') -and (Get-Process -Id ([int]$lockPid) -ErrorAction SilentlyContinue)) {
        Write-Log "Another update process (PID $lockPid) is running. Exiting."
        exit 0
    }
    Remove-Item -Path $lockFile -Force -ErrorAction SilentlyContinue
}
Set-Content -Path $lockFile -Value $PID -Encoding ASCII

$newReleaseDir = $null
$tmpDir = $null

try {
    if (-not (Test-Path $sharedEnv)) {
        throw "Missing $sharedEnv. Configure .env before running updates."
    }

    $repoDirGit = $repoDir -replace '\\', '/'
    if (-not (Test-Path (Join-Path $repoDir ".git"))) {
        Write-Log "Cloning $RepoUrl (branch $Branch) into $repoDir..."
        & git clone --branch $Branch --single-branch $RepoUrl $repoDir
        if ($LASTEXITCODE -ne 0) { throw "git clone failed with exit code $LASTEXITCODE" }
    } else {
        & git -c "safe.directory=$repoDirGit" -C $repoDir fetch --prune origin $Branch
        if ($LASTEXITCODE -ne 0) { throw "git fetch failed with exit code $LASTEXITCODE" }
    }

    $remoteSha = (& git -c "safe.directory=$repoDirGit" -C $repoDir rev-parse "origin/$Branch").Trim()
    if ($LASTEXITCODE -ne 0 -or -not $remoteSha) {
        throw "Could not resolve origin/$Branch."
    }

    $activeSha = if (Test-Path $activeCommitFile) { (Get-Content -Path $activeCommitFile -Raw).Trim() } else { "" }
    if (-not $Force -and $activeSha -eq $remoteSha -and (Test-Path $currentLink)) {
        exit 0
    }

    $shortSha = $remoteSha.Substring(0, 12)
    $stamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
    $newReleaseDir = Join-Path $releasesDir "$shortSha-$stamp"
    $tmpDir = Join-Path $InstallRoot "tmp-$shortSha-$stamp"
    $tmpZip = Join-Path $tmpDir "release.zip"
    $tmpExtract = Join-Path $tmpDir "extract"

    Write-Log "Building new release $shortSha ($remoteSha) in $newReleaseDir..."
    New-Item -ItemType Directory -Force -Path $tmpDir, $tmpExtract, $newReleaseDir | Out-Null

    & git -c "safe.directory=$repoDirGit" -C $repoDir archive --format=zip -o $tmpZip "origin/$Branch" -- `
        "PredictionEngine/formats/MealScan/web" `
        "PredictionEngine/formats/MealScan/ios/FitTwinCaptureArt/grip.png" `
        "PredictionEngine/formats/MealScan/ios/FitTwinCaptureArt/plate.png"
    if ($LASTEXITCODE -ne 0) { throw "git archive failed with exit code $LASTEXITCODE" }

    Expand-Archive -Path $tmpZip -DestinationPath $tmpExtract -Force

    $extractedMealScan = Join-Path $tmpExtract "PredictionEngine\formats\MealScan"
    Move-Item -Path (Join-Path $extractedMealScan "web") -Destination (Join-Path $newReleaseDir "web")
    Move-Item -Path (Join-Path $extractedMealScan "ios") -Destination (Join-Path $newReleaseDir "ios")

    $newWebDir = Join-Path $newReleaseDir "web"
    Push-Location $newWebDir
    try {
        Write-Log "Running npm ci..."
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE" }

        Write-Log "Running npm run build..."
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }

        Write-Log "Running npm test..."
        & npm.cmd test
        if ($LASTEXITCODE -ne 0) { throw "npm test failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }

    # Link persistent shared\data (reminders.json) into the new release.
    $newDataDir = Join-Path $newWebDir "data"
    if (Test-Path -LiteralPath $newDataDir) {
        Remove-Item -LiteralPath $newDataDir -Recurse -Force
    }
    New-Item -ItemType Junction -Path $newDataDir -Target $sharedData | Out-Null

    $previousRelease = Get-JunctionTarget -LinkPath $currentLink
    $port = Get-ConfiguredPort -EnvPath $sharedEnv

    Write-Log "Stopping service task $ServiceTaskName..."
    Stop-JournalService -TaskName $ServiceTaskName -PidPath $pidFile

    Write-Log "Switching current junction to $newReleaseDir..."
    Set-Junction -LinkPath $currentLink -Target $newReleaseDir

    Write-Log "Starting service task $ServiceTaskName..."
    Start-JournalService -TaskName $ServiceTaskName

    Write-Log "Verifying http://127.0.0.1:$port/ and /api/auth/config..."
    if (-not (Test-JournalHealth -Port $port -TimeoutSeconds 30)) {
        Write-Log "Health check FAILED for $shortSha. Rolling back..."
        Stop-JournalService -TaskName $ServiceTaskName -PidPath $pidFile
        if ($previousRelease -and (Test-Path -LiteralPath $previousRelease)) {
            Set-Junction -LinkPath $currentLink -Target $previousRelease
            Start-JournalService -TaskName $ServiceTaskName
            if (Test-JournalHealth -Port $port -TimeoutSeconds 30) {
                Write-Log "Rollback succeeded. Restored previous release: $previousRelease"
            } else {
                Write-Log "CRITICAL: Rollback target $previousRelease also failed health check."
            }
        } else {
            Write-Log "No previous release available for rollback."
        }
        Remove-ReleaseDirSafe -ReleasePath $newReleaseDir
        throw "Release $shortSha failed post-switch health check."
    }

    if ($previousRelease) {
        Set-Content -Path $previousFile -Value $previousRelease -Encoding UTF8
    }
    Set-Content -Path $activeCommitFile -Value $remoteSha -Encoding ASCII

    # Refresh deployed helper scripts from the verified release.
    $releaseWinScripts = Join-Path $newWebDir "deploy\windows"
    if (Test-Path $releaseWinScripts) {
        Get-ChildItem -Path $releaseWinScripts -Filter "*.ps1" | ForEach-Object {
            Copy-Item -Path $_.FullName -Destination (Join-Path $scriptsDir $_.Name) -Force
        }
    }

    Write-Log "Release $shortSha is live and healthy on port $port."

    # Prune older releases while keeping active, previous, and the newest $KeepReleases.
    $keep = @($newReleaseDir)
    if ($previousRelease) { $keep += $previousRelease }
    $allReleases = Get-ChildItem -Path $releasesDir -Directory | Sort-Object CreationTime -Descending
    $index = 0
    foreach ($dir in $allReleases) {
        $index++
        if ($index -le $KeepReleases) { continue }
        if ($keep -contains $dir.FullName) { continue }
        Write-Log "Pruning old release: $($dir.FullName)"
        Remove-ReleaseDirSafe -ReleasePath $dir.FullName
    }
} catch {
    Write-Log "Update error: $($_.Exception.Message)"
    if ($newReleaseDir -and (Test-Path -LiteralPath $newReleaseDir)) {
        $activeTarget = Get-JunctionTarget -LinkPath $currentLink
        if ($activeTarget -ne $newReleaseDir) {
            Remove-ReleaseDirSafe -ReleasePath $newReleaseDir
        }
    }
    exit 1
} finally {
    if ($tmpDir -and (Test-Path -LiteralPath $tmpDir)) {
        Remove-Item -LiteralPath $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -Path $lockFile -Force -ErrorAction SilentlyContinue
}
