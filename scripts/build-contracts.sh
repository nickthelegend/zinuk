#!/usr/bin/env bash
# Builds every Zinuk contract to wasm32v1-none (release) with the target dir on
# the repo's own disk and two jobs, then copies the wasm to contracts/wasm/out.
set -euo pipefail
cd "$(dirname "$0")/../contracts"
export CARGO_TARGET_DIR="$PWD/target" CARGO_BUILD_JOBS=2
for p in coin factory gifts kol raise account; do
  stellar contract build --package "juno-$p" >/dev/null
done
mkdir -p wasm/out
for p in coin factory gifts kol raise account; do
  cp "target/wasm32v1-none/release/juno_$p.wasm" "wasm/out/juno_$p.wasm"
  printf '%-14s %7s bytes  %s\n' "juno_$p" "$(wc -c < "wasm/out/juno_$p.wasm" | tr -d ' ')" "$(shasum -a 256 "wasm/out/juno_$p.wasm" | cut -c1-16)"
done
