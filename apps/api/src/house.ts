/**
 * The house: testnet accounts this API runs so one person can go through a
 * whole sealed-bid opening alone. They come in casts of five: one launches a
 * practice coin, four place real sealed bids, open them, and settle. Every
 * step is a transaction on Stellar testnet. The accounts are ours, not users:
 * each carries a `juno.sample` data entry on chain and every screen labels them.
 * ZINUK_CASTS says how many casts there are; one is enough for a few people.
 *
 * Amounts and prices are drawn at random for each opening, and the house bids
 * under the same rules as anyone: its bids are hashes until the reveal and it
 * cannot read yours.
 *
 * Keys come from ZINUK_HOUSE_SECRET or .secrets/house.json (gitignored), made
 * and friendbot-funded on first start. Openings and the secrets of the house's
 * own bids are kept in the data folder, so a restart picks them up again.
 */
import "./names.js";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  BusyError, SAMPLE_DATA_KEY, SAMPLE_DATA_VALUE, TESTNET, balances, bidCommitment, bidOf, buyUsdc, claimRefund, coinNow, commitBid, escrowFor, friendbot, horizonFor, keypairSigner,
  launchMoment, practiceSlug, revealBid, sealBid, settle, windows, withdrawEarnings, type Animal, type CoinView, type SampleAccount, type Signer,
} from "@zinuk/sdk";
import { DATA, ROOT } from "./env.js";
import { EXT, type Moment } from "./store.js";

const CAST: { name: string; animal: Animal }[] = [
  { name: "Cat", animal: "cat" },
  { name: "Fox", animal: "fox" },
  { name: "Bunny", animal: "bunny" },
  { name: "Duck", animal: "duck" },
  { name: "Owl", animal: "owl" },
];
export const WINDOW_SECS = 60;
/** Bidding is open this much longer, so that the first bot can be in before anybody, at nobody's cost. */
const HEAD_START = 7;
/** An account sends one transaction at a time, about 5 seconds each, so a cast can keep this many openings on time. */
const PER_CAST = 3;
const CASTS = Math.max(1, Math.min(6, Number(process.env.ZINUK_CASTS || 1)));

export interface Member extends SampleAccount {
  kp: Keypair;
  signer: Signer;
}
export interface RunStep {
  at: string;
  kind: "launch" | "bid" | "reveal" | "settle" | "refund" | "error";
  who: string;
  text: string;
  txHash: string | null;
}
export interface Run {
  coin: string;
  slug: string;
  practice: boolean;
  startedAt: string;
  steps: RunStep[];
  done: boolean;
}
/** What the server alone knows of an opening: who plays in it, and the secrets of their sealed bids. */
interface Kept extends Run {
  cast: number;
  endsAt: number;
  bids: Record<string, { amount: number; maxPrice: string; salt: string }>;
}

/** The one seed every account of ours is made from. */
export function houseSecret(): Buffer {
  const env = process.env.ZINUK_HOUSE_SECRET;
  if (env) return createHash("sha256").update(env).digest();
  const dir = join(ROOT, ".secrets");
  const file = join(dir, "house.json");
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ seed: randomBytes(32).toString("hex") }), { mode: 0o600 });
  }
  return Buffer.from((JSON.parse(readFileSync(file, "utf8")) as { seed: string }).seed, "hex");
}

/** An account of ours, always the same one for the same key. */
export function member(name: string, animal: Animal, key: string): Member {
  const kp = Keypair.fromRawEd25519Seed(createHash("sha256").update(houseSecret()).update(key).digest());
  return { name, animal, address: kp.publicKey(), kp, signer: keypairSigner(kp) };
}
let casts: Member[][] | null = null;
function allCasts(): Member[][] {
  if (casts) return casts;
  casts = Array.from({ length: CASTS }, (_, n) => CAST.map((c, i) => member(c.name, c.animal, `juno-house-${n * CAST.length + i}`)));
  return casts;
}

/** One transaction at a time per account: two at once would share a sequence number. */
const tails = new Map<string, Promise<unknown>>();
export function inTurn<T>(m: Member, run: () => Promise<T>): Promise<T> {
  const next = (tails.get(m.address) ?? Promise.resolve()).then(run, run);
  tails.set(m.address, next.catch(() => undefined));
  return next;
}

