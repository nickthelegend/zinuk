/**
 * Thin wrapper over @stellar/stellar-sdk's contract client: reads simulate,
 * writes sign + send. Adapted from Lathra (projects/lathra/packages/sdk/src/chain.ts).
 */
import { Keypair, SorobanDataBuilder, contract, rpc, type xdr, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { explain, ZinukError } from "./errors.js";
import { payWith } from "./fee-bump.js";
import { FEE_MARGIN, INCLUSION_FEE, MAX_FEE, Refused, feeRanOutTwice, feeRefusal, feeText, overLimit, refundableFeeRanOut, sendSoroban, withMargin, type NetworkFee, type OnFee } from "./fees.js";
import { TESTNET, type ZinukNetwork } from "./network.js";
import { inTurn, rpcFor } from "./submit.js";

export interface Signer {
  publicKey: string;
  signTransaction: contract.SignTransaction;
  signAuthEntry?: contract.SignAuthEntry;
  /** Signs both halves of a fee bump, for a call that costs more than 429 XLM. Without it such a call is refused. */
  keypair?: Keypair;
  /** Shown the network cost before every signature. Throwing stops the call with nothing sent. */
  onFee?: OnFee;
  /** Told when somebody else's call got into the ledger first and this one is simulated, signed and sent again. */
  onAgain?: (call: string) => void;
}

/**
 * How often a call that takes the next number of a contract (a coin, a gift, a
 * tip, a raise) is sent again. Of those who press in the same ledger one gets
 * the number, so with three more tries the fourth in line lands if nobody else
 * comes in the meantime.
 */
export const NEXT_NUMBER_AGAIN = 3;
/** From the second time on they spread over the next ledgers, or the same people would meet again. */
const againIn = (failed: number) => 500 + failed * 4000 * Math.random();

export function keypairSigner(kp: Keypair, passphrase = TESTNET.passphrase): Signer {
  return { publicKey: kp.publicKey(), keypair: kp, ...contract.basicNodeSigner(kp, passphrase) };
}

/** A funded testnet account used only to simulate reads. */
export const READ_ACCOUNT = "GDSMIAEIT4MRVIJ2JS7GYBM5UMXR77C7V6HH2PFCXJ22H67A75BI6PNI";

export interface Sent<T> {
  result: T;
  txHash: string;
}

type Method = (...a: (object | undefined)[]) => Promise<contract.AssembledTransaction<unknown>>;
/**
 * The Stellar SDK's client takes `(options)` for a contract function with no inputs and `(args, options)` for the rest.
 * Passed as a second argument the options are dropped, `simulate: false` with them: the transaction is then built twice,
 * its sequence number is one too high, and the network turns it down every time.
 */
export const withArgs = (fn: Method, inputs: number) => (args?: object, opts?: object) => (inputs ? fn(args, opts) : fn(opts));

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const specCache = new Map<string, contract.Client>();

export class ContractHandle {
  private constructor(
    readonly net: ZinukNetwork,
    readonly contractId: string,
    readonly client: contract.Client,
    private readonly errors: Record<number, string>,
    private readonly signer?: Signer,
  ) {}

  static async connect(contractId: string, errors: Record<number, string>, signer?: Signer, net: ZinukNetwork = TESTNET) {
    const opts = {
      contractId,
      networkPassphrase: net.passphrase,
      rpcUrl: net.rpcUrl,
      server: rpcFor(net),
      publicKey: signer?.publicKey ?? READ_ACCOUNT,
      signTransaction: signer?.signTransaction,
      signAuthEntry: signer?.signAuthEntry,
    };
    let client: contract.Client;
    const cached = specCache.get(contractId);
    if (cached) client = new contract.Client(cached.spec, opts);
    else {
      client = await contract.Client.from(opts);
      specCache.set(contractId, client);
    }
    return new ContractHandle(net, contractId, client, errors, signer);
  }

  private method(name: string) {
    const fn = (this.client as unknown as Record<string, unknown>)[name];
    if (typeof fn !== "function") throw new Error(`contract ${this.contractId} has no method ${name}`);
    return withArgs(fn as Method, this.client.spec.getFunc(name).inputs.length);
  }

  private simError(tx: contract.AssembledTransaction<unknown>): ZinukError | null {
    const sim = tx.simulation;
    if (sim && rpc.Api.isSimulationError(sim)) return explain(sim.error, this.errors);
    return null;
  }

  private unwrap<T>(v: unknown): T {
    if (v && typeof v === "object" && "isErr" in v && typeof (v as { isErr: unknown }).isErr === "function") {
      const r = v as { isErr(): boolean; unwrap(): T; unwrapErr(): { message?: string } };
      if (r.isErr()) {
        const err = r.unwrapErr();
        throw explain(err?.message ?? JSON.stringify(err), this.errors);
      }
      return r.unwrap();
    }
    return v as T;
  }

  /** Simulates a call and returns its value (no transaction). */
  async read<T>(name: string, args?: object): Promise<T> {
    try {
      const tx = await this.method(name)(args, { simulate: true });
      const err = this.simError(tx);
      if (err) throw err;
      return this.unwrap<T>(tx.result);
    } catch (e) {
      if (e instanceof ZinukError) throw e;
      throw explain(e, this.errors);
    }
  }

  /** What a read-only call would answer, from the ledger entry it would read. */
  decode<T>(name: string, val: xdr.ScVal): T {
    return this.client.spec.funcResToNative(name, val) as T;
  }

  /** Sends a signed transaction and waits until it is in a ledger. */
  private async deliver(tx: Transaction | FeeBumpTransaction): Promise<{ txHash: string; resp: rpc.Api.GetTransactionResponse }> {
    try {
      const { hash, got } = await sendSoroban(rpcFor(this.net), tx);
      return { txHash: hash, resp: got };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      if (/bad_?seq/i.test(e.code)) throw new StaleSequence();
      throw feeRefusal(e.code) ?? new ZinukError("NotAccepted", `${e.message} Try again.`);
    }
  }

  /** A simulated call, and the same transaction from before the simulation filled its fee in. */
  private async simulated(name: string, args?: object) {
    const tx = await this.method(name)(args, { simulate: false });
    const plain = (tx.built = tx.raw!.build());
    // Past 429 XLM the simulation is fine, and the Stellar SDK only refuses to build a normal transaction around it.
    await tx.simulate().catch((e: unknown) => {
      if (!overLimit(e)) throw e;
    });
    const err = this.simError(tx);
    if (err) throw err;
    return { tx, plain };
  }
  /** Reading needs no signature, so only a signer that can't sign a fee bump is held to 429 XLM. */
  private get canBump() {
    return !this.signer || !!this.signer.keypair;
  }

  /** What the network would charge for a call right now, from simulation. Nothing is signed or sent. */
  async networkFee(name: string, args?: object): Promise<NetworkFee> {
    const { tx } = await this.simulated(name, args);
    const simulated = BigInt((tx.simulation as rpc.Api.SimulateTransactionSuccessResponse).minResourceFee);
    return { call: name, simulated, most: withMargin(simulated, FEE_MARGIN, this.canBump) + INCLUSION_FEE };
  }

  /** CPU instructions a call would use (from simulation). */
  async cost(name: string, args?: object): Promise<{ cpu: number; mem: number; ok: boolean; error?: string }> {
    const tx = await this.method(name)(args, { simulate: true });
    const sim = tx.simulation as rpc.Api.SimulateTransactionResponse;
    if (rpc.Api.isSimulationError(sim)) {
      return { cpu: 0, mem: 0, ok: false, error: explain(sim.error, this.errors).code };
    }
    const s = sim as rpc.Api.SimulateTransactionSuccessResponse;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = s.transactionData.build();
    const res = typeof data.resources === "function" ? data.resources() : data.resources;
    const cpu = typeof res.instructions === "function" ? res.instructions() : res.instructions;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { cpu: Number(cpu), mem: Number((s as any).cost?.memBytes ?? 0), ok: true };
  }

  /**
   * Simulates, signs and sends a call; resolves once it is in a ledger.
   *
   * `retries`: how many times to simulate and send again when the
   * transaction is included but fails on chain. That happens to calls that
   * take the next number from a contract counter (a coin launch, a gift, a
   * tip, a raise): two simulated in the same ledger plan to write the same
   * new entry, and the second to land writes the next one, outside its
   * footprint. A fresh simulation sees the new count.
   * It also happens to calls that share one entry, such as two people
   * entering the same raise at once. It is only sent again once a ledger
   * says that it failed. A failed call changes nothing on chain, so nobody
   * pays twice; it costs a network fee of about 0.001 XLM.
   *
   * Apart from those, a call is sent once more, with twice the usual margin,
   * only when the network says its refundable fee ran out: rent went up between
   * the simulation and the ledger.
   *
   * `args` as a function is asked again before every try, for a call whose
   * times count from now.
   *
   * `grow`: bytes that other people's calls may add to the shared entry between
   * the simulation and the ledger. A transaction declares how much it will write,
   * so a bid simulated against a list of 2 bidders fails with
   * `resource_limit_exceeded` if a third got in first. See LIST_ROOM.
   */
  write<T>(name: string, args?: object | (() => object), opts?: WriteOptions): Promise<Sent<T>> {
    return inTurn(this.client.options.publicKey ?? this.contractId, () => this.send<T>(name, args, opts));
  }

  private async send<T>(name: string, args?: object | (() => object), opts?: WriteOptions): Promise<Sent<T>> {
    let stale = 0;
    let feeRetried = false;
    let again = false;
    let shown = -1n;
    for (let attempt = 0; ; attempt++) {
      let tx: contract.AssembledTransaction<unknown>;
      let plain: Transaction;
      let fee: NetworkFee;
      try {
        ({ tx, plain } = await this.simulated(name, typeof args === "function" ? (args as () => object)() : args));
        this.unwrap<T>(tx.result);
        fee = setFee(tx, name, feeRetried ? 2n * FEE_MARGIN : (opts?.margin ?? FEE_MARGIN), opts?.grow, this.canBump);
      } catch (e) {
        if (e instanceof ZinukError) throw e;
        throw explain(e, this.errors);
      }
      // A resend isn't asked about twice, unless the cost reads differently now. One stroop more doesn't.
      if (fee.simulated > shown && (shown < 0n || feeText(fee.simulated) !== feeText(shown))) {
        shown = fee.simulated;
        const asked = Date.now();
        await this.signer?.onFee?.(again ? { ...fee, again } : fee);
        // Prices move while someone decides, and a transaction only lives 5 minutes: look again before signing.
        if (Date.now() - asked > DECIDE_MS) {
          attempt--;
          continue;
        }
      }
      try {
        let signed: Transaction | FeeBumpTransaction;
        if (fee.most > MAX_FEE) {
          const sim = tx.simulation as rpc.Api.SimulateTransactionSuccessResponse;
          const data = tx.simulationData.transactionData;
          signed = payWith(this.signer!.keypair!, plain, { ...sim, transactionData: new SorobanDataBuilder(data) }, Number(data.resourceFee));
        } else {
          await tx.sign({ force: opts?.force ?? false });
          signed = tx.signed!;
        }
        const { txHash, resp } = await this.deliver(signed);
        if (refundableFeeRanOut(resp)) {
          if (feeRetried) throw feeRanOutTwice(txHash);
          feeRetried = true;
          attempt--;
          await pause(500);
          continue;
        }
        if (resp.status === rpc.Api.GetTransactionStatus.FAILED) {
          if (attempt < (opts?.retries ?? 0)) {
            again = true;
            this.signer?.onAgain?.(name);
            // The failed attempt is in a ledger this RPC has seen, so a new simulation sees the change.
            await pause(againIn(attempt));
            continue;
          }
          throw new ZinukError("FailedOnChain", "Others were quicker. Nothing but the network cost was taken. Try again.", { cause: `transaction ${txHash} is in a ledger and failed` });
        }
        const value = (resp as rpc.Api.GetSuccessfulTransactionResponse).returnValue;
        return { result: value === undefined ? (undefined as T) : this.unwrap<T>(tx.options.parseResultXdr(value)), txHash };
      } catch (e) {
        // The network turned it down unsent: this RPC node hadn't seen the account's last transaction yet.
        if (e instanceof StaleSequence && stale++ < 4) {
          attempt--;
          await pause(1500);
          continue;
        }
        if (e instanceof ZinukError) throw e;
        throw explain(e, this.errors);
      }
    }
  }
}

export interface WriteOptions {
  force?: boolean;
  retries?: number;
  grow?: number;
  /** Stroops set aside on top of the simulated fee on the first try, instead of FEE_MARGIN. */
  margin?: bigint;
}

class StaleSequence extends ZinukError {
  constructor() {
    super("NotAccepted", "Stellar testnet did not accept the transaction (another one from this account is still settling). Try again.");
  }
}

/** After this long on the cost, the call is simulated again. It is only shown again if it got dearer. */
const DECIDE_MS = 45_000;

/** Room for 64 more addresses (44 bytes each) in a list several people are joining at once. */
export const LIST_ROOM = 64 * 44;
/** Stroops set aside per extra KB declared, about three times testnet's write fee. What isn't used is refunded. */
const FEE_PER_KB = 12_000n;

/** Calls that add to, or rewrite, a list other people may be joining in the same ledger. */
export const SHARED_LIST_CALLS = new Set(["commit", "commit_private", "reveal_private", "enter", "claim", "veto"]);
/** Declares `grow` more bytes to write, the CPU to do it and the fee for both. */
export function makeRoom(data: xdr.SorobanTransactionData, fee: bigint, grow: number): SorobanDataBuilder {
  const b = new SorobanDataBuilder(data).setResourceFee(fee + (BigInt(grow) * FEE_PER_KB) / 1024n);
  const r = data.resources;
  // Reading and rewriting a longer list also takes a little more CPU.
  if (grow) b.setResources(Math.ceil(Number(r.instructions) * 1.2), Number(r.diskReadBytes), Number(r.writeBytes) + grow);
  return b;
}

/** Declares the simulated fee plus a flat margin (what isn't used is refunded), and room to write `grow` more bytes. */
function setFee(tx: contract.AssembledTransaction<unknown>, call: string, margin: bigint, grow = 0, canBump = true): NetworkFee {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = tx as any;
  const data = t.simulationData?.transactionData;
  if (!data) return { call, simulated: 0n, most: INCLUSION_FEE };
  const simulated = BigInt(data.resourceFee);
  const built = makeRoom(data, withMargin(simulated, margin, canBump), grow).build();
  t.simulationTransactionData = built;
  return { call, simulated, most: BigInt(built.resourceFee) + INCLUSION_FEE };
}

export async function friendbot(address: string, net: ZinukNetwork = TESTNET): Promise<void> {
  let last = "";
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(`${net.friendbotUrl}?addr=${encodeURIComponent(address)}`);
      if (res.ok) return;
      const body = await res.text();
      if (res.status === 400 && /createAccountAlreadyExist|already funded/i.test(body)) return;
      last = `HTTP ${res.status}: ${body.slice(0, 200)}`;
      if (res.status < 500) break;
    } catch (e) {
      last = (e as Error).message;
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  throw new ZinukError("Friendbot", "Testnet isn't giving out test XLM right now. Try again in a minute.", { cause: `${address}: ${last}` });
}
