#!/usr/bin/env bash
# Consistent SQLite backup using the online backup API.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
KEEP_SCRIPT_NAME="Backup"
# shellcheck disable=SC1091
source "$ROOT/scripts/keep-lib.sh"
init_paths
load_state

[[ -n "${OWN_HOST}" ]] || die "no Keep config found. Start Keep with ./scripts/setup.sh first."
need_cmd node

OUT="${1:-$ROOT/keep-backup.sqlite}"
RUNTIME="${OWN_RUNTIME:-systemd}"

if [[ "$RUNTIME" == "docker" ]]; then
  require_docker
  compose_cmd exec -T keep node scripts/keep-backup.js /data /data/keep-backup.sqlite
  compose_cmd cp keep:/data/keep-backup.sqlite "$OUT"
  compose_cmd exec -T keep rm -f /data/keep-backup.sqlite
else
  [[ -f "$DATA_DIR/keep.sqlite" ]] || die "no SQLite file at $DATA_DIR/keep.sqlite"
  node "$ROOT/scripts/keep-backup.js" "$DATA_DIR" "$OUT"
fi

echo "Wrote consistent SQLite backup to $OUT"
