/**
 * One person, one opening, from the command line: makes a throwaway testnet
 * wallet, asks a running Zinuk API for a practice coin, seals a bid next to the
 * sample bidders, opens it, waits for the one price and collects the refund.
 * Prints every transaction. The web app does the same thing with a page.
 *
 *   pnpm start                 # in one terminal
 *   pnpm demo:opening          # in another
 */
import { Keypair } from "@stellar/stellar-sdk";
import {
  bidBook, bidOf, buyUsdc, claimRefund, coinBalance, coinNow, commitBid, escrowFor, explorer, friendbot, fromUnits, keypairSigner, ladder, revealBid, sealBid, windows, SAMPLES,
} from "../src/index.js";

const API = process.env.ZINUK_API ?? `http://localhost:${process.env.ZINUK_API_PORT ?? 8790}`;
const t0 = Date.now();
const say = (text: string, tx?: string | null) => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s  ${text}${tx ? `\n       ${explorer.tx(tx)}` : ""}`);
async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(API + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(`${path}: ${j.error ?? r.status}`);
  return j;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const kp = Keypair.random();
const me = keypairSigner(kp);
await friendbot(kp.publicKey());
const usdc = await buyUsdc(kp, "25");
say(`wallet ${kp.publicKey().slice(0, 6)}… has ${usdc.usdc} test USDC`, usdc.txHash);

const { moments } = await call<{ moments: { id: string; coin: string | null }[] }>("/api/moments");
const samples = moments.filter((m) => SAMPLES.coins.some((c) => c.coin === m.coin));
if (!samples.length) throw new Error(`The API at ${API} lists none of Zinuk's sample moments, so there is no clip to open.`);
const open = await call<{ coin: string; slug: string; txHash: string }>("/api/house/open", { moment: samples[Math.floor(Math.random() * samples.length)]!.id });
say(`$${open.slug} launched: 200 coins, sealed bids for 60 seconds`, open.txHash);

let v = await coinNow(open.coin);
const amount = 60;
const maxPrice = v.config.base_price * 5n;
const s = sealBid(kp.publicKey(), amount, maxPrice);
const c = await commitBid(me, open.coin, s.commitment, escrowFor(amount, maxPrice, v.config.escrow_lot));
say(`sealed my bid: ${amount} coins, up to ${Number(maxPrice) / 1e7} USDC each`, c.txHash);

await sleep(Math.max(0, windows(v).commitEnds * 1000 - Date.now() + 500));
const r = await revealBid(me, open.coin, kp.publicKey(), amount, maxPrice, s.salt, 40_000);
say("opened my bid", r.txHash);

while (!(v = await coinNow(open.coin)).state.settled) await sleep(2000);
const l = ladder(await bidBook(v), v.config.auction_units);
say(`settled at ${Number(v.state.clearing_price) / 1e7} USDC per coin`);
const { run } = await call<{ run: { steps: { who: string; text: string; txHash: string | null }[] } }>(`/api/house/run/${open.coin}`);
for (const x of run.steps) console.log(`       ${x.who} ${x.text}${x.txHash ? `  ${x.txHash}` : ""}`);
for (const row of l.rows) console.log(`       ${row.bidder.slice(0, 5)}…  ${String(row.amount).padStart(3)} at up to ${(Number(row.maxPrice) / 1e7).toFixed(4)}  ${row.result === "outbid" ? "outbid" : `won ${row.won}`}`);
if (l.price !== v.state.clearing_price) throw new Error(`the ladder says ${l.price}, the contract says ${v.state.clearing_price}`);

const back = await claimRefund(me, open.coin, kp.publicKey());
const mine = await bidOf(open.coin, kp.publicKey());
say(`I hold ${await coinBalance(open.coin, kp.publicKey())} coins, ${fromUnits(back.result, 7, 4)} USDC of ${fromUnits(mine!.escrow, 7, 4)} came back`, back.txHash);
console.log(`\n${explorer.contract(open.coin)}`);
