/**
 * Launchpad: SAFT issuance and the raise lifecycle.
 *
 * `issueSaft` makes the SAFT a real Stellar asset whose Stellar Asset Contract
 * answers to the launchpad: (1) a fresh issuer account with AUTH_REVOCABLE,
 * (2) its SAC deployed, (3) the SAC admin handed to the launchpad, (4) the
 * issuer's master key set to weight 0, so nobody (the founder included) can
 * ever mint SAFT outside the launchpad's rules.
 */
import { Address, Asset, AuthRevocableFlag, Keypair, Operation, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { sha256 } from "@noble/hashes/sha2.js";
import { ContractHandle, LIST_ROOM, NEXT_NUMBER_AGAIN, type Signer } from "./chain.js";
import { askAgain, horizonFor, inTurn, rpcFor, submitClassic } from "./submit.js";
import { RAISE_ERRORS, wordsOf } from "./errors.js";
import { landSoroban, simulatedFee, type NetworkFee, type OnFee } from "./fees.js";
import { TESTNET, type ZinukNetwork } from "./network.js";
import { concat, i128be, randomBytes } from "./bytes.js";
import { addressXdr } from "./coin.js";

export const DRAND_GENESIS = 1_692_803_367;
export const DRAND_PERIOD = 3;
export const SAFT_UNIT = 10_000_000n;
const DAY = 86_400;
/** The contract's own limits (contracts/raise). One transaction has to unfreeze every investor at the launch, and 64 fit with room to spare. */
export const MAX_INVESTORS = 64;
export const IDLE_SECS = 90 * DAY;
/** After this long without a new milestone one holder's vote is enough. */
export const LAST_CALL_SECS = 360 * DAY;
export const NO_DRAW_SECS = 30 * DAY;
export const LAUNCH_GRACE_SECS = 7 * DAY;

export const roundAt = (ts: number) => (ts < DRAND_GENESIS ? 0 : Math.floor((ts - DRAND_GENESIS) / DRAND_PERIOD) + 1);
export const roundTime = (r: number) => DRAND_GENESIS + (r - 1) * DRAND_PERIOD;

export interface MilestoneSpec {
  bps: number;
  title: string;
}
export interface RaiseParams {
  name: string;
  saft: string;
  quote: string;
  price: bigint;
  soft_cap: bigint;
  hard_cap: bigint;
  private_cap: bigint;
  private_lot: bigint;
  private_end: bigint;
  public_start: bigint;
  public_end: bigint;
  ticket_size: bigint;
  max_tickets: number;
  lottery_round: bigint;
  milestones: MilestoneSpec[];
  veto_secs: bigint;
  veto_bps: number;
  refund_bonus: bigint;
  demo: boolean;
}
export interface MilestoneState {
  claimed_at: bigint;
  evidence: string;
  veto_weight: bigint;
  released: boolean;
}
export interface Raise {
  id: number;
  founder: string;
  params: RaiseParams;
  status: number;
  private_committed: bigint;
  private_accepted: bigint;
  public_demand: bigint;
  public_accepted: bigint;
  randomness?: Buffer;
  saft_total: bigint;
  escrow: bigint;
  released: bigint;
  milestones: MilestoneState[];
  investors: number;
  /** When money last moved. 90 days later holders may veto a milestone that never came. */
  idle_since: bigint;
  /** What the founder is owed because their account couldn't take it. `payFounder` fetches it. */
  owed: bigint;
  /** Every token this raise has made so far. */
  minted: bigint;
}
export interface Position {
  commitment?: Buffer;
  private_escrow: bigint;
  private_amount: bigint;
  tickets: number;
  public_paid: bigint;
  /** What the raise took. If it missed its minimum, what it would have taken: that decides the share of the bonus. */
  accepted: bigint;
  saft: bigint;
  /** What wasn't accepted has been paid back. */
  refunded: boolean;
  /** The token has arrived too, or there is none. */
  claimed: boolean;
  vetoed_refund: boolean;
}
export const RAISE_STATUS = ["Open", "Funded", "Refunding (minimum missed)", "Vetoed by holders", "Launched"] as const;

export const launchpad = (signer?: Signer) => ContractHandle.connect(TESTNET.launchpad, RAISE_ERRORS, signer);

async function classic(net: ZinukNetwork, source: Keypair, build: (b: TransactionBuilder) => void, signers: Keypair[]) {
  return inTurn(source.publicKey(), async () => {
    const server = horizonFor(net);
    const acc = await server.loadAccount(source.publicKey());
    const b = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: net.passphrase });
    build(b);
    const tx = b.setTimeout(60).build();
    for (const s of signers) tx.sign(s);
    return submitClassic(server, tx);
  });
}

