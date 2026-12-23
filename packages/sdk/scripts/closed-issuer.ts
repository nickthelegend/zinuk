/**
 * What happens to the investors' money when a founder closes the token's
 * issuer account after the lottery? The contract's tests can't delete an
 * account, so this does it on testnet: a raise with three investors, the draw,
 * the issuer merged away, and then every way to the money.
 *
 *   tsx --conditions=source scripts/closed-issuer.ts
 *
 * Friendbot wallets, made for this run and forgotten after it. The result goes
 * to deployments/e2e/<time>-closed-issuer.json.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Address, Asset, AuthRevocableFlag, Horizon, Keypair, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import {
  TESTNET, balances, buyUsdc, claimMilestone, claimRaise, commitPrivate, createRaise, drand, draw, ensureTrustline, enterSale, friendbot, fromUnits, getRaise, keypairSigner, position,
  refundVetoed, revealPrivate, roundAt, roundTime, sealTicket, sorobanOp, toUnits, veto, type RaiseParams, type ZinukError,
} from "../src/index.js";
import { root } from "./lib/cast.js";

const started = new Date().toISOString();
const txs: { label: string; tx: string }[] = [];
const log = (label: string, tx?: string | null) => { if (tx) { txs.push({ label, tx }); console.log(`  ${label}: ${tx}`); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = (unix: number) => sleep(Math.max(0, unix * 1000 - Date.now() + 7000));
const horizon = new Horizon.Server(TESTNET.horizonUrl);
const usdc = async (kp: Keypair) => toUnits((await balances(kp.publicKey())).usdc ?? "0");
async function classic(source: Keypair, ops: Parameters<TransactionBuilder["addOperation"]>[0][], signers: Keypair[]) {
  const b = new TransactionBuilder(await horizon.loadAccount(source.publicKey()), { fee: "1000", networkPassphrase: TESTNET.passphrase });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(60).build();
  for (const s of signers) tx.sign(s);
  return (await horizon.submitTransaction(tx)).hash;
}

const [boss, anna, ben, cleo] = [0, 1, 2, 3].map(() => Keypair.random()) as [Keypair, Keypair, Keypair, Keypair];
const people = [["Anna", anna], ["Ben", ben], ["Cleo", cleo]] as const;
await Promise.all([boss, anna, ben, cleo].map(async (kp) => { await friendbot(kp.publicKey()); await buyUsdc(kp, "60"); }));
const founder = keypairSigner(boss);

// The same steps as issueSaft, except that this founder keeps the issuer's key.
const issuer = Keypair.random();
const asset = new Asset("GONE", issuer.publicKey());
const saft = asset.contractId(TESTNET.passphrase);
log("issuer account, its key kept by the founder", await classic(boss, [Operation.createAccount({ destination: issuer.publicKey(), startingBalance: "4" }), Operation.setOptions({ source: issuer.publicKey(), setFlags: AuthRevocableFlag })], [boss, issuer]));
log("the token's asset contract", await sorobanOp(boss, Operation.createStellarAssetContract({ asset })));
log("the launchpad takes the token", await sorobanOp(issuer, Operation.invokeContractFunction({ contract: TESTNET.launchpad, function: "take_token", args: [saft, founder.publicKey].map((a) => nativeToScVal(Address.fromString(a))) }), TESTNET, 10_000_000n));
await Promise.all(people.map(([, kp]) => ensureTrustline(kp, asset)));
const before = await Promise.all(people.map(([, kp]) => usdc(kp)));

const t = Math.floor(Date.now() / 1000);
const p: RaiseParams = {
  name: "E2E closed issuer", saft, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("3"), hard_cap: toUnits("5"), private_cap: toUnits("2"), private_lot: toUnits("1"),
  private_end: BigInt(t + 60), public_start: BigInt(t + 120), public_end: BigInt(t + 180), ticket_size: toUnits("1"), max_tickets: 3, lottery_round: BigInt(roundAt(t + 180) + 5),
  milestones: [{ bps: 5000, title: "First half" }, { bps: 5000, title: "Second half" }], veto_secs: 90n, veto_bps: 3000, refund_bonus: toUnits("0.5"), demo: true,
};
const made = await createRaise(founder, p, [anna.publicKey()]);
const id = made.result;
log(`raise #${id} opened`, made.txHash);
const ticket = sealTicket(anna.publicKey(), toUnits("2"));
log("Anna seals a private bid with 3 USDC", (await commitPrivate(keypairSigner(anna), id, ticket.commitment, toUnits("3"))).txHash);
await until(t + 60);
log("Anna opens it: 2 USDC", (await revealPrivate(keypairSigner(anna), id, anna.publicKey(), ticket.amount, ticket.salt)).txHash);
await until(t + 120);
log("Ben buys 3 tickets", (await enterSale(keypairSigner(ben), id, 3)).txHash);
log("Cleo buys 2 tickets, more than there are", (await enterSale(keypairSigner(cleo), id, 2)).txHash);
await until(Math.max(t + 180, roundTime(Number(p.lottery_round))));
log("the drand round", (await drand.submitRound(founder, Number(p.lottery_round)))?.txHash);
const drawn = await draw(founder, id);
if (!drawn.result) throw new Error("the raise missed its minimum");
log("the lottery is drawn", drawn.txHash);

log("the founder closes the issuer account", await classic(issuer, [Operation.accountMerge({ destination: founder.publicKey })], [issuer]));
const gone = await horizon.loadAccount(issuer.publicKey()).then(() => false, (e) => e?.response?.status === 404);
if (!gone) throw new Error("the issuer account is still there");

const due: bigint[] = [], got: bigint[] = [], second: string[] = [];
for (const [i, [name, kp]] of people.entries()) {
  const at = await position(id, kp.publicKey());
  due[i] = at.private_escrow + at.public_paid - at.accepted;
  const had = await usdc(kp);
  const first = await claimRaise(keypairSigner(kp), id, kp.publicKey()).then((r) => r, (e: ZinukError) => e);
  if (due[i] > 0n) {
    if (!("txHash" in first)) throw new Error(`${name}'s claim failed with ${fromUnits(due[i]!)} USDC due: ${first.code ?? first.message}`);
    log(`${name} claims: ${fromUnits(due[i]!)} USDC back, no token`, first.txHash);
  } else if ("txHash" in first) throw new Error(`${name} had nothing due, but the claim went through`);
  got[i] = (await usdc(kp)) - had;
  if (got[i] !== due[i]) throw new Error(`${name} got ${got[i]} instead of ${due[i]}`);
  second[i] = await claimRaise(keypairSigner(kp), id, kp.publicKey()).then(() => "went through", (e: ZinukError) => e.code ?? e.message);
  if (second[i] !== "TokenNotReady") throw new Error(`${name}'s second claim: ${second[i]}`);
  const after = await position(id, kp.publicKey());
  // A call that has nothing to pay and can't bring the token either is refused, and leaves no trace.
  if (after.refunded !== due[i]! > 0n || after.claimed) throw new Error(`${name}: refunded ${after.refunded}, claimed ${after.claimed}`);
}
console.log(`  claims again: ${second.join(", ")}`);

// The rest of the money lies in the raise. Without a token holders can still stop it.
log("the founder claims the first step", (await claimMilestone(founder, id, 0, "Closed issuer test, no product")).txHash);
for (const [name, kp] of people) {
  if ((await getRaise(id))!.status === 3) break;
  if ((await position(id, kp.publicKey())).saft > 0n) log(`${name} stops the money`, (await veto(keypairSigner(kp), id, 0)).txHash);
}
if ((await getRaise(id))!.status !== 3) throw new Error("the raise wasn't stopped");
for (const [name, kp] of people) if ((await position(id, kp.publicKey())).saft > 0n) log(`${name} takes their share back`, (await refundVetoed(keypairSigner(kp), id)).txHash);
const end = await Promise.all(people.map(([, kp]) => usdc(kp)));
const net = end.map((x, i) => x - before[i]!);
console.log(`  against before the raise: ${net.map((x, i) => `${people[i]![0]} ${fromUnits(x)}`).join(", ")} USDC`);
if (net.some((x) => x < 0n)) throw new Error("somebody lost money");
writeFileSync(join(root, `deployments/e2e/${started.replace(/[:.]/g, "-")}-closed-issuer.json`), `${JSON.stringify({
  started, finished: new Date().toISOString(), which: "closed-issuer", launchpad: TESTNET.launchpad, raise: id, issuer: issuer.publicKey(), txs,
  facts: Object.fromEntries(people.map(([name], i) => [name, { due: fromUnits(due[i]!), returned: fromUnits(got[i]!), secondClaim: second[i], againstBefore: fromUnits(net[i]!) }])),
}, null, 2)}\n`);
console.log("done");
