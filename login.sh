#!/usr/bin/env bash
source "$(dirname "$0")/runtime.sh"
export HOME="$CODEX_HOME"
case "${1:-}" in
  status) args=(login status);;
  logout) args=(logout);;
  browser) args=(login);;
  *) args=(login --device-auth);;
esac
exec .runtime/node/bin/node node_modules/@openai/codex/bin/codex.js -c 'cli_auth_credentials_store="file"' -c 'forced_login_method="chatgpt"' "${args[@]}"
