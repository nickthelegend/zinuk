/**
 * Pay testnet storage rent for the deployed contracts and their code from outside, without redeploying.
 *
 * Every write tops these up to 60 days once under 30 are left, code included. When testnet rent
 * spikes, that one top-up costs more than a transaction may pay (429 XLM) and the write fails, for
 * every coin at once: they share the code. This keeps the entries away from the 30 day line, in
 * steps that each stay under 400 XLM.
 *
 *   pnpm extend:storage                  print expiry dates and today's cost, send nothing
 *   pnpm extend:storage --send           pay it, in the order printed
 *   ... --until 2027-05-21T12:00Z        when the first automatic top-up may happen (default); it runs out 30 days later
 *
 * It stops when a new 1 KB, 30 day entry costs over 60 XLM. The payer is one throwaway testnet
 * account made for this and funded by Friendbot. Its key lives in .secrets/ (gitignored) and is
 * never printed.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Buffer } from "buffer";
import { Address, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { READ_ACCOUNT, TESTNET, feeRanOutIn, friendbot } from "../src/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const DAY = 17_280; // ledgers of 5 s
const TOP_UP_AT = 30 * DAY; // BUMP in contracts/factory and contracts/coin
const STEP_MAX = 400; // XLM one transaction may pay
const HEADROOM = 1.15; // the price can move between the simulation and the ledger; what isn't used comes back
const KB_MAX = 60; // XLM for a new 1 KB, 30 day entry
const KEY = join(ROOT, ".secrets/extend-storage.secret");
const LOG = join(ROOT, "deployments/storage.jsonl");

const arg = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
const send = process.argv.includes("--send");
const until = new Date(arg("--until") ?? "2027-05-21T12:00:00Z");
if (Number.isNaN(until.getTime())) throw new Error("--until needs a date, like 2027-01-31T12:00Z");

const read = (f: string) => JSON.parse(readFileSync(join(ROOT, "deployments", f), "utf8"));
const d = read("testnet.json");
const samples: { coin: string; slug?: string }[] = Object.values(read("samples.json")).flat().filter((x: any) => x?.coin) as any;
const server = new rpc.Server(TESTNET.rpcUrl);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const day = (t: Date) => t.toISOString().slice(0, 16).replace("T", " ");
const at = (ledger: number, now: number) => new Date(Date.now() + (ledger - now) * 5000);

const instance = (id: string) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));
const code = (hash: string) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));
type Entry = { name: string; key: xdr.LedgerKey };
const entries: Entry[] = [
  { name: "factory instance", key: instance(d.factory.contract) },
  { name: "factory code", key: code(d.factory.wasmHash) },
  { name: "coin code v2", key: code(d.coinWasm.wasmHash) },
  { name: "coin code v1", key: code(d.coinWasmV1.wasmHash) },
  ...(["gifts", "kol", "launchpad"] as const).flatMap((n) => [{ name: `${n} instance`, key: instance(d[n].contract) }, { name: `${n} code`, key: code(d[n].wasmHash) }]),
  { name: "passkey account code", key: code(d.accountWasm.wasmHash) },
  ...samples.map((s) => ({ name: `sample coin ${s.slug ?? s.coin.slice(0, 6)}`, key: instance(s.coin) })),
];

async function expiry(e: Entry) {
  const res = await server.getLedgerEntries(e.key);
  const live = res.entries[0]?.liveUntilLedgerSeq;
  if (!live) throw new Error(`${e.name}: testnet returned no expiry`);
  return { live, now: res.latestLedger };
}

/** XLM for a new 1 KB entry paid for 30 days, from the network's own settings (CAP-66 rent price). */
async function kbPrice(): Promise<number> {
  const id = xdr.ConfigSettingId as any;
  const key = (i: any) => xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: i }));
  const res = await server.getLedgerEntries(key(id.configSettingContractLedgerCostV0), key(id.configSettingStateArchival), key(id.configSettingLiveSorobanStateSizeWindow));
  const all = Object.assign({}, ...res.entries.map((e: any) => ({ [e.val.configSetting.type]: e.val.configSetting })));
  const cost = all.configSettingContractLedgerCostV0.contractLedgerCost, archival = all.configSettingStateArchival.stateArchivalSettings;
  const window: bigint[] = all.configSettingLiveSorobanStateSizeWindow.liveSorobanStateSizeWindow;
  const avg = window.reduce((a, b) => a + Number(b), 0) / window.length, target = Number(cost.sorobanStateTargetSizeBytes);
  const low = Number(cost.rentFee1KbSorobanStateSizeLow), high = Number(cost.rentFee1KbSorobanStateSizeHigh);
  const rate = avg < target ? Math.max(1000, low + ((high - low) * avg) / target) : high + (Number(cost.sorobanStateRentFeeGrowthFactor) * (high - low) * (avg - target)) / target;
  return (rate * 30 * DAY) / Number(archival.persistentRentRateDenominator) / 1e7;
}

