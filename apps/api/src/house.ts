/**
 * The house: five testnet accounts this API runs so one person can go through
 * a whole sealed-bid opening alone. One launches a practice coin, four place
 * real sealed bids, open them, and settle. Every step is a transaction on
 * Stellar testnet. The accounts are ours, not users: each carries a
 * `juno.sample` data entry on chain and every screen labels them.
 *
 * Amounts and prices are drawn at random for each opening, and the house bids
 * under the same rules as anyone: its bids are hashes until the reveal and it
 * cannot read yours.
 *
 * Keys come from JUNO_HOUSE_SECRET or .secrets/house.json (gitignored), made
 * and friendbot-funded on first start.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  SAMPLE_DATA_KEY, SAMPLE_DATA_VALUE, TESTNET, balances, buyUsdc, claimRefund, coinNow, commitBid, escrowFor, friendbot, keypairSigner,
  launchMoment, practiceSlug, revealBid, sealBid, settle, windows, withdrawEarnings, type Animal, type CoinView, type SampleAccount, type Signer,
} from "@juno/sdk";
import { ROOT } from "./env.js";
import { EXT, type Moment } from "./store.js";

const CAST: { name: string; animal: Animal }[] = [
  { name: "Cat", animal: "cat" },
  { name: "Fox", animal: "fox" },
  { name: "Bunny", animal: "bunny" },
  { name: "Duck", animal: "duck" },
  { name: "Owl", animal: "owl" },
];
export const WINDOW_SECS = 60;
/** Practice openings this API runs at once. */
const MAX_LIVE = 3;

interface Member extends SampleAccount {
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

function secret(): Buffer {
  const env = process.env.JUNO_HOUSE_SECRET;
  if (env) return createHash("sha256").update(env).digest();
  const dir = join(ROOT, ".secrets");
  const file = join(dir, "house.json");
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ seed: randomBytes(32).toString("hex") }), { mode: 0o600 });
  }
  return Buffer.from((JSON.parse(readFileSync(file, "utf8")) as { seed: string }).seed, "hex");
}

let cast: Member[] | null = null;
function members(): Member[] {
  if (cast) return cast;
  const s = secret();
  cast = CAST.map((c, i) => {
    const kp = Keypair.fromRawEd25519Seed(createHash("sha256").update(s).update(`juno-house-${i}`).digest());
    return { ...c, address: kp.publicKey(), kp, signer: keypairSigner(kp) };
  });
  return cast;
}

/** One transaction at a time per account: two at once would share a sequence number. */
const tails = new Map<string, Promise<unknown>>();
function inTurn<T>(m: Member, run: () => Promise<T>): Promise<T> {
  const next = (tails.get(m.address) ?? Promise.resolve()).then(run, run);
  tails.set(m.address, next.catch(() => undefined));
  return next;
}

