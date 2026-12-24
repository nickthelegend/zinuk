/**
 * A startup you can stop. One person puts 2 test USDC into a raise, sees its
 * founder claim money for a step that isn't done, stops it, and takes the money
 * back, all within about three minutes. The founder and the two other investors
 * are accounts of ours, and the page says so.
 *
 * It is the ordinary raise contract under its ordinary rules, with the shortest
 * times it allows for a raise marked as a demo. The visitor is on the list for
 * the private round, because that one starts at once: the public sale can't
 * start before a minute has passed after it. Our investors buy so little that
 * the visitor alone holds enough to stop the founder.
 *
 * What happens next is read from the chain on every look, so a restart goes on
 * from wherever a raise stands.
 */
import "./names.js";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  claimMilestone, claimRaise, createRaise, draw, drand, enterSale, getRaise, issueSaft, position, refundVetoed, roundAt, roundTime, TESTNET, toUnits, type Raise, type RaiseParams,
} from "@zinuk/sdk";
import { DATA } from "./env.js";
import { fillUp } from "./friendbot.js";
import { Refusal } from "./guard.js";
import { inTurn, member, prepare, type Member } from "./house.js";

/** Each raise needs a token of its own, for good. So many are kept ready, one founder each, because making one takes half a minute. */
const FOUNDERS = 3;
/** Pairs of investors. An account sends one transaction in five seconds, and a public sale here lasts fifteen. */
const PAIRS = 3, PER_PAIR = 2;
const YOURS = toUnits("2"), TICKET = toUnits("0.1"), THEIR_TICKETS = 2;
const PRIVATE_SECS = 32, OPEN_SECS = 60, PUBLIC_SECS = 15;
/** A visitor who comes back tomorrow can still stop the founder. */
const STOP_SECS = 86_400;
/** What the founder shows for the step. */
export const EXCUSE = "Almost done. Trust me.";
const IDEAS: [name: string, code: string][] = [["Moon Ferry", "FERRY"], ["Night Bakery", "BAKERY"], ["Rain Radio", "RADIO"], ["Tiny Airport", "AIRPORT"], ["Cloud Garden", "GARDEN"]];

interface Token { sac: string; code: string; founder: number }
export interface StopStep { at: string; kind: "open" | "invest" | "draw" | "claim" | "stopped" | "refund" | "error"; who: string; txHash: string | null }
interface Kept { id: number; visitor: string; founder: number; pair: number; startedAt: number; steps: StopStep[]; done: boolean }
const FILE = join(DATA, "stop.json");
let tokens: Token[] = [];
const runs = new Map<number, Kept>();
function keep() {
  writeFileSync(FILE + ".part", JSON.stringify({ tokens, runs: [...runs.values()] }), { mode: 0o600 });
  renameSync(FILE + ".part", FILE);
}
/** The switch. With ZINUK_STOP=off no new one is opened, and those that run go on to their end. */
const OFF = process.env.ZINUK_STOP === "off";
const now = () => Date.now() / 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fails = (e: unknown) => (e as Error).message.slice(0, 200);

let made: { founders: Member[]; pairs: [Member, Member][] } | null = null;
const cast = () =>
  (made ??= {
    founders: Array.from({ length: FOUNDERS }, (_, i) => member("Founder", "alien", `zinuk-founder-${i}`)),
    pairs: Array.from({ length: PAIRS }, (_, i) => [member("Bunny", "bunny", `zinuk-investor-${2 * i}`), member("Duck", "duck", `zinuk-investor-${2 * i + 1}`)]),
  });
/** So that every page can say whose accounts these are. */
export const stopAccounts = () => [...cast().founders, ...cast().pairs.flat()].map(({ address, name, animal }) => ({ address, name, animal }));

