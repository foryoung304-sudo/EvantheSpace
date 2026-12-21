#!/usr/bin/env bash
# Automated Encrypted Backup for Evanthe Space (Linux / GCP Compute Engine Host)
# Usage (cron daily at 03:30):
#   30 3 * * * /opt/evanthe-space/scripts/backup-docker.sh >> /var/backups/evanthe/cron.log 2>&1
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
COMPOSE_FILE="${COMPOSE_FILE:-$PROJECT_DIR/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-/etc/evanthe/docker.env}"
PASSPHRASE_FILE="${PASSPHRASE_FILE:-/etc/evanthe/secrets/backup_passphrase.txt}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/evanthe}"
GCS_BUCKET_URI="${GCS_BUCKET_URI:-}"   # Optional: gs://your-private-evanthe-backups
KEEP_DAILY="${KEEP_DAILY:-14}"

if [[ ! -r "$PASSPHRASE_FILE" ]]; then
  echo "ERROR: backup passphrase file unreadable: $PASSPHRASE_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP_IN_CONTAINER="/tmp/evanthe-backup-${STAMP}.evsp"
OUT_FILE="${BACKUP_DIR}/evanthe-${STAMP}.evsp"

COMPOSE_ARGS=(compose -f "$COMPOSE_FILE")
if [[ -f "$ENV_FILE" ]]; then
  COMPOSE_ARGS+=(--env-file "$ENV_FILE")
fi

cd "$PROJECT_DIR"
echo "[$(date -Iseconds)] Starting encrypted backup -> $OUT_FILE"

docker "${COMPOSE_ARGS[@]}" exec -T web node scripts/cli.mjs backup \
  --out "$TMP_IN_CONTAINER" --passphrase-file - < "$PASSPHRASE_FILE"

docker "${COMPOSE_ARGS[@]}" exec -T web cat "$TMP_IN_CONTAINER" > "$OUT_FILE"
docker "${COMPOSE_ARGS[@]}" exec -T web rm -f "$TMP_IN_CONTAINER"

chmod 600 "$OUT_FILE"
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"
echo "[$(date -Iseconds)] Verified: $(cat "${OUT_FILE}.sha256")"

# Optional off-site upload to Google Cloud Storage (encrypted .evsp only)
if [[ -n "$GCS_BUCKET_URI" ]] && command -v gcloud >/dev/null 2>&1; then
  gcloud storage cp "$OUT_FILE" "${OUT_FILE}.sha256" "${GCS_BUCKET_URI%/}/"
  echo "[$(date -Iseconds)] Uploaded encrypted backup to ${GCS_BUCKET_URI}"
fi

# Rotate daily archives
ls -1t "${BACKUP_DIR}"/evanthe-*.evsp 2>/dev/null | tail -n +"$((KEEP_DAILY + 1))" | while read -r old; do
  rm -f "$old" "${old}.sha256"
done
