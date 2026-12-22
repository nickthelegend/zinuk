/**
 * The single fee retry, on Stellar testnet. The first try sets aside less than
 * the simulation asked for, so the network takes it into a ledger and refuses
 * it with "insufficient refundable fee". The second one has to land by itself.
 */
import { Horizon, Keypair, rpc } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { COIN_ERRORS, ContractHandle, FeeDeclined, TESTNET, feeRanOutIn, friendbot, keypairSigner, recentCoins, type NetworkFee } from "../../src/index.js";

const horizon = new Horizon.Server(TESTNET.horizonUrl);
const server = new rpc.Server(TESTNET.rpcUrl);
const sent = async (k: Keypair) =>
  (await horizon.transactions().forAccount(k.publicKey()).includeFailed(true).order("asc").limit(20).call()).records.filter((t) => t.source_account === k.publicKey());

it("shows the cost first, sends nothing when it is declined, and retries once when the refundable fee ran out", async () => {
  const k = Keypair.random();
  await friendbot(k.publicKey());
  const [coin] = await recentCoins(1);
  // A two-day allowance: nearly all of its cost is rent, which is the refundable part.
  const args = { from: k.publicKey(), spender: TESTNET.factory, amount: 1n, expiration_ledger: (await server.getLatestLedger()).sequence + 34_560 };

  const no = await ContractHandle.connect(coin!.coin, COIN_ERRORS, { ...keypairSigner(k), onFee: () => { throw new FeeDeclined(); } });
  await expect(no.write("approve", args)).rejects.toThrow("Cancelled. Nothing was sent.");
  expect(await sent(k)).toHaveLength(0);

  const shown: NetworkFee[] = [];
  const yes = await ContractHandle.connect(coin!.coin, COIN_ERRORS, { ...keypairSigner(k), onFee: (fee) => void shown.push(fee) });
  const cost = await yes.networkFee("approve", args);
  const { txHash } = await yes.write("approve", args, { margin: -cost.simulated / 2n });

  await expect.poll(async () => (await sent(k)).length, { timeout: 30_000 }).toBe(2);
  const [first, second] = await sent(k);
  expect(first!.successful).toBe(false);
  const failed = await server.getTransaction(first!.hash);
  expect(failed.status === "FAILED" && feeRanOutIn(failed.resultXdr)).toBe(true);
  expect(second!.successful).toBe(true);
  expect(second!.hash).toBe(txHash);
  expect(shown[0]!.call).toBe("approve");
  console.log(`refused ${first!.hash}\nlanded  ${second!.hash}`);
}, 120_000);
