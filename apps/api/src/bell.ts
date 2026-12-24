/**
 * The bell: opens sealed bids whose owner has closed the tab. The browser hands
 * over amount, price and secret locked to a drand round shortly after bidding
 * ends (see the SDK's timelock.ts). Until drand signs that round nobody can read
 * the text, this server included. Then it is opened through `reveal`, which the
 * coin contract takes from anybody, and which refuses anything but the bid that
 * was sealed. The fees are paid by eight accounts of our own with friendbot
 * money, eight at a time, because 64 bids have to fit into a minute.
 */
import "./names.js";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Buffer } from "node:buffer";
import { Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { balances, bidBook, bidCommitment, bidOf, coinNow, drand, friendbot, keypairSigner, revealBid, TESTNET, timelock, windows, type Signer } from "@zinuk/sdk";
import { DATA } from "./env.js";
import { Refusal } from "./guard.js";
import { houseSecret } from "./house.js";

const { bellRound, bellTime, lockedTo, openLocked, textHash } = timelock;

/** What lies here for one bid. `text` is the only thing in it that isn't on the chain already, and it is locked. */
interface Held {
  coin: string;
  bidder: string;
  round: number;
  text: string;
  /** Unix seconds: when it can be opened, and until when. */
  at: number;
  until: number;
}
const FILE = join(DATA, "locked.json");
const MOST = 4000;
const held = new Map<string, Held>();
const name = (coin: string, bidder: string) => `${coin}:${bidder}`;
function save() {
  writeFileSync(FILE + ".part", JSON.stringify([...held.values()]), { mode: 0o600 });
  renameSync(FILE + ".part", FILE);
}

/** Takes a bidder's locked bid. `wallet` has signed the request, so nobody can put a text in somebody else's place. Says back which text lies here. */
export async function keepLocked(wallet: string, coin: string, text: unknown): Promise<{ kept: string; opensAt: number }> {
  const round = typeof text === "string" && text.length < 1200 ? lockedTo(text) : null;
  if (!round) throw new Refusal(400, "that isn't a locked bid");
  if (held.size >= MOST && !held.has(name(coin, wallet))) throw new Refusal(507, "This copy holds as many bids as it can. Keep the tab open and yours opens from there.");
  const v = await coinNow(coin);
  const { commitEnds, revealEnds } = windows(v);
  if (round !== bellRound(commitEnds)) throw new Refusal(400, "that bid is locked to another time than this launch");
  if (Date.now() / 1000 >= bellTime(commitEnds)) throw new Refusal(409, "The bids of this launch are being opened already.");
  const bid = await bidOf(coin, wallet);
  if (!bid) throw new Refusal(409, "There is no bid of this wallet on the coin yet.");
  held.set(name(coin, wallet), { coin, bidder: wallet, round, text: text as string, at: bellTime(commitEnds), until: revealEnds });
  save();
  return { kept: textHash(text as string), opensAt: bellTime(commitEnds) };
}
/** Which text lies here for a bid, by its hash. */
export const keptFor = (coin: string, bidder: string) => {
  const h = held.get(name(coin, bidder));
  return { kept: h ? textHash(h.text) : null };
};

/* ---------- the accounts that open ---------- */
interface Opener { address: string; kp: Keypair; signer: Signer }
let made: Opener[] | null = null;
function openers(): Opener[] {
  made ??= Array.from({ length: 8 }, (_, i) => {
    const kp = Keypair.fromRawEd25519Seed(createHash("sha256").update(houseSecret()).update(`zinuk-opener-${i}`).digest());
    return { address: kp.publicKey(), kp, signer: keypairSigner(kp) };
  });
  return made;
}
/** Under this much one of them is filled up. A `reveal` costs well under 1 XLM. */
const LOW = 500;
let purse: { ready: number; xlm: number; at: string | null } = { ready: 0, xlm: 0, at: null };
/** Friendbot fills an account once. After that a new one is made, filled, and merged into ours. */
async function fill(o: Opener) {
  const server = new Horizon.Server(TESTNET.horizonUrl);
  const b = await balances(o.address);
  if (!b.exists) return void (await friendbot(o.address));
  if (Number(b.xlm) >= LOW) return;
  const cup = Keypair.random();
  await friendbot(cup.publicKey());
  const tx = new TransactionBuilder(await server.loadAccount(cup.publicKey()), { fee: "10000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.accountMerge({ destination: o.address })).setTimeout(60).build();
  tx.sign(cup);
  await server.submitTransaction(tx);
}
export async function fillOpeners() {
  const left: number[] = [];
  for (const o of openers()) {
    try {
      await fill(o);
      left.push(Number((await balances(o.address)).xlm ?? 0));
    } catch (e) {
      console.error(`bell: an opener account could not be filled: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  purse = { ready: left.filter((x) => x > 5).length, xlm: Math.floor(left.reduce((a, b) => a + b, 0)), at: new Date().toISOString() };
}
export const bellInfo = () => ({ openers: purse.ready, xlm: purse.xlm, checkedAt: purse.at, waiting: held.size });

/* ---------- opening ---------- */
type Job = Held & { bid: timelock.OpenBid; tries: number };
const jobs: Job[] = [];
const busy = new Set<string>();
const ringing = new Set<string>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const done = (h: Held) => { if (held.get(name(h.coin, h.bidder))?.text === h.text) held.delete(name(h.coin, h.bidder)); };

/** Unlocks every bid of one launch and hands those that are still closed to the openers. */
async function ring(coin: string) {
  const mine = [...held.values()].filter((h) => h.coin === coin);
  const { round, until } = mine[0]!;
  let r: drand.DrandRound | null = null;
  while (!r) {
    r = await drand.fetchRound(round).catch(() => null);
    if (!r && Date.now() / 1000 > until) return;
    if (!r) await sleep(700);
  }
  const book = new Map((await bidBook(await coinNow(coin))).map((b) => [b.bidder, b]));
  let already = 0, bad = 0;
  for (const h of mine) {
    const there = book.get(h.bidder);
    const bid = await openLocked(h.text, r).catch(() => null);
    // The coin would refuse any other bid than the sealed one. Asking first costs nothing.
    if (!there || there.revealed) already++;
    else if (!bid || !Buffer.from(there.commitment).equals(bidCommitment(h.bidder, bid.amount, bid.maxPrice, bid.salt))) bad++;
    else { jobs.push({ ...h, bid, tries: 0 }); continue; }
    done(h);
  }
  save();
  console.log(`bell: ${coin} rang, ${mine.length} held, ${already} open already, ${bad} unreadable`);
  jobs.sort((a, b) => a.until - b.until);
  work();
}
function work() {
  for (const o of openers()) if (!busy.has(o.address)) {
    const job = jobs.shift();
    if (!job) return;
    busy.add(o.address);
    void open(o, job).finally(() => { busy.delete(o.address); work(); });
  }
}
async function open(o: Opener, job: Job) {
  try {
    if (Date.now() / 1000 < job.until) await revealBid(o.signer, job.coin, job.bidder, job.bid.amount, job.bid.maxPrice, job.bid.salt, 20_000);
    done(job);
  } catch (e) {
    const open = await bidOf(job.coin, job.bidder).then((b) => !!b?.revealed, () => false);
    if (!open && ++job.tries < 5 && Date.now() / 1000 < job.until) {
      await sleep(500);
      return void jobs.unshift(job);
    }
    if (!open) console.error(`bell: a bid on ${job.coin} did not open: ${(e as { code?: string }).code ?? (e as Error).name}`);
    done(job);
  }
  save();
}

/** Looks once a second for launches whose bell has rung, so a bell that rang while the server was down is heard after the start. */
export function startBell() {
  if (existsSync(FILE)) for (const h of JSON.parse(readFileSync(FILE, "utf8")) as Held[]) held.set(name(h.coin, h.bidder), h);
  void fillOpeners();
  setInterval(() => void fillOpeners(), 30 * 60_000).unref();
  setInterval(() => {
    const now = Date.now() / 1000;
    let gone = false;
    for (const [k, h] of held) if (h.until <= now) gone = held.delete(k) || gone;
    if (gone) save();
    for (const h of held.values()) if (h.at <= now && !ringing.has(h.coin)) {
      ringing.add(h.coin);
      ring(h.coin).catch((e) => { ringing.delete(h.coin); console.error(`bell: ${h.coin}: ${(e as Error).message.slice(0, 160)}`); });
    }
  }, 1000).unref();
}
