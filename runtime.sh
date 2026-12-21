#!/usr/bin/env bash
# Sourced by the launcher scripts, always work relative to this installation.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
export PATH="$PWD/.runtime/node/bin:$PATH"
export CODEX_HOME="$PWD/.runtime/codex" TMPDIR="$PWD/.runtime/tmp"
export npm_config_cache="$PWD/.runtime/npm-cache" npm_config_update_notifier=false
mkdir -p "$CODEX_HOME" "$TMPDIR"
chmod 700 .runtime "$CODEX_HOME" "$TMPDIR"
unset CODEX_API_KEY OPENAI_API_KEY
