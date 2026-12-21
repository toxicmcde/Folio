#!/usr/bin/env bash
source "$(dirname "$0")/runtime.sh"
node="$PWD/.runtime/node/bin/node"
if [[ ! -x "$node" || ! -f dist/index.html || ! -d node_modules/@openai ]]; then echo "Bitte ./install.sh ausführen."; exit 1; fi
if [[ -f .runtime/server.pid ]] && kill -0 "$(cat .runtime/server.pid)" 2>/dev/null; then echo "Folio läuft bereits."; exit 1; fi
if [[ "${1:-}" == '--foreground' ]]; then exec "$node" server/main.ts; fi
nohup "$node" server/main.ts >>.runtime/server.log 2>&1 </dev/null &
pid=$!
echo "$pid" >.runtime/server.pid
sleep 1
if ! kill -0 "$pid" 2>/dev/null; then tail -20 .runtime/server.log; exit 1; fi
echo "Folio läuft · PID $pid"; tail -1 .runtime/server.log
