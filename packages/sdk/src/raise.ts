/**
 * Launchpad: SAFT issuance and the raise lifecycle.
 *
 * `issueSaft` makes the SAFT a real Stellar asset whose Stellar Asset Contract
 * answers to the launchpad: (1) a fresh issuer account with AUTH_REVOCABLE,
 * (2) its SAC deployed, (3) the SAC admin handed to the launchpad, (4) the
 * issuer's master key set to weight 0, so nobody (the founder included) can
 * ever mint SAFT outside the launchpad's rules.
 */
import { Address, Asset, AuthRevocableFlag, Keypair, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { sha256 } from "@noble/hashes/sha2.js";
import { ContractHandle, LIST_ROOM, READ_ACCOUNT, type Signer } from "./chain.js";
import { horizonFor, inTurn, submitClassic } from "./submit.js";
import { RAISE_ERRORS } from "./errors.js";
import { landSoroban, simulatedFee, type NetworkFee, type OnFee } from "./fees.js";
import { TESTNET, type JunoNetwork } from "./network.js";
import { concat, i128be, randomBytes } from "./bytes.js";
import { addressXdr } from "./coin.js";

export const DRAND_GENESIS = 1_692_803_367;
export const DRAND_PERIOD = 3;
export const SAFT_UNIT = 10_000_000n;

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
}
export interface Position {
  commitment?: Buffer;
  private_escrow: bigint;
  private_amount: bigint;
  tickets: number;
  public_paid: bigint;
  accepted: bigint;
  saft: bigint;
  claimed: boolean;
  vetoed_refund: boolean;
}
export const RAISE_STATUS = ["Open", "Funded", "Refunding (minimum missed)", "Vetoed by holders", "Launched"] as const;

export const launchpad = (signer?: Signer) => ContractHandle.connect(TESTNET.launchpad, RAISE_ERRORS, signer);

async function classic(net: JunoNetwork, source: Keypair, build: (b: TransactionBuilder) => void, signers: Keypair[]) {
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
export async function sorobanOp(kp: Keypair, op: ReturnType<typeof Operation.invokeHostFunction>, net: JunoNetwork = TESTNET, margin?: bigint): Promise<string> {
  return (await sorobanCall(kp, op, net, margin)).hash;
}

export async function sorobanCall(kp: Keypair, op: ReturnType<typeof Operation.invokeHostFunction>, net: JunoNetwork = TESTNET, margin?: bigint) {
  return inTurn(kp.publicKey(), () => landSoroban(net, { source: kp.publicKey(), op, margin, sign: (tx) => tx.sign(kp) }));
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
export async function saftFee(founder: string, code: string, net: JunoNetwork = TESTNET): Promise<NetworkFee> {
  // Any unused asset of the same code costs the same; the real issuer doesn't exist yet.
  return simulatedFee(net, founder, Operation.createStellarAssetContract({ asset: new Asset(code, founder) }), "issue");
}

/** `onFee` is shown the cost once, before the first of the four signatures. */
export async function issueSaft(founder: Keypair, code: string, net: JunoNetwork = TESTNET, launchpadId = TESTNET.launchpad, onFee?: OnFee): Promise<Saft> {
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
      throw new Error(`SAFT ${name}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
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
  const t3 = await step("launchpad as admin", () =>
    sorobanOp(issuer, Operation.invokeContractFunction({ contract: sac, function: "set_admin", args: [nativeToScVal(Address.fromString(launchpadId))] }), net, ISSUER_MARGIN),
  );
  // Lock the issuer: from now on only the launchpad (as SAC admin) can mint.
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

export async function createRaise(signer: Signer, p: RaiseParams, allowlist: string[]) {
  return (await launchpad(signer)).write<number>("create", { founder: signer.publicKey, p, allowlist }, { retries: 2 });
}
/**
 * What opening a raise costs in network fees right now, from simulation. The
 * newest raise's SAFT stands in for the one not issued yet: the contract only
 * takes a SAFT it already administers.
 */
export async function raiseFee(): Promise<NetworkFee> {
  const pad = await launchpad();
  const last = await getRaise(await raiseCount());
  if (!last) throw new Error("No raise to price against yet.");
  const t = Math.floor(Date.now() / 1000);
  const p: RaiseParams = {
    ...last.params,
    private_end: BigInt(t + 300), public_start: BigInt(t + 600), public_end: BigInt(t + 900), lottery_round: BigInt(roundAt(t + 900) + 10),
    refund_bonus: 0n, demo: true,
  };
  return pad.networkFee("create", { founder: READ_ACCOUNT, p, allowlist: [READ_ACCOUNT] });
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
export async function launchSaft(signer: Signer, id: number) {
  return (await launchpad(signer)).write<number>("launch", { id });
}
export async function getRaise(id: number): Promise<Raise | undefined> {
  return (await launchpad()).read<Raise | undefined>("raise", { id });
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
