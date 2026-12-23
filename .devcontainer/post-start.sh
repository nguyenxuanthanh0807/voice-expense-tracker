#!/usr/bin/env bash
set -euo pipefail

export PATH="$(npm config get prefix)/bin:$PATH"

if ! command -v opencode >/dev/null 2>&1; then
  npm install -g @opencode/cli
fi

# Start the OpenCode web server once per Codespace start.
if pgrep -f 'opencode serve' >/dev/null 2>&1; then
  exit 0
fi

nohup opencode serve --hostname 0.0.0.0 --port 4096 > /tmp/opencode-serve.log 2>&1 &
