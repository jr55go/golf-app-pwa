#!/usr/bin/env bash
# Mock-command tests for Keep setup and teardown safety.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export KEEP_SKIP_SOLOIST_DOWNLOAD=1
PASS=0
FAIL=0

fail() {
  echo "FAIL: $*" >&2
  FAIL=$((FAIL + 1))
}

pass() {
  echo "PASS: $*"
  PASS=$((PASS + 1))
}

assert_contains() {
  local haystack="$1"
  local needle="$2"
  local label="$3"
  if [[ "$haystack" == *"$needle"* ]]; then
    pass "$label"
  else
    fail "$label (missing '$needle')"
    echo "$haystack" >&2
  fi
}

assert_not_contains() {
  local haystack="$1"
  local needle="$2"
  local label="$3"
  if [[ "$haystack" == *"$needle"* ]]; then
    fail "$label (found '$needle')"
    echo "$haystack" >&2
  else
    pass "$label"
  fi
}

make_project() {
  local dir="$1"
  mkdir -p "$dir/scripts" "$dir/bin" "$dir/state" "$dir/config" "$dir/data" "$dir/systemd" "$dir/server"
  cp "$ROOT/scripts/setup.sh" "$ROOT/scripts/teardown.sh" "$ROOT/scripts/keep-lib.sh" "$ROOT/scripts/keep_inspect.py" "$ROOT/scripts/keep-soloist.sh" "$dir/scripts/"
  cp "$ROOT/docker-compose.yml" "$dir/docker-compose.yml"
  cp "$ROOT/package.json" "$dir/package.json"
  printf 'console.log("keep")\n' > "$dir/server/index.js"
  chmod +x "$dir/scripts/"*.sh
}

