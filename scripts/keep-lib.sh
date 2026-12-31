# Shared helpers for Keep setup, teardown, backup, restore, and update.
# shellcheck shell=bash

PROJECT="keep-accountability"
KEEP_CONTAINER="keep-accountability"
SERVICE_NAME="keep-accountability"
STATE_FILE="${STATE_FILE:-}"
CONFIG_DIR="${CONFIG_DIR:-}"
DATA_DIR="${DATA_DIR:-}"
DOCKER=()
DOCKER_AVAILABLE=0

die() {
  echo "${KEEP_SCRIPT_NAME:-Keep} stopped: $*" >&2
  exit 1
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "required command '$1' was not found. Existing ports and Tailscale state cannot be verified."
}

init_paths() {
  CONFIG_DIR="${KEEP_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/keep-accountability}"
  DATA_DIR="${KEEP_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/keep-accountability}"
  STATE_FILE="${KEEP_STATE_FILE:-$CONFIG_DIR/env}"
  SYSTEMD_DIR="${KEEP_SYSTEMD_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user}"
  UNIT_FILE="$SYSTEMD_DIR/${SERVICE_NAME}.service"
  CURATOR_SERVICE_FILE="$SYSTEMD_DIR/keep-curator.service"
  CURATOR_TIMER_FILE="$SYSTEMD_DIR/keep-curator.timer"
  SOLOIST_UNIT_FILE="$SYSTEMD_DIR/keep-soloist.service"
}

json_file_to_python() {
  local command="$1"
  local file="$2"
  python3 "$ROOT/scripts/keep_inspect.py" "$command" < "$file"
}

port_in_list() {
  local needle="$1"
  shift
  local p
  for p in "$@"; do
    [[ "$p" == "$needle" ]] && return 0
  done
  return 1
}

docker_cmd() {
  "${DOCKER[@]}" "$@"
}

compose_cmd() {
  docker_cmd compose -p "$PROJECT" --env-file "$STATE_FILE" -f "$ROOT/docker-compose.yml" "$@"
}

detect_docker() {
  DOCKER=()
  DOCKER_AVAILABLE=0
  if ! command -v docker >/dev/null 2>&1; then
    return 1
  fi
  if docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    DOCKER=(docker)
    DOCKER_AVAILABLE=1
    return 0
  fi
  if command -v sudo >/dev/null 2>&1 && sudo docker info >/dev/null 2>&1 && sudo docker compose version >/dev/null 2>&1; then
    DOCKER=(sudo docker)
    DOCKER_AVAILABLE=1
    return 0
  fi
  die "Docker is installed, but Keep could not talk to it. Refusing to guess published ports."
}

require_docker() {
  detect_docker || die "Docker is required for the fallback install, and it was not found."
}

tailscale_socket_writable() {
  local sock
  for sock in /var/run/tailscale/tailscaled.sock /run/tailscale/tailscaled.sock; do
    if [[ -S "$sock" && -w "$sock" ]]; then
      return 0
    fi
  done
  return 1
}

detect_tailscale() {
  need_cmd tailscale
  TAILSCALE_READ=(tailscale)
  if ! tailscale status --json >/dev/null 2>&1; then
    if command -v sudo >/dev/null 2>&1 && sudo tailscale status --json >/dev/null 2>&1; then
      TAILSCALE_READ=(sudo tailscale)
    else
      die "could not read Tailscale status. Refusing to change serve."
    fi
  fi

  if [[ "$(id -u)" -eq 0 ]] || tailscale_socket_writable; then
    TAILSCALE_WRITE=(tailscale)
  elif command -v sudo >/dev/null 2>&1; then
    TAILSCALE_WRITE=(sudo tailscale)
  else
    die "tailscale serve writes need root or an existing operator, and sudo is not available. Operator settings were not changed."
  fi
}

node_major() {
  if ! command -v node >/dev/null 2>&1; then
    echo 0
    return 0
  fi
  node -p 'process.versions.node.split(".")[0]'
}

systemd_user_available() {
  command -v systemctl >/dev/null 2>&1 || return 1
  systemctl --user show-environment >/dev/null 2>&1
}

choose_runtime() {
  local major
  major="$(node_major)"
  RUNTIME="none"
  if [[ "${KEEP_RUNTIME:-}" == "docker" ]]; then
    RUNTIME="docker"
    return 0
  fi
  if [[ "${KEEP_RUNTIME:-}" == "systemd" ]]; then
    RUNTIME="systemd"
    return 0
  fi
  if [[ -n "${OWN_RUNTIME:-}" ]]; then
    RUNTIME="$OWN_RUNTIME"
    return 0
  fi
  if (( major >= 20 )) && command -v npm >/dev/null 2>&1 && systemd_user_available; then
    RUNTIME="systemd"
    return 0
  fi
  if detect_docker; then
    RUNTIME="docker"
    return 0
  fi
  die "Need Node 20+ with a systemd user session, or Docker as a fallback. System Node was not changed."
}

