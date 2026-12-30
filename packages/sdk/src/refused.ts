/**
 * Sends a call that a contract will refuse, so that the refusal stands in a ledger where everybody can look it up.
 *
 * An app simulates a call first and never sends one that will fail, and a failed simulation doesn't say what the call would
 * touch. So that is taken from allowed reads of the same entries. The answer comes from the network's own diagnostic events:
 * nothing here knows beforehand which one it will be.
 */
import { Address, Contract, Keypair, Operation, rpc, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { COIN_ERRORS, FACTORY_ERRORS, GIFT_ERRORS, KOL_ERRORS, RAISE_ERRORS, ZinukError } from "./errors.js";
import { inTurn, rpcFor } from "./submit.js";
import { sendSoroban } from "./fees.js";
import { TESTNET, type ZinukNetwork } from "./network.js";

export interface Call {
  contract: string;
  fn: string;
  args: xdr.ScVal[];
}
export interface Attack extends Call {
  /** Allowed reads of everything the call looks at before it is refused. */
  reads: Call[];
  /** Entries no read reaches, see `entry`. */
  entries?: xdr.LedgerKey[];
  /** Calls inside this one that the sender agrees to as well, such as the transfer of a deposit. */
  inner?: Call[];
  /** The called contract's errors by number. A coin's, unless it is one of our other contracts or this says otherwise. */
  errors?: Record<number, string>;
  /** CPU instructions, if 30 million aren't enough. */
  work?: number;
}
export interface Refusal {
  /** `CommitClosed`, or the host's own words when it stopped the call before the contract could: `Auth, InvalidAction`. */
  name: string;
  /** The number of a contract error. */
  code?: number;
  /** Which contract said no. It can be the token's, called from ours. */
  by?: string;
}
export interface Attempt {
  hash: string;
  ledger: number;
  /** False: the call went through. */
  refused: boolean;
  /** Missing when testnet refused it without a word about why. */
  why?: Refusal;
}

/** One entry of a contract's own storage, by its key's name and values. */
export const entry = (contract: string, name: string, ...values: xdr.ScVal[]): xdr.LedgerKey =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...values]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );

/** The errors of a Stellar asset's own contract that an attempt here can meet. */
export const TOKEN_ERRORS: Record<number, string> = { 10: "BalanceError", 11: "BalanceDeauthorizedError", 13: "TrustlineMissingError" };

const namesFor = (contract: string | undefined, called: string, errors: Record<number, string>): Record<number, string> =>
  contract === TESTNET.factory ? FACTORY_ERRORS
  : contract === TESTNET.gifts ? GIFT_ERRORS
  : contract === TESTNET.kol ? KOL_ERRORS
  : contract === TESTNET.launchpad ? RAISE_ERRORS
  : contract === called ? errors : TOKEN_ERRORS;

const pascal = (s: string) => s.replace(/(^|_)([a-z])/g, (_, _u, c: string) => c.toUpperCase());
type Said = { event?: { contract_id?: string | null; body?: { v0?: { topics?: { symbol?: string; error?: Record<string, number | string> }[] } } } };

/**
 * Why a transaction failed, from its diagnostic events: the first error is the one that stopped it, and the event carries the
 * contract it came from. Throws when the attempt never got as far as a rule because it named too little of what it touches:
 * that is our mistake and no refusal.
 */
export function refusalIn(events: unknown[] | undefined, called: string, errors = COIN_ERRORS): Refusal | undefined {
  const all = (events ?? []).map((e) => JSON.parse(JSON.stringify(e, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v))) as Said);
  for (const { event } of all) {
    const [topic, what] = event?.body?.v0?.topics ?? [];
    if ((topic?.symbol !== "error" && topic?.symbol !== "host_fn_failed") || !what?.error) continue;
    const [kind, value] = Object.entries(what.error)[0]!;
    const by = event?.contract_id ?? undefined;
    if (kind === "contract") return { name: namesFor(by, called, errors)[Number(value)] ?? `error ${value}`, code: Number(value), by };
    if (kind === "storage" || kind === "budget") throw new ZinukError("BrokeEarly", `This attempt broke before a rule could judge it: ${kind}, ${value}.`);
    return { name: `${pascal(kind)}, ${pascal(String(value))}`, by };
  }
  return undefined;
}

const OFFER = 3_000_000, BID = "10000", WORK = 30_000_000;

/** What the reads touch, together. */
async function touched(net: ZinukNetwork, from: string, { reads, entries = [] }: Attack) {
  const server = rpcFor(net), keys = new Map<string, xdr.LedgerKey>();
  const add = (k: xdr.LedgerKey) => keys.set(k.toXDR("base64"), k);
  entries.forEach(add);
  let bytes = 0;
  for (const r of reads) {
    const tx = new TransactionBuilder(await server.getAccount(from), { fee: BID, networkPassphrase: net.passphrase })
      .addOperation(new Contract(r.contract).call(r.fn, ...r.args))
      .setTimeout(60)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new ZinukError("NoRead", `Testnet can't answer ${r.fn} right now.`, { cause: sim.error });
    [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()].forEach(add);
    bytes += sim.transactionData.build().resources.diskReadBytes;
  }
  return { keys: [...keys.values()], bytes };
}

/** Sends the attack from `who` and waits for the ledger's answer. */
export async function attempt(who: Keypair, attack: Attack, net: ZinukNetwork = TESTNET): Promise<Attempt> {
  const from = who.publicKey(), server = rpcFor(net), { contract, fn, args } = attack;
  const { keys, bytes } = await touched(net, from, attack);
  return inTurn(from, async () => {
    const tx = new TransactionBuilder(await server.getAccount(from), { fee: BID, networkPassphrase: net.passphrase })
      .addOperation(Operation.invokeContractFunction({ contract, function: fn, args, auth: [ownWord(attack, attack.inner)] }))
      // Two kilobytes of room: an account or a trustline may have been read by nobody yet.
      .setSorobanData(new SorobanDataBuilder().setFootprint(keys, []).setResources(attack.work ?? WORK, bytes + 2_000, 0).setResourceFee(OFFER).build())
      .setTimeout(60)
      .build();
    tx.sign(who);
    const { hash, got } = await sendSoroban(server, tx);
    const done = { hash, ledger: got.ledger };
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return { ...done, refused: false };
    return { ...done, refused: true, why: refusalIn(got.diagnosticEventsXdr, contract, attack.errors) };
  });
}

const invocation = ({ contract, fn, args }: Call, inner: Call[] = []): xdr.SorobanAuthorizedInvocation =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args }),
    ),
    subInvocations: inner.map((c) => invocation(c)),
  });
/** The sender agrees to the call with their own account, and with nobody else's. */
const ownWord = (call: Call, inner?: Call[]) =>
  new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: invocation(call, inner) });
