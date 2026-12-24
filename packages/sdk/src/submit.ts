/** Sending transactions so that a slow answer or a second tap can't lose or repeat a payment. */
import { Horizon, Keypair, rpc, xdr, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { BusyError, isBusy } from "./errors.js";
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

/** How long to wait before each new try while testnet is busy, in ms: five more tries in eight seconds. */
export const BUSY_WAITS: readonly number[] = [500, 1000, 1500, 2000, 3000];
/** When a busy server takes its time to say so, no new try starts after this many ms. */
const BUSY_MOST = 10_000;
/**
 * Asks again while testnet is busy, then says so in words. Every other answer comes back at once.
 * For questions only: whatever is sent goes its own way (`sendSoroban`, `submitClassic`), always with the same signed bytes.
 */
export async function whileBusy<T>(ask: () => Promise<T>, waits = BUSY_WAITS): Promise<T> {
  const since = Date.now();
  for (let i = 0; ; i++) {
    try {
      return await ask();
    } catch (e) {
      if (e instanceof BusyError || !isBusy(e)) throw e;
      if (i >= waits.length || Date.now() - since > BUSY_MOST) throw new BusyError(e);
      await pause(waits[i]!);
    }
  }
}

/**
 * Asks again when a node stumbles over a question that changes nothing: an
 * internal error, a 5xx, or an account made a ledger ago that this node hasn't
 * seen yet. Four tries, about ten seconds. A busy testnet has its own patience, see above.
 */
export async function askAgain<T>(ask: () => Promise<T>, wait = 1500): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await whileBusy(ask);
    } catch (e) {
      if (e instanceof BusyError) throw e;
      const passing = !(e instanceof Error) || /account not found|status code (5\d\d|429)|fetch failed|failed to fetch|network ?error|timeout|ECONN|ETIMEDOUT/i.test(e.message);
      if (!passing || i === 4) throw e;
    }
    await pause(wait * i);
  }
}

const onThisMachine = (url: string) => /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url);

/** Horizon, asked again while it is busy whenever we need an account from it. */
class PatientHorizon extends Horizon.Server {
  override loadAccount(id: string) {
    return whileBusy(() => super.loadAccount(id));
  }
}
export const horizonFor = (net: ZinukNetwork): Horizon.Server => new PatientHorizon(net.horizonUrl, { allowHttp: onThisMachine(net.horizonUrl) });

/**
 * The Stellar SDK's RPC server, asked again while testnet is busy, for everything a transaction needs to know before it
 * is signed: accounts and other entries, what a call would do, the newest ledger. Sending is left exactly as it is.
 */
export class PatientServer extends rpc.Server {
  waits = BUSY_WAITS;

  override _getLedgerEntries(...keys: xdr.LedgerKey[]) {
    return whileBusy(() => super._getLedgerEntries(...keys), this.waits);
  }
  override _getLatestLedger() {
    return whileBusy(() => super._getLatestLedger(), this.waits);
  }
  override _simulateTransaction(...a: Parameters<rpc.Server["_simulateTransaction"]>) {
    return whileBusy(async () => {
      const sim = await super._simulateTransaction(...a);
      // A full queue may also come as the simulation's error. Every other error in there is an answer.
      if (sim.error && isBusy(sim.error)) throw { message: sim.error };
      return sim;
    }, this.waits);
  }
  /** The Stellar SDK says "Account not found" whatever went wrong. Here only an answer without the account means that. */
  override async getAccountEntry(address: string): Promise<xdr.AccountEntry> {
    const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrPublicKey() }));
    const val = (await this.getLedgerEntries(key)).entries[0]?.val;
    if (val?.type !== "account") throw new Error(`Account not found: ${address}`);
    return val.value;
  }
}

/** Testnet's RPC. Without an answer in 20 seconds a call fails, so that nothing waits forever on a half-dead node. */
export const rpcFor = (net: ZinukNetwork) => new PatientServer(net.rpcUrl, { timeout: 20_000, allowHttp: onThisMachine(net.rpcUrl) });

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
