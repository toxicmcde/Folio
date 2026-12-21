#!/usr/bin/env bash
source "$(dirname "$0")/runtime.sh"
case "$(uname -m)" in
  x86_64) arch=x64; hash='xYN4A7XAcYxmqIBttSk7fqc+bJzsZoID7vOkRt0Q15P21Sjc9NdoOQWk94YYs8LQNaCUhN7P0Kz0quC7Q6+/TA==' ;;
  aarch64) arch=arm64; hash='pxQg6NSyNSbDkc/kp1M+AiVWL5piml+GwA7qVlho/cwdJ/7EHbxWGlyM4rnaDtsSN6opRIRQb3mt0tzoslDotQ==' ;;
  *) echo "Linux amd64 oder arm64 erforderlich." >&2; exit 1;;
esac
fetch_runtime(){
  local archive="$TMPDIR/$1.tgz"
  curl -fLsS --retry 3 "https://registry.npmjs.org/$2" -o "$archive"
  [[ "$(sha512sum "$archive" | cut -d' ' -f1)" == "$(echo "$3" | base64 -d | od -An -vtx1 | tr -d ' \n')" ]] || { echo "Download von $1 ist beschädigt." >&2; exit 1; }
  mkdir -p ".runtime/$1"
  tar --no-same-owner -xzf "$archive" -C ".runtime/$1" --strip-components=1
  unlink "$archive"
}
if [[ ! -x .runtime/node/bin/node ]] || [[ "$(.runtime/node/bin/node -v)" != 'v24.24.0' ]]; then
  fetch_runtime node "node-linux-$arch/-/node-linux-$arch-24.24.0.tgz" "$hash"
fi
if [[ ! -f .runtime/npm/bin/npm-cli.js ]]; then
  fetch_runtime npm 'npm/-/npm-11.6.2.tgz' '7iKzNfy8lWYs3zq4oFPa8EXZz5xt9gQNKJZau3B1ErLBb6bF7sBJ00x09485DOvRT2l5Gerbl3VlZNT57MxJVA=='
fi
[[ "${1:-}" == '--runtime' ]] && exit 0
./npmw ci --no-fund --no-audit --include=dev
./npmw run build
echo "Folio installiert. Weiter mit ./login.sh und ./start.sh"