async function label(m: Member) {
  const server = horizonFor(TESTNET);
  const acc = await server.loadAccount(m.address);
  if ((acc.data_attr as Record<string, string>)[SAMPLE_DATA_KEY]) return;
  const tx = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.manageData({ name: SAMPLE_DATA_KEY, value: SAMPLE_DATA_VALUE }))
    .setTimeout(60)
    .build();
  tx.sign(m.kp);
  await server.submitTransaction(tx);
}

/** Friendbot XLM, a USDC balance bought on the testnet DEX, and the on-chain label. */
export async function prepare(m: Member) {
  const b = await balances(m.address);
  if (!b.exists) await friendbot(m.address);
  if (Number(b.usdc ?? 0) < 1.5) await buyUsdc(m.kp, "40");
  await label(m);
}

const ready = new Set<number>();
let preparing: Promise<void> | null = null;
let status: { state: "starting" | "ready" | "error"; error?: string } = { state: "starting" };
/** Funds the first cast, then the others while people already play. A failure is reported and tried again on the next call. */
export function prepareHouse(): Promise<void> {
  if (preparing) return preparing;
  status = { state: "starting" };
  const fund = async (n: number) => {
    await Promise.all(allCasts()[n]!.map((m) => inTurn(m, () => prepare(m))));
    ready.add(n);
  };
  preparing = fund(0).then(
    () => {
      status = { state: "ready" };
      const more = (n: number): Promise<void> => fund(n).catch((e) => {
        console.error(`house: sample accounts ${n + 1} are not ready, again in a minute: ${fails(e)}`);
        setTimeout(() => void more(n), 60_000).unref();
      });
      void (async () => {
        for (let n = 1; n < CASTS; n++) await more(n);
      })();
    },
    (e) => {
      preparing = null;
      status = { state: "error", error: (e as Error).message.slice(0, 300) };
      throw e;
    },
  );
  return preparing;
}

const FILE = join(DATA, "house.json");
const runs = new Map<string, Kept>();
const live = () => [...runs.values()].filter((r) => !r.done);
const pub = ({ address, name, animal }: Member): SampleAccount => ({ address, name, animal });
const seen = ({ coin, slug, practice, startedAt, steps, done }: Kept): Run => ({ coin, slug, practice, startedAt, steps, done });

export const houseInfo = () => ({ ...status, accounts: allCasts().flat().map(pub), windowSecs: WINDOW_SECS, live: live().map(({ coin, slug }) => ({ coin, slug })) });
export const runOf = (coin: string): Run | null => {
  const r = runs.get(coin);
  return r ? seen(r) : null;
};

/** Written before a bid is sent: without its secret a sealed bid can never be opened. */
function keep() {
  writeFileSync(FILE + ".part", JSON.stringify([...runs.values()]), { mode: 0o600 });
  renameSync(FILE + ".part", FILE);
}
/** Goes on with the openings that a restart cut off. */
export async function resumeHouse(): Promise<number> {
  if (!existsSync(FILE)) return 0;
  for (const r of JSON.parse(readFileSync(FILE, "utf8")) as Kept[]) if (r.cast < CASTS) runs.set(r.coin, r);
  const open = live();
  if (open.length) await prepareHouse();
  for (const r of open) void play(r).catch((e) => finish(r, e));
  return open.length;
}

/** When an opening stops needing its cast: after the bids are in, unless bidding closes soon. A launch that runs for a day keeps nobody busy. */
const freeAt = (r: Kept, now = Date.now()) => (r.endsAt - now < 150_000 ? r.endsAt : Date.parse(r.startedAt) + 60_000);

/** The cast with the least to do. When all are busy, says when the next one is free. */
const promised: number[] = [];
function freeCast(): number {
  const now = Date.now();
  const busy = live().filter((r) => r.endsAt - now < 150_000 || freeAt(r, now) > now);
  const load = (n: number) => busy.filter((r) => r.cast === n).length + promised.filter((x) => x === n).length;
  const best = [...ready].sort((x, y) => load(x) - load(y))[0];
  if (best !== undefined && load(best) < PER_CAST) return best;
  const next = busy.length ? Math.min(...busy.map((r) => freeAt(r, now))) : now + 30_000;
  throw new HouseBusy(Math.max(5, Math.ceil((next - now) / 1000)));
}