inspect_state() {
  local tmp="$1"
  mkdir -p "$tmp"

  ss -lntH > "$tmp/ss.txt" 2>/dev/null || die "could not read listening ports with ss."

  if detect_docker; then
    docker_cmd ps -a --format '{{.ID}} {{.Names}} {{.Ports}} {{.Status}}' > "$tmp/docker-ps.txt" 2>/dev/null \
      || die "could not list Docker containers. Refusing to guess which ports are published."

    local ids
    ids="$(docker_cmd ps -aq 2>/dev/null)" || die "could not list Docker container ids."
    if [[ -n "${ids// }" ]]; then
      # Word splitting is intended so each container id is a separate argument.
      # shellcheck disable=SC2086
      docker_cmd inspect $ids > "$tmp/docker-inspect.json" 2>/dev/null \
        || die "could not inspect Docker containers, including stopped ones."
    else
      printf '[]\n' > "$tmp/docker-inspect.json"
    fi
    DOCKER_PS_PORTS="$(python3 "$ROOT/scripts/keep_inspect.py" docker-ps < "$tmp/docker-ps.txt")" \
      || die "could not parse Docker-published ports."
    json_file_to_python docker-inspect "$tmp/docker-inspect.json" > "$tmp/docker-inspect.parsed.json" \
      || die "could not parse Docker inspect output."
    DOCKER_PORTS="$(python3 -c 'import json,sys; print(" ".join(str(p) for p in json.load(open(sys.argv[1]))["ports"]))' "$tmp/docker-inspect.parsed.json")"
    KEEP_DOCKER_PORTS="$(python3 -c 'import json,sys; print(" ".join(str(p) for p in json.load(open(sys.argv[1]))["keepPorts"]))' "$tmp/docker-inspect.parsed.json")"
  else
    DOCKER_PS_PORTS=""
    DOCKER_PORTS=""
    KEEP_DOCKER_PORTS=""
  fi

  "${TAILSCALE_READ[@]}" serve status --json > "$tmp/serve.json" 2>/dev/null \
    || die "could not read 'tailscale serve status --json'. Refusing to change Tailscale serve."
  "${TAILSCALE_READ[@]}" status --json > "$tmp/status.json" 2>/dev/null \
    || die "could not read Tailscale status."

  LISTEN_PORTS="$(python3 "$ROOT/scripts/keep_inspect.py" listen < "$tmp/ss.txt")" \
    || die "could not parse listening ports."
  json_file_to_python serve "$tmp/serve.json" > "$tmp/serve.parsed.json" \
    || die "could not parse Tailscale serve status. Refusing to guess."
  DNS_NAME="$(json_file_to_python dns "$tmp/status.json")" \
    || die "could not read this device Tailscale DNS name."

  SERVE_PARSED_FILE="$tmp/serve.parsed.json"
  SERVE_PORTS="$(python3 -c 'import json,sys; print(" ".join(str(p) for p in json.load(open(sys.argv[1]))["servePorts"]))' "$SERVE_PARSED_FILE")"
  SERVE_BACKEND_PORTS="$(python3 -c 'import json,sys; print(" ".join(str(p) for p in json.load(open(sys.argv[1]))["backendPorts"]))' "$SERVE_PARSED_FILE")"
}

serve_handlers_for() {
  local port="$1"
  python3 -c 'import json,sys; data=json.load(open(sys.argv[1])); print(json.dumps(data.get("handlers", {}).get(sys.argv[2], [])))' \
    "$SERVE_PARSED_FILE" "$port"
}

our_container_publishes() {
  local port="$1"
  port_in_list "$port" $KEEP_DOCKER_PORTS
}

systemd_service_active() {
  command -v systemctl >/dev/null 2>&1 || return 1
  systemctl --user is-active --quiet "$SERVICE_NAME"
}

our_host_port() {
  local port="$1"
  if our_container_publishes "$port"; then
    return 0
  fi
  if [[ -n "${OWN_HOST:-}" && "$OWN_HOST" == "$port" ]] && systemd_service_active && port_in_list "$port" $LISTEN_PORTS; then
    return 0
  fi
  return 1
}

host_port_taken_by_other() {
  local port="$1"
  if our_host_port "$port"; then
    return 1
  fi
  if port_in_list "$port" $LISTEN_PORTS; then
    return 0
  fi
  if port_in_list "$port" $DOCKER_PORTS $DOCKER_PS_PORTS; then
    return 0
  fi
  if port_in_list "$port" $SERVE_BACKEND_PORTS; then
    return 0
  fi
  return 1
}

