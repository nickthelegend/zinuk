/**
 * Both sides of the 429.4967295 XLM limit, on Stellar testnet. The same small
 * call is sent twice from a fresh account: once offering 1 XLM less than a
 * transaction's fee field holds, once offering 1 XLM more. Only the offer is
 * that large. The network keeps what the call costs and returns the rest.
 */
import { Horizon, Keypair, rpc } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { COIN_ERRORS, ContractHandle, INCLUSION_FEE, MAX_FEE, TESTNET, friendbot, keypairSigner, recentCoins, type NetworkFee } from "../../src/index.js";

const horizon = new Horizon.Server(TESTNET.horizonUrl);
const server = new rpc.Server(TESTNET.rpcUrl);
const XLM = 10_000_000n;

it("sends a normal transaction just under the limit and a fee bump just over it", async () => {
  const k = Keypair.random();
  await friendbot(k.publicKey());
  const [coin] = await recentCoins(1);
  const shown: NetworkFee[] = [];
  const c = await ContractHandle.connect(coin!.coin, COIN_ERRORS, { ...keypairSigner(k), onFee: (fee) => void shown.push(fee) });

  for (const [over, name] of [[-1n, "under"], [1n, "over"]] as const) {
    const args = { from: k.publicKey(), spender: TESTNET.factory, amount: 5n + over, expiration_ledger: (await server.getLatestLedger()).sequence + 34_560 };
    const cost = await c.networkFee("approve", args);
    const { txHash } = await c.write("approve", args, { margin: MAX_FEE - INCLUSION_FEE - cost.simulated + over * XLM });
    const most = shown.at(-1)!.most;
    expect(most > MAX_FEE).toBe(over > 0n);

    // Horizon's own record: whether it was a fee bump, what was offered and what was kept.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = (await horizon.transactions().transaction(txHash).call()) as any;
    expect(got.successful).toBe(true);
    expect(!!got.fee_bump_transaction).toBe(over > 0n);
    if (over > 0n) expect(got.fee_bump_transaction.hash).toBe(txHash);
    expect(BigInt(got.max_fee) > MAX_FEE).toBe(over > 0n);
    expect(BigInt(got.fee_charged)).toBeLessThan(cost.simulated * 2n + XLM);
    console.log(`${name.padEnd(5)} ${txHash}  offered ${Number(got.max_fee) / 1e7} XLM, charged ${Number(got.fee_charged) / 1e7} XLM${got.fee_bump_transaction ? ", fee bump" : ""}`);
  }
}, 180_000);