/* ---------- tokens ---------- */
const making = new Map<number, Promise<void>>();
let next = 0;
/** One token for a founder who has none ready. */
function stock(founder: number): Promise<void> {
  const busy = making.get(founder);
  if (busy) return busy;
  if (tokens.some((t) => t.founder === founder)) return Promise.resolve();
  const f = cast().founders[founder]!;
  const work = (async () => {
    await fillUp(f.address);
    const code = IDEAS[next++ % IDEAS.length]![1];
    const { sac } = await inTurn(f, () => issueSaft(f.kp, code));
    tokens.push({ sac, code, founder });
    keep();
  })();
  making.set(founder, work);
  void work.finally(() => making.delete(founder)).catch(() => undefined);
  return work;
}
let state: { state: "starting" | "ready" | "off" | "error"; error?: string } = { state: OFF ? "off" : "starting" };
/** Accounts first, then the tokens. What fails is said and tried again a minute later. */
async function prepareStop() {
  try {
    await Promise.all([...cast().founders, ...cast().pairs.flat()].map((m) => inTurn(m, () => prepare(m))));
    await Promise.all(cast().founders.map((_, i) => stock(i)));
    state = { state: "ready" };
  } catch (e) {
    state = { state: "error", error: fails(e) };
    console.error(`stop: the sample startup isn't ready: ${fails(e)}`);
    setTimeout(() => void prepareStop(), 60_000).unref();
  }
}
const live = () => [...runs.values()].filter((r) => !r.done);
/** A raise needs its investors for about two and a half minutes. */
const busy = () => live().filter((r) => now() - r.startedAt < 150);
export const stopInfo = () => ({ ...state, tokens: tokens.length, live: busy().length });
export const stopRun = (id: number) => {
  const r = runs.get(id);
  return r ? { visitor: r.visitor, excuse: EXCUSE, steps: r.steps } : null;
};