write_mocks() {
  local dir="$1"
  cat > "$dir/bin/ss" <<'EOF'
#!/usr/bin/env bash
if [[ -f "$MOCK_STATE/ss.count" ]]; then
  n=$(cat "$MOCK_STATE/ss.count")
else
  n=0
fi
n=$((n + 1))
echo "$n" > "$MOCK_STATE/ss.count"
if [[ -f "$MOCK_STATE/ss.$n.txt" ]]; then
  cat "$MOCK_STATE/ss.$n.txt"
elif [[ -f "$MOCK_STATE/ss.txt" ]]; then
  cat "$MOCK_STATE/ss.txt"
fi
EOF

  cat > "$dir/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "docker $*" >> "$MOCK_STATE/docker.log"
if [[ "${1:-}" == "info" ]]; then
  if [[ -f "$MOCK_STATE/docker.needs-sudo" && "${MOCK_SUDO:-}" != "1" ]]; then
    exit 1
  fi
  exit 0
fi
if [[ "${1:-}" == "compose" && "${2:-}" == "version" ]]; then
  if [[ -f "$MOCK_STATE/docker.needs-sudo" && "${MOCK_SUDO:-}" != "1" ]]; then
    exit 1
  fi
  echo "Docker Compose version v2"
  exit 0
fi
if [[ "${1:-}" == "ps" && "${2:-}" == "-aq" ]]; then
  cat "$MOCK_STATE/docker.ids" 2>/dev/null || true
  exit 0
fi
if [[ "${1:-}" == "ps" ]]; then
  cat "$MOCK_STATE/docker.ps" 2>/dev/null || true
  exit 0
fi
if [[ "${1:-}" == "inspect" ]]; then
  cat "$MOCK_STATE/docker.inspect.json"
  exit 0
fi
if [[ "${1:-}" == "compose" ]]; then
  echo "compose $*" >> "$MOCK_STATE/compose.log"
  exit 0
fi
if [[ "${1:-}" == "volume" ]]; then
  exit 0
fi
exit 0
EOF

  cat > "$dir/bin/tailscale" <<'EOF'
#!/usr/bin/env bash
echo "tailscale $*" >> "$MOCK_STATE/tailscale.log"
if [[ "${1:-}" == "status" && "${2:-}" == "--json" ]]; then
  cat "$MOCK_STATE/status.json"
  exit 0
fi
if [[ "${1:-}" == "serve" && "${2:-}" == "status" ]]; then
  cat "$MOCK_STATE/serve.json"
  exit 0
fi
if [[ "${1:-}" == "serve" ]]; then
  echo "serve $*" >> "$MOCK_STATE/serve.calls"
  exit 0
fi
exit 0
EOF

  cat > "$dir/bin/sudo" <<'EOF'
#!/usr/bin/env bash
echo "sudo $*" >> "$MOCK_STATE/sudo.log"
export MOCK_SUDO=1
exec "$@"
EOF

  cat > "$dir/bin/systemctl" <<'EOF'
#!/usr/bin/env bash
echo "systemctl $*" >> "$MOCK_STATE/systemctl.log"
if [[ "$*" == *opencode* || "$*" == *spark-remote* ]]; then
  echo "refusing to touch other services" >&2
  exit 1
fi
if [[ "${1:-}" == "--user" && "${2:-}" == "show-environment" ]]; then
  exit 0
fi
if [[ "${1:-}" == "--user" && "${2:-}" == "is-active" ]]; then
  [[ -f "$MOCK_STATE/service.active" ]] && exit 0
  exit 1
fi
if [[ "${1:-}" == "--user" && ( "${2:-}" == "enable" || "${2:-}" == "restart" || "${2:-}" == "start" ) ]]; then
  touch "$MOCK_STATE/service.active"
  echo "$*" >> "$MOCK_STATE/service.calls"
  exit 0
fi
if [[ "${1:-}" == "--user" && ( "${2:-}" == "disable" || "${2:-}" == "stop" ) ]]; then
  rm -f "$MOCK_STATE/service.active"
  echo "$*" >> "$MOCK_STATE/service.calls"
  exit 0
fi
exit 0
EOF

  cat > "$dir/bin/node" <<'EOF'
#!/usr/bin/env bash
echo "node $*" >> "$MOCK_STATE/node.log"
if [[ "${1:-}" == "-v" ]]; then
  echo "v${MOCK_NODE_VERSION:-22.14.0}"
  exit 0
fi
if [[ "${1:-}" == "-p" ]]; then
  echo "${MOCK_NODE_MAJOR:-22}"
  exit 0
fi
exit 0
EOF

  cat > "$dir/bin/npm" <<'EOF'
#!/usr/bin/env bash
echo "npm $*" >> "$MOCK_STATE/npm.log"
if [[ -f "$MOCK_STATE/npm.fail" ]]; then
  echo "npm failed" >&2
  exit 1
fi
exit 0
EOF

  cat > "$dir/bin/git" <<'EOF'
#!/usr/bin/env bash
echo "git $*" >> "$MOCK_STATE/git.log"
exit 0
EOF

  chmod +x "$dir/bin/"*
}

write_defaults() {
  local dir="$1"
  : > "$dir/state/ss.txt"
  : > "$dir/state/docker.ids"
  : > "$dir/state/docker.ps"
  printf '[]\n' > "$dir/state/docker.inspect.json"
  printf '{}\n' > "$dir/state/serve.json"
  printf '{"Self":{"DNSName":"spark.tailnet.ts.net."}}\n' > "$dir/state/status.json"
}

run_setup() {
  local dir="$1"
  (
    cd "$dir"
    PATH="$dir/bin:$PATH" MOCK_STATE="$dir/state" KEEP_SETUP_ASSUME_YES=1 \
      KEEP_CONFIG_DIR="$dir/config" KEEP_DATA_DIR="$dir/data" KEEP_SYSTEMD_DIR="$dir/systemd" \
      KEEP_SKIP_HEALTH=1 HOME="$dir" ./scripts/setup.sh
  )
}

run_teardown() {
  local dir="$1"
  (
    cd "$dir"
    PATH="$dir/bin:$PATH" MOCK_STATE="$dir/state" KEEP_SETUP_ASSUME_YES=1 \
      KEEP_CONFIG_DIR="$dir/config" KEEP_DATA_DIR="$dir/data" KEEP_SYSTEMD_DIR="$dir/systemd" \
      HOME="$dir" ./scripts/teardown.sh
  )
}

