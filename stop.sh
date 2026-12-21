#!/usr/bin/env bash
source "$(dirname "$0")/runtime.sh"
pid=$(cat .runtime/server.pid 2>/dev/null || true)
if [[ "$pid" =~ ^[0-9]+$ && "$(readlink "/proc/$pid/exe" || true)" == "$PWD/.runtime/node/bin/node" && "$(readlink "/proc/$pid/cwd" || true)" == "$PWD" ]] && grep -zFxq 'server/main.ts' "/proc/$pid/cmdline"; then
  kill -TERM "$pid"
  echo "Stopping Folio."
else echo "No running Folio process found."; fi
