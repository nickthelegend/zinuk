#!/usr/bin/env bash
# Deploys Zinuk's contracts to Stellar testnet.
#
#   bash scripts/deploy-testnet.sh                 coins, tips, factory and launchpad
#   bash scripts/deploy-testnet.sh raise           only the launchpad
#   bash scripts/deploy-testnet.sh gifts account   the two that rarely change
#
# deployments/testnet.json is the one list of addresses. This script changes it,
# keeps what it replaces under "earlier", and writes packages/sdk/src/deployment.ts
# from it, which everything else reads. Every transaction is also appended to
# deployments/testnet-runs.jsonl. No contract here can be upgraded in place, so
# coins and raises on an earlier address stay there.
# Only files whose hash stands in contracts/wasm/SHA256SUMS go out, and at the end
# the code is read back from the chain and compared with the same list.
# Needs a funded identity (default juno-deployer: `stellar keys generate
# juno-deployer --network testnet --fund`) and wasm from scripts/build-contracts.sh.
set -euo pipefail
source "$(dirname "$0")/lib/tx.sh"
SRC="${ZINUK_DEPLOYER:-${JUNO_DEPLOYER:-juno-deployer}}"
NET=testnet
W="$ROOT/contracts/wasm/out"
D="$ROOT/deployments/testnet.json"
WHAT=" ${*:-coin kol factory raise} "

get() { node -p 'process.argv[2].split(".").reduce((o,k)=>o[k],JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")))' "$D" "$1"; }
wants() { [[ "$WHAT" == *" $1 "* ]]; }
# record <key> <wasm hash> <upload tx> [contract] [deploy tx]
record() {
  node -e '
const [f,key,wasmHash,uploadTx,contract,deployTx]=process.argv.slice(1),fs=require("fs");
const d=JSON.parse(fs.readFileSync(f,"utf8")),old=d[key],now=new Date().toISOString();
if(!contract&&old?.wasmHash===wasmHash)process.exit(0);
if(old)((d.earlier??={})[key]??=[]).unshift({...old,until:now});
d[key]={...(contract?{contract}:{}),wasmHash,uploadTx,...(deployTx?{deployTx}:{}),since:now};
fs.writeFileSync(f,JSON.stringify(d,null,2)+"\n");' "$D" "$@"
}
sum() { shasum -a 256 "$1" | cut -d' ' -f1; }
listed() { awk -v f="juno_$1.wasm" '$2==f{print $1}' "$ROOT/contracts/wasm/SHA256SUMS"; }
# same <what> <hash>: stops unless it is the listed one
same() { [[ -n "$2" && "$2" == "$(listed "$1")" ]] || { echo "juno_$1.wasm is ${2:-missing}, the list says $(listed "$1"). Nothing else is deployed." >&2; exit 1; }; }
for p in coin account gifts kol factory raise; do if wants $p; then same $p "$(sum "$W/juno_$p.wasm")"; fi; done
upload() { run_tx "upload juno_$1 wasm" contract upload --wasm "$W/juno_$1.wasm" --source "$SRC" --network $NET; HASH="$TX_RESULT"; UP="$TX_HASH"; same "$1" "$HASH"; }
# deploy <package> <key> [constructor args…]
deploy() {
  local p="$1" key="$2"; shift 2
  upload "$p"
  run_tx "deploy $key" contract deploy --wasm-hash "$HASH" --source "$SRC" --network $NET "$@"
  record "$key" "$HASH" "$UP" "$TX_RESULT" "$TX_HASH"
}

if wants coin; then upload coin; record coinWasm "$HASH" "$UP"; fi
if wants account; then upload account; record accountWasm "$HASH" "$UP"; fi
if wants gifts; then deploy gifts gifts; fi
if wants kol; then deploy kol kol -- --token "$(get usdc.sac)"; fi
if wants factory; then
  SETTINGS=$(printf '{"admin":"%s","coin_wasm":"%s","quote":"%s","auction_units":200,"curve_units":800,"base_price":"10000","escrow_lot":"1000000","max_bids":64,"min_window":60,"max_window":604800,"kol":"%s"}' \
    "$(get admin)" "$(get coinWasm.wasmHash)" "$(get usdc.sac)" "$(get kol.contract)")
  deploy factory factory -- --settings "$SETTINGS"
fi
if wants raise; then deploy raise launchpad -- --beacon "$(get beacon.contract)"; fi

# What the chain runs now, read back.
BACK="$(mktemp)"
onchain() {
  stellar contract fetch --network $NET --out-file "$BACK" "${@:2}" >/dev/null 2>&1 || { echo "the chain didn't hand out juno_$1" >&2; exit 1; }
  same "$1" "$(sum "$BACK")"; echo "  on chain: juno_$1 $(listed "$1")"
}
if wants coin; then onchain coin --wasm-hash "$(get coinWasm.wasmHash)"; fi
if wants account; then onchain account --wasm-hash "$(get accountWasm.wasmHash)"; fi
if wants gifts; then onchain gifts --id "$(get gifts.contract)"; fi
if wants kol; then onchain kol --id "$(get kol.contract)"; fi
if wants factory; then onchain factory --id "$(get factory.contract)"; fi
if wants raise; then onchain raise --id "$(get launchpad.contract)"; fi

node "$ROOT/scripts/lib/write-deployment.mjs"