serve_port_is_ours() {
  local port="$1"
  local host_port="$2"
  local handlers_file
  handlers_file="$(mktemp)"
  serve_handlers_for "$port" > "$handlers_file"
  local rc=0
  python3 -c '
import json, sys
handlers = json.load(open(sys.argv[1]))
ours = f"http://127.0.0.1:{sys.argv[2]}"
real = [h for h in handlers if h.get("kind") != "web-listener"]
sys.exit(0 if len(real) == 1 and real[0].get("path") == "/" and real[0].get("proxy") == ours and not real[0].get("tcpForward") else 1)
' "$handlers_file" "$host_port" || rc=$?
  rm -f "$handlers_file"
  return $rc
}

serve_port_has_foreign_handlers() {
  local port="$1"
  local host_port="${2:-}"
  local handlers_file
  handlers_file="$(mktemp)"
  serve_handlers_for "$port" > "$handlers_file"
  local rc=0
  python3 -c '
import json, sys
handlers = json.load(open(sys.argv[1]))
host = sys.argv[2]
ours = f"http://127.0.0.1:{host}" if host else ""
real = [h for h in handlers if h.get("kind") != "web-listener"]
if not real:
    sys.exit(1)
if host and len(real) == 1 and real[0].get("path") == "/" and real[0].get("proxy") == ours and not real[0].get("tcpForward"):
    sys.exit(1)
sys.exit(0)
' "$handlers_file" "$host_port" || rc=$?
  rm -f "$handlers_file"
  return $rc
}

https_port_taken_by_other() {
  local port="$1"
  local host_port="${2:-}"
  if serve_port_has_foreign_handlers "$port" "$host_port"; then
    return 0
  fi
  if port_in_list "$port" $SERVE_PORTS && ! serve_port_is_ours "$port" "$host_port"; then
    return 0
  fi
  if port_in_list "$port" $LISTEN_PORTS; then
    if [[ -n "$host_port" ]] && serve_port_is_ours "$port" "$host_port"; then
      :
    else
      return 0
    fi
  fi
  if port_in_list "$port" $DOCKER_PORTS $DOCKER_PS_PORTS; then
    return 0
  fi
  return 1
}

load_state() {
  OWN_HOST=""
  OWN_HTTPS=""
  OWN_RUNTIME=""
  OWN_SOLOIST=""
  OWN_SOLOIST_ON=""
  if [[ -f "$STATE_FILE" ]]; then
    # shellcheck disable=SC1090
    source "$STATE_FILE"
    OWN_HOST="${KEEP_HOST_PORT:-${PORT:-}}"
    OWN_HTTPS="${KEEP_HTTPS_PORT:-}"
    OWN_RUNTIME="${KEEP_RUNTIME:-}"
    OWN_SOLOIST="${KEEP_SOLOIST_PORT:-${SOLOIST_WS_PORT:-}}"
    OWN_SOLOIST_ON="${KEEP_SOLOIST:-}"
  elif [[ -f "$ROOT/.keep-setup.env" ]]; then
    # shellcheck disable=SC1091
    source "$ROOT/.keep-setup.env"
    OWN_HOST="${KEEP_HOST_PORT:-}"
    OWN_HTTPS="${KEEP_HTTPS_PORT:-}"
    OWN_RUNTIME="${KEEP_RUNTIME:-docker}"
  fi
}

