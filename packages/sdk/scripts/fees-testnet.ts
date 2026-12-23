/**
 * What each Zinuk call costs in network fees on Stellar testnet right now, and
 * whether it needs a fee bump (more than 429.4967295 XLM). Every call is only
 * simulated, from public accounts: no wallet, nothing signed, nothing sent.
 *   pnpm --filter @zinuk/sdk exec tsx --conditions=source scripts/fees-testnet.ts
 */
import { Address, Asset, Contract, Operation, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import {
  FEE_LIMIT, TESTNET, accountSalt, coin, coinView, factory, getRaise, gifts, kol, launchpad, newClaimKey, raiseCount, raiseFee, randomBytes, recentCoins, sealBid, sealTicket, softwarePasskey, toUnits,
  type NetworkFee, type Signer,
} from "../src/index.js";

const server = new rpc.Server(TESTNET.rpcUrl);
/** Two of Zinuk's own sample accounts; both already hold USDC. */
const DUCK = "GCJJSNAR4FQHHEBF6NLQ4PZISY4OGPXY2J77DKTKJ6RG4RFQEHGYB5U2";
const SAMPLE = "GAY5GJA7Y7JX64JQTG7T3EXEMBCTNBB7WGA2AYRJRUNFDFOXKUFVJZSS";
const never = async () => {
  throw new Error("simulation only");
};
const as = (publicKey: string): Signer => ({ publicKey, signTransaction: never, signAuthEntry: never }) as unknown as Signer;

function row(name: string, who: string, xlm: number | null, note = "") {
  const bump = xlm !== null && xlm * 1e7 > FEE_LIMIT ? "needs a fee bump " : "";
  console.log(`${name.padEnd(36)} ${(xlm === null ? "-" : xlm.toFixed(2)).padStart(8)} XLM  ${who.padEnd(7)} ${bump}${note}`);
}
async function net(name: string, who: string, fee: () => Promise<NetworkFee>) {
  try {
    row(name, who, Number((await fee()).simulated) / 1e7);
  } catch (e) {
    row(name, who, null, (e as Error).message.slice(0, 120));
  }
}
async function op(name: string, who: string, operation: xdr.Operation) {
  const tx = new TransactionBuilder(await server.getAccount(DUCK), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(operation).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) return row(name, who, null, sim.error.split("\n")[0]!.slice(0, 120));
  row(name, who, Number(sim.minResourceFee) / 1e7);
}

console.log(new Date().toISOString());
const f = await factory(as(DUCK));
const slug = `fee-${Math.random().toString(36).slice(2, 8)}`;
await net("coin: launch", "user", () => f.networkFee("launch", { creator: DUCK, meta: { slug, title: "Fee check", media: "/media/x.webm", media_hash: Buffer.from(randomBytes(32)), kind: 0 }, commit_secs: 60n, reveal_secs: 60n }));
await net("raise: open one", "user", () => raiseFee());
await op("raise: SAFT asset contract", "user", Operation.createStellarAssetContract({ asset: new Asset("FEECHK", DUCK) }));

let joined = false;
let bid = false;
for (let id = await raiseCount(); id > 0; id--) {
  const r = await getRaise(id);
  const t = Date.now() / 1000;
  if (!r || r.status !== 0) continue;
  if (!joined && Number(r.params.public_start) < t && Number(r.params.public_end) > t) {
    joined = true;
    for (const a of [DUCK, SAMPLE]) await net(`raise ${id}: join, public (${a.slice(0, 4)})`, "user", async () => (await launchpad(as(a))).networkFee("enter", { id, investor: a, tickets: 1 }));
  }
  if (!bid && Number(r.params.private_end) > t) {
    bid = true;
    const s = sealTicket(DUCK, 1n);
    await net(`raise ${id}: private bid`, "user", async () => (await launchpad(as(DUCK))).networkFee("commit_private", { id, investor: DUCK, commitment: Buffer.from(s.commitment), escrow: 1n }));
  }
}

const views = [];
for (const l of await recentCoins(20)) views.push(await coinView(l.coin).catch(() => null));
console.log("coin phases:", views.map((v) => v?.phase).join(", "));
const trading = views.find((v) => v?.phase === "trading" && v.state.curve_sold + 5 < v.config.curve_units);
if (trading) {
  for (const a of [DUCK, SAMPLE]) await net(`coin: buy (${a.slice(0, 4)})`, "user", async () => (await coin(trading.id, as(a))).networkFee("buy", { buyer: a, quantity: 1, max_cost: toUnits("5") }));
}
const open = views.find((v) => v?.phase === "bidding");
if (open) {
  const s = sealBid(DUCK, 10, open.config.base_price * 2n);
  await net("coin: sealed bid", "user", async () => (await coin(open.id, as(DUCK))).networkFee("commit", { bidder: DUCK, commitment: Buffer.from(s.commitment), escrow: open.config.escrow_lot }));
}
const key = newClaimKey();
await net("gift: send", "user", async () => (await gifts(as(DUCK))).networkFee("send", { from: DUCK, token: TESTNET.usdcSac, amount: toUnits("0.1"), claim_key: Buffer.from(key.publicKey), moment: "", media_hash: Buffer.alloc(32), expires_in: 604_800n }));
await net("tip a creator", "user", async () => (await gifts(as(DUCK))).networkFee("tip", { from: DUCK, to: SAMPLE, token: TESTNET.usdcSac, amount: toUnits("0.1"), moment: "fee-check" }));
await net("tip a Bluesky account", "user", async () => (await kol(as(DUCK))).networkFee("tip", { from: DUCK, did: "did:plc:z72i7hdynmk6r22z27h6tvur", token: TESTNET.usdcSac, amount: toUnits("0.1"), uri: "" }));
const pk = softwarePasskey();
await op("passkey account: create", "server", Operation.createCustomContract({
  address: Address.fromString(DUCK),
  wasmHash: Buffer.from(TESTNET.accountWasmHash, "hex"),
  salt: Buffer.from(accountSalt(pk.publicKey)),
  constructorArgs: [nativeToScVal(Buffer.from(pk.publicKey))],
}));

// How long the shared entries (contracts and code) stay paid for.
const { sequence } = await server.getLatestLedger();
const keys: [string, xdr.LedgerKey][] = [];
for (const [n, id] of [["factory", TESTNET.factory], ["gifts", TESTNET.gifts], ["kol", TESTNET.kol], ["launchpad", TESTNET.launchpad]] as const) {
  keys.push([n, new Contract(id).getFootprint()]);
}
for (const [n, h] of [["coin code", TESTNET.coinWasmHash], ["coin code v1", TESTNET.coinWasmHashV1], ["account code", TESTNET.accountWasmHash]] as const) {
  keys.push([n, xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, "hex") }))]);
}
console.log("\nstorage already paid until");
const res = await server.getLedgerEntries(...keys.map(([, k]) => k));
for (const [n, k] of keys) {
  const e = res.entries.find((x) => x.key.toXDR("base64") === k.toXDR("base64"));
  if (!e) { console.log(`  ${n.padEnd(14)} not live`); continue; }
  const days = ((e.liveUntilLedgerSeq ?? sequence) - sequence) / 17_280;
  console.log(`  ${n.padEnd(14)} ${days.toFixed(1)} days, ${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}`);
}
