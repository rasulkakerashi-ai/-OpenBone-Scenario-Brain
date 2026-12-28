#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js 20 or newer is required. Install it from https://nodejs.org/" >&2
  exit 1
fi

NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])")"
if (( NODE_MAJOR < 20 )); then
  echo "[ERROR] Node.js 20 or newer is required. Detected major version ${NODE_MAJOR}." >&2
  exit 1
fi

if [[ ! -f "node_modules/@modelcontextprotocol/sdk/package.json" ]]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo "[ERROR] npm was not found. Install npm with Node.js." >&2
    exit 1
  fi
  echo "Installing Scenario Brain dependencies..."
  npm install --ignore-scripts --no-audit --no-fund
fi

exec node src/cli.js "$@"
