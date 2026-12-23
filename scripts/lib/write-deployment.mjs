// Writes packages/sdk/src/deployment.ts from deployments/testnet.json.
import { readFileSync, writeFileSync } from "node:fs";

const at = (p) => new URL(`../../${p}`, import.meta.url);
const d = JSON.parse(readFileSync(at("deployments/testnet.json"), "utf8"));
// The ledger the factory was deployed in: none of its coins is older, so reading events starts there.
const tx = await fetch(`https://horizon-testnet.stellar.org/transactions/${d.factory.deployTx}`).then((r) => r.json());
if (!Number.isInteger(tx.ledger)) throw new Error("Horizon doesn't know the factory's deployment yet. Run this file again in a moment.");
const out = {
  beacon: d.beacon.contract, factory: d.factory.contract, factoryLedger: tx.ledger, gifts: d.gifts.contract, kol: d.kol.contract, launchpad: d.launchpad.contract,
  coinWasmHash: d.coinWasm.wasmHash, accountWasmHash: d.accountWasm.wasmHash,
};
writeFileSync(at("packages/sdk/src/deployment.ts"), `/** Written by scripts/deploy-testnet.sh from deployments/testnet.json, the one list of addresses. Don't edit it by hand. */
export const DEPLOYED = {
${Object.entries(out).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join("\n")}
};
`);
console.log("wrote packages/sdk/src/deployment.ts");
