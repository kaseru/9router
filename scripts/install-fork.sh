#!/usr/bin/env bash
# Build the 9router CLI from this repo and install it globally, replacing the
# npm-published `9router`. Data in ~/.9router (db, keys, logs) is untouched.
#
#   npm run cli:install-local          # build + install
#   npm i -g 9router@latest            # roll back to the official release
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"

echo "==> Installing root deps"
npm install --no-audit --no-fund
echo "==> Installing cli/ build deps (esbuild); skip its postinstall hook"
npm install --prefix cli --no-audit --no-fund --ignore-scripts

echo "==> Building CLI package (Next standalone + cli bundle)"
rm -f "$ROOT"/9router-*.tgz
npm run cli:pack

TGZ="$(ls -t "$ROOT"/9router-*.tgz | head -1)"
echo "==> Installing $TGZ globally"
npm i -g "$TGZ"

echo "==> Installed: $(npm ls -g --depth=0 9router 2>/dev/null | grep 9router || true)"
echo "Restart the server: 9router --skip-update"
echo "(--skip-update: an upstream update from the menu would overwrite this fork build)"
