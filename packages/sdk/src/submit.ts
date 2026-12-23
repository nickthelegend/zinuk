/** Sending transactions so that a slow answer or a second tap can't lose or repeat a payment. */
import { Horizon, rpc, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import type { ZinukNetwork } from "./network.js";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tails = new Map<string, Promise<unknown>>();

/**
 * One transaction at a time per account. Two built at once carry the same
 * sequence number, so the network keeps one and silently drops the other: a
 * coin launched while the wallet was still buying its test USDC never landed.
 */
export function inTurn<T>(address: string, run: () => Promise<T>): Promise<T> {
  const next = (tails.get(address) ?? Promise.resolve()).then(run, run);
  const tail = next.then(() => undefined, () => undefined);
  tails.set(address, tail);
  void tail.then(() => { if (tails.get(address) === tail) tails.delete(address); });
  return next;
}

export const horizonFor = (net: ZinukNetwork) => new Horizon.Server(net.horizonUrl, { allowHttp: /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(net.horizonUrl) });

/** Testnet's RPC. Without an answer in 20 seconds a call fails, so that nothing waits forever on a half-dead node. */
export const rpcFor = (net: ZinukNetwork) => new rpc.Server(net.rpcUrl, { timeout: 20_000 });

/** Longer than the 60 s time bound on Zinuk's classic transactions, so by then the outcome is final. */
const SETTLED_MS = 75_000;

/**
 * Sends a classic transaction through Horizon. When Horizon times out it hasn't
 * said whether the transaction landed, so this looks the hash up and sends the
 * same signed bytes again. They can only ever land once.
 */
export async function submitClassic(server: Horizon.Server, tx: Transaction | FeeBumpTransaction): Promise<string> {
  const hash = Buffer.from(tx.hash()).toString("hex");
  const until = Date.now() + SETTLED_MS;
  for (let resent = false; ; resent = true) {
    try {
      return (await server.submitTransaction(tx)).hash;
    } catch (e) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = (e as any)?.response;
      const codes = res?.data?.extras?.result_codes;
      // After a resend, "bad sequence" usually means the first copy landed.
      const refused = codes && !(resent && codes.transaction === "tx_bad_seq");
      if (refused) throw new Error(`Stellar refused the transaction: ${JSON.stringify(codes)}`);
      if (!codes && res?.status && res.status < 500 && res.status !== 429 && res.status !== 408) throw e;
    }
    await pause(2000);
    let known = true;
    const landed = await server.transactions().transaction(hash).call().catch((e) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      known = (e as any)?.response?.status === 404;
      return null;
    });
    if (landed?.successful) return hash;
    if (landed) throw new Error(`Transaction ${hash} is in a ledger but failed. Nothing moved except the fee.`);
    if (Date.now() > until) {
      throw new Error(known
        ? "Stellar's testnet server kept timing out and the transaction never landed. Nothing was spent. Try again."
        : `Stellar's testnet server isn't answering, so Zinuk can't tell whether transaction ${hash} landed. Check it on the explorer before trying again.`);
    }
  }
}