/* ---------- one raise ---------- */
const terms = (name: string, saft: string, from: number): RaiseParams => {
  const privateEnd = from + PRIVATE_SECS, publicStart = privateEnd + OPEN_SECS, publicEnd = publicStart + PUBLIC_SECS;
  return {
    name: `${name} (Zinuk sample)`, saft, quote: TESTNET.usdcSac, price: toUnits("0.01"),
    soft_cap: toUnits("1"), hard_cap: toUnits("4"), private_cap: YOURS, private_lot: YOURS,
    private_end: BigInt(privateEnd), public_start: BigInt(publicStart), public_end: BigInt(publicEnd),
    ticket_size: TICKET, max_tickets: Number(YOURS / TICKET), lottery_round: BigInt(roundAt(publicEnd) + 2),
    milestones: [{ bps: 5000, title: "A version that works" }, { bps: 5000, title: "Open to everybody" }],
    veto_secs: BigInt(STOP_SECS), veto_bps: 3000, refund_bonus: 0n, demo: true,
  };
};
/** Raises on their way to the chain: for whom, and with which pair of investors. */
const opening = new Map<string, number>();
/** Opens a raise for one visitor. Comes back with its number once it is on the chain. */
export async function openStop(visitor: string): Promise<{ id: number; txHash: string }> {
  if (OFF) throw new Refusal(503, "Our founders are taking a break. Try again later.");
  if (opening.has(visitor)) throw new Refusal(409, "Yours is being opened already.");
  const load = Array<number>(PAIRS).fill(0);
  for (const n of [...busy().map((r) => r.pair), ...opening.values()]) load[n]!++;
  const pair = load.indexOf(Math.min(...load));
  if (load[pair]! >= PER_PAIR) throw new Refusal(503, "Our founders are all busy. Try again in a minute.");
  opening.set(visitor, pair);
  try {
    if (!tokens.length) await Promise.any(cast().founders.map((_, i) => stock(i))).catch(() => undefined);
    const token = tokens.shift();
    if (!token) throw new Refusal(503, "Our founder isn't ready. Try again in a minute.");
    keep();
    // The next visitor's token, once this founder has opened this one. If that fails, the token stays unused: it may have landed after all.
    setTimeout(() => void stock(token.founder).catch((e) => console.error(`stop: no new token: ${fails(e)}`)), 1000);
    const f = cast().founders[token.founder]!, name = IDEAS.find(([, c]) => c === token.code)![0];
    const { result: id, txHash } = await inTurn(f, () => createRaise(f.signer, () => terms(name, token.sac, Math.floor(now())), [visitor]));
    const run: Kept = { id, visitor, founder: token.founder, pair, startedAt: now(), steps: [], done: false };
    runs.set(id, run);
    for (const [k, r] of runs) if (runs.size > 200 && r.done) runs.delete(k);
    log(run, "open", f.name, txHash);
    void play(run);
    return { id, txHash };
  } finally {
    opening.delete(visitor);
  }
}
function log(run: Kept, kind: StopStep["kind"], who: string, txHash: string | null) {
  run.steps.push({ at: new Date().toISOString(), kind, who, txHash });
  keep();
}
/** What our accounts do now, given how the raise stands. True when nothing is left for them to do. */
async function step(run: Kept, r: Raise): Promise<boolean> {
  const p = r.params, f = cast().founders[run.founder]!, pair = cast().pairs[run.pair]!, t = now();
  if (r.status === 0) {
    if (t < Number(p.public_start)) return false;
    const yours = await position(run.id, run.visitor);
    const inIt = yours.private_amount > 0n || yours.tickets > 0;
    if (t < Number(p.public_end) - 3 && inIt) {
      await Promise.all(pair.map(async (m) => {
        if ((await position(run.id, m.address)).tickets) return;
        log(run, "invest", m.name, (await inTurn(m, () => enterSale(m.signer, run.id, THEIR_TICKETS))).txHash);
      }));
    } else if (t > roundTime(Number(p.lottery_round))) {
      await inTurn(f, () => drand.submitRound(f.signer, Number(p.lottery_round)));
      log(run, "draw", f.name, (await inTurn(f, () => draw(f.signer, run.id))).txHash);
    }
    return false;
  }
  if (r.status === 1) {
    if (!r.milestones[0]!.claimed_at) log(run, "claim", f.name, (await inTurn(f, () => claimMilestone(f.signer, run.id, 0, EXCUSE))).txHash);
    return t > Number(r.milestones[0]!.claimed_at || t) + STOP_SECS;
  }
  // Stopped, or it missed its minimum because the visitor went away: our investors take their money back and are ready for the next one.
  if (r.status === 3 && !run.steps.some((x) => x.kind === "stopped")) log(run, "stopped", "", null);
  await Promise.all(pair.map(async (m) => {
    const at = await position(run.id, m.address);
    if (r.status === 3 && at.saft > 0n && !at.vetoed_refund) log(run, "refund", m.name, (await inTurn(m, () => refundVetoed(m.signer, run.id))).txHash);
    if (r.status === 2 && at.public_paid > 0n && !at.refunded) log(run, "refund", m.name, (await inTurn(m, () => claimRaise(m.signer, run.id, m.address))).txHash);
  }));
  return true;
}
/** Looks at the raise every two seconds. A visitor who hasn't stopped the founder after ten minutes has left, so then every five minutes. */
async function play(run: Kept) {
  for (let misses = 0; !run.done; ) {
    let pause = 2000;
    try {
      const r = await getRaise(run.id);
      if (r) {
        if (await step(run, r)) run.done = true;
        else if (r.status === 1 && r.milestones[0]!.claimed_at && now() - run.startedAt > 600) pause = 300_000;
      }
      misses = 0;
    } catch (e) {
      // Testnet didn't answer, or its clock is a little behind. After a day nobody is waiting any more.
      if (++misses === 5) log(run, "error", "", (console.error(`stop: raise ${run.id}: ${fails(e)}`), null));
      if (now() - run.startedAt > 2 * STOP_SECS) run.done = true;
      pause = Math.min(30_000, 2000 * misses);
    }
    if (!run.done) await sleep(pause);
  }
  keep();
  for (const m of cast().pairs[run.pair]!) void inTurn(m, () => prepare(m)).catch(() => undefined);
}

/** Goes on with whatever a restart cut off, then gets the accounts and tokens ready. */
export function startStop() {
  if (existsSync(FILE)) {
    const saved = JSON.parse(readFileSync(FILE, "utf8")) as { tokens: Token[]; runs: Kept[] };
    tokens = saved.tokens;
    for (const r of saved.runs) runs.set(r.id, r);
  }
  for (const r of live()) void play(r);
  if (!OFF) void prepareStop();
}
