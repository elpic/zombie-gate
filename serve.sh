#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/web"
PORT="${1:-8765}"
echo "Zombie Gate -> http://localhost:$PORT"
exec python3 -m http.server "$PORT"