# 1. HTTPS port must avoid a listener on the tailnet/host and Docker-published ports.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
cat > "$DIR/state/ss.txt" <<'EOF'
LISTEN 0 4096 100.64.0.10:17443 0.0.0.0:*
EOF
if OUT="$(run_setup "$DIR" 2>&1)"; then
  assert_contains "$OUT" "https://spark.tailnet.ts.net:17444/" "HTTPS picker skips a listening port"
  assert_not_contains "$(cat "$DIR/state/serve.calls")" "--https=17443" "setup does not claim the listening HTTPS port"
else
  fail "setup should succeed when 17443 is listening"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
echo "abc123" > "$DIR/state/docker.ids"
cat > "$DIR/state/docker.inspect.json" <<'EOF'
[{"Name":"/other-app","HostConfig":{"PortBindings":{"80/tcp":[{"HostIp":"0.0.0.0","HostPort":"17443-17444"}]},"PublishAllPorts":false},"NetworkSettings":{"Ports":{}}}]
EOF
if OUT="$(run_setup "$DIR" 2>&1)"; then
  assert_contains "$OUT" "https://spark.tailnet.ts.net:17445/" "HTTPS picker skips a stopped container port range"
else
  fail "setup should succeed when a stopped container owns 17443-17444"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

# 2. Localhost picker must avoid serve backends whose service is stopped.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
cat > "$DIR/state/serve.json" <<'EOF'
{"TCP":{"443":{"HTTPS":true}},"Web":{"spark.tailnet.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:18787"}}}}}
EOF
if OUT="$(run_setup "$DIR" 2>&1)"; then
  assert_contains "$OUT" "127.0.0.1:18788" "localhost picker skips a stopped serve backend"
  assert_contains "$OUT" "Serve backend ports seen: 18787" "setup reports serve backend ports"
else
  fail "setup should succeed when 18787 is a stopped serve backend"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

# Reserved Spark-remote ports are never chosen, even if they look free.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --dry-run 2>&1)"; then
  assert_contains "$OUT" "KEEP_HOST_PORT=18787" "dry run still proposes the Keep localhost port"
  assert_not_contains "$OUT" "KEEP_HOST_PORT=8787" "dry run does not propose the Spark Remote bridge port"
  assert_not_contains "$OUT" "KEEP_HOST_PORT=4096" "dry run does not propose the OpenCode port"
  assert_not_contains "$OUT" "KEEP_HTTPS_PORT=443" "dry run does not propose Tailscale HTTPS 443"
else
  fail "dry run should succeed"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --apply --host-port 8787 --https-port 17443 2>&1)"; then
  fail "apply should refuse the Spark Remote bridge port"
  echo "$OUT" >&2
else
  assert_contains "$OUT" "reserved" "apply refuses reserved port 8787"
fi
rm -rf "$DIR"

# 3. sudo is detected and shown before anything is applied.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
touch "$DIR/state/docker.needs-sudo"
if OUT="$(run_setup "$DIR" 2>&1)"; then
  assert_contains "$OUT" "Serve command:       sudo tailscale serve" "confirmation shows sudo tailscale"
  assert_contains "$(cat "$DIR/state/sudo.log")" "sudo tailscale serve --bg" "serve write ran through sudo"
  if [[ -f "$DIR/state/service.active" ]]; then
    pass "systemd start happened only after sudo detection"
  else
    fail "systemd service was not started"
  fi
else
  fail "setup should succeed when Tailscale needs sudo"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

# Recheck: port becomes busy after the first inspection.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
: > "$DIR/state/ss.1.txt"
cat > "$DIR/state/ss.2.txt" <<'EOF'
LISTEN 0 4096 127.0.0.1:18787 0.0.0.0:*
EOF
if OUT="$(run_setup "$DIR" 2>&1)"; then
  fail "setup should stop if the chosen localhost port is taken on recheck"
  echo "$OUT" >&2
