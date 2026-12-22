/**
 * Launchpad: SAFT issuance and the raise lifecycle.
 *
 * `issueSaft` makes the SAFT a real Stellar asset whose Stellar Asset Contract
 * answers to the launchpad: (1) a fresh issuer account with AUTH_REVOCABLE,
 * (2) its SAC deployed, (3) the SAC admin handed to the launchpad, (4) the
 * issuer's master key set to weight 0, so nobody (the founder included) can
 * ever mint SAFT outside the launchpad's rules.
 */
import { Address, Asset, AuthRevocableFlag, Keypair, Operation, TransactionBuilder, Horizon, rpc, nativeToScVal } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { sha256 } from "@noble/hashes/sha2.js";
import { ContractHandle, LIST_ROOM, type Signer } from "./chain.js";
import { RAISE_ERRORS } from "./errors.js";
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
  const server = new Horizon.Server(net.horizonUrl);
  const acc = await server.loadAccount(source.publicKey());
  const b = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: net.passphrase });
  build(b);
  const tx = b.setTimeout(60).build();
  for (const s of signers) tx.sign(s);
  try {
    return (await server.submitTransaction(tx)).hash;
  } catch (e) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const codes = (e as any)?.response?.data?.extras?.result_codes;
    throw new Error(codes ? `Stellar refused: ${JSON.stringify(codes)}` : (e as Error).message);
  }
}

/** One Soroban host-function op from a keypair: simulate, sign, send, wait. */
export async function sorobanOp(kp: Keypair, op: ReturnType<typeof Operation.invokeHostFunction>, net: JunoNetwork = TESTNET): Promise<string> {
  return (await sorobanCall(kp, op, net)).hash;
}

export async function sorobanCall(kp: Keypair, op: ReturnType<typeof Operation.invokeHostFunction>, net: JunoNetwork = TESTNET) {
  const server = new rpc.Server(net.rpcUrl);
  const acc = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(acc, { fee: "100000", networkPassphrase: net.passphrase }).addOperation(op).setTimeout(60).build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  let sent = await server.sendTransaction(prepared);
  // A busy RPC node answers TRY_AGAIN_LATER without taking the transaction.
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 4; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    sent = await server.sendTransaction(prepared);
  }
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error(`send failed (${sent.status}): ${sent.errorResult?.toXDR("base64") ?? "no result"}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`tx ${sent.hash} ${res.status}`);
  return { hash: sent.hash, returnValue: (res as rpc.Api.GetSuccessfulTransactionResponse).returnValue };
}

export interface Saft {
  code: string;
  issuer: string;
  sac: string;
  txs: { issuer: string; sac: string; admin: string; lock: string };
}

export async function issueSaft(founder: Keypair, code: string, net: JunoNetwork = TESTNET, launchpadId = TESTNET.launchpad): Promise<Saft> {
  if (!/^[A-Z0-9]{1,12}$/.test(code)) throw new Error("SAFT code: 1-12 capital letters or digits");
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
    sorobanOp(issuer, Operation.invokeContractFunction({ contract: sac, function: "set_admin", args: [nativeToScVal(Address.fromString(launchpadId))] }), net),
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
