# Windows deployment and auto-update

These scripts deploy FitTwin Food Journal on Windows from the public release branch `release/food-journal-web` of `Nitto793/FitTwin_Ressearch`.

## Layout

Default install root: `C:\FitTwinFoodJournal`

- `repo\` tracks `origin/release/food-journal-web`.
- `shared\.env` holds production secrets and configuration. Updates never overwrite it.
- `shared\data\reminders.json` holds pending push reminders. Each release links `web\data` to `shared\data` with a directory junction.
- `releases\<sha>-<timestamp>\` stores isolated builds.
- `current\` is a directory junction pointing to the active release.
- `logs\service-stdout.log`, `logs\service-stderr.log`, and `logs\update.log` capture runtime and updater output.

## Scheduled Tasks

- `FitTwinFoodJournal-Service`: starts `run-service.ps1` at Windows startup as `NT AUTHORITY\SYSTEM`.
- `FitTwinFoodJournal-Updater`: runs `update.ps1` every 5 minutes. When `origin/release/food-journal-web` advances, it exports the new revision into a separate release directory, runs `npm ci`, `npm run build`, and `npm test`, switches `current`, restarts the service, and checks `/` and `/api/auth/config`. If either check fails, it restores the previous release automatically.

## Pre-migration checklist

Before migrating an existing Windows instance:

1. Check the active Tailscale Funnel URL and port:

   ```powershell
   tailscale funnel status
   ```

   Confirm that `JOURNAL_ORIGIN` in `.env` matches the HTTPS Funnel origin and that the target port matches `PORT` (default `8787`).

2. Verify PostgreSQL and back up the `fittwin_journal` database:

   ```powershell
   psql -U journal -d fittwin_journal -c "SELECT count(*) FROM journal_users;"
   pg_dump -U journal -d fittwin_journal -F c -f C:\FitTwinFoodJournal-backup.dump
   ```

3. Stop the previous manual Node process before running `install.ps1` so port `8787` is free.

## First-time install

Run PowerShell as Administrator:

```powershell
git clone --branch release/food-journal-web --single-branch `
  https://github.com/Nitto793/FitTwin_Ressearch.git C:\FitTwinFoodJournal-bootstrap

& C:\FitTwinFoodJournal-bootstrap\PredictionEngine\formats\MealScan\web\deploy\windows\install.ps1 `
  -InstallRoot C:\FitTwinFoodJournal `
  -ExistingEnvPath "C:\path\to\existing\.env" `
  -ExistingRemindersPath "C:\path\to\existing\data\reminders.json"
```

If this is a fresh install without an existing `.env`, omit `-ExistingEnvPath` and `-ExistingRemindersPath`, edit `C:\FitTwinFoodJournal\shared\.env`, and run `install.ps1` again.

## Verify

```powershell
Invoke-WebRequest http://127.0.0.1:8787/ -UseBasicParsing | Select-Object StatusCode
Invoke-RestMethod http://127.0.0.1:8787/api/auth/config
Get-ScheduledTask -TaskName "FitTwinFoodJournal-*" | Select-Object TaskName, State
```
