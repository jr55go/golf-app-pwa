#!/usr/bin/env bash
# Inspect first, then add only this app's localhost bind and dedicated Tailscale HTTPS port.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
KEEP_SCRIPT_NAME="Setup"
# shellcheck disable=SC1091
source "$ROOT/scripts/keep-lib.sh"
init_paths

RESERVED_PORTS=(
  22 53 80 443 3000 3001 3306 4096 4173 5000 5173 5432 6379 8000 8080 8443 8787 8888
  9000 9090 10000 11000 11434 27017
)

MODE="interactive"
APPLY_HOST=""
APPLY_HTTPS=""

usage() {
  cat <<'EOF'
Usage:
  ./scripts/setup.sh
  ./scripts/setup.sh --dry-run
  ./scripts/setup.sh --apply --host-port PORT --https-port PORT
  ./scripts/setup.sh --update

  --dry-run   Inspect and print the proposed ports. Changes nothing.
  --apply     Apply exactly the reviewed ports. Fails if they are no longer free.
  --update    Git pull, rebuild, and restart only Keep. Keeps data and ports.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) MODE="dry-run" ;;
    --apply) MODE="apply" ;;
    --update) MODE="update" ;;
    --host-port) APPLY_HOST="${2:-}"; shift ;;
    --https-port) APPLY_HTTPS="${2:-}"; shift ;;
    --yes) KEEP_SETUP_ASSUME_YES=1 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
  shift
done

is_reserved() {
  local port="$1"
  local p
  for p in "${RESERVED_PORTS[@]}"; do
    [[ "$port" == "$p" ]] && return 0
  done
  return 1
}

need_cmd ss
need_cmd python3
detect_tailscale

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Inspecting listening ports, Docker-published ports including stopped containers, and Tailscale serve status..."
load_state
inspect_state "$TMP"
choose_runtime

host_port_available() {
  local port="$1"
  is_reserved "$port" && return 1
  if our_host_port "$port"; then
    return 0
  fi
  host_port_taken_by_other "$port" && return 1
  return 0
}

https_port_available() {
  local port="$1"
  [[ "$port" == "443" ]] && return 1
  is_reserved "$port" && return 1
  https_port_taken_by_other "$port" "${HOST_PORT:-$OWN_HOST}" && return 1
  return 0
}

pick_port() {
  local start="$1"
  local kind="$2"
  local port="$start"
  local n=0
  while (( n < 400 )); do
    if [[ "$kind" == "host" ]] && host_port_available "$port"; then
      echo "$port"
      return 0
    fi
    if [[ "$kind" == "https" ]] && https_port_available "$port"; then
      echo "$port"
      return 0
    fi
    port=$((port + 1))
    n=$((n + 1))
  done
  return 1
}

