/**
 * Reads live state from every deployed Zinuk contract on Stellar testnet, so a
 * judge can see they exist and hold the runs in the README. Read-only.
 *   pnpm --filter @zinuk/sdk exec tsx --conditions=source scripts/check-contracts.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { TESTNET, boundTo, coinView, factory, getGift, getRaise, gifts, raiseCount, recentCoins, RAISE_STATUS } from "../src/index.js";

const fail = (m: string) => {
  console.error(`FAIL ${m}`);
  process.exitCode = 1;
};
const f = await factory();
const coins = await f.read<number>("count");
console.log(`factory   ${TESTNET.factory}  ${coins} coins launched`);
if (coins < 1) fail("factory has no coins");
const [latest] = await recentCoins(1);
if (latest) {
  const v = await coinView(latest.coin);
  console.log(`  latest  ${latest.coin}  ${v.meta.title} · ${v.phase}`);
}
const next = await (await gifts()).read<bigint>("next_id");
console.log(`gifts     ${TESTNET.gifts}  ${Number(next) - 1} gifts sent`);
const g1 = await getGift(1n);
if (!g1) fail("gift #1 missing");
else console.log(`  gift #1 ${Number(g1.amount) / 1e7} USDC · ${g1.status === 1 ? "claimed" : `status ${g1.status}`}`);
// The two biggest transactions Zinuk can ask for: every place taken, by scripts/full-house.ts.
const houseFile = new URL("../../../deployments/full-house.json", import.meta.url);
const house = existsSync(houseFile) ? (JSON.parse(readFileSync(houseFile, "utf8")) as { coin?: { coin: string; bidders: number }; raise?: { raise: number; investors: number } }) : {};
if (!house.coin) fail("no full opening recorded");
else {
  const { state } = await coinView(house.coin.coin);
  console.log(`  full house  ${house.coin.coin}  ${state.bids} bids, ${state.settled ? "settled" : "not settled"}`);
  if (!state.settled || state.bids !== house.coin.bidders) fail("the full opening is not settled");
}
const n = await raiseCount();
console.log(`launchpad ${TESTNET.launchpad}  ${n} raises`);
const r1 = house.raise ? await getRaise(house.raise.raise) : null;
if (!r1) fail("no full raise recorded");
else {
  console.log(`  raise #${r1.id} ${r1.params.name} · ${r1.investors} investors · ${RAISE_STATUS[r1.status]}`);
  if (r1.status !== 4) fail("the full raise is not launched");
}
const bound = await boundTo("did:plc:75mfks2lqzzmym2fbpdoelq2");
console.log(`kol       ${TESTNET.kol}  test DID bound to ${bound ?? "nobody"}`);
if (!bound) fail("kol test DID not bound");
console.log(`beacon    ${TESTNET.beacon}  (Lathra drand quicknet beacon, reused)`);
if (!process.exitCode) console.log("\nall deployed contracts answered");
