/**
 * What each Juno call costs in network fees on Stellar testnet right now.
 * A fresh account is funded by friendbot and buys a little test USDC; every
 * call below is then only simulated from it, never sent.
 *   pnpm --filter @juno/sdk exec tsx --conditions=source scripts/fees-testnet.ts
 */
import { Address, Asset, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import {
  TESTNET, accountSalt, buyUsdc, coin, factory, friendbot, gifts, keypairSigner, kol, newClaimKey, randomBytes, recentCoins, coinView, sealBid, softwarePasskey, toUnits,
  type ContractHandle,
} from "../src/index.js";

const server = new rpc.Server(TESTNET.rpcUrl);
/** One of Juno's own sample accounts; it already holds USDC, so it can take a tip. */
const SAMPLE = "GAY5GJA7Y7JX64JQTG7T3EXEMBCTNBB7WGA2AYRJRUNFDFOXKUFVJZSS";
const xlm = (stroops: bigint | number | string) => (Number(stroops) / 1e7).toFixed(2).padStart(8);
/** The transaction's fee field is a u32 of stroops. */
const LIMIT = 4_294_967_295;
const rows: { call: string; payer: string; fee: number | null; note: string }[] = [];
function row(call: string, payer: string, fee: number | null, note = "") {
  rows.push({ call, payer, fee, note });
  console.log(`${call.padEnd(44)} ${fee === null ? "       -" : xlm(fee)} XLM  ${payer.padEnd(8)} ${fee && fee > LIMIT ? "OVER THE FEE LIMIT " : ""}${note}`);
}

const kp = Keypair.random();
await friendbot(kp.publicKey());
await buyUsdc(kp, "60");
const me = keypairSigner(kp);
console.log(`${new Date().toISOString()}  fresh account ${kp.publicKey()}\n`);

async function op(call: string, payer: string, operation: xdr.Operation) {
  const acc = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(acc, { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(operation).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) return row(call, payer, null, `simulation failed: ${sim.error.split("\n")[0]!.slice(0, 120)}`);
  row(call, payer, Number(sim.minResourceFee));
}
async function call(label: string, payer: string, c: ContractHandle, name: string, args?: object) {
  try {
    row(label, payer, Number((await c.networkFee(name, args)).simulated));
  } catch (e) {
    row(label, payer, null, (e as Error).message.slice(0, 120));
  }
}

// A passkey account: Juno's server sends and pays for the deploy.
const pk = softwarePasskey();
await op("passkey account: create", "server", Operation.createCustomContract({
  address: Address.fromString(kp.publicKey()),
  wasmHash: Buffer.from(TESTNET.accountWasmHash, "hex"),
  salt: Buffer.from(accountSalt(pk.publicKey)),
  constructorArgs: [nativeToScVal(Buffer.from(pk.publicKey))],
}));

const f = await factory(me);
const meta = { slug: `fee-${kp.publicKey().slice(-5).toLowerCase()}`, title: "Fee check", media: "/media/x.webm", media_hash: Buffer.from(randomBytes(32)), kind: 0 };
await call("coin: launch", "user", f, "launch", { creator: me.publicKey, meta, commit_secs: 60n, reveal_secs: 60n });

// The newest settled coin with room on its curve, for a first buy; the newest open one for a bid.
const views = [];
for (const l of await recentCoins(12)) views.push(await coinView(l.coin).catch(() => null));
const trading = views.find((v) => v?.phase === "trading" && v.state.curve_sold + 5 < v.config.curve_units);
if (trading) {
  const c = await coin(trading.id, me);
  await call(`coin: first buy ($${trading.meta.slug})`, "user", c, "buy", { buyer: me.publicKey, quantity: 1, max_cost: toUnits("5") });
}
const open = views.find((v) => v?.phase === "bidding");
if (open) {
  const s = sealBid(me.publicKey, 10, open.config.base_price * 2n);
  await call(`coin: sealed bid ($${open.meta.slug})`, "user", await coin(open.id, me), "commit", { bidder: me.publicKey, commitment: Buffer.from(s.commitment), escrow: open.config.escrow_lot });
}

const key = newClaimKey();
await call("gift: send", "user", await gifts(me), "send", { from: me.publicKey, token: TESTNET.usdcSac, amount: toUnits("1"), claim_key: Buffer.from(key.publicKey), moment: "", media_hash: Buffer.alloc(32), expires_in: 604_800n });
await call("moment: tip a creator", "user", await gifts(me), "tip", { from: me.publicKey, to: SAMPLE, token: TESTNET.usdcSac, amount: toUnits("0.1"), moment: "fee-check" });
await call("kol: tip a Bluesky account", "user", await kol(me), "tip", { from: me.publicKey, did: "did:plc:z72i7hdynmk6r22z27h6tvur", token: TESTNET.usdcSac, amount: toUnits("0.1"), uri: "" });
await op("raise: SAFT asset contract", "user", Operation.createStellarAssetContract({ asset: new Asset("FEECHK", kp.publicKey()) }));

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
