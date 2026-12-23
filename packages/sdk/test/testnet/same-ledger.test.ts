/**
 * People bidding at the same moment, on Stellar testnet with fresh accounts.
 *
 * Every bid makes the coin's bidder list 44 bytes longer. A transaction declares
 * how much it will write, so bids that were simulated together used to fail with
 * `resource_limit_exceeded` for everyone but the first to land.
 */
import { Address, Horizon, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { TESTNET, buyUsdc, coinView, commitBid, deployAccount, escrowFor, friendbot, invokeAsAccount, keypairSigner, launchMoment, sealBid, softwarePasskey } from "../../src/index.js";

const horizon = new Horizon.Server(TESTNET.horizonUrl);
const AMOUNT = 20;
const PRICE = 20_000n;

/** Fresh wallets with test USDC, and a coin the first of them launched. */
async function opening(people: number) {
  const wallets = Array.from({ length: people }, () => Keypair.random());
  await Promise.all(wallets.map(async (k) => (await friendbot(k.publicKey()), await buyUsdc(k, "2"))));
  const hash = Buffer.from(Keypair.random().rawPublicKey());
  const slug = `E2E${hash.toString("hex").slice(0, 6).toUpperCase()}`;
  const { result: id } = await launchMoment(keypairSigner(wallets[0]!), { slug, title: "E2E same-ledger bids", media: "", media_hash: hash, kind: 0 }, 60, 60);
  const escrow = escrowFor(AMOUNT, PRICE, (await coinView(id)).config.escrow_lot);
  return { wallets, id, escrow };
}
const bidAs = (k: Keypair, id: string, escrow: bigint) => commitBid(keypairSigner(k), id, sealBid(k.publicKey(), AMOUNT, PRICE).commitment, escrow);
const ledgerOf = async (tx: string) => (await horizon.transactions().transaction(tx).call()).ledger_attr;
async function failedTxs(k: Keypair) {
  const history = await horizon.transactions().forAccount(k.publicKey()).includeFailed(true).limit(50).call();
  return history.records.filter((t) => !t.successful).map((t) => t.hash);
}

it.concurrent("six people bid at once and every first try lands", async () => {
  const { wallets, id, escrow } = await opening(6);
  // The launch itself may need a second try when somebody else launches in the same ledger. This is about the bids.
  const before = new Set((await Promise.all(wallets.map(failedTxs))).flat());
  const sent = await Promise.all(wallets.map((k) => bidAs(k, id, escrow)));
  // At least two shared a ledger, or this run proved nothing.
  expect(new Set(await Promise.all(sent.map((s) => ledgerOf(s.txHash)))).size).toBeLessThan(6);
  for (const k of wallets) expect((await failedTxs(k)).filter((h) => !before.has(h))).toEqual([]);
  expect((await coinView(id)).state.bids).toBe(6);
}, 180_000);

it.concurrent("a passkey account's bid lands beside three wallets' bids", async () => {
  const sponsor = Keypair.random();
  await friendbot(sponsor.publicKey());
  await buyUsdc(sponsor, "2");
  const pk = softwarePasskey();
  const acct = await deployAccount(sponsor, pk.publicKey);
  const { wallets, id, escrow } = await opening(3);
  const { contract } = await import("@stellar/stellar-sdk");
  const usdc = await contract.Client.from({ contractId: TESTNET.usdcSac, rpcUrl: TESTNET.rpcUrl, networkPassphrase: TESTNET.passphrase, ...keypairSigner(sponsor) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (await (usdc as any).transfer({ from: sponsor.publicKey(), to: acct.contractId, amount: 10_000_000n })).signAndSend();

  const mine = sealBid(acct.contractId, AMOUNT, PRICE).commitment;
  const args = [Address.fromString(acct.contractId).toScVal(), xdr.ScVal.scvBytes(Buffer.from(mine)), nativeToScVal(escrow, { type: "i128" })];
  const [passkey, ...others] = await Promise.all([invokeAsAccount(sponsor, { contractId: acct.contractId, ...pk }, id, "commit", args), ...wallets.map((k) => bidAs(k, id, escrow))]);
  expect(others).toHaveLength(3);
  expect(await ledgerOf(passkey.txHash)).toBeGreaterThan(0);
  expect(await failedTxs(sponsor)).toEqual([]);
  expect((await coinView(id)).state.bids).toBe(4);
}, 180_000);
