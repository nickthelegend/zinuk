#!/usr/bin/env bash
# Builds and deploys Zinuk's contracts to Stellar testnet and writes
# deployments/testnet.json. Every transaction is also appended to
# deployments/testnet-runs.jsonl. Needs a funded identity (default
# juno-deployer: `stellar keys generate juno-deployer --network testnet --fund`).
set -euo pipefail
source "$(dirname "$0")/lib/tx.sh"
SRC="${ZINUK_DEPLOYER:-${JUNO_DEPLOYER:-juno-deployer}}"
NET=testnet
W="$ROOT/contracts/wasm/out"
USDC_SAC=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
USDC_ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
BEACON=CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7

bash "$ROOT/scripts/build-contracts.sh" >/dev/null 2>&1
ADMIN="$(stellar keys address "$SRC" 2>/dev/null)"

WJSON="{"; UJSON="{"
for p in coin factory gifts kol raise account; do
  run_tx "upload juno_$p wasm" contract upload --wasm "$W/juno_$p.wasm" --source "$SRC" --network $NET
  eval "WASM_$p=$TX_RESULT"
  WJSON="$WJSON\"$p\":\"$TX_RESULT\","; UJSON="$UJSON\"$p\":\"$TX_HASH\","
done
WJSON="${WJSON%,}}"; UJSON="${UJSON%,}}"

SETTINGS=$(printf '{"admin":"%s","coin_wasm":"%s","quote":"%s","auction_units":200,"curve_units":800,"base_price":"10000","escrow_lot":"1000000","max_bids":64,"min_window":60,"max_window":604800}' "$ADMIN" "$WASM_coin" "$USDC_SAC")
run_tx "deploy factory" contract deploy --wasm-hash "$WASM_factory" --source "$SRC" --network $NET --alias juno-factory -- --settings "$SETTINGS"
FACTORY="$TX_RESULT"; FACTORY_TX="$TX_HASH"
run_tx "deploy gifts" contract deploy --wasm-hash "$WASM_gifts" --source "$SRC" --network $NET --alias juno-gifts
GIFTS="$TX_RESULT"; GIFTS_TX="$TX_HASH"
run_tx "deploy kol" contract deploy --wasm-hash "$WASM_kol" --source "$SRC" --network $NET --alias juno-kol
KOL="$TX_RESULT"; KOL_TX="$TX_HASH"
run_tx "deploy launchpad" contract deploy --wasm-hash "$WASM_raise" --source "$SRC" --network $NET --alias juno-launchpad -- --beacon "$BEACON"
LAUNCHPAD="$TX_RESULT"; LAUNCHPAD_TX="$TX_HASH"

node -e '
const a=process.argv.slice(1);const [f,admin,usdc,issuer,beacon]=a;
const w=JSON.parse(a[5]),u=JSON.parse(a[6]);
const c=(id,tx,p)=>({contract:id,wasmHash:w[p],uploadTx:u[p],deployTx:tx});
const out={network:"testnet",rpc:"https://soroban-testnet.stellar.org",horizon:"https://horizon-testnet.stellar.org",
 passphrase:"Test SDF Network ; September 2015",deployedAt:new Date().toISOString(),admin,
 usdc:{sac:usdc,issuer},beacon:{contract:beacon,note:"Lathra drand quicknet beacon (projects/lathra), reused"},
 factory:c(a[7],a[8],"factory"),coinWasm:{wasmHash:w.coin,uploadTx:u.coin},
 gifts:c(a[9],a[10],"gifts"),kol:c(a[11],a[12],"kol"),launchpad:c(a[13],a[14],"raise"),
 accountWasm:{wasmHash:w.account,uploadTx:u.account}};
require("fs").writeFileSync(f,JSON.stringify(out,null,2)+"\n");' \
 "$ROOT/deployments/testnet.json" "$ADMIN" "$USDC_SAC" "$USDC_ISSUER" "$BEACON" \
 "$WJSON" "$UJSON" \
 "$FACTORY" "$FACTORY_TX" "$GIFTS" "$GIFTS_TX" "$KOL" "$KOL_TX" "$LAUNCHPAD" "$LAUNCHPAD_TX"
echo "wrote deployments/testnet.json"