const log = (run: Kept, kind: RunStep["kind"], who: string, text: string, txHash: string | null = null) => {
  run.steps.push({ at: new Date().toISOString(), kind, who, text, txHash });
  keep();
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fails = (e: unknown) => (e as Error).message.slice(0, 200);
/** Waits until testnet has room again, at most until `until` (ms). "Busy" only ends questions, so nothing was sent and nothing happens twice. */
export async function patiently<T>(until: number, run: () => Promise<T>, wait = 2000): Promise<T> {
  for (;;) {
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof BusyError) || Date.now() > until) throw e;
      await sleep(wait);
    }
  }
}

/** Launches a practice coin on a sample moment and starts the sample bidders on it. */
export async function openPractice(m: Moment, caption: string): Promise<{ coin: string; slug: string; txHash: string }> {
  await prepareHouse();
  const cast = freeCast();
  promised.push(cast);
  const launch = async () => {
    const host = allCasts()[cast]![0]!;
    const slug = practiceSlug(m.ticker || "JUNO", () => randomInt(0, 1 << 30) / (1 << 30));
    const ext = EXT[m.mime.split(";")[0]!];
    const { result: coin, txHash } = await inTurn(host, () =>
      launchMoment(host.signer, { slug, title: caption, media: `/media/${m.mediaHash}.${ext}`, media_hash: Buffer.from(m.mediaHash, "hex"), kind: 0 }, WINDOW_SECS + HEAD_START, WINDOW_SECS),
    );
    const run = startRun(coin, slug, true, cast, WINDOW_SECS + HEAD_START);
    log(run, "launch", host.name, `launched $${slug}`, txHash);
    return { run, txHash };
  };
  const { run, txHash } = await launch().finally(() => promised.splice(promised.indexOf(cast), 1));
  // Whoever asked for the launch gets it once the first bot's bid is in, and still has the whole minute.
  await new Promise<void>((seated) => {
    setTimeout(seated, 2 * HEAD_START * 1000);
    void play(run, seated).catch((e) => { finish(run, e); seated(); });
  });
  return { coin: run.coin, slug: run.slug, txHash };
}

/** Sends the sample bidders to a coin someone else launched. */
export async function inviteBidders(coin: string): Promise<Run> {
  const known = runs.get(coin);
  if (known) return seen(known);
  const v = await coinNow(coin);
  const left = windows(v).commitLeft;
  if (v.phase !== "bidding" || left < 25) throw new HouseClosed("Bidding on this coin is over, or too close to its end for the sample bidders to get in.");
  await prepareHouse();
  const now = runs.get(coin);
  if (now) return seen(now);
  const run = startRun(coin, v.meta.slug, false, freeCast(), left);
  void play(run).catch((e) => finish(run, e));
  return seen(run);
}
/** Every cast has its hands full. `wait` is how many seconds until the first of them is free. */
export class HouseBusy extends Error {
  constructor(readonly wait: number) {
    super(`All sample bidders are in a launch. The next ones are free in ${wait} s.`);
  }
}
export class HouseClosed extends Error {}

function startRun(coin: string, slug: string, practice: boolean, cast: number, bidSecs: number): Kept {
  const now = Date.now();
  // Bids open and settle in about 25 seconds once bidding closes.
  const run: Kept = { coin, slug, practice, startedAt: new Date(now).toISOString(), steps: [], done: false, cast, endsAt: now + (bidSecs + 25) * 1000, bids: {} };
  runs.set(coin, run);
  for (const [k, r] of runs) if (runs.size > 60 && r.done) runs.delete(k);
  keep();
  return run;
}
function finish(run: Kept, e?: unknown) {
  if (e) log(run, "error", "Zinuk", fails(e));
  run.done = true;
  run.bids = {};
  keep();
}

/**
 * A random bid: 40 to 95 coins at 1.4 to 6.4 times the lowest price. The one
 * that bids first plays the bot every launchpad knows, the one that wants to be
 * in before the others and cheaply: it stays between 1.4 and 3 times.
 */
function drawBid(v: CoinView, first = false) {
  const amount = randomInt(8, 20) * 5;
  const maxPrice = (v.config.base_price * BigInt(randomInt(14, first ? 31 : 65))) / 10n;
  return { amount, maxPrice };
}