/** One Soroban host-function op from a keypair: simulate, show the cost, sign, send, wait. */
export async function sorobanOp(kp: Keypair, op: ReturnType<typeof Operation.invokeHostFunction>, net: ZinukNetwork = TESTNET, margin?: bigint): Promise<string> {
  return (await sorobanCall(kp, op, net, margin)).hash;
}

export async function sorobanCall(kp: Keypair, op: ReturnType<typeof Operation.invokeHostFunction>, net: ZinukNetwork = TESTNET, margin?: bigint) {
  return inTurn(kp.publicKey(), () => landSoroban(net, { payer: kp, op, margin }));
}

/** The issuer account is made with 4 XLM and only rewrites its own entry, so it sets less aside (1 XLM). */
const ISSUER_MARGIN = 10_000_000n;

export interface Saft {
  code: string;
  issuer: string;
  sac: string;
  txs: { issuer: string; sac: string; admin: string; lock: string };
}

/** What issuing a SAFT costs in network fees: its asset contract is the one new entry that pays rent. */
export async function saftFee(founder: string, code: string, net: ZinukNetwork = TESTNET): Promise<NetworkFee> {
  // Any unused asset of the same code costs the same; the real issuer doesn't exist yet.
  return simulatedFee(net, founder, Operation.createStellarAssetContract({ asset: new Asset(code, founder) }), "issue");
}

/** `onFee` is shown the cost once, before the first of the four signatures. */
export async function issueSaft(founder: Keypair, code: string, net: ZinukNetwork = TESTNET, launchpadId = TESTNET.launchpad, onFee?: OnFee): Promise<Saft> {
  if (!/^[A-Z0-9]{1,12}$/.test(code)) throw new Error("SAFT code: 1-12 capital letters or digits");
  if (onFee) await onFee(await saftFee(founder.publicKey(), code, net));
  const issuer = Keypair.random();
  const asset = new Asset(code, issuer.publicKey());
  // Each of the four transactions names itself if it fails, so a failure
  // says which step broke rather than a bare library error.
  const step = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (e) {
      throw new Error(`SAFT ${name}: ${wordsOf(e)}`, { cause: e });
    }
  };
  const t1 = await step("issuer account", () => classic(
    net,
    founder,
    (b) =>
      b
        .addOperation(Operation.createAccount({ destination: issuer.publicKey(), startingBalance: "4" }))
        .addOperation(Operation.setOptions({ source: issuer.publicKey(), setFlags: AuthRevocableFlag })),
    [founder, issuer],
  ));
  const t2 = await step("asset contract", () => sorobanOp(founder, Operation.createStellarAssetContract({ asset }), net));
  const sac = asset.contractId(net.passphrase);
  // The launchpad makes itself the token's admin and remembers for whom, so nobody else can open a raise with it.
  const t3 = await step("launchpad as admin", () =>
    sorobanOp(issuer, Operation.invokeContractFunction({ contract: launchpadId, function: "take_token", args: [sac, founder.publicKey()].map((a) => nativeToScVal(Address.fromString(a))) }), net, ISSUER_MARGIN),
  );
  // Lock the issuer: from now on only the launchpad can mint. No contract can check this, so raise-check.ts does before a raise is shown.
  const t4 = await step("issuer lock", () => classic(net, issuer, (b) => b.addOperation(Operation.setOptions({ masterWeight: 0 })), [issuer]));
  return { code, issuer: issuer.publicKey(), sac, txs: { issuer: t1, sac: t2, admin: t3, lock: t4 } };
}

export function ticketCommitment(investor: string, amount: bigint, salt: Uint8Array): Uint8Array {
  return sha256(concat(addressXdr(investor), i128be(amount), salt));
}
export function sealTicket(investor: string, amount: bigint) {
  const salt = randomBytes(32);
  return { salt, commitment: ticketCommitment(investor, amount, salt), amount };
}

