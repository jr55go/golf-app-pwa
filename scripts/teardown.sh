#!/usr/bin/env bash
# Remove only this app's Tailscale HTTPS port and Keep service or containers.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
KEEP_SCRIPT_NAME="Teardown"
# shellcheck disable=SC1091
source "$ROOT/scripts/keep-lib.sh"
init_paths

load_state
[[ -n "${OWN_HOST}" && -n "${OWN_HTTPS}" ]] || die "saved ports are incomplete. Refusing to guess which serve port belongs to Keep."

need_cmd python3
detect_tailscale

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
inspect_state "$TMP"

if serve_port_has_foreign_handlers "$OWN_HTTPS" "$OWN_HOST"; then
  die "HTTPS port ${OWN_HTTPS} has other handlers. Refusing to turn the port off."
fi

RUNTIME="${OWN_RUNTIME:-systemd}"

echo "This will remove only:"
if serve_port_is_ours "$OWN_HTTPS" "$OWN_HOST"; then
  echo "  ${TAILSCALE_WRITE[*]} serve --https=${OWN_HTTPS} off"
else
  echo "  Tailscale HTTPS port ${OWN_HTTPS} is already unused by Keep"
fi
if [[ "$RUNTIME" == "docker" ]]; then
  detect_docker || true
  echo "  ${DOCKER[*]:-docker} compose -p ${PROJECT} down"
else
  echo "  systemctl --user disable --now ${SERVICE_NAME}"
  echo "  systemctl --user disable --now keep-curator.timer"
fi
echo "Keep data is kept unless you pass --purge-data."
echo "opencode and spark-remote are left alone."
echo

if [[ "${KEEP_SETUP_ASSUME_YES:-}" != "1" ]]; then
  if [[ ! -t 0 ]]; then
    die "confirmation is required, and this session is not interactive."
  fi
  read -r -p "Proceed? [y/N] " answer
  [[ "$answer" == "y" || "$answer" == "Y" ]] || die "cancelled. Nothing was changed."
fi

inspect_state "$TMP"
if serve_port_has_foreign_handlers "$OWN_HTTPS" "$OWN_HOST"; then
  die "HTTPS port ${OWN_HTTPS} now has other handlers. Refusing to turn the port off."
fi

if serve_port_is_ours "$OWN_HTTPS" "$OWN_HOST"; then
  "${TAILSCALE_WRITE[@]}" serve --https="${OWN_HTTPS}" off
elif port_in_list "$OWN_HTTPS" $SERVE_PORTS; then
  die "HTTPS port ${OWN_HTTPS} is in use by another serve handler. Refusing to turn it off."
fi

if [[ "$RUNTIME" == "docker" ]]; then
  require_docker
  compose_cmd down
  if [[ "${1:-}" == "--purge-data" ]]; then
    docker_cmd volume rm keep-accountability-data
  fi
else
  systemctl --user disable --now "$SERVICE_NAME" || true
  systemctl --user disable --now keep-curator.timer || true
  systemctl --user disable --now keep-soloist.service || true
  rm -f "$UNIT_FILE" "$CURATOR_SERVICE_FILE" "$CURATOR_TIMER_FILE" "$SOLOIST_UNIT_FILE"
  systemctl --user daemon-reload || true
  if [[ "${1:-}" == "--purge-data" ]]; then
    rm -rf "$DATA_DIR"
  fi
fi

echo "Keep's serve port and service are removed. Other services were left alone."