/** Plays an opening to its end, from wherever it stands. */
async function play(run: Kept, seated: () => void = () => undefined) {
  const first = await patiently(Date.now() + 60_000, () => coinNow(run.coin));
  const { commitEnds, revealEnds } = windows(first);
  const [host, ...bidders] = allCasts()[run.cast]! as [Member, ...Member[]];
  const spread = Math.max(0, Math.min(26, commitEnds - Date.now() / 1000 - 28));
  const again = Object.keys(run.bids).length > 0;

  // Seal: one bid every few seconds, so they can be watched arriving.
  await Promise.all(
    bidders.map(async (m, i) => {
      if (again && (await patiently(revealEnds * 1000, () => bidOf(run.coin, m.address)))) return;
      // The first one goes in at once, before anybody can have read the page.
      if (i) await sleep(((i + 0.4) / bidders.length) * spread * 1000);
      if (windows(first).commitLeft < 3) return;
      const { amount, maxPrice } = drawBid(first, i === 0);
      const s = sealBid(m.address, amount, maxPrice);
      run.bids[m.name] = { amount: s.amount, maxPrice: String(s.maxPrice), salt: Buffer.from(s.salt).toString("hex") };
      keep();
      try {
        const { txHash } = await inTurn(m, () => patiently(commitEnds * 1000, () => commitBid(m.signer, run.coin, s.commitment, escrowFor(s.amount, s.maxPrice, first.config.escrow_lot))));
        log(run, "bid", m.name, "sealed a bid", txHash);
      } catch (e) {
        log(run, "error", m.name, `could not bid: ${fails(e)}`);
      }
      if (i === 0) seated();
    }),
  );

  // Open: a reveal is refused until the ledger clock passes the window, so ask until it is.
  await sleep(Math.max(0, commitEnds * 1000 - Date.now() + 500));
  await Promise.all(
    bidders.map(async (m) => {
      const b = run.bids[m.name];
      if (!b) return;
      try {
        const there = await patiently(revealEnds * 1000, () => bidOf(run.coin, m.address));
        const [salt, maxPrice] = [Buffer.from(b.salt, "hex"), BigInt(b.maxPrice)];
        // Only the bid that is really in the coin can be opened, and only once.
        if (!there || there.revealed || !Buffer.from(there.commitment).equals(bidCommitment(m.address, b.amount, maxPrice, salt))) return;
        const { txHash } = await inTurn(m, () => patiently(revealEnds * 1000, () => revealBid(m.signer, run.coin, m.address, b.amount, maxPrice, salt, 40_000)));
        log(run, "reveal", m.name, `opened: ${b.amount} coins, up to ${Number(maxPrice) / 1e7} USDC each`, txHash);
      } catch (e) {
        log(run, "error", m.name, `could not open its bid: ${fails(e)}`);
      }
    }),
  );

  // Settle as soon as every bid is open, or when the reveal window ends.
  const giveUp = Date.now() + (Number(first.config.reveal_secs) + 60) * 1000;
  const look = () => patiently(giveUp, () => coinNow(run.coin));
  let v = await look();
  while (v.phase !== "settling" && v.phase !== "trading") {
    if (Date.now() > giveUp) throw new Error("the reveal window ended but the coin would not settle");
    await sleep(2000);
    v = await look();
  }
  if (!v.state.settled) {
    try {
      const { txHash } = await inTurn(host, () => patiently(giveUp, () => settle(host.signer, run.coin, 30_000)));
      log(run, "settle", host.name, "settled the opening at one price", txHash);
    } catch (e) {
      // Anyone can settle, so someone else may have been first.
      if (!(await look()).state.settled) throw e;
    }
  }

  // Sample bidders take their refunds; yours stays for you to collect.
  await Promise.all(
    bidders.map(async (m) => {
      try {
        const there = await patiently(giveUp, () => bidOf(run.coin, m.address));
        if (!there || there.claimed || !there.refund) return;
        const { txHash } = await inTurn(m, () => patiently(giveUp, () => claimRefund(m.signer, run.coin, m.address)));
        log(run, "refund", m.name, "took its refund", txHash);
      } catch (e) {
        log(run, "error", m.name, `refund: ${fails(e)}`);
      }
    }),
  );
  if (run.practice) await inTurn(host, () => withdrawEarnings(host.signer, run.coin)).catch(() => undefined);
  finish(run);
  // Keep the accounts topped up for the next opening.
  for (const m of [host, ...bidders]) void inTurn(m, () => prepare(m)).catch(() => undefined);
}