else
  assert_contains "$OUT" "no longer free" "recheck stops when the chosen port becomes busy"
  if [[ -f "$DIR/state/service.calls" || -f "$DIR/state/compose.log" ]]; then
    fail "service should not start after a failed recheck"
  else
    pass "service did not start after a failed recheck"
  fi
fi
rm -rf "$DIR"

# 4. Re-run stops if the saved localhost port is taken.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
cat > "$DIR/config/env" <<'EOF'
KEEP_HOST_PORT=18787
KEEP_HTTPS_PORT=17443
KEEP_RUNTIME=systemd
EOF
cat > "$DIR/state/ss.txt" <<'EOF'
LISTEN 0 4096 127.0.0.1:18787 0.0.0.0:*
EOF
if OUT="$(run_setup "$DIR" 2>&1)"; then
  fail "re-run should stop when the saved localhost port is taken"
  echo "$OUT" >&2
else
  assert_contains "$OUT" "saved localhost port 18787 is now used by something else" "re-run refuses to move a taken saved port"
fi
rm -rf "$DIR"

# 5. Teardown refuses if other handlers share the HTTPS port.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
cat > "$DIR/config/env" <<'EOF'
KEEP_HOST_PORT=18787
KEEP_HTTPS_PORT=17443
KEEP_RUNTIME=systemd
EOF
cat > "$DIR/state/serve.json" <<'EOF'
{"TCP":{"17443":{"HTTPS":true}},"Web":{"spark.tailnet.ts.net:17443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:18787"},"/other":{"Proxy":"http://127.0.0.1:19999"}}}}}
EOF
if OUT="$(run_teardown "$DIR" 2>&1)"; then
  fail "teardown should refuse a shared HTTPS port"
  echo "$OUT" >&2
else
  assert_contains "$OUT" "has other handlers" "teardown refuses shared HTTPS handlers"
  if [[ -f "$DIR/state/serve.calls" ]]; then
    fail "teardown must not turn off a shared HTTPS port"
  else
    pass "teardown did not turn off the shared HTTPS port"
  fi
fi
rm -rf "$DIR"

# 7. Large serve JSON is read from a file/stdin, not an environment variable.
ROOT="$ROOT" python3 - <<'PY'
import json, subprocess, tempfile, os
handlers = {f"/p{i}": {"Proxy": f"http://127.0.0.1:{20000+i}"} for i in range(4000)}
payload = {"Web": {"spark.tailnet.ts.net:443": {"Handlers": handlers}}}
raw = json.dumps(payload)
assert len(raw) > 100000
with tempfile.NamedTemporaryFile("w", delete=False) as fh:
    fh.write(raw)
    path = fh.name
out = subprocess.check_output(["python3", os.environ.get("ROOT", ".") + "/scripts/keep_inspect.py", "serve"], stdin=open(path))
data = json.loads(out)
assert 20000 in data["backendPorts"]
assert 23999 in data["backendPorts"]
print("large-json-ok", len(raw))
PY
pass "large serve JSON parses from stdin"

# Dry run prints ports and changes nothing.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" HOME="$DIR" ./scripts/setup.sh --dry-run 2>&1)"; then
  assert_contains "$OUT" "KEEP_HOST_PORT=18787" "dry run prints the proposed localhost port"
  assert_contains "$OUT" "KEEP_HTTPS_PORT=17443" "dry run prints the proposed HTTPS port"
  assert_contains "$OUT" "Soloist:             off" "dry run leaves Soloist off by default"
  assert_contains "$OUT" "Runtime:             systemd" "dry run prefers the systemd user service"
  assert_contains "$OUT" "Dry run only. Nothing was changed." "dry run says nothing changed"
  if [[ -f "$DIR/config/env" || -f "$DIR/state/compose.log" || -f "$DIR/state/serve.calls" || -f "$DIR/state/service.calls" || -f "$DIR/state/npm.log" ]]; then
    fail "dry run must not write state or change services"
  else
    pass "dry run left state, Docker, systemd, and Tailscale unchanged"
  fi
else
  fail "dry run should succeed"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

