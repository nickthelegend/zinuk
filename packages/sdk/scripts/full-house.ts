/**
 * The biggest single transactions Zinuk can ever ask of the network, on testnet:
 *   coin   every place of an opening taken by its own wallet, settled in one transaction
 *   raise  every investor place taken, drawn in one transaction, launched in one
 * If a full house didn't fit, whoever filled it could lock everybody's money.
 *
 *   tsx --conditions=source scripts/full-house.ts coin|raise
 *
 * The wallets are made by Friendbot for this run. Their keys lie in
 * .secrets/full-house.json (gitignored). The result goes to deployments/full-house.json.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Asset, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  TESTNET, MAX_INVESTORS, bidBook, buyUsdc, claimMilestone, claimRaise, coinNow, commitBid, commitPrivate, createRaise, drand, draw, ensureTrustline, enterSale, escrowFor, friendbot, balances, getRaise, issueSaft,
  keypairSigner, launchMoment, launchSaft, release, revealBid, revealPrivate, roundAt, roundTime, sealBid, sealTicket, settle, toUnits, windows, type RaiseParams, type ZinukError,
} from "../src/index.js";
import { root } from "./lib/cast.js";
import { inWords, landed, type Landed } from "./lib/landed.js";

const which = process.argv[2];
if (which !== "coin" && which !== "raise") throw new Error("usage: tsx scripts/full-house.ts coin|raise");
const KEYS = join(root, ".secrets/full-house.json");
const OUT = join(root, "deployments/full-house.json");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (unix: number, what: string) => {
  const ms = unix * 1000 - Date.now() + 7000;
  if (ms > 0) console.log(`waiting ${Math.round(ms / 1000)} s for ${what}`);
  await sleep(Math.max(0, ms));
};
const now = () => Math.floor(Date.now() / 1000);

/** `at` at a time, each tried again when testnet stumbles. One that keeps failing stops the run. */
async function all<T, R>(items: T[], what: string, run: (x: T, i: number) => Promise<R>, at = 10): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0, done = 0;
  const from = Date.now();
  await Promise.all(Array.from({ length: Math.min(at, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) {
      for (let tries = 1; ; tries++) {
        try {
          out[i] = await run(items[i]!, i);
          break;
        } catch (e) {
          if (tries === 5) throw new Error(`${what}, wallet ${i + 1}: ${(e as Error).message}`);
          await sleep(1500 * tries);
        }
      }
      if (++done % 10 === 0) console.log(`  ${what}: ${done} of ${items.length}`);
    }
  }));
  console.log(`${what}: ${items.length} in ${Math.round((Date.now() - from) / 1000)} s`);
  return out;
}

async function wallets(n: number): Promise<Keypair[]> {
  const secrets: string[] = existsSync(KEYS) ? JSON.parse(readFileSync(KEYS, "utf8")) : [];
  while (secrets.length < n) secrets.push(Keypair.random().secret());
  writeFileSync(KEYS, JSON.stringify(secrets), { mode: 0o600 });
  const kps = secrets.slice(0, n).map((s) => Keypair.fromSecret(s));
  await all(kps, "wallets with test USDC", async (kp) => {
    const b = await balances(kp.publicKey());
    if (!b.exists) await friendbot(kp.publicKey());
    if (Number(b.usdc ?? 0) < 1.5) await buyUsdc(kp, "15");
  });
  return kps;
}
function keep(part: object) {
  const old = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as object) : { note: "Every place taken by its own wallet, on Stellar testnet. Written by packages/sdk/scripts/full-house.ts." };
  writeFileSync(OUT, `${JSON.stringify({ ...old, ...part }, null, 2)}\n`);
}
async function show(what: string, hash: string): Promise<Landed> {
  const l = await landed(hash);
  console.log(`${what}: ${hash}\n  ${inWords(l)}`);
  return l;
}

async function coinHouse() {
  const [maker, ...bidders] = await wallets(65);
  const m = keypairSigner(maker!);
  const slug = `FULL${Date.now().toString(36).slice(-5).toUpperCase()}`;
  const hash = createHash("sha256").update(`${slug}: a full house, no clip`).digest();
  const { result: coin, txHash } = await launchMoment(m, { slug, title: "E2E full house", media: "", media_hash: hash, kind: 0 }, 480, 480);
  let v = await coinNow(coin);
  if (v.config.max_bids !== bidders.length) throw new Error(`the coin takes ${v.config.max_bids} bids, this script brings ${bidders.length}`);
  // Everybody wins three coins or four, so the settlement writes for every single one.
  const bids = bidders.map((kp, i) => sealBid(kp.publicKey(), 3 + (i % 8 === 0 ? 1 : 0), v.config.base_price * BigInt(2 + (i % 5))));
  await all(bidders, "sealed bids", async (kp, i) => {
    const b = bids[i]!;
    return (await commitBid(keypairSigner(kp), coin, b.commitment, escrowFor(b.amount, b.maxPrice, v.config.escrow_lot))).txHash;
  });
  // One more has to be turned away.
  const late = sealBid(maker!.publicKey(), 3, v.config.base_price * 6n);
  const extra = await commitBid(m, coin, late.commitment, escrowFor(3, v.config.base_price * 6n, v.config.escrow_lot)).then(() => "", (e: ZinukError) => e.code ?? e.message);
  if (extra !== "TooManyBids") throw new Error(`bid ${bidders.length + 1} wasn't refused: ${extra || "it went through"}`);
  await until(windows(v).commitEnds, "bidding to close");
  await all(bidders, "opened bids", async (kp, i) => (await revealBid(keypairSigner(kp), coin, kp.publicKey(), bids[i]!.amount, bids[i]!.maxPrice, bids[i]!.salt, 20_000)).txHash);
  const s = await settle(m, coin, 60_000);
  const l = await show("settled in one transaction", s.txHash);
  v = await coinNow(coin);
  const won = (await bidBook(v)).filter((b) => b.allocated > 0).length;
  if (won !== bidders.length) throw new Error(`${won} of ${bidders.length} won something`);
  keep({ coin: { at: new Date().toISOString(), coin, slug, launch: txHash, bidders: bidders.length, winners: won, clearingPrice: v.state.clearing_price.toString(), settle: l } });
}

