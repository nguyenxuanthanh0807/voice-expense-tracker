#!/usr/bin/env bash
set -euo pipefail

export PATH="$(npm config get prefix)/bin:$PATH"

npm ci
if ! command -v opencode >/dev/null 2>&1; then
  npm install -g @opencode/cli
fi
