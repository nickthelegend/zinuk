/** Kol: tip anyone on Bluesky; they claim with an ATProto proof checked on chain. */
import { Buffer } from "buffer";
import { Contract, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { ContractHandle, LIST_ROOM, type Signer } from "./chain.js";
import { KOL_ERRORS } from "./errors.js";
import { TESTNET } from "./network.js";
import { rpcFor } from "./submit.js";
import type { KolProof } from "./atproto.js";

/** The contract's own rules (contracts/kol). */
export const MIN_TIP = 1_000_000n;
export const TIPS_AT_ONCE = 30;
export const REFUND_AFTER_SECS = 30 * 86_400;

export interface KolTip {
  id: bigint;
  from: string;
  did: string;
  amount: bigint;
  uri: string;
  at: bigint;
  /** 0 waiting, 1 paid to the account, 2 back with the sender. */
  status: number;
  /** Its place in the account's waiting list. */
  slot: number;
}
export interface Waiting {
  count: number;
  amount: bigint;
}
export interface Binding {
  did: string;
  address: string;
  rev: string;
  record_key: string;
  bound_at: bigint;
}

export const kol = (signer?: Signer) => ContractHandle.connect(TESTNET.kol, KOL_ERRORS, signer);

/** The `Proof` struct the contract takes. */
export function proofArg(p: Pick<KolProof, "key" | "ops" | "opSigners" | "commit" | "nodes" | "record" | "p256Keys">) {
  return {
    key: p.key,
    ops: p.ops.map((o) => Buffer.from(o)),
    op_signers: p.opSigners,
    commit: Buffer.from(p.commit),
    nodes: p.nodes.map((n) => Buffer.from(n)),
    record: Buffer.from(p.record),
    p256_keys: p.p256Keys.map((k) => Buffer.from(k)),
  };
}

/** Tips are made in test USDC, from 0.10 on. */
export async function tipBluesky(signer: Signer, did: string, amount: bigint, uri = "") {
  if (amount < MIN_TIP) throw new Error("The smallest tip is 0.10 USDC.");
  return (await kol(signer)).write<bigint>("tip", { from: signer.publicKey, did, amount, uri }, { retries: 2, grow: LIST_ROOM });
}

export async function bindBluesky(submitter: Signer, did: string, claimant: string, proof: KolProof) {
  return (await kol(submitter)).write<Binding>("bind", { did, claimant, proof: proofArg(proof) });
}

/** Pays up to 30 waiting tips to the address the account is bound to. Anyone may send it. */
export async function claimTips(submitter: Signer, did: string, ids: bigint[]) {
  return (await kol(submitter)).write<bigint>("claim", { did, ids }, { retries: 2, grow: LIST_ROOM });
}
/** Pays everything that waits for an account, 30 tips a transaction and `rounds` transactions at most. `left` is how many still wait. */
export async function claimBluesky(submitter: Signer, did: string, rounds = 10): Promise<{ txHashes: string[]; amount: bigint; left: number }> {
  const txHashes: string[] = [];
  let amount = 0n;
  const paid = new Set<bigint>();
  for (let i = 0; i < rounds; i++) {
    // Testnet's nodes are a ledger apart: one may still list what was paid a moment ago.
    const ids = (await pendingPage(did, 0)).map((t) => t.id).filter((id) => !paid.has(id));
    if (!ids.length) break;
    const r = await claimTips(submitter, did, ids);
    ids.forEach((id) => paid.add(id));
    txHashes.push(r.txHash);
    amount += BigInt(r.result);
  }
  return { txHashes, amount, left: Math.max(0, (await waitingFor(did)).count) };
}
/** A tip nobody claimed in 30 days goes back to whoever sent it. */
export async function refundTip(submitter: Signer, id: bigint) {
  return (await kol(submitter)).write<bigint>("refund", { id }, { retries: 2, grow: LIST_ROOM });
}
export const refundableAt = (t: Pick<KolTip, "at">) => Number(t.at) + REFUND_AFTER_SECS;

/** Simulates the on-chain verifier: instructions used and the result. */
export async function verifyCost(did: string, claimant: string, proof: KolProof) {
  return (await kol()).cost("verify", { did, claimant, proof: proofArg(proof) });
}

const pendingPage = async (did: string, start: number) => (await kol()).read<KolTip[]>("pending", { did, start, limit: TIPS_AT_ONCE });
/** The first tips waiting for an account, 30 at most. `waitingFor` has the totals. */
export const pendingTips = (did: string): Promise<KolTip[]> => pendingPage(did, 0);
/** How many tips wait for an account, and how much together. */
export async function waitingFor(did: string): Promise<Waiting> {
  return (await kol()).read<Waiting>("waiting", { did });
}

/** The tips an address sent that still wait to be claimed, newest first, from the contract's own storage: the last 1,000 are looked at. */
export async function tipsFrom(address: string): Promise<KolTip[]> {
  const s = rpcFor(TESTNET);
  const me = new Contract(TESTNET.kol);
  const [inst] = (await s.getLedgerEntries(me.getFootprint())).entries;
  if (inst?.val.type !== "contractData" || inst.val.contractData.val.type !== "scvContractInstance") return [];
  const next = inst.val.contractData.val.instance.storage?.find((e) => String(scValToNative(e.key)) === "Next");
  const last = next ? Number(scValToNative(next.val)) - 1 : 0;
  const ids = Array.from({ length: Math.min(last, 1000) }, (_, i) => last - i);
  const out: KolTip[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const keys = ids.slice(i, i + 200).map((id) =>
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: me.address().toScAddress(), key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Tip"), nativeToScVal(BigInt(id), { type: "u64" })]), durability: xdr.ContractDataDurability.persistent })),
    );
    for (const e of (await s.getLedgerEntries(...keys)).entries) if (e.val.type === "contractData") out.push(scValToNative(e.val.contractData.val) as KolTip);
  }
  return out.filter((t) => t.from === address && t.status === 0).sort((a, b) => Number(b.id - a.id));
}

export async function boundTo(did: string): Promise<string | undefined> {
  return (await kol()).read<string | undefined>("bound_to", { did });
}

/** All the USDC waiting in the contract, for every account together: a claimed or returned tip has left it. */
export async function waitingTips(token = TESTNET.usdcSac): Promise<bigint> {
  return (await ContractHandle.connect(token, {})).read<bigint>("balance", { id: TESTNET.kol });
}
