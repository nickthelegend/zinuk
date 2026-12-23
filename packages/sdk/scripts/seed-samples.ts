/**
 * Launches Zinuk's labelled sample moments on testnet and writes them where a
 * clean clone finds them. Five accounts we run (keys in .secrets/samples.json,
 * gitignored) each post a clip or two; the others seal bids, open them, settle,
 * claim and trade. Every account carries a `juno.sample` data entry on chain,
 * and every step is kept with its transaction in deployments/samples.json.
 *
 *   tsx scripts/seed-samples.ts <folder with the clips>
 *
 * Safe to run again: a sample already in deployments/samples.json is skipped.
 */
import { createHash, randomInt } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  bidBook, buy, claimRefund, coinBalance, coinNow, commitBid, escrowFor, fromUnits, ladder, launchMoment, quoteBuy, quoteSell, revealBid, sealBid, sell, settle, windows, type Animal,
} from "../src/index.js";
import { cast, inTurn, prepare, root, type Member } from "./lib/cast.js";

const from = process.argv[2];
if (!from) throw new Error("usage: tsx scripts/seed-samples.ts <folder with the clips>");
const OUT = join(root, "deployments/samples.json");
const SEED = join(root, "fixtures/api-seed");

const SAMPLES = [
  { file: "sea", slug: "DAWNSWIM", title: "First swim of the day", caption: "Water's cold for exactly one minute.", summary: "Low waves at sunrise, filmed from the water, with three birds crossing the sky.", tags: ["sea", "sunrise", "swim"], by: 4, seconds: 7 },
  { file: "roofs", slug: "MOONRISE", title: "Moon over the tin roofs", caption: "Came out to get the laundry. Stayed an hour.", summary: "A huge orange moon rises behind a hillside of small houses with lit windows.", tags: ["moon", "night", "home"], by: 2, seconds: 6 },
  { file: "bus", slug: "BUSWINDOW", title: "Rain on the last bus home", caption: "Best seat is the one by the fogged-up window.", summary: "City lights blur behind raindrops running down a bus window at night.", tags: ["rain", "city", "night"], by: 1, seconds: 7 },
  { file: "boats", slug: "PAPERBOATS", title: "Paper boat race", caption: "Red had the inside line. Yellow never recovered.", summary: "Three paper boats ride the rainwater down a street gutter.", tags: ["rain", "race", "paper"], by: 3, seconds: 6 },
  { file: "lanterns", slug: "LANTERNS", title: "Lantern night on the river", caption: "Everyone let go at the same time.", summary: "Paper lanterns rise over a dark river while one floats past on the water.", tags: ["lanterns", "river", "festival"], by: 0, seconds: 7 },
  { file: "puddle", slug: "PUDDLEDOG", title: "He waited until I was close", caption: "Every single drop of that puddle.", summary: "A wet dog shakes itself dry in a puddle at sunset.", tags: ["dog", "rain", "sunset"], by: 1, seconds: 6 },
  { file: "wok", slug: "WOKFIRE", title: "Night market wok toss", caption: "One pan, one flame, forty plates an hour.", summary: "Noodles fly out of a flaming wok at a night market stall.", tags: ["food", "fire", "market"], by: 3, seconds: 6 },
  { file: "toast", slug: "TOASTCAT", title: "The cat stole my toast", caption: "He looked me in the eye the whole time.", summary: "An orange cat stands at the breakfast table with a slice of toast in its mouth.", tags: ["cat", "breakfast", "crime"], by: 0, seconds: 6 },
];
/** Three at a time, so an account's queue never outlasts a bidding window. */
const BATCH = 3;
const WINDOW = 90;

interface Step { at: string; who: string; did: string; tx: string }
interface Sample { slug: string; coin: string; title: string; author: string; mediaHash: string; clearingPrice: string; steps: Step[] }
interface File { note: string; accounts: { address: string; name: string; animal: Animal }[]; coins: Sample[] }

const file: File = existsSync(OUT)
  ? (JSON.parse(readFileSync(OUT, "utf8")) as File)
  : { note: "Sample accounts and coins run by Zinuk on Stellar testnet. They are not users.", accounts: cast.map(({ address, name, animal }) => ({ address, name, animal })), coins: [] };
const save = () => writeFileSync(OUT, JSON.stringify(file, null, 2) + "\n");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usd = (v: bigint) => fromUnits(v, 7, 4);