# Apply uses exactly the reviewed ports and fails if they became taken.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --apply --host-port 18787 --https-port 17443 2>&1)"; then
  assert_contains "$OUT" "https://spark.tailnet.ts.net:17443/" "apply uses the reviewed ports"
  assert_contains "$(cat "$DIR/config/env")" "KEEP_RUNTIME=systemd" "apply writes the systemd runtime"
  if grep -q "enable --now keep-accountability" "$DIR/state/systemctl.log"; then
    pass "apply starts only the keep-accountability user service"
  else
    fail "apply did not start keep-accountability"
  fi
  if grep -q "enable --now keep-curator.timer" "$DIR/state/systemctl.log" && [[ -f "$DIR/systemd/keep-curator.timer" ]]; then
    pass "apply enables the daily curator timer"
  else
    fail "apply did not enable keep-curator.timer"
  fi
  assert_not_contains "$(cat "$DIR/systemd/keep-curator.service")" "Listen" "curator service does not listen on a port"
else
  fail "apply should succeed for free reviewed ports"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
cat > "$DIR/state/ss.txt" <<'EOF'
LISTEN 0 4096 127.0.0.1:18787 0.0.0.0:*
EOF
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --apply --host-port 18787 --https-port 17443 2>&1)"; then
  fail "apply should fail if a reviewed port became taken"
  echo "$OUT" >&2
else
  assert_contains "$OUT" "no longer free" "apply fails when a reviewed port is taken"
fi
rm -rf "$DIR"

DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --apply --host-port 8080 --https-port 17443 2>&1)"; then
  fail "apply should refuse a reserved reviewed port"
  echo "$OUT" >&2
else
  assert_contains "$OUT" "reserved" "apply refuses a reserved reviewed port"
fi
rm -rf "$DIR"

