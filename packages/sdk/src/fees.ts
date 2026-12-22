/**
 * Network fees on Stellar. Most of what a Juno call costs is rent: whoever
 * writes a new entry pays for its storage up front, and the price moves with
 * how full the network is. So every write simulates first, says what the
 * network will take before anything is signed, sets a flat margin aside for
 * rent that moves on the way to the ledger, and tries once more if the network
 * says that margin was too small. What isn't used comes back.
 */
import { TransactionBuilder, rpc, type Operation, type SorobanDataBuilder, type Transaction, type xdr } from "@stellar/stellar-sdk";
import { JunoError } from "./errors.js";
import type { JunoNetwork } from "./network.js";

/** A transaction's fee field is a u32 of stroops, so no transaction can pay more than 429.4967295 XLM. */
export const MAX_FEE = 4_294_967_295n;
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
export class FeeDeclined extends JunoError {
  constructor() {
    super("Cancelled", "Cancelled. Nothing was sent.");
  }
}

export class FeeOverLimit extends JunoError {
  constructor(readonly needed: bigint) {
    super("FeeOverLimit", "Testnet storage costs too much right now. Nothing was sent. Try again later.");
  }
}

/** True when no transaction could pay for the call today, so a form can say so before anyone fills it in. */
export async function tooDear(fee: () => Promise<NetworkFee>): Promise<boolean> {
  try {
    await fee();
    return false;
  } catch (e) {
    if (e instanceof FeeOverLimit) return true;
    throw e;
  }
}

/** The resource fee to declare for a simulated one. Refuses a call the network could not take at all. */
export function withMargin(simulated: bigint, margin = FEE_MARGIN): bigint {
  const room = MAX_FEE - 2n * INCLUSION_FEE;
  if (simulated > room) throw new FeeOverLimit(simulated);
  const fee = simulated + margin;
  return fee > room ? room : fee;
}

/** The SDK refuses to build a transaction whose fee doesn't fit; say so in words. */
export function overLimit(e: unknown): JunoError | null {
  const m = /exceeds the maximum uint32 value.*?Got (\d+)/.exec(e instanceof Error ? e.message : String(e));
  return m ? new FeeOverLimit(BigInt(m[1]!)) : null;
}

/** True when a transaction got into a ledger but failed only because its refundable fee ran out. */
export function refundableFeeRanOut(resp: rpc.Api.GetTransactionResponse): boolean {
  if (resp.status !== rpc.Api.GetTransactionStatus.FAILED) return false;
  return feeRanOutIn(resp.resultXdr);
}
export function feeRanOutIn(result: xdr.TransactionResult): boolean {
  const r = result.result;
  if (r.type !== "txFailed") return false;
  return r.results.some((o) => o.type === "opInner" && o.tr.type === "invokeHostFunction" && o.tr.invokeHostFunctionResult.type === "invokeHostFunctionInsufficientRefundableFee");
}

export const feeRanOutTwice = (hash: string) =>
  new JunoError("FeeRanOut", `The network cost rose while sending. Nothing changed. Try again. (${hash.slice(0, 8)}…)`);

/** Why the network turned a transaction away before a ledger, when it is about the fee. */
export function feeRefusal(code: string): JunoError | null {
  if (/insufficient_?balance/i.test(code)) return new JunoError("NoXlm", "Not enough XLM for the network cost. Nothing was sent.");
  if (/insufficient_?fee/i.test(code)) return new JunoError("NotAccepted", "Testnet is crowded right now. Nothing was sent. Try again.");
  return null;
}

type Op = ReturnType<typeof Operation.invokeHostFunction>;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function simulate(net: JunoNetwork, server: rpc.Server, source: string, op: Op) {
  const src = await server.getAccount(source);
  const tx = new TransactionBuilder(src, { fee: String(INCLUSION_FEE), networkPassphrase: net.passphrase }).addOperation(op).setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation failed: ${sim.error}`);
  return { tx, sim };
}

/** What one operation would cost right now. Nothing is signed or sent. */
export async function simulatedFee(net: JunoNetwork, source: string, op: Op, call: string): Promise<NetworkFee> {
  const { sim } = await simulate(net, new rpc.Server(net.rpcUrl), source, op);
  const simulated = BigInt(sim.minResourceFee);
  return { call, simulated, most: withMargin(simulated) + INCLUSION_FEE };
}

/**
 * One Soroban operation from an account whose key we hold: simulate, sign,
 * send, wait. Used for deploys and sponsored calls, which don't go through a
 * contract client. Same margin and single retry.
 */
export async function landSoroban(
  net: JunoNetwork,
  o: { source: string; op: Op; sign: (tx: Transaction) => void; margin?: bigint; room?: (data: xdr.SorobanTransactionData, fee: bigint) => SorobanDataBuilder },
): Promise<{ hash: string; returnValue?: xdr.ScVal }> {
  const server = new rpc.Server(net.rpcUrl);
  for (let attempt = 0; ; attempt++) {
    const { tx, sim } = await simulate(net, server, o.source, o.op);
    const simulated = BigInt(sim.minResourceFee);
    // The first margin is flat. If rent outran it, the second try sets aside twice as much.
    const fee = withMargin(simulated, (o.margin ?? FEE_MARGIN) * (attempt ? 2n : 1n));
    const data = sim.transactionData.build();
    sim.transactionData = o.room ? o.room(data, fee) : sim.transactionData.setResourceFee(fee);
    sim.minResourceFee = String(sim.transactionData.build().resourceFee);
    const ready = rpc.assembleTransaction(tx, sim).build();
    o.sign(ready);
    let sent = await server.sendTransaction(ready);
    // A busy RPC node answers TRY_AGAIN_LATER without taking the transaction.
    for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 4; i++) {
      await pause(2000);
      sent = await server.sendTransaction(ready);
    }
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      throw feeRefusal(String(sent.errorResult?.result.type ?? "")) ?? new Error(`send failed (${sent.status}): ${sent.errorResult?.toXDR("base64") ?? "no result"}`);
    }
    const res = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash: sent.hash, returnValue: res.returnValue };
    if (!refundableFeeRanOut(res)) throw new Error(`tx ${sent.hash} ${res.status}`);
    if (attempt) throw feeRanOutTwice(sent.hash);
    await pause(500);
  }
}