async function run(s: (typeof SAMPLES)[number]) {
  const clip = join(from!, `${s.file}.mp4`);
  const hash = createHash("sha256").update(readFileSync(clip)).digest("hex");
  const poster = join(from!, `${s.file}.poster.jpg`);
  const posterHash = createHash("sha256").update(readFileSync(poster)).digest("hex");
  mkdirSync(join(SEED, "media"), { recursive: true });
  copyFileSync(clip, join(SEED, "media", `${hash}.mp4`));
  copyFileSync(poster, join(SEED, "media", `${posterHash}.jpg`));

  const author = cast[s.by]!;
  const steps: Step[] = [];
  const log = (m: Member, did: string, tx: string) => {
    steps.push({ at: new Date().toISOString(), who: m.name, did, tx });
    console.log(`  $${s.slug} ${m.name} ${did}`);
  };
  const launched = await inTurn(author, () => launchMoment(author.signer, { slug: s.slug, title: s.title, media: `/media/${hash}.mp4`, media_hash: Buffer.from(hash, "hex"), kind: 0 }, WINDOW, WINDOW));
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
  if (l.price !== v.state.clearing_price) throw new Error(`${s.slug}: ladder ${l.price} vs contract ${v.state.clearing_price}`);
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
        const quote = await quoteBuy(coin, q);
        log(m, `bought ${q}`, (await buy(m.signer, coin, q, (quote * 105n) / 100n)).txHash);
      }
    });
  }
  file.coins.push({ slug: s.slug, coin, title: s.title, author: author.address, mediaHash: hash, clearingPrice: v.state.clearing_price.toString(), steps });
  save();
  const momentsFile = join(SEED, "moments.json");
  const moments = JSON.parse(readFileSync(momentsFile, "utf8")) as { id: string }[];
  const id = hash.slice(0, 16);
  moments.unshift({
    id, mediaHash: hash, mime: "video/mp4", bytes: statSync(clip).size, seconds: s.seconds, dual: false, author: author.address, note: "Sample made by Juno", title: s.title, caption: s.caption,
    summary: s.summary, tags: s.tags, ticker: s.slug, createdAt: steps[0]!.at, coin, tipKey: id, poster: `/media/${posterHash}.jpg`,
  } as { id: string });
  writeFileSync(momentsFile, JSON.stringify(moments, null, 1));
}

console.log("funding and labelling the sample accounts…");
await Promise.all(cast.map((m) => inTurn(m, () => prepare(m))));
const todo = SAMPLES.filter((s) => !file.coins.some((c) => c.slug === s.slug));
const failed: string[] = [];
for (let i = 0; i < todo.length; i += BATCH) {
  const results = await Promise.allSettled(todo.slice(i, i + BATCH).map(run));
  results.forEach((r, j) => r.status === "rejected" && failed.push(`${todo[i + j]!.slug}: ${(r.reason as Error).message}`));
}
// Newest first, in the order above.
const order = (slug: string) => SAMPLES.findIndex((s) => s.slug === slug);
file.coins.sort((a, b) => order(a.slug) - order(b.slug));
save();
const momentsFile = join(SEED, "moments.json");
const rank = (m: { ticker: string }) => (order(m.ticker) < 0 ? -1 : order(m.ticker));
const moments = (JSON.parse(readFileSync(momentsFile, "utf8")) as { ticker: string; createdAt: string }[]).sort((a, b) => rank(b) - rank(a) || b.createdAt.localeCompare(a.createdAt));
writeFileSync(momentsFile, JSON.stringify(moments, null, 1));
const accounts = file.accounts.map((a) => `    { address: "${a.address}", name: "${a.name}", animal: "${a.animal}" },`).join("\n");
const coins = file.coins.map((c) => `    { slug: "${c.slug}", coin: "${c.coin}" },`).join("\n");
const ts = join(root, "packages/sdk/src/samples.ts");
writeFileSync(ts, readFileSync(ts, "utf8").replace(/accounts: \[[\s\S]*?\],\s*coins: \[[\s\S]*?\],\s*raises/, `\n  accounts: [\n${accounts}\n  ],\n  coins: [\n${coins}\n  ],\n  raises`));
if (failed.length) {
  console.error(`failed:\n  ${failed.join("\n  ")}`);
  process.exitCode = 1;
}
console.log(`${file.coins.length} samples in deployments/samples.json`);
