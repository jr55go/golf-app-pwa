#!/usr/bin/env bash
# Restore a SQLite backup into Keep. Stops only this app.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
KEEP_SCRIPT_NAME="Restore"
# shellcheck disable=SC1091
source "$ROOT/scripts/keep-lib.sh"
init_paths
load_state

[[ -n "${OWN_HOST}" ]] || die "no Keep config found. Refusing to guess Keep's settings."
BACKUP="${1:-}"
[[ -n "$BACKUP" && -f "$BACKUP" ]] || die "pass the backup file, for example ./scripts/restore.sh ./keep-backup.sqlite"

RUNTIME="${OWN_RUNTIME:-systemd}"

echo "This will stop only Keep, replace its SQLite file, and start it again."
if [[ "${KEEP_SETUP_ASSUME_YES:-}" != "1" ]]; then
  if [[ ! -t 0 ]]; then
    die "confirmation is required, and this session is not interactive."
  fi
  read -r -p "Proceed? [y/N] " answer
  [[ "$answer" == "y" || "$answer" == "Y" ]] || die "cancelled. Nothing was changed."
fi

if [[ "$RUNTIME" == "docker" ]]; then
  require_docker
  compose_cmd stop
  docker_cmd run --rm \
    -v keep-accountability-data:/data \
    -v "$BACKUP":/restore/keep.sqlite:ro \
    --entrypoint sh \
    keep-accountability:local \
    -c 'rm -f /data/keep.sqlite /data/keep.sqlite-wal /data/keep.sqlite-shm /data/keep-backup.sqlite && cp /restore/keep.sqlite /data/keep.sqlite'
  compose_cmd start
else
  systemctl --user stop "$SERVICE_NAME"
  mkdir -p "$DATA_DIR"
  rm -f "$DATA_DIR/keep.sqlite" "$DATA_DIR/keep.sqlite-wal" "$DATA_DIR/keep.sqlite-shm"
  cp "$BACKUP" "$DATA_DIR/keep.sqlite"
  systemctl --user start "$SERVICE_NAME"
fi

echo "Restore finished. Other services were left alone."
