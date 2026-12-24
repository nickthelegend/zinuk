/**
 * The bell: opens sealed bids whose owner has closed the tab. The browser hands
 * over amount, price and secret locked to a drand round shortly after bidding
 * ends (see the SDK's timelock.ts). Until drand signs that round nobody can read
 * the text, this server included. Then it is opened through `reveal`, which the
 * coin contract takes from anybody, and which refuses anything but the bid that
 * was sealed. The fees are paid by eight accounts of our own with friendbot
 * money, eight at a time, because many bids have to fit into a minute.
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
/** The longest text we take (a locked bid has 621 signs), how many of one launch, of one wallet, and in all. */
const TEXT = 1000, PER_COIN = 64, PER_WALLET = 40, MOST = 4000;
const held = new Map<string, Held>();
const name = (coin: string, bidder: string) => `${coin}:${bidder}`;
const now = () => Date.now() / 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function save() {
  writeFileSync(FILE + ".part", JSON.stringify([...held.values()]), { mode: 0o600 });
  renameSync(FILE + ".part", FILE);
}

/** Seconds one account needs to open one bid: two ledgers. */
const EACH = 9;
/** A tab that says it opens its bid itself gets this long before we look again. */
const GRACE = 12;
/** Whether eight accounts get through all of these in time, worked out as if every tab wanted to open its own first. */
export function fits(all: Pick<Held, "at" | "until">[], accounts: number): boolean {
  if (accounts < 1) return false;
  const free = Array<number>(accounts).fill(0);
  for (const h of [...all].sort((a, b) => a.until - b.until)) {
    const i = free.indexOf(Math.min(...free));
    free[i] = Math.max(free[i]!, h.at + GRACE) + EACH;
    if (free[i]! > h.until) return false;
  }
  return true;
}

/** Takes a bidder's locked bid. `wallet` has signed the request, so nobody can put a text in somebody else's place. Says back which text lies here. */
export async function keepLocked(wallet: string, coin: string, text: unknown): Promise<{ kept: string; ready: boolean }> {
  const round = typeof text === "string" && text.length <= TEXT ? lockedTo(text) : null;
  if (!round) throw new Refusal(400, "that isn't a locked bid");
  const { commitEnds, revealEnds } = windows(await coinNow(coin));
  if (round !== bellRound(commitEnds)) throw new Refusal(400, "that bid is locked to another time than this launch");
  const h: Held = { coin, bidder: wallet, round, text: text as string, at: bellTime(commitEnds), until: revealEnds };
  if (now() >= h.at) throw new Refusal(409, "The bids of this launch are being opened already.");
  if (!(await bidOf(coin, wallet))) throw new Refusal(409, "There is no bid of this wallet on the coin yet.");
  const others = [...held.values()].filter((x) => x.coin !== coin || x.bidder !== wallet);
  if (others.length >= MOST || others.filter((x) => x.coin === coin).length >= PER_COIN || others.filter((x) => x.bidder === wallet).length >= PER_WALLET
    || !fits([...others.filter((x) => x.at < h.until && h.at < x.until), h], purse.ready)) throw new Refusal(507, "This copy holds as many bids as it can open in time. Keep the tab open and yours opens from there.");
  held.set(name(coin, wallet), h);
  save();
  return { kept: textHash(h.text), ready: await ready() };
}
/** Which text lies here for a bid, by its hash, and whether it would open if the bell rang now. */
export async function keptFor(coin: string, bidder: string) {
  const h = held.get(name(coin, bidder));
  return { kept: h ? textHash(h.text) : null, ready: await ready() };
}