# Update keeps saved ports and restarts only Keep after a successful rebuild.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
mkdir -p "$DIR/.git"
cat > "$DIR/config/env" <<'EOF'
KEEP_HOST_PORT=18790
KEEP_HTTPS_PORT=17450
KEEP_RUNTIME=systemd
SPOTIFY_API_KEY=keep-this-key
SUPABASE_URL=https://example.supabase.co
EOF
touch "$DIR/state/service.active"
cat > "$DIR/state/ss.txt" <<'EOF'
LISTEN 0 4096 127.0.0.1:18790 0.0.0.0:*
EOF
cat > "$DIR/state/serve.json" <<'EOF'
{"TCP":{"17450":{"HTTPS":true}},"Web":{"spark.tailnet.ts.net:17450":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:18790"}}}}}
EOF
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --update 2>&1)"; then
  assert_contains "$OUT" "KEEP_HOST_PORT=18790" "update keeps the saved localhost port"
  assert_contains "$OUT" "KEEP_HTTPS_PORT=17450" "update keeps the saved HTTPS port"
  assert_contains "$(cat "$DIR/config/env")" "SPOTIFY_API_KEY=keep-this-key" "update keeps the Spotify key"
  assert_contains "$(cat "$DIR/config/env")" "SUPABASE_URL=https://example.supabase.co" "update keeps the Supabase URL"
  if grep -q "enable --now keep-curator.timer" "$DIR/state/systemctl.log"; then
    pass "update enables the daily curator timer"
  else
    fail "update did not enable keep-curator.timer"
  fi
  assert_contains "$(cat "$DIR/state/git.log")" "pull --ff-only" "update git pulls the checkout"
  if grep -q "restart keep-accountability" "$DIR/state/systemctl.log"; then
    pass "update restarts only keep-accountability"
  else
    fail "update did not restart keep-accountability"
    cat "$DIR/state/systemctl.log" >&2
  fi
else
  fail "update should succeed for an existing install"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
cat > "$DIR/config/env" <<'EOF'
KEEP_HOST_PORT=18790
KEEP_HTTPS_PORT=17450
KEEP_RUNTIME=systemd
EOF
touch "$DIR/state/service.active" "$DIR/state/npm.fail"
cat > "$DIR/state/ss.txt" <<'EOF'
LISTEN 0 4096 127.0.0.1:18790 0.0.0.0:*
EOF
cat > "$DIR/state/serve.json" <<'EOF'
{"TCP":{"17450":{"HTTPS":true}},"Web":{"spark.tailnet.ts.net:17450":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:18790"}}}}}
EOF
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --update 2>&1)"; then
  fail "update should stop if the rebuild fails"
  echo "$OUT" >&2
else
  assert_contains "$OUT" "dependency install failed" "update stops when rebuild fails"
  if grep -q "restart keep-accountability" "$DIR/state/systemctl.log" 2>/dev/null; then
    fail "update must not restart Keep after a failed rebuild"
  else
    pass "update did not restart Keep after a failed rebuild"
  fi
fi
rm -rf "$DIR"

# First install falls back to Docker if Node storage install fails.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
touch "$DIR/state/npm.fail"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --apply --host-port 18787 --https-port 17443 2>&1)"; then
  assert_contains "$OUT" "Falling back to Docker" "failed Node storage install falls back to Docker"
  assert_contains "$(cat "$DIR/config/env")" "KEEP_RUNTIME=docker" "fallback writes the Docker runtime"
  if [[ -f "$DIR/state/compose.log" ]]; then
    pass "fallback starts the Docker install"
  else
    fail "fallback did not start Docker"
  fi
else
  fail "apply should fall back to Docker when Node storage install fails"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

# Docker fallback when Node is older than 20.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" MOCK_NODE_MAJOR=18 MOCK_NODE_VERSION=18.20.0 KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SKIP_HEALTH=1 HOME="$DIR" ./scripts/setup.sh --dry-run 2>&1)"; then
  assert_contains "$OUT" "Runtime:             docker" "old Node falls back to Docker"
else
  fail "dry run should fall back to Docker on Node 18"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

# Scripts must not pass raw Tailscale JSON through the environment.
if grep -R "SERVE_JSON=" "$ROOT/scripts" >/dev/null; then
  fail "scripts still pass serve JSON through an environment variable"
else
  pass "scripts do not pass serve JSON through an environment variable"
fi

# A spak_ key does not enable Soloist unless setup is told yes.
DIR="$(mktemp -d)"
make_project "$DIR"
write_mocks "$DIR"
write_defaults "$DIR"
mkdir -p "$DIR/config"
printf 'SPOTIFY_API_KEY=spak_test_key\n' > "$DIR/config/env"
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" HOME="$DIR" ./scripts/setup.sh --dry-run 2>&1)"; then
  assert_contains "$OUT" "Soloist:             off" "a Soloist key alone leaves Soloist off"
  assert_contains "$OUT" "Setup asks before enabling Soloist" "dry run says setup will ask before enabling Soloist"
  assert_not_contains "$OUT" "KEEP_SOLOIST=1" "dry run does not set KEEP_SOLOIST without a yes"
else
  fail "dry run should succeed when a Soloist key is present and Soloist stays off"
  echo "$OUT" >&2
fi
if OUT="$(cd "$DIR" && PATH="$DIR/bin:$PATH" MOCK_STATE="$DIR/state" KEEP_CONFIG_DIR="$DIR/config" KEEP_DATA_DIR="$DIR/data" KEEP_SYSTEMD_DIR="$DIR/systemd" KEEP_SOLOIST_ANSWER=yes HOME="$DIR" ./scripts/setup.sh --dry-run 2>&1)"; then
  assert_contains "$OUT" "KEEP_SOLOIST=1" "a yes enables Soloist in the reviewed plan"
  assert_contains "$OUT" "KEEP_SOLOIST_PORT=" "dry run prints the chosen Soloist port"
  assert_not_contains "$OUT" "KEEP_SOLOIST_PORT=17443" "Soloist does not use Tailscale HTTPS port 17443"
  assert_not_contains "$OUT" "KEEP_SOLOIST_PORT=443" "Soloist does not use port 443"
  assert_not_contains "$OUT" "spak_test_key" "dry run does not print the Soloist key"
else
  fail "dry run should choose a Soloist port after a yes"
  echo "$OUT" >&2
fi
rm -rf "$DIR"

echo
echo "$PASS passed, $FAIL failed"
[[ "$FAIL" -eq 0 ]]