/** `p` as a function makes the terms anew for every try, so that a raise that has to be sent again keeps its full times. */
export async function createRaise(signer: Signer, p: RaiseParams | (() => RaiseParams), allowlist: string[]) {
  return (await launchpad(signer)).write<number>("create", () => ({ founder: signer.publicKey, p: typeof p === "function" ? p() : p, allowlist }), { retries: NEXT_NUMBER_AGAIN });
}
export async function commitPrivate(signer: Signer, id: number, commitment: Uint8Array, escrow: bigint) {
  return (await launchpad(signer)).write<void>("commit_private", { id, investor: signer.publicKey, commitment: Buffer.from(commitment), escrow }, { retries: 3, grow: LIST_ROOM });
}
export async function revealPrivate(signer: Signer, id: number, investor: string, amount: bigint, salt: Uint8Array) {
  return (await launchpad(signer)).write<void>("reveal_private", { id, investor, amount, salt: Buffer.from(salt) }, { retries: 3, grow: LIST_ROOM });
}
export async function enterSale(signer: Signer, id: number, tickets: number) {
  return (await launchpad(signer)).write<void>("enter", { id, investor: signer.publicKey, tickets }, { retries: 3, grow: LIST_ROOM });
}
export async function draw(signer: Signer, id: number) {
  return (await launchpad(signer)).write<boolean>("draw", { id });
}
/** Thirty days after a drand round nobody drew with, anyone may call the raise off: everybody gets their deposit back. */
export async function cancelRaise(signer: Signer, id: number) {
  return (await launchpad(signer)).write<void>("cancel", { id });
}
export async function claimRaise(signer: Signer, id: number, investor: string) {
  return (await launchpad(signer)).write<bigint>("claim", { id, investor }, { retries: 3, grow: LIST_ROOM });
}
export async function claimMilestone(signer: Signer, id: number, index: number, evidence: string) {
  return (await launchpad(signer)).write<void>("claim_milestone", { id, index, evidence });
}
export async function veto(signer: Signer, id: number, index: number) {
  return (await launchpad(signer)).write<boolean>("veto", { id, index, holder: signer.publicKey }, { retries: 3, grow: LIST_ROOM });
}
export async function release(signer: Signer, id: number, index: number) {
  return (await launchpad(signer)).write<bigint>("release", { id, index });
}
export async function refundVetoed(signer: Signer, id: number) {
  return (await launchpad(signer)).write<bigint>("refund_vetoed", { id, holder: signer.publicKey });
}
/** The founder's moment for seven days after the last veto window, then anyone's. */
export async function launchSaft(signer: Signer, id: number) {
  return (await launchpad(signer)).write<number>("launch", { id });
}
/** Fetches what the founder is owed. Anyone may send it. */
export async function payFounder(signer: Signer, id: number) {
  return (await launchpad(signer)).write<bigint>("pay_founder", { id });
}
/** For a holder the launch had to pass over. */
export async function unfreezeHolder(signer: Signer, id: number, holder: string) {
  return (await launchpad(signer)).write<void>("unfreeze", { id, holder });
}
/** Ends a raise whose one big launch no longer fits into a transaction, 37 days after the last veto window. `unfreezeHolder` then frees each holder. */
export async function launchOneByOne(signer: Signer, id: number) {
  return (await launchpad(signer)).write<void>("launch_one_by_one", { id });
}
export async function getRaise(id: number): Promise<Raise | undefined> {
  return (await launchpad()).read<Raise | undefined>("raise", { id });
}
/** Many raises, 200 per request, read as ledger entries. Numbers nobody has used yet are left out. */
export async function getRaises(ids: number[], net: ZinukNetwork = TESTNET): Promise<Raise[]> {
  const [pad, contract, out] = [await launchpad(), new Address(net.launchpad).toScAddress(), [] as Raise[]];
  for (let i = 0; i < ids.length; i += 200) {
    const keys = ids.slice(i, i + 200).map((id) =>
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Raise"), xdr.ScVal.scvU32(id)]), durability: xdr.ContractDataDurability.persistent })),
    );
    for (const e of (await askAgain(() => rpcFor(net).getLedgerEntries(...keys))).entries) {
      if (e.val.type === "contractData") out.push(pad.decode<Raise>("raise", e.val.contractData.val));
    }
  }
  return out.sort((a, b) => a.id - b.id);
}
export async function raiseCount(): Promise<number> {
  return (await launchpad()).read<number>("count");
}
export async function position(id: number, investor: string): Promise<Position> {
  return (await launchpad()).read<Position>("position", { id, investor });
}
export async function investors(id: number): Promise<string[]> {
  return (await launchpad()).read<string[]>("investors", { id });
}
