/**
 * Reads live state from every deployed Zinuk contract on Stellar testnet, so a
 * judge can see they exist and hold the runs in the README. Read-only.
 *   pnpm --filter @zinuk/sdk exec tsx --conditions=source scripts/check-contracts.ts
 */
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
const n = await raiseCount();
console.log(`launchpad ${TESTNET.launchpad}  ${n} raises`);
const r1 = await getRaise(1);
if (!r1) fail("raise #1 missing");
else console.log(`  raise #1 ${r1.params.name} · ${RAISE_STATUS[r1.status]}`);
const bound = await boundTo("did:plc:75mfks2lqzzmym2fbpdoelq2");
console.log(`kol       ${TESTNET.kol}  test DID bound to ${bound ?? "nobody"}`);
if (!bound) fail("kol test DID not bound");
console.log(`beacon    ${TESTNET.beacon}  (Lathra drand quicknet beacon, reused)`);
if (!process.exitCode) console.log("\nall deployed contracts answered");
