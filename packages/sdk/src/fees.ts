/**
 * Network fees on Stellar. Most of what a Zinuk call costs is rent: whoever
 * writes a new entry pays for its storage up front, and the price moves with
 * how full the network is. So every write simulates first, says what the
 * network will take before anything is signed, sets a flat margin aside for
 * rent that moves on the way to the ledger, and tries once more if the network
 * says that margin was too small. What isn't used comes back. A call that needs
 * more than a transaction's own fee field holds goes inside a fee bump.
 */
import { TransactionBuilder, rpc, type FeeBumpTransaction, type Keypair, type Operation, type SorobanDataBuilder, type Transaction, type xdr } from "@stellar/stellar-sdk";
import { ZinukError } from "./errors.js";
import { FEE_LIMIT, SentError, hashesOf, payWith, sendOnce } from "./fee-bump.js";
import type { ZinukNetwork } from "./network.js";
import { askAgain, rpcFor } from "./submit.js";

/** A transaction's own fee field is a u32 of stroops: 429.4967295 XLM. Past it, the fee needs a fee bump (fee-bump.ts). */
export const MAX_FEE = BigInt(FEE_LIMIT);
/** What a transaction bids to get into a ledger, in stroops. It is only charged in full when ledgers are crowded. */
export const INCLUSION_FEE = 100_000n;
/** The most one classic operation (a payment, a swap, a trustline) is charged, in stroops. */
export const CLASSIC_FEE = 1_000n;
/**
 * Set aside on top of the simulated fee (20 XLM). Rent is repriced every 64
 * ledgers; on Dec 22 2026, with testnet over its storage target, one step made
 * a coin launch about 8 XLM dearer.
 */
export const FEE_MARGIN = 200_000_000n;

export interface NetworkFee {
  /** The contract call, e.g. "launch". */
  call: string;
  /** What simulation says the network takes, in stroops. */
  simulated: bigint;
  /** The most this transaction can be charged. The rest of it comes back. */
  most: bigint;
  /** Asked once more, because somebody else's call got in first and the cost went up meanwhile. */
  again?: boolean;
}
/** Called with the cost before anything is signed. Throwing stops the call with nothing sent. */
export type OnFee = (fee: NetworkFee) => void | Promise<void>;

/** The fee as people read it: "48.1 XLM", "0.02 XLM", "under 0.01 XLM". */
export function feeText(stroops: bigint): string {
  const x = Number(stroops) / 1e7;
  if (x < 0.01) return "under 0.01 XLM";
  return `${x.toLocaleString("en-US", { maximumFractionDigits: x < 10 ? 2 : 1 })} XLM`;
}

/** Thrown by an app's `onFee` when the person says no. */
export class FeeDeclined extends ZinukError {
  constructor() {
    super("Cancelled", "Cancelled. Nothing was sent.");
  }
}

/** Only for a signer that can't sign a fee bump: Zinuk's own wallets hold their key and can. */
export class FeeOverLimit extends ZinukError {
  constructor(readonly needed: bigint) {
    super("FeeOverLimit", "Testnet storage costs too much right now. Nothing was sent. Try again later.");
  }
}

/**
 * The resource fee to declare for a simulated one. Without a fee bump it stops
 * at what a transaction can offer, and refuses a call that needs more.
 */
export function withMargin(simulated: bigint, margin = FEE_MARGIN, canBump = true): bigint {
  const fee = simulated + margin;
  const room = MAX_FEE - 2n * INCLUSION_FEE;
  if (canBump || fee <= room) return fee;
  if (simulated > room) throw new FeeOverLimit(simulated);
  return room;
}

/** The Stellar SDK refuses to build a transaction whose fee doesn't fit; say so in words. */
export function overLimit(e: unknown): ZinukError | null {
  const m = /exceeds the maximum uint32 value.*?Got (\d+)/.exec(e instanceof Error ? e.message : String(e));
  return m ? new FeeOverLimit(BigInt(m[1]!)) : null;
}

/** True when a transaction got into a ledger but failed only because its refundable fee ran out. */
export function refundableFeeRanOut(resp: rpc.Api.GetTransactionResponse): boolean {
  if (resp.status !== rpc.Api.GetTransactionStatus.FAILED) return false;
  return feeRanOutIn(resp.resultXdr);
}
export function feeRanOutIn(result: xdr.TransactionResult): boolean {
  // Inside a fee bump, the call's own result sits one level down.
  const r = result.result.type === "txFeeBumpInnerFailed" ? result.result.innerResultPair.result.result : result.result;
  if (r.type !== "txFailed") return false;
  return r.results.some((o) => o.type === "opInner" && o.tr.type === "invokeHostFunction" && o.tr.invokeHostFunctionResult.type === "invokeHostFunctionInsufficientRefundableFee");
}