/* ---------- could we open now? ---------- */
let clock = { at: 0, ok: false };
/** drand is on time when its newest round is at most 15 seconds old. Asked at most every 15 seconds, and only while somebody wants to know. */
async function onTime(): Promise<boolean> {
  if (now() - clock.at > 15) {
    const ok = await Promise.race([drand.fetchRound("latest").then((r) => drand.roundTime(r.round) > now() - 15, () => false), sleep(4000).then(() => false)]);
    clock = { at: now(), ok };
  }
  return clock.ok;
}
/** An account with money and a drand that is on time: without either no bid would open here, and the page has to say so before the bell. */
export const ready = async () => purse.ready > 0 && (await onTime());

/* ---------- the accounts that open ---------- */
interface Opener { address: string; signer: Signer }
let made: Opener[] | null = null;
function openers(): Opener[] {
  made ??= Array.from({ length: 8 }, (_, i) => {
    const kp = Keypair.fromRawEd25519Seed(createHash("sha256").update(houseSecret()).update(`zinuk-opener-${i}`).digest());
    return { address: kp.publicKey(), signer: keypairSigner(kp) };
  });
  return made;
}
/** Under this much one of them is filled up. Opening a bid costs 0.0006 XLM. */
const LOW = 500;
let purse: { ready: number; xlm: number; at: string | null } = { ready: 0, xlm: 0, at: null };
/** Friendbot fills an account once. After that a new one is made, filled, and merged into ours. */
async function fill(o: Opener) {
  const b = await balances(o.address);
  if (!b.exists) return void (await friendbot(o.address));
  if (Number(b.xlm) >= LOW) return;
  const cup = Keypair.random(), horizon = new Horizon.Server(TESTNET.horizonUrl);
  await friendbot(cup.publicKey());
  const tx = new TransactionBuilder(await horizon.loadAccount(cup.publicKey()), { fee: "10000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.accountMerge({ destination: o.address })).setTimeout(60).build();
  tx.sign(cup);
  await horizon.submitTransaction(tx);
}
export async function fillOpeners() {
  const left = await Promise.all(openers().map(async (o) => {
    try {
      await fill(o);
      return Number((await balances(o.address)).xlm ?? 0);
    } catch (e) {
      console.error(`bell: an account that opens bids could not be filled: ${(e as Error).message.slice(0, 160)}`);
      return 0;
    }
  }));
  purse = { ready: left.filter((x) => x > 5).length, xlm: Math.floor(left.reduce((a, b) => a + b, 0)), at: new Date().toISOString() };
}
export const bellInfo = () => ({ accounts: purse.ready, xlm: purse.xlm, checkedAt: purse.at, waiting: held.size });

/* ---------- opening ---------- */
type Job = Held & { bid: timelock.OpenBid; tries: number; after: number };
const jobs: Job[] = [];
const busy = new Set<string>();
const ringing = new Set<string>();
/** Bids whose own tab is opening them right now, and until when we leave them to it. */
const theirs = new Map<string, number>();
const done = (h: Held) => {
  const k = name(h.coin, h.bidder);
  theirs.delete(k);
  if (held.get(k)?.text === h.text) held.delete(k);
};
/**
 * A tab asks before it opens its own bid, so that both don't send it at the same
 * moment and one of them pays for nothing. Whoever comes first does it. A tab
 * gets one turn of 12 seconds, never longer than 12 seconds past the bell.
 */
export function mayOpen(coin: string, bidder: string): { yours: boolean } {
  const k = name(coin, bidder), h = held.get(k);
  if (!h) return { yours: true };
  if (theirs.has(k)) return { yours: theirs.get(k)! > now() };
  if (now() >= h.at && ringing.has(coin)) return { yours: false };
  theirs.set(k, Math.min(now(), h.at) + GRACE);
  return { yours: true };
}

/** tlock-js prints every drand signature it uses. They are public, but sixty of them hide what the log is for. */
const print = console.log.bind(console);
console.log = (...a: unknown[]) => { if (!(typeof a[0] === "string" && a[0].startsWith("beacon received:"))) print(...a); };

/** Unlocks every bid of one launch and hands those that are still closed to the accounts. */
async function ring(coin: string) {
  const mine = [...held.values()].filter((h) => h.coin === coin);
  const { round, until } = mine[0]!;
  let r: drand.DrandRound | null = null;
  while (!r) {
    r = await drand.fetchRound(round).catch(() => null);
    if (!r && now() > until) return;
    if (!r) await sleep(700);
  }
  const view = await coinNow(coin), { auction_units, base_price } = view.config;
  const book = new Map((await bidBook(view)).map((b) => [b.bidder, b]));
  let already = 0, bad = 0;
  for (const h of mine) {
    const there = book.get(h.bidder);
    const bid = there && !there.revealed ? await openLocked(h.text, r).catch(() => null) : null;
    // What the coin would refuse for good is sorted out here. Whatever goes wrong after this is worth another try.
    if (!there || there.revealed) already++;
    else if (!bid || !Buffer.from(there.commitment).equals(bidCommitment(h.bidder, bid.amount, bid.maxPrice, bid.salt))
      || bid.amount < 1 || bid.amount > auction_units || bid.maxPrice < base_price || BigInt(bid.amount) * bid.maxPrice > there.escrow) bad++;
    else { jobs.push({ ...h, bid, tries: 0, after: 0 }); work(); continue; }
    done(h);
  }
  save();
  console.log(`bell: ${coin} rang: ${mine.length} held, ${already} open already, ${bad} unreadable`);
}
/** Gives every free account the most urgent bid that isn't in its own tab's hands. */
function work() {
  for (const o of openers()) {
    if (busy.has(o.address)) continue;
    const free = jobs.filter((j) => Math.max(j.after, theirs.get(name(j.coin, j.bidder)) ?? 0) <= now()).sort((a, b) => a.until - b.until)[0];
    if (!free) return;
    jobs.splice(jobs.indexOf(free), 1);
    busy.add(o.address);
    void open(o, free).finally(() => { busy.delete(o.address); work(); });
  }
}
/** Tries until the bid is open or its time is over: testnet may be out of reach for a while right at the bell. */
async function open(o: Opener, job: Job) {
  const isOpen = () => bidOf(job.coin, job.bidder).then((b) => !!b?.revealed, () => false);
  try {
    if (now() < job.until) await revealBid(o.signer, job.coin, job.bidder, job.bid.amount, job.bid.maxPrice, job.bid.salt, 20_000);
  } catch (e) {
    if (!(await isOpen())) {
      if (now() < job.until) {
        job.after = now() + Math.min(5, 0.5 * 2 ** job.tries++);
        jobs.push(job);
        return;
      }
      console.error(`bell: a bid on ${job.coin} did not open: ${(e as { code?: string }).code ?? (e as Error).name}`);
    }
  }
  done(job);
  save();
  if (![...held.values()].some((h) => h.coin === job.coin)) console.log(`bell: ${job.coin} is through, ${Math.round(now() - job.at)} s after the bell`);
}

/** Looks once a second for launches whose bell has rung, so a bell that rang while the server was down is heard after the start. */
export function startBell() {
  if (existsSync(FILE)) for (const h of JSON.parse(readFileSync(FILE, "utf8")) as Held[]) held.set(name(h.coin, h.bidder), h);
  void fillOpeners();
  setInterval(() => void fillOpeners(), 30 * 60_000).unref();
  setInterval(() => {
    let gone = false;
    for (const h of held.values()) if (h.until <= now()) { done(h); gone = true; }
    if (gone) save();
    for (const h of held.values()) if (h.at <= now() && !ringing.has(h.coin)) {
      ringing.add(h.coin);
      ring(h.coin).catch((e) => { ringing.delete(h.coin); console.error(`bell: ${h.coin}: ${(e as Error).message.slice(0, 160)}`); });
    }
    for (const c of ringing) if (![...held.values()].some((h) => h.coin === c)) ringing.delete(c);
    work();
  }, 1000).unref();
}
