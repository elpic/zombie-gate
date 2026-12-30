#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/.blood/bin:${HOMEBREW_PREFIX:-/opt/homebrew}/opt/lld/bin:$PATH"

blood test
blood build zombie_gate.api.main --target wasm32-unknown-unknown --emit cdylib -o web/zombie_gate.wasm
echo "built web/zombie_gate.wasm"