async function raiseHouse() {
  const [boss, ...people] = await wallets(MAX_INVESTORS + 1);
  const founder = keypairSigner(boss!);
  // A twelve-letter code makes the longest events a token can make.
  const code = `FULL${now().toString(36).toUpperCase()}ZZZZZZZZ`.slice(0, 12);
  const saft = await issueSaft(boss!, code);
  const asset = new Asset(code, saft.issuer);
  await all(people, "trustlines", (kp) => ensureTrustline(kp, asset));
  const vips = people.slice(0, 20);
  const t = now();
  const p: RaiseParams = {
    name: "E2E full house", saft: saft.sac, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("4"), hard_cap: toUnits("60"), private_cap: toUnits("20"), private_lot: toUnits("0.5"),
    private_end: BigInt(t + 180), public_start: BigInt(t + 330), public_end: BigInt(t + 690), ticket_size: toUnits("0.1"), max_tickets: 5, lottery_round: BigInt(roundAt(t + 690) + 5),
    milestones: [{ bps: 5000, title: "First half" }, { bps: 5000, title: "Second half" }], veto_secs: 60n, veto_bps: 3000, refund_bonus: toUnits("0.5"), demo: true,
  };
  const made = await createRaise(founder, p, vips.map((k) => k.publicKey()));
  const id = made.result;
  console.log(`raise ${id}: ${made.txHash}`);
  const sealed = vips.map((kp) => sealTicket(kp.publicKey(), toUnits("0.4")));
  await all(vips, "private bids", (kp, i) => commitPrivate(keypairSigner(kp), id, sealed[i]!.commitment, toUnits("0.5")));
  await until(t + 180, "the private round to close");
  await all(vips, "opened bids", (kp, i) => revealPrivate(keypairSigner(kp), id, kp.publicKey(), sealed[i]!.amount, sealed[i]!.salt));
  await until(t + 330, "the public sale");
  await all(people, "public tickets", (kp, i) => enterSale(keypairSigner(kp), id, 1 + (i % 5)));
  // One more has to be turned away.
  const extra = await enterSale(founder, id, 1).then(() => "", (e: ZinukError) => e.code ?? e.message);
  if (extra !== "TooManyInvestors") throw new Error(`place ${people.length + 1} wasn't refused: ${extra || "it went through"}`);
  await until(Math.max(t + 690, roundTime(Number(p.lottery_round))), "the drand round");
  await drand.submitRound(founder, Number(p.lottery_round));
  const drawn = await show("drawn in one transaction", (await draw(founder, id)).txHash);
  // Everybody collects their own. Then nobody can throw the frozen token out, which would leave a hole in the launch.
  await all(people, "claims", (kp) => claimRaise(keypairSigner(kp), id, kp.publicKey()));
  const horizon = new Horizon.Server(TESTNET.horizonUrl);
  const rid = new TransactionBuilder(await horizon.loadAccount(people[0]!.publicKey()), { fee: "1000", networkPassphrase: TESTNET.passphrase }).addOperation(Operation.changeTrust({ asset, limit: "0" })).setTimeout(60).build();
  rid.sign(people[0]!);
  const refused = await horizon.submitTransaction(rid).then(() => "", (e) => String(e?.response?.data?.extras?.result_codes?.operations?.[0] ?? e));
  if (refused !== "op_invalid_limit") throw new Error(`a frozen token could be thrown out: ${refused || "it went through"}`);
  for (const i of [0, 1]) {
    await claimMilestone(founder, id, i, "Full house test, no product");
    await sleep(68_000);
    await release(founder, id, i);
  }
  const launch = await launchSaft(founder, id);
  if (launch.result !== people.length) throw new Error(`${launch.result} of ${people.length} holders unfroze`);
  const l = await show(`launched for ${launch.result} holders in one transaction`, launch.txHash);
  const free = (await all(people, "balances", (kp) => balances(kp.publicKey()))).filter((b) => b.other.some((x) => x.code === code && x.authorized && Number(x.balance) > 0)).length;
  if (free !== people.length) throw new Error(`${free} of ${people.length} can trade`);
  const r = (await getRaise(id))!;
  keep({ raise: { at: new Date().toISOString(), raise: id, launchpad: TESTNET.launchpad, code, create: made.txHash, investors: r.investors, raised: (r.private_accepted + r.public_accepted).toString(), draw: drawn, launch: l, throwingOutAFrozenToken: refused } });
}

await (which === "coin" ? coinHouse() : raiseHouse());
