#!/usr/bin/env bash
source "$(dirname "$0")/runtime.sh"
case "$(uname -m)" in x86_64) arch=amd64;; aarch64) arch=arm64;; *) exit 1;; esac
./npmw run build
./npmw test
mkdir -p release
files=(network.example.json src public server shared.ts index.html package.json package-lock.json tsconfig.json vite.config.ts .gitignore README.md install.sh runtime.sh start.sh stop.sh login.sh npmw package.sh)
archive(){
  local name="$1"
  shift
  tar --transform='flags=r;s,^,folio/,' --owner=0 --group=0 -cf - "$@" | gzip -2 > "release/$name.tar.gz"
  (cd release && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256")
}
archive folio-source "${files[@]}"
archive "folio-debian-$arch" "${files[@]}" dist node_modules .runtime/node/bin .runtime/node/LICENSE .runtime/npm