export const feeRanOutTwice = (hash: string) =>
  new ZinukError("FeeRanOut", `The network cost rose while sending. Nothing changed. Try again. (${hash.slice(0, 8)}…)`);

/** Why the network turned a transaction away before a ledger, when it is about the fee. */
export function feeRefusal(code: string): ZinukError | null {
  if (/insufficient_?balance/i.test(code)) return new ZinukError("NoXlm", "Not enough XLM for the network cost. Nothing was sent.");
  if (/insufficient_?fee/i.test(code)) return new ZinukError("NotAccepted", "Testnet is crowded right now. Nothing was sent. Try again.");
  return null;
}

type Op = ReturnType<typeof Operation.invokeHostFunction>;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function simulate(net: ZinukNetwork, server: rpc.Server, source: string, op: Op) {
  const src = await askAgain(() => server.getAccount(source));
  const tx = new TransactionBuilder(src, { fee: String(INCLUSION_FEE), networkPassphrase: net.passphrase }).addOperation(op).setTimeout(120).build();
  const sim = await askAgain(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation failed: ${sim.error}`);
  return { tx, sim };
}

/** What one operation would cost right now. Nothing is signed or sent. */
export async function simulatedFee(net: ZinukNetwork, source: string, op: Op, call: string): Promise<NetworkFee> {
  const { sim } = await simulate(net, rpcFor(net), source, op);
  const simulated = BigInt(sim.minResourceFee);
  return { call, simulated, most: withMargin(simulated) + INCLUSION_FEE };
}

/** The network turned a transaction away before a ledger, so nothing was sent. `code` is its reason, e.g. tx_bad_seq. */
export class Refused extends Error {
  constructor(readonly code: string, cause: unknown) {
    super(`Stellar testnet did not accept the transaction (${code}).`, { cause });
  }
}

/**
 * Sends a signed transaction and waits for the ledger. A lost reply is followed
 * up with the same signed bytes, which can only land once. A busy RPC node
 * answers TRY_AGAIN_LATER without taking it, so it is offered again.
 */
export async function sendSoroban(server: rpc.Server, tx: Transaction | FeeBumpTransaction) {
  for (let i = 0; ; i++) {
    try {
      const { got } = await sendOnce(server, tx);
      // The ledger may answer to the wrapped transaction's hash first; the one to show is the fee bump's own.
      return { hash: hashesOf(tx)[0]!, got };
    } catch (e) {
      if (e instanceof SentError) {
        throw new ZinukError("StillPending", `Transaction ${e.hash} was sent but isn't in a ledger yet. It may still land: check it on the explorer before trying again.`, { cause: e });
      }
      const [, status, detail] = /^sendTransaction (\w+): (.*)/s.exec((e as Error).message) ?? [];
      if (!status) throw e;
      if (status !== "TRY_AGAIN_LATER" || i === 4) throw new Refused(/"(tx_\w+)"/.exec(detail!)?.[1] ?? status, e);
      await pause(2000);
    }
  }
}

/**
 * One Soroban operation from an account whose key we hold: simulate, sign,
 * send, wait. Used for deploys and sponsored calls, which don't go through a
 * contract client. Same margin and single retry.
 */
export async function landSoroban(
  net: ZinukNetwork,
  o: { payer: Keypair; op: Op; margin?: bigint; room?: (data: xdr.SorobanTransactionData, fee: bigint) => SorobanDataBuilder },
): Promise<{ hash: string; returnValue?: xdr.ScVal }> {
  const server = rpcFor(net);
  for (let attempt = 0; ; attempt++) {
    const { tx, sim } = await simulate(net, server, o.payer.publicKey(), o.op);
    const simulated = BigInt(sim.minResourceFee);
    // The first margin is flat. If rent outran it, the second try sets aside twice as much.
    const fee = withMargin(simulated, (o.margin ?? FEE_MARGIN) * (attempt ? 2n : 1n));
    if (o.room) sim.transactionData = o.room(sim.transactionData.build(), fee);
    const ready = payWith(o.payer, tx, sim, Number(o.room ? sim.transactionData.build().resourceFee : fee));
    const { hash, got } = await sendSoroban(server, ready).catch((e) => {
      throw (e instanceof Refused && feeRefusal(e.code)) || e;
    });
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash, returnValue: got.returnValue };
    if (!refundableFeeRanOut(got)) throw new Error(`tx ${hash} ${got.status}`);
    if (attempt) throw feeRanOutTwice(hash);
    await pause(500);
  }
}
