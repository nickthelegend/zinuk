/**
 * Launches Zinuk's labelled sample moments on testnet, from the clips and words
 * in fixtures/api-seed. Five accounts we run (keys in .secrets/samples.json,
 * gitignored) each own a clip or two; the others seal bids, open them, settle,
 * claim and trade. Every account carries a `juno.sample` data entry on chain,
 * and every step is kept with its transaction in deployments/samples.json.
 *
 *   pnpm seed          coins, raises and tips, one after another
 *
 * Safe to run again: a sample that already has a coin from today's factory is
 * skipped. With a new factory they are all launched anew.
 */
import { randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  TESTNET, bidBook, buy, claimRefund, coinBalance, coinNow, commitBid, escrowFor, fromUnits, ladder, launchMoment, quoteBuy, quoteSell, revealBid, sealBid, sell, settle, windows, type Animal,
} from "../src/index.js";
import { cast, inTurn, prepare, root, samplesFile, type Member, type Step } from "./lib/cast.js";

const MOMENTS = join(root, "fixtures/api-seed/moments.json");
interface Moment { id: string; mediaHash: string; author: string; title: string; ticker: string; createdAt: string; coin: string; factory?: string; note: string }
/** Newest first. */
const moments = JSON.parse(readFileSync(MOMENTS, "utf8")) as Moment[];
/** Three at a time, so an account's queue never outlasts a bidding window. */
const BATCH = 3;
const WINDOW = 90;

const file = samplesFile();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usd = (v: bigint) => fromUnits(v, 7, 4);

async function run(s: Moment) {
  const author = cast.find((c) => c.address === s.author);
  if (!author) throw new Error("its author isn't one of the sample accounts");
  const steps: Step[] = [];
  const log = (m: Member, did: string, tx: string) => {
    steps.push({ at: new Date().toISOString(), who: m.name, did, tx });
    console.log(`  $${s.ticker} ${m.name} ${did}`);
  };
  const launched = await inTurn(author, () => launchMoment(author.signer, { slug: s.ticker, title: s.title, media: `/media/${s.mediaHash}.mp4`, media_hash: Buffer.from(s.mediaHash, "hex"), kind: 0 }, WINDOW, WINDOW));
  const coin = launched.result;
  log(author, "launched the coin", launched.txHash);
  let v = await coinNow(coin);
  const bidders = cast.filter((m) => m !== author);
  const bids = await Promise.all(
    bidders.map(async (m) => {
      const amount = randomInt(8, 20) * 5;
      const max = (v.config.base_price * BigInt(randomInt(14, 65))) / 10n;
      const b = sealBid(m.address, amount, max);
      const r = await inTurn(m, () => commitBid(m.signer, coin, b.commitment, escrowFor(amount, max, v.config.escrow_lot)));
      log(m, "sealed a bid", r.txHash);
      return { m, b };
    }),
  );
  await sleep(Math.max(0, windows(v).commitEnds * 1000 - Date.now() + 1000));
  await Promise.all(
    bids.map(async ({ m, b }) => {
      const r = await inTurn(m, () => revealBid(m.signer, coin, m.address, b.amount, b.maxPrice, b.salt, 40_000));
      log(m, `opened: ${b.amount} coins, up to ${usd(b.maxPrice)} USDC each`, r.txHash);
    }),
  );
  const st = await inTurn(author, () => settle(author.signer, coin, 60_000));
  v = await coinNow(coin);
  const l = ladder(await bidBook(v), v.config.auction_units);
  if (l.price !== v.state.clearing_price) throw new Error(`${s.ticker}: ladder ${l.price} vs contract ${v.state.clearing_price}`);
  log(author, `settled at ${usd(v.state.clearing_price)} USDC`, st.txHash);
  await Promise.all(bids.map(async ({ m }) => log(m, "took its refund", (await inTurn(m, () => claimRefund(m.signer, coin, m.address))).txHash)));
  // A few trades on the curve, one after another so each quote is current.
  const n = randomInt(3, 7);
  for (let i = 0; i < n; i++) {
    const m = cast[randomInt(cast.length)]!;
    await inTurn(m, async () => {
      // The curve only buys back coins it has sold; coins won in the opening redeem at the floor.
      const have = Math.min(Number(await coinBalance(coin, m.address)), (await coinNow(coin)).state.curve_sold);
      if (have > 20 && randomInt(3) === 0) {
        const q = randomInt(2, 5) * 5;
        const quote = await quoteSell(coin, q);
        log(m, `sold ${q}`, (await sell(m.signer, coin, q, (quote * 95n) / 100n)).txHash);
      } else {
        const q = randomInt(2, 13) * 5;
        const { total: quote } = await quoteBuy(coin, q);
        log(m, `bought ${q}`, (await buy(m.signer, coin, q, (quote * 105n) / 100n)).txHash);
      }
    });
  }
  file.coins.push({ slug: s.ticker, coin, title: s.title, author: s.author, mediaHash: s.mediaHash, clearingPrice: v.state.clearing_price.toString(), steps });
  Object.assign(s, { coin, factory: TESTNET.factory, createdAt: steps[0]!.at });
  save();
}
function save() {
  const order = (slug: string) => moments.findIndex((m) => m.ticker === slug);
  file.coins.sort((a, b) => order(b.slug) - order(a.slug));
  file.save();
  writeFileSync(MOMENTS, JSON.stringify(moments, null, 1));
  const ts = join(root, "packages/sdk/src/samples.ts");
  const coins = file.coins.map((c) => `    { slug: "${c.slug}", coin: "${c.coin}" },\n`).join("");
  writeFileSync(ts, readFileSync(ts, "utf8").replace(/coins: \[[\s\S]*?\],\s*raises/, `coins: [\n${coins}  ],\n  raises`));
}

console.log("funding and labelling the sample accounts…");
await Promise.all(cast.map((m) => inTurn(m, () => prepare(m))));
// Oldest first, so the page shows them in the order of the file.
const todo = moments.filter((m) => m.note === "Sample made by Zinuk" && !file.coins.some((c) => c.slug === m.ticker)).reverse();
const failed: string[] = [];
for (let i = 0; i < todo.length; i += BATCH) {
  const group = todo.slice(i, i + BATCH);
  const results = await Promise.allSettled(group.map(run));
  results.forEach((r, j) => r.status === "rejected" && failed.push(`${group[j]!.ticker}: ${(r.reason as Error).message}`));
}
if (failed.length) {
  console.error(`failed:\n  ${failed.join("\n  ")}`);
  process.exitCode = 1;
}
console.log(`${file.coins.length} samples in deployments/samples.json`);
