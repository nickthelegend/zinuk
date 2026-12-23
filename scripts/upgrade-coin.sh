#!/usr/bin/env bash
# Uploads contracts/wasm/out/juno_coin.wasm to Stellar testnet and points the
# factory's new launches at it. Coins already launched keep the wasm they were
# deployed with (coin contracts have no upgrade function). Needs the factory
# admin identity, `juno-deployer` in the Stellar CLI. Both transactions go to
# deployments/testnet-runs.jsonl; deployments/testnet.json keeps the old hash
# under coinWasmV1.
set -euo pipefail
source "$(dirname "$0")/lib/tx.sh"
SRC="${ZINUK_DEPLOYER:-${JUNO_DEPLOYER:-juno-deployer}}"
FACTORY="$(node -p 'require(process.argv[1]).factory.contract' "$ROOT/deployments/testnet.json")"

run_tx "upload juno_coin wasm v2" contract upload --wasm "$ROOT/contracts/wasm/out/juno_coin.wasm" --source "$SRC" --network testnet
WASM="$TX_RESULT"; UPLOAD="$TX_HASH"
run_tx "factory set_coin_wasm v2" contract invoke --id "$FACTORY" --source "$SRC" --network testnet --send=yes -- set_coin_wasm --wasm "$WASM"
SET="$TX_HASH"

node -e '
const [f,wasm,upload,set]=process.argv.slice(1),fs=require("fs");
const d=JSON.parse(fs.readFileSync(f,"utf8"));
if(d.coinWasm.wasmHash!==wasm){d.coinWasmV1??=d.coinWasm;d.coinWasm={wasmHash:wasm,uploadTx:upload,setTx:set,since:new Date().toISOString()};}
fs.writeFileSync(f,JSON.stringify(d,null,2)+"\n");' "$ROOT/deployments/testnet.json" "$WASM" "$UPLOAD" "$SET"
echo "coin wasm $WASM is live for new launches"