write_state() {
  mkdir -p "$CONFIG_DIR" "$DATA_DIR"
  local preserved=""
  local line key
  local tz="America/Phoenix"
  if [[ -f "$STATE_FILE" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      [[ "$line" =~ ^[[:space:]]*# ]] && continue
      [[ "$line" == *=* ]] || continue
      key="${line%%=*}"
      case "$key" in
        HOST|PORT|DATA_DIR|KEEP_HOST_PORT|KEEP_HTTPS_PORT|KEEP_RUNTIME|KEEP_ROOT|KEEP_SOLOIST|KEEP_SOLOIST_PORT|SOLOIST_WS_PORT|SOLOIST_BIN) ;;
        TZ) tz="${line#TZ=}" ;;
        *) preserved+="${line}"$'\n' ;;
      esac
    done < "$STATE_FILE"
  fi
  {
    cat <<EOF
HOST=127.0.0.1
PORT=${HOST_PORT}
DATA_DIR=${DATA_DIR}
TZ=${tz}
KEEP_HOST_PORT=${HOST_PORT}
KEEP_HTTPS_PORT=${HTTPS_PORT}
KEEP_RUNTIME=${RUNTIME}
KEEP_ROOT=${ROOT}
KEEP_SOLOIST=${KEEP_SOLOIST_VALUE:-}
KEEP_SOLOIST_PORT=${SOLOIST_PORT:-}
SOLOIST_WS_PORT=${SOLOIST_PORT:-}
SOLOIST_BIN=${SOLOIST_BIN_PATH:-}
EOF
    if [[ -n "$preserved" ]]; then
      printf '%s' "$preserved"
    fi
  } > "$STATE_FILE"
  chmod 600 "$STATE_FILE"
}

install_node_deps() {
  echo "Installing Node dependencies with the existing Node $(node -v). System Node will not be changed."
  if [[ -f "$ROOT/package-lock.json" ]]; then
    (cd "$ROOT" && npm ci --omit=dev) || return 1
  else
    (cd "$ROOT" && npm install --omit=dev) || return 1
  fi
  (cd "$ROOT" && node --input-type=module -e 'import { openSqlite } from "./server/sqlite.js"; const db = openSqlite(":memory:"); db.exec("CREATE TABLE t (id INTEGER)"); db.close();') \
    || return 1
}

write_systemd_unit() {
  local node_bin python_bin tz
  node_bin="$(command -v node)"
  python_bin="$(command -v python3)"
  tz="America/Phoenix"
  if [[ -f "$STATE_FILE" ]]; then
    tz="$(awk -F= '$1=="TZ" {print $2; exit}' "$STATE_FILE")"
    tz="${tz:-America/Phoenix}"
  fi
  mkdir -p "$SYSTEMD_DIR"
  cat > "$UNIT_FILE" <<EOF
[Unit]
Description=Keep accountability PWA
After=network-online.target

[Service]
Type=simple
EnvironmentFile=${STATE_FILE}
WorkingDirectory=${ROOT}
ExecStart=${node_bin} ${ROOT}/server/index.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=default.target
EOF
  cat > "$CURATOR_SERVICE_FILE" <<EOF
[Unit]
Description=Keep daily Harada curator
After=network-online.target

[Service]
Type=oneshot
EnvironmentFile=${STATE_FILE}
WorkingDirectory=${ROOT}
ExecStart=${python_bin} ${ROOT}/curator/curate.py
Nice=10
NoNewPrivileges=true
EOF
  cat > "$CURATOR_TIMER_FILE" <<EOF
[Unit]
Description=Run the Keep curator shortly before the local day starts

[Timer]
OnCalendar=*-*-* 23:50:00
Timezone=${tz}
Persistent=true
Unit=keep-curator.service

[Install]
WantedBy=timers.target
EOF
  if [[ "${KEEP_SOLOIST_VALUE:-}" == "1" ]]; then
    cat > "$SOLOIST_UNIT_FILE" <<EOF
[Unit]
Description=Keep Spotify Soloist player
After=network-online.target

[Service]
Type=simple
EnvironmentFile=${STATE_FILE}
WorkingDirectory=${ROOT}
ExecStart=${ROOT}/scripts/keep-soloist.sh
Restart=on-failure
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=default.target
EOF
  fi
}

start_systemd() {
  write_systemd_unit
  systemctl --user daemon-reload
  systemctl --user enable --now "$SERVICE_NAME"
  systemctl --user enable --now keep-curator.timer
  if [[ "${KEEP_SOLOIST_VALUE:-}" == "1" ]]; then
    systemctl --user enable --now keep-soloist.service
  elif [[ -f "$SOLOIST_UNIT_FILE" ]]; then
    systemctl --user disable --now keep-soloist.service >/dev/null 2>&1 || true
    rm -f "$SOLOIST_UNIT_FILE"
  fi
}

restart_systemd() {
  write_systemd_unit
  systemctl --user daemon-reload
  systemctl --user restart "$SERVICE_NAME"
  systemctl --user enable --now keep-curator.timer
  if [[ "${KEEP_SOLOIST_VALUE:-}" == "1" ]]; then
    systemctl --user enable --now keep-soloist.service
    systemctl --user restart keep-soloist.service
  elif [[ -f "$SOLOIST_UNIT_FILE" ]]; then
    systemctl --user disable --now keep-soloist.service >/dev/null 2>&1 || true
    rm -f "$SOLOIST_UNIT_FILE"
  fi
}

wait_for_health() {
  local port="$1"
  local i
  if [[ "${KEEP_SKIP_HEALTH:-}" == "1" ]]; then
    return 0
  fi
  need_cmd curl
  for i in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:${port}/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.2
  done
  die "Keep did not become healthy on 127.0.0.1:${port}."
}

publish_serve() {
  if serve_port_is_ours "$HTTPS_PORT" "$HOST_PORT"; then
    echo "Tailscale serve already points this app's HTTPS port at 127.0.0.1:${HOST_PORT}."
  else
    "${TAILSCALE_WRITE[@]}" serve --bg --https="${HTTPS_PORT}" "http://127.0.0.1:${HOST_PORT}"
  fi
}