choose_ports() {
  if [[ "$MODE" == "apply" ]]; then
    [[ "$APPLY_HOST" =~ ^[0-9]+$ && "$APPLY_HTTPS" =~ ^[0-9]+$ ]] \
      || die "--apply requires --host-port and --https-port from a reviewed dry run."
    HOST_PORT="$APPLY_HOST"
    HTTPS_PORT="$APPLY_HTTPS"
    if (( HOST_PORT < 1 || HOST_PORT > 65535 || HTTPS_PORT < 1 || HTTPS_PORT > 65535 )); then
      die "reviewed ports must be between 1 and 65535."
    fi
    if is_reserved "$HOST_PORT"; then
      die "reviewed localhost port ${HOST_PORT} is reserved. Run --dry-run again and apply the new ports."
    fi
    if [[ "$HTTPS_PORT" == "443" ]] || is_reserved "$HTTPS_PORT"; then
      die "reviewed Tailscale HTTPS port ${HTTPS_PORT} is reserved. Run --dry-run again and apply the new ports."
    fi
    if [[ -n "$OWN_HOST" && "$OWN_HOST" != "$HOST_PORT" ]]; then
      die "this install already uses localhost port ${OWN_HOST}. --apply will not change ports."
    fi
    if [[ -n "$OWN_HTTPS" && "$OWN_HTTPS" != "$HTTPS_PORT" ]]; then
      die "this install already uses HTTPS port ${OWN_HTTPS}. --apply will not change ports."
    fi
    if host_port_taken_by_other "$HOST_PORT"; then
      die "reviewed localhost port ${HOST_PORT} is no longer free."
    fi
    if https_port_taken_by_other "$HTTPS_PORT" "$HOST_PORT"; then
      die "reviewed Tailscale HTTPS port ${HTTPS_PORT} is no longer free."
    fi
    return 0
  fi

  if [[ "$MODE" == "update" ]]; then
    [[ -n "$OWN_HOST" && -n "$OWN_HTTPS" ]] || die "no existing Keep config. Run a dry run and --apply first."
    HOST_PORT="$OWN_HOST"
    HTTPS_PORT="$OWN_HTTPS"
    if host_port_taken_by_other "$HOST_PORT"; then
      die "saved localhost port ${HOST_PORT} is now used by something else. Update will not change ports."
    fi
    if https_port_taken_by_other "$HTTPS_PORT" "$HOST_PORT"; then
      die "saved Tailscale HTTPS port ${HTTPS_PORT} is now used by something else. Update will not change ports."
    fi
    return 0
  fi

  if [[ -n "$OWN_HOST" ]]; then
    if host_port_taken_by_other "$OWN_HOST"; then
      die "saved localhost port ${OWN_HOST} is now used by something else. Setup will not move to a different port automatically."
    fi
    HOST_PORT="$OWN_HOST"
  else
    HOST_PORT="$(pick_port 18787 host)" || die "could not find a free localhost port."
  fi

  if [[ -n "$OWN_HTTPS" ]]; then
    if https_port_taken_by_other "$OWN_HTTPS" "$HOST_PORT"; then
      die "saved Tailscale HTTPS port ${OWN_HTTPS} is now used by something else. Setup will not overwrite it or move automatically."
    fi
    HTTPS_PORT="$OWN_HTTPS"
  else
    HTTPS_PORT="$(pick_port 17443 https)" || die "could not find a free Tailscale HTTPS port."
  fi
}

choose_ports

[[ "$HTTPS_PORT" != "443" ]] || die "refusing to use Tailscale HTTPS port 443."
[[ "$HOST_PORT" =~ ^[0-9]+$ && "$HTTPS_PORT" =~ ^[0-9]+$ ]] || die "chosen ports are invalid."
is_reserved "$HOST_PORT" && die "localhost port ${HOST_PORT} is reserved."
is_reserved "$HTTPS_PORT" && die "Tailscale HTTPS port ${HTTPS_PORT} is reserved."

if https_port_taken_by_other "$HTTPS_PORT" "$HOST_PORT"; then
  die "Tailscale HTTPS port ${HTTPS_PORT} is already in use."
fi
if host_port_taken_by_other "$HOST_PORT"; then
  die "localhost port ${HOST_PORT} is already in use."
fi

