#!/usr/bin/env bash
# Pull, rebuild, and restart only Keep. Keeps data and ports.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec "$ROOT/scripts/setup.sh" --update "$@"
