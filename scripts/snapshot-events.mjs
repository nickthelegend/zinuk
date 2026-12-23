/**
 * Saves the API's event index as fixtures/api-seed/events.json. Testnet RPC
 * keeps events for about a week, so a clone made later starts from this file and
 * adds what is still on the network.
 *
 *   node scripts/snapshot-events.mjs http://localhost:8790
 */
import { readFileSync, writeFileSync } from "node:fs";

const base = process.argv[2];
if (!base) throw new Error("usage: node scripts/snapshot-events.mjs <API address>");
const r = await fetch(`${base}/api/market`);
if (!r.ok) throw new Error(`${base}/api/market answered ${r.status}`);
const { syncedLedger, coins, events } = await r.json();
const { factory } = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"));
const out = new URL("../fixtures/api-seed/events.json", import.meta.url);
writeFileSync(out, `${JSON.stringify({ factory: factory.contract, cursor: syncedLedger, coins, events })}\n`);
console.log(`${coins.length} coins and ${events.length} events up to ledger ${syncedLedger}`);
