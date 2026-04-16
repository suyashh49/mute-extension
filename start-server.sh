#!/usr/bin/env bash
# Meet Controller — relay server launcher (macOS / Linux)
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v node &>/dev/null; then
  echo "✗  Node.js not found. Install from https://nodejs.org and try again."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "→  Installing dependencies…"
  npm install
fi

echo "→  Starting Meet Controller relay server…"
node server.js
