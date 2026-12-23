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
upload() { run_tx "upload juno_$1 wasm" contract upload --wasm "$W/juno_$1.wasm" --source "$SRC" --network $NET; HASH="$TX_RESULT"; UP="$TX_HASH"; }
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

node "$ROOT/scripts/lib/write-deployment.mjs"
