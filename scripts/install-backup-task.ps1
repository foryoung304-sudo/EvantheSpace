# Register a daily Windows Scheduled Task for Evanthe Space encrypted backups (runs at 03:30 local time).
param(
  [string]$TaskName = "EvantheSpace-DailyBackup",
  [string]$TriggerTime = "03:30",
  [string]$EnvFile = "E:\evanthe-runtime\docker.env",
  [string]$PassphraseFile = "E:\evanthe-runtime\secrets\backup_passphrase.txt",
  [string]$BackupDir = "E:\evanthe-runtime\backups",
  [string]$OffsiteSyncDir = ""
)

$ErrorActionPreference = "Stop"
$scriptPath = (Resolve-Path (Join-Path $PSScriptRoot "backup-docker.ps1")).Path
$projectDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

$argList = @(
  "-NoProfile",
  "-NonInteractive",
  "-ExecutionPolicy", "Bypass",
  "-File", "`"$scriptPath`"",
  "-ProjectDir", "`"$projectDir`"",
  "-EnvFile", "`"$EnvFile`"",
  "-PassphraseFile", "`"$PassphraseFile`"",
  "-BackupDir", "`"$BackupDir`""
)
if ($OffsiteSyncDir) {
  $argList += @("-OffsiteSyncDir", "`"$OffsiteSyncDir`"")
}

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument ($argList -join " ")
$trigger = New-ScheduledTaskTrigger -Daily -At $TriggerTime
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "Daily AES-256-GCM encrypted backup for Evanthe Space (PostgreSQL + private files)" `
  -Force | Out-Null

Write-Host "Registered scheduled task '$TaskName' (daily at $TriggerTime) -> $BackupDir"