async function label(m: Member) {
  const server = new Horizon.Server(TESTNET.horizonUrl);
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
async function prepare(m: Member) {
  const b = await balances(m.address);
  if (!b.exists) await friendbot(m.address);
  if (Number(b.usdc ?? 0) < 1.5) await buyUsdc(m.kp, "40");
  await label(m);
}

let ready: Promise<void> | null = null;
let status: { state: "starting" | "ready" | "error"; error?: string } = { state: "starting" };
/** Funds the accounts once; a failure is reported and tried again on the next call. */
export function prepareHouse(): Promise<void> {
  if (ready) return ready;
  status = { state: "starting" };
  ready = Promise.all(members().map((m) => inTurn(m, () => prepare(m)))).then(
    () => void (status = { state: "ready" }),
    (e) => {
      ready = null;
      status = { state: "error", error: (e as Error).message.slice(0, 300) };
      throw e;
    },
  );
  return ready;
}

const runs = new Map<string, Run>();
const live = () => [...runs.values()].filter((r) => !r.done);
const pub = ({ address, name, animal }: Member): SampleAccount => ({ address, name, animal });

export const houseInfo = () => ({ ...status, accounts: members().map(pub), windowSecs: WINDOW_SECS, live: live().map(({ coin, slug }) => ({ coin, slug })) });
export const runOf = (coin: string): Run | null => runs.get(coin) ?? null;

const log = (run: Run, kind: RunStep["kind"], who: string, text: string, txHash: string | null = null) => run.steps.push({ at: new Date().toISOString(), kind, who, text, txHash });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fails = (e: unknown) => (e as Error).message.slice(0, 200);

/** Launches a practice coin on a sample moment and starts the sample bidders on it. */
export async function openPractice(m: Moment, caption: string): Promise<{ coin: string; slug: string; txHash: string }> {
  if (live().length >= MAX_LIVE) throw new HouseBusy(`${MAX_LIVE} openings are already running here. Join one of them, or wait a minute.`);
  await prepareHouse();
  const host = members()[0]!;
  const slug = practiceSlug(m.ticker || "JUNO", () => randomInt(0, 1 << 30) / (1 << 30));
  const ext = EXT[m.mime.split(";")[0]!];
  const { result: coin, txHash } = await inTurn(host, () =>
    launchMoment(host.signer, { slug, title: caption, media: `/media/${m.mediaHash}.${ext}`, media_hash: Buffer.from(m.mediaHash, "hex"), kind: 0 }, WINDOW_SECS, WINDOW_SECS),
  );
  const run = startRun(coin, slug, true);
  log(run, "launch", host.name, `launched $${slug}`, txHash);
  void play(run).catch((e) => finish(run, e));
  return { coin, slug, txHash };
}

/** Sends the sample bidders to a coin someone else launched. */
export async function inviteBidders(coin: string): Promise<Run> {
  const known = runs.get(coin);
  if (known) return known;
  if (live().length >= MAX_LIVE) throw new HouseBusy(`${MAX_LIVE} openings are already running here. Try again in a minute.`);
  await prepareHouse();
  const v = await coinNow(coin);
  const left = windows(v).commitLeft;
  if (v.phase !== "bidding" || left < 25) throw new HouseBusy("Bidding on this coin is over, or too close to its end for the sample bidders to get in.");
  const run = startRun(coin, v.meta.slug, false);
  void play(run).catch((e) => finish(run, e));
  return run;
}
export class HouseBusy extends Error {}

function startRun(coin: string, slug: string, practice: boolean): Run {
  const run: Run = { coin, slug, practice, startedAt: new Date().toISOString(), steps: [], done: false };
  runs.set(coin, run);
  for (const [k, r] of runs) if (runs.size > 60 && r.done) runs.delete(k);
  return run;
}
function finish(run: Run, e?: unknown) {
  if (e) log(run, "error", "Juno", fails(e));
  run.done = true;
}

/** A random bid: 40 to 95 coins at 1.4 to 6.4 times the lowest price. */
function drawBid(v: CoinView) {
  const amount = randomInt(8, 20) * 5;
  const maxPrice = (v.config.base_price * BigInt(randomInt(14, 65))) / 10n;
  return { amount, maxPrice };
}

async function play(run: Run) {
  const first = await coinNow(run.coin);
  const { commitEnds } = windows(first);
  const bidders = members().slice(1);
  const spread = Math.max(0, Math.min(26, commitEnds - Date.now() / 1000 - 28));

  // Seal: one bid every few seconds, so they can be watched arriving.
  const sealed = await Promise.all(
    bidders.map(async (m, i) => {
      await sleep(((i + 0.4) / bidders.length) * spread * 1000);
      const { amount, maxPrice } = drawBid(first);
      const s = sealBid(m.address, amount, maxPrice);
      try {
        const { txHash } = await inTurn(m, () => commitBid(m.signer, run.coin, s.commitment, escrowFor(amount, maxPrice, first.config.escrow_lot)));
        log(run, "bid", m.name, "sealed a bid", txHash);
        return { m, s };
      } catch (e) {
        log(run, "error", m.name, `could not bid: ${fails(e)}`);
        return null;
      }
    }),
  );

  // Open: a reveal is refused until the ledger clock passes the window, so ask until it is.
  await sleep(Math.max(0, commitEnds * 1000 - Date.now() + 500));
  await Promise.all(
    sealed.map(async (x) => {
      if (!x) return;
      try {
        const { txHash } = await inTurn(x.m, () => revealBid(x.m.signer, run.coin, x.m.address, x.s.amount, x.s.maxPrice, x.s.salt, 40_000));
        log(run, "reveal", x.m.name, `opened: ${x.s.amount} coins, up to ${Number(x.s.maxPrice) / 1e7} USDC each`, txHash);
      } catch (e) {
        log(run, "error", x.m.name, `could not open its bid: ${fails(e)}`);
      }
    }),
  );

  // Settle as soon as every bid is open, or when the reveal window ends.
  const host = members()[0]!;
  let v = await coinNow(run.coin);
  const giveUp = Date.now() + (Number(v.config.reveal_secs) + 60) * 1000;
  while (v.phase !== "settling" && v.phase !== "trading") {
    if (Date.now() > giveUp) throw new Error("the reveal window ended but the coin would not settle");
    await sleep(2000);
    v = await coinNow(run.coin);
  }
  if (!v.state.settled) {
    try {
      const { txHash } = await inTurn(host, () => settle(host.signer, run.coin, 30_000));
      log(run, "settle", host.name, "settled the opening at one price", txHash);
    } catch (e) {
      // Anyone can settle, so someone else may have been first.
      if (!(await coinNow(run.coin)).state.settled) throw e;
    }
  }

  // Sample bidders take their refunds; yours stays for you to collect.
  await Promise.all(
    sealed.map(async (x) => {
      if (!x) return;
      try {
        const { txHash } = await inTurn(x.m, () => claimRefund(x.m.signer, run.coin, x.m.address));
        log(run, "refund", x.m.name, "took its refund", txHash);
      } catch (e) {
        log(run, "error", x.m.name, `refund: ${fails(e)}`);
      }
    }),
  );
  if (run.practice) await inTurn(host, () => withdrawEarnings(host.signer, run.coin)).catch(() => undefined);
  finish(run);
  // Keep the accounts topped up for the next opening.
  for (const m of members()) void inTurn(m, () => prepare(m)).catch(() => undefined);
}