/** Simulated XLM for making the entry live `extendTo` ledgers from now, and the transaction to do it. */
async function simulate(e: Entry, extendTo: number, source: string) {
  const build = async (fee: string, data: xdr.SorobanTransactionData) =>
    new TransactionBuilder(await server.getAccount(source), { fee, networkPassphrase: TESTNET.passphrase }).addOperation(Operation.extendFootprintTtl({ extendTo })).setSorobanData(data).setTimeout(60).build();
  const sim = await server.simulateTransaction(await build("100", new SorobanDataBuilder().setReadOnly([e.key]).build()));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${e.name}: simulation failed: ${sim.error}`);
  return {
    cost: Number(sim.minResourceFee) / 1e7,
    // The builder adds the resource fee in the footprint data to this inclusion fee.
    tx: () => build("1000", sim.transactionData.setResourceFee(BigInt(Math.ceil(Number(sim.minResourceFee) * HEADROOM))).build()),
  };
}

const spare = async (pk: string) => {
  const e: any = (await server.getLedgerEntries(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(pk).xdrAccountId() })))).entries[0];
  return e ? Number(e.val.account.balance) / 1e7 - 5 : 0;
};
async function payer(): Promise<Keypair> {
  if (existsSync(KEY)) return Keypair.fromSecret(readFileSync(KEY, "utf8").trim());
  const k = Keypair.random();
  mkdirSync(dirname(KEY), { recursive: true });
  writeFileSync(KEY, `${k.secret()}\n`, { mode: 0o600 });
  await friendbot(k.publicKey());
  for (let i = 0; i < 15 && (await spare(k.publicKey())) <= 0; i++) await wait(1000);
  return k;
}

const plan: { e: Entry; goal: number }[] = [];
let total = 0;
for (const e of entries) {
  const { live, now } = await expiry(e);
  const goal = now + Math.ceil((until.getTime() - Date.now()) / 5000) + TOP_UP_AT; // the entry must live this long
  const missing = goal - live;
  const cost = missing > 0 ? (await simulate(e, goal - now, READ_ACCOUNT)).cost : 0;
  total += cost;
  if (missing > 60) plan.push({ e, goal });
  console.log(`${e.name.padEnd(26)} runs out ${day(at(live, now))}  first top-up ${day(at(live - TOP_UP_AT, now))}  ${missing > 0 ? `+${(missing / DAY).toFixed(1)} days: ${cost.toFixed(2)} XLM` : "far enough"}`);
}
console.log(`${total.toFixed(2)} XLM in all, to move the first top-up to ${day(until)} UTC. A new 1 KB, 30 day entry costs ${(await kbPrice()).toFixed(2)} XLM (stops over ${KB_MAX}).`);
if (!send) {
  console.log("Nothing sent. Add --send to pay it.");
  process.exit(0);
}

const from = await payer();
const me = from.publicKey();
console.log(`payer ${me}, ${(await spare(me)).toFixed(0)} XLM to spend`);
for (const { e, goal } of plan) {
  let spent = 0, late = 0;
  for (;;) {
    const { live, now } = await expiry(e);
    const missing = goal - live;
    if (missing < 60) break; // within five minutes
    const kb = await kbPrice();
    if (kb > KB_MAX) throw new Error(`a new 1 KB, 30 day entry now costs ${kb.toFixed(1)} XLM, over ${KB_MAX}; stopped at ${e.name}`);
    let step = missing;
    let s = await simulate(e, live - now + step, me);
    // Rent is linear in time, so one probe sizes the step; a second look catches a price that just moved.
    while (s.cost * HEADROOM > STEP_MAX) {
      step = Math.floor((step * STEP_MAX * 0.97) / HEADROOM / s.cost);
      s = await simulate(e, live - now + step, me);
    }
    const before = await spare(me);
    if (before < s.cost * HEADROOM) throw new Error(`the payer has ${before.toFixed(0)} XLM left and ${e.name} needs ${s.cost.toFixed(0)}; stopped here`);
    const tx = await s.tx();
    tx.sign(from);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "TRY_AGAIN_LATER") { await wait(5000); continue; }
    if (sent.status !== "PENDING") throw new Error(`${e.name}: testnet refused ${sent.hash}: ${sent.status}`);
    const res = await server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
    if (res.status === "FAILED" && feeRanOutIn(res.resultXdr) && late++ < 3) { console.log(`  ${sent.hash} came too late for its price, trying again`); continue; }
    if (res.status !== "SUCCESS") throw new Error(`${e.name}: ${sent.hash} ended ${res.status}`);
    const paid = before - (await spare(me));
    spent += paid;
    appendFileSync(LOG, JSON.stringify({ entry: e.name, hash: sent.hash, ledger: res.ledger, days: Number((step / DAY).toFixed(3)), xlm: Number(paid.toFixed(3)), payer: me, at: new Date().toISOString() }) + "\n");
    console.log(`${e.name}: +${(step / DAY).toFixed(2)} days, ${paid.toFixed(2)} XLM  ${sent.hash}`);
  }
  const { live, now } = await expiry(e);
  console.log(`${e.name} done: ${spent.toFixed(2)} XLM. Runs out ${day(at(live, now))}, first top-up ${day(at(live - TOP_UP_AT, now))} UTC`);
}