print_plan() {
  echo
  echo "This setup will add only the following for Keep:"
  echo "  Runtime:             $RUNTIME"
  echo "  Service:             $SERVICE_NAME"
  echo "  Config:              $STATE_FILE"
  echo "  Data:                $DATA_DIR"
  echo "  Local bind:          127.0.0.1:${HOST_PORT}"
  echo "  Tailscale HTTPS:     https://${DNS_NAME}:${HTTPS_PORT}/"
  if [[ "$RUNTIME" == "systemd" ]]; then
    echo "  Start command:       systemctl --user enable --now ${SERVICE_NAME}"
    echo "  Curator timer:       keep-curator.timer at 23:50 local, no listening port"
  else
    echo "  Docker command:      ${DOCKER[*]} compose -p ${PROJECT} up -d --build"
  fi
  echo "  Serve command:       ${TAILSCALE_WRITE[*]} serve --bg --https=${HTTPS_PORT} http://127.0.0.1:${HOST_PORT}"
  echo "  KEEP_HOST_PORT=${HOST_PORT}"
  echo "  KEEP_HTTPS_PORT=${HTTPS_PORT}"
  echo
  echo "It will not reset Tailscale serve, change other handlers, stop other containers,"
  echo "touch opencode or spark-remote, upgrade system Node, use host networking,"
  echo "restart Docker or tailscaled, change operator settings, or touch firewall rules."
  echo
  echo "Listening ports seen: ${LISTEN_PORTS:-none}"
  echo "Docker-published ports seen: ${DOCKER_PORTS:-none} ${DOCKER_PS_PORTS:-}"
  echo "Tailscale serve ports seen: ${SERVE_PORTS:-none}"
  echo "Serve backend ports seen: ${SERVE_BACKEND_PORTS:-none}"
  echo
  echo "Apply exactly these reviewed ports with:"
  echo "  ./scripts/setup.sh --apply --host-port ${HOST_PORT} --https-port ${HTTPS_PORT}"
  echo
}

print_plan

if [[ "$MODE" == "dry-run" ]]; then
  echo "Dry run only. Nothing was changed."
  exit 0
fi

if [[ "$MODE" == "interactive" && "${KEEP_SETUP_ASSUME_YES:-}" != "1" ]]; then
  if [[ ! -t 0 ]]; then
    die "confirmation is required, and this session is not interactive. Use --dry-run, then --apply with the reviewed ports."
  fi
  read -r -p "Proceed with these additions only? [y/N] " answer
  [[ "$answer" == "y" || "$answer" == "Y" ]] || die "cancelled. Nothing was changed."
fi

echo "Re-checking that the chosen ports are still free..."
inspect_state "$TMP"
load_state

if [[ -n "$OWN_HOST" && "$OWN_HOST" != "$HOST_PORT" ]]; then
  die "saved localhost port changed during setup. Nothing further was changed."
fi
if host_port_taken_by_other "$HOST_PORT"; then
  die "localhost port ${HOST_PORT} is no longer free. Nothing was started."
fi
if https_port_taken_by_other "$HTTPS_PORT" "$HOST_PORT"; then
  die "Tailscale HTTPS port ${HTTPS_PORT} is no longer free. Nothing was started."
fi

if [[ "$MODE" == "update" ]]; then
  if [[ -d "$ROOT/.git" ]]; then
    echo "Updating the Keep checkout with git pull --ff-only..."
    git -C "$ROOT" pull --ff-only || die "git pull failed. Keep was not restarted."
  fi
fi

if [[ "$RUNTIME" == "systemd" ]]; then
  (( "$(node_major)" >= 20 )) || die "systemd install needs Node 20 or newer. System Node was not changed."
  systemd_user_available || die "systemd user services are not available."
  if ! install_node_deps; then
    if [[ "$MODE" != "update" ]] && detect_docker; then
      echo "Storage install failed on this Node. Falling back to Docker. System Node was not changed."
      RUNTIME="docker"
    else
      die "dependency install failed. Keep was not restarted. System Node was not changed."
    fi
  fi
fi

if [[ "$RUNTIME" == "systemd" ]]; then
  write_state
  if [[ "$MODE" == "update" ]] && systemd_service_active; then
    restart_systemd
  else
    start_systemd
  fi
  wait_for_health "$HOST_PORT"
else
  require_docker
  write_state
  compose_cmd up -d --build || die "Docker rebuild failed. Keep was not restarted."
  wait_for_health "$HOST_PORT"
fi

publish_serve

echo
echo "Keep is available on your tailnet at:"
echo "  https://${DNS_NAME}:${HTTPS_PORT}/"
echo "Health: curl -s http://127.0.0.1:${HOST_PORT}/api/health"
echo "Open that URL on your phone, then Add to Home Screen."
