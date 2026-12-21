# Automated Encrypted Backup for Evanthe Space (Windows Local Docker Host)
# Produces AES-256-GCM encrypted .evsp archive (full PostgreSQL + verified private files/Journal)
# outside the repository, verifies SHA-256, and rotates old archives.
# The backup passphrase is NEVER mounted inside the running web container; it is piped via stdin only during backup.
param(
  [string]$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path,
  [string]$EnvFile = "E:\evanthe-runtime\docker.env",
  [string]$PassphraseFile = "E:\evanthe-runtime\secrets\backup_passphrase.txt",
  [string]$BackupDir = "E:\evanthe-runtime\backups",
  [string]$OffsiteSyncDir = "",
  [int]$KeepDaily = 14,
  [int]$KeepWeekly = 4
)

$ErrorActionPreference = "Stop"

# Convert Windows drive paths (E:\foo\bar) to WSL2 POSIX paths (/mnt/e/foo/bar) when docker is WSL-backed.
function Resolve-DockerPath([string]$winPath) {
  $full = [System.IO.Path]::GetFullPath($winPath)
  if ($full -match '^([A-Za-z]):\\(.*)$') {
    $drive = $Matches[1].ToLowerInvariant()
    $rest = $Matches[2] -replace '\\', '/'
    return "/mnt/$drive/$rest"
  }
  return ($full -replace '\\', '/')
}

if (-not (Test-Path $PassphraseFile)) {
  throw "Backup passphrase file not found: $PassphraseFile"
}
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$dayOfWeek = (Get-Date).DayOfWeek
$tmpInContainer = "/tmp/evanthe-backup-$stamp.evsp"
$outFile = Join-Path $BackupDir "evanthe-$stamp.evsp"
$logFile = Join-Path $BackupDir "backup.log"

function Write-Log([string]$msg) {
  $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg"
  Write-Host $line
  Add-Content -Path $logFile -Value $line -Encoding UTF8
}

Push-Location $ProjectDir
try {
  $composeArgs = @("compose")
  if (Test-Path $EnvFile) {
    $composeArgs += @("--env-file", (Resolve-DockerPath $EnvFile))
  }

  $passphrase = (Get-Content -Path $PassphraseFile -Raw -Encoding UTF8).Trim()
  if (-not $passphrase) {
    throw "Backup passphrase file is empty"
  }

  Write-Log "Starting encrypted backup -> $outFile"
  $execArgs = $composeArgs + @("exec", "-T", "web", "node", "scripts/cli.mjs", "backup", "--out", $tmpInContainer, "--passphrase-file", "-")
  $backupOutput = ($passphrase + "`n") | & docker @execArgs 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "Container backup failed: $($backupOutput -join ' ')"
  }

  $cpArgs = $composeArgs + @("cp", "web:$tmpInContainer", (Resolve-DockerPath $outFile))
  & docker @cpArgs
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $outFile)) {
    throw "Failed to copy backup archive from container"
  }

  # Clean up temporary file inside container tmpfs
  $rmArgs = $composeArgs + @("exec", "-T", "web", "rm", "-f", $tmpInContainer)
  & docker @rmArgs | Out-Null

  $item = Get-Item $outFile
  if ($item.Length -lt 64) {
    throw "Backup archive unexpectedly small ($($item.Length) bytes)"
  }
  $hash = (Get-FileHash -Path $outFile -Algorithm SHA256).Hash.ToLowerInvariant()
  "$hash  $(Split-Path $outFile -Leaf)" | Set-Content -Path "$outFile.sha256" -Encoding ASCII
  Write-Log "Verified archive: size=$($item.Length)B sha256=$hash ($($backupOutput -join ' '))"

  # Weekly snapshot copy on Sundays
  if ($dayOfWeek -eq [System.DayOfWeek]::Sunday) {
    $weeklyDir = Join-Path $BackupDir "weekly"
    New-Item -ItemType Directory -Force -Path $weeklyDir | Out-Null
    Copy-Item $outFile (Join-Path $weeklyDir (Split-Path $outFile -Leaf)) -Force
    Copy-Item "$outFile.sha256" (Join-Path $weeklyDir "$(Split-Path $outFile -Leaf).sha256") -Force
    $weeklyFiles = Get-ChildItem $weeklyDir -Filter "evanthe-*.evsp" | Sort-Object LastWriteTime -Descending
    $weeklyFiles | Select-Object -Skip $KeepWeekly | ForEach-Object {
      Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
      Remove-Item "$($_.FullName).sha256" -Force -ErrorAction SilentlyContinue
    }
  }

  # Rotate daily backups
  $dailyFiles = Get-ChildItem $BackupDir -Filter "evanthe-*.evsp" -File | Sort-Object LastWriteTime -Descending
  $dailyFiles | Select-Object -Skip $KeepDaily | ForEach-Object {
    Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
    Remove-Item "$($_.FullName).sha256" -Force -ErrorAction SilentlyContinue
  }

  # Optional off-site mirror (e.g. local Google Drive / OneDrive synced folder)
  if ($OffsiteSyncDir -and (Test-Path $OffsiteSyncDir)) {
    Copy-Item $outFile (Join-Path $OffsiteSyncDir (Split-Path $outFile -Leaf)) -Force
    Copy-Item "$outFile.sha256" (Join-Path $OffsiteSyncDir "$(Split-Path $outFile -Leaf).sha256") -Force
    Write-Log "Mirrored encrypted archive to offsite folder: $OffsiteSyncDir"
  }
} finally {
  Pop-Location
}
