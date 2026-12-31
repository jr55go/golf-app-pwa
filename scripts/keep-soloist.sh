#!/usr/bin/env bash
# Start Spotify Soloist as the Keep Connect device. The API key is read from
# the environment and saved with setup-api-key on stdin. It is never passed
# as a command-line argument.
set -euo pipefail

if [[ "${KEEP_SOLOIST:-}" != "1" ]]; then
  echo "Spotify Soloist is off. Set KEEP_SOLOIST=1 to enable the local player." >&2
  exit 0
fi

DATA_DIR="${DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/keep-accountability}"
SOLOIST_DIR="${DATA_DIR}/soloist"
WS_PORT="${SOLOIST_WS_PORT:-${KEEP_SOLOIST_PORT:-}}"
BIN="${SOLOIST_BIN:-}"

if [[ -z "$BIN" ]]; then
  for candidate in \
    "${SOLOIST_DIR}/bin/soloist" \
    "${HOME}/.local/bin/soloist" \
    /usr/local/bin/soloist
  do
    if [[ -x "$candidate" ]]; then
      BIN="$candidate"
      break
    fi
  done
fi

if [[ -z "$BIN" || ! -x "$BIN" ]]; then
  echo "Spotify Soloist is not installed. Music posts still open in Spotify." >&2
  exit 0
fi

if [[ -z "$WS_PORT" || ! "$WS_PORT" =~ ^[0-9]+$ ]]; then
  echo "SOLOIST_WS_PORT is not set. Soloist was not started." >&2
  exit 1
fi

mkdir -p "$SOLOIST_DIR" "$SOLOIST_DIR/cache"

KEY="${SPOTIFY_API_KEY:-}"
if [[ "$KEY" == spak_* ]]; then
  printf '%s\n' "$KEY" | "$BIN" setup-api-key --data-dir "$SOLOIST_DIR" >/dev/null
fi

exec "$BIN" \
  --device-name "Keep" \
  --integrator-name "Keep" \
  --data-dir "$SOLOIST_DIR" \
  --cache-dir "$SOLOIST_DIR/cache" \
  --ws "127.0.0.1:${WS_PORT}"
