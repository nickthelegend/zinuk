/**
 * Strangers who press at the same moment, on Stellar testnet with fresh accounts.
 *
 * A new coin, gift or raise takes the next number of its contract, and a
 * transaction says beforehand which entries it will write. Two simulated on the
 * same ledger plan for the same number. One gets it, the other one fails with
 * "outside of the footprint", and nothing but its network fee is gone. The SDK
 * waits until that is final, then simulates, signs and sends again.
 */
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import {
  TESTNET, balances, buyUsdc, coinView, createRaise, feeText, friendbot, getGift, getRaise, issueSaft, keypairSigner, launchMoment, newClaimKey, roundAt, sendGift, toUnits,
  type NetworkFee, type RaiseParams, type Sent, type Signer,
} from "../../src/index.js";

const horizon = new Horizon.Server(TESTNET.horizonUrl);
interface Person { key: Keypair; signer: Signer; again: number; asked: NetworkFee[] }

async function people(n: number, usdc = false): Promise<Person[]> {
  return Promise.all(Array.from({ length: n }, async () => {
    const key = Keypair.random();
    await friendbot(key.publicKey());
    if (usdc) await buyUsdc(key, "2");
    const p: Person = { key, again: 0, asked: [], signer: keypairSigner(key) };
    p.signer = { ...p.signer, onFee: (f) => void p.asked.push(f), onAgain: () => void p.again++ };
    return p;
  }));
}

/** All of them at once. Everybody gets theirs, in one successful transaction, and sent again only after a failure was in a ledger. */
async function atOnce<T>(who: Person[], call: (p: Person, i: number) => Promise<Sent<T>>): Promise<T[]> {
  const since = await Promise.all(who.map(async (p) => (await horizon.loadAccount(p.key.publicKey())).sequence));
  const sent = await Promise.all(who.map(call));
  await Promise.all(who.map(async (p, i) => {
    const mine = (await horizon.transactions().forAccount(p.key.publicKey()).includeFailed(true).order("asc").limit(50).call()).records
      .filter((t) => t.source_account === p.key.publicKey() && BigInt(t.source_account_sequence) > BigInt(since[i]!));
    const ledgers = mine.map((t) => t.ledger_attr);
    console.log(p.key.publicKey().slice(0, 6), mine.map((t) => `${t.ledger_attr} ${t.successful ? "in" : "too late"} ${t.hash}`).join(", "), "asked", p.asked.map((f) => `${f.simulated}${f.again ? " again" : ""}`).join(" "));
    expect(mine.map((t) => t.successful)).toEqual([...Array<boolean>(p.again).fill(false), true]);
    expect(mine.at(-1)!.hash).toBe(sent[i]!.txHash);
    expect(ledgers).toEqual([...new Set(ledgers)].sort((a, b) => a - b));
    // Asked about the cost once. A second question comes only when it reads differently now, and says why.
    for (const [n, f] of p.asked.entries()) if (n) expect([f.again, feeText(f.simulated)]).not.toEqual([true, feeText(p.asked[n - 1]!.simulated)]);
    expect(p.asked.slice(1).every((f) => f.again)).toBe(true);
  }));
  // Somebody was too late at least once, or this run proved nothing.
  expect(who.reduce((n, p) => n + p.again, 0)).toBeGreaterThan(0);
  const results = sent.map((s) => s.result);
  expect(new Set(results).size).toBe(who.length);
  return results;
}

it("four people launch a coin at once, and all four have one", async () => {
  const who = await people(4);
  const coins = await atOnce(who, (p) => {
    const hash = Buffer.from(Keypair.random().rawPublicKey());
    return launchMoment(p.signer, { slug: `E2E${hash.toString("hex").slice(0, 6).toUpperCase()}`, title: "E2E at once", media: "", media_hash: hash, kind: 0 }, 60, 60);
  });
  for (const [i, c] of coins.entries()) expect((await coinView(c)).state.creator).toBe(who[i]!.key.publicKey());
}, 180_000);

it("two people send a gift at once, and each pays once", async () => {
  const who = await people(2, true), amount = toUnits("0.1");
  const usdc = (p: Person) => balances(p.key.publicKey()).then((b) => toUnits(b.usdc!));
  const had = await Promise.all(who.map(usdc));
  const gifts = await atOnce(who, (p) => sendGift(p.signer, { amount, claimKey: newClaimKey().publicKey, moment: "e2e-at-once", mediaHash: Buffer.alloc(32, 7) }));
  for (const [i, p] of who.entries()) {
    expect(had[i]! - (await usdc(p))).toBe(amount);
    expect((await getGift(gifts[i]!))!.from).toBe(p.key.publicKey());
  }
}, 180_000);

it("two founders open a raise at once, and the later one keeps the full time", async () => {
  const who = await people(2);
  const tokens = await Promise.all(who.map((p, i) => issueSaft(p.key, `ONCE${i}`)));
  const terms = (saft: string) => (): RaiseParams => {
    const privateEnd = Math.floor(Date.now() / 1000) + 60, publicEnd = privateEnd + 120;
    return {
      name: "E2E at once", saft, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("1"), hard_cap: toUnits("4"), private_cap: toUnits("2"), private_lot: toUnits("2"),
      private_end: BigInt(privateEnd), public_start: BigInt(privateEnd + 60), public_end: BigInt(publicEnd), ticket_size: toUnits("0.2"), max_tickets: 10, lottery_round: BigInt(roundAt(publicEnd) + 2),
      milestones: [{ bps: 10_000, title: "One step" }], veto_secs: 60n, veto_bps: 3000, refund_bonus: 0n, demo: true,
    };
  };
  const txs: string[] = [];
  const ids = await atOnce(who, async (p, i) => { const s = await createRaise(p.signer, terms(tokens[i]!.sac), []); txs[i] = s.txHash; return s; });
  for (const [i, id] of ids.entries()) {
    const r = (await getRaise(id))!, closed = Date.parse((await horizon.transactions().transaction(txs[i]!).call()).created_at) / 1000;
    expect(r.founder).toBe(who[i]!.key.publicKey());
    expect(Number(r.params.private_end) - closed).toBeGreaterThan(48);
  }
}, 180_000);
