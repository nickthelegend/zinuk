/**
 * A founder who opens a raise without our app, on Stellar testnet with a fresh
 * account for each case. Every one of these issuers is locked at the end, and
 * two of them can still make tokens.
 */
import { Address, Asset, AuthRevocableFlag, Horizon, Keypair, Operation, TransactionBuilder, nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { TESTNET, checkRaise, ensureTrustline, friendbot, getRaise, raiseCount, sorobanOp, type Raise } from "../../src/index.js";
import { rpcFor } from "../../src/submit.js";

const horizon = new Horizon.Server(TESTNET.horizonUrl);
const lots = 1_000_000n * 10_000_000n;
const who = (a: string) => nativeToScVal(Address.fromString(a));
const call = (from: Keypair, contract: string, fn: string, args: xdr.ScVal[]) => sorobanOp(from, Operation.invokeContractFunction({ contract, function: fn, args }), TESTNET, 10_000_000n);
async function classic(source: Keypair, ops: ReturnType<typeof Operation.setOptions>[], signers = [source]) {
  const b = new TransactionBuilder(await horizon.loadAccount(source.publicKey()), { fee: "1000", networkPassphrase: TESTNET.passphrase });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(60).build();
  for (const s of signers) tx.sign(s);
  return (await horizon.submitTransaction(tx)).hash;
}
/** An issuer that may do one more thing before it is locked, and a raise with its token that has made none so far. */
async function raiseOf(before: (issuer: Keypair, asset: Asset, saft: string, friend: Keypair) => Promise<unknown>) {
  const friend = Keypair.random(), issuer = Keypair.random();
  await friendbot(friend.publicKey());
  await classic(friend, [Operation.createAccount({ destination: issuer.publicKey(), startingBalance: "20" }), Operation.setOptions({ source: issuer.publicKey(), setFlags: AuthRevocableFlag })], [friend, issuer]);
  const asset = new Asset("CHECK", issuer.publicKey()), saft = asset.contractId(TESTNET.passphrase);
  await sorobanOp(friend, Operation.createStellarAssetContract({ asset }));
  await before(issuer, asset, saft, friend);
  await classic(issuer, [Operation.setOptions({ masterWeight: 0 })]);
  const raise = { id: 0, minted: 0n, params: { saft, quote: TESTNET.usdcSac } } as unknown as Raise;
  return { friend, issuer, asset, saft, raise, check: async () => (await checkRaise(raise)).problems };
}

it.concurrent("a locked issuer with nothing left open passes", async () => {
  const { check } = await raiseOf(async () => undefined);
  expect(await check()).toEqual([]);
}, 180_000);

it.concurrent("an allowance signed before the lock is found, and so are the tokens made with it", async () => {
  const { check, friend, asset, saft, issuer } = await raiseOf(async (issuer, _, saft, friend) => {
    const until = (await rpcFor(TESTNET).getLatestLedger()).sequence + 100_000;
    await call(issuer, saft, "approve", [who(issuer.publicKey()), who(friend.publicKey()), nativeToScVal(lots, { type: "i128" }), nativeToScVal(until, { type: "u32" })]);
  });
  expect(await check()).toEqual([expect.stringContaining("let somebody else make tokens")]);
  await ensureTrustline(friend, asset);
  await call(friend, saft, "transfer_from", [who(friend.publicKey()), who(issuer.publicKey()), who(friend.publicKey()), nativeToScVal(lots, { type: "i128" })]);
  expect(await check()).toEqual([expect.stringContaining("let somebody else make tokens"), expect.stringContaining("more tokens than this raise has made")]);
}, 180_000);

it.concurrent("an open offer is found, and so are the tokens sold through it", async () => {
  const { check, friend, asset } = await raiseOf((issuer, asset) => classic(issuer, [Operation.manageSellOffer({ selling: asset, buying: Asset.native(), amount: "1000000", price: "0.0000001" })]));
  expect(await check()).toEqual([expect.stringContaining("left something open")]);
  await ensureTrustline(friend, asset);
  await classic(friend, [Operation.manageBuyOffer({ selling: Asset.native(), buying: asset, buyAmount: "1000000", price: "0.0000001" })]);
  // Nothing is open any more. Only the number of tokens still tells.
  expect(await check()).toEqual([expect.stringContaining("more tokens than this raise has made")]);
}, 180_000);

it("a raise that passed once is counted again on the next look", async () => {
  // A real raise whose tokens are out. The same with a wrong count must fail, although its issuer has passed before.
  for (let id = await raiseCount(); id > 0; id--) {
    const r = await getRaise(id);
    if (!r?.minted || (await checkRaise(r)).problems.length) continue;
    expect((await checkRaise({ ...r, id: 0, minted: r.minted - 1n })).problems).toEqual([expect.stringContaining("more tokens than this raise has made")]);
    return;
  }
  throw new Error("no raise with tokens on the launchpad yet: run scripts/full-house.ts raise first");
}, 120_000);
