/** Kol: tip anyone on Bluesky; they claim with an ATProto proof checked on chain. */
import { Buffer } from "buffer";
import { ContractHandle, type Signer } from "./chain.js";
import { KOL_ERRORS } from "./errors.js";
import { TESTNET } from "./network.js";
import type { KolProof } from "./atproto.js";

export interface KolTip {
  id: bigint;
  from: string;
  did: string;
  token: string;
  amount: bigint;
  uri: string;
  at: bigint;
  status: number;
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

export async function tipBluesky(signer: Signer, did: string, amount: bigint, uri = "", token = TESTNET.usdcSac) {
  return (await kol(signer)).write<bigint>("tip", { from: signer.publicKey, did, token, amount, uri }, { retries: 2 });
}

export async function bindBluesky(submitter: Signer, did: string, claimant: string, proof: KolProof) {
  return (await kol(submitter)).write<Binding>("bind", { did, claimant, proof: proofArg(proof) });
}

export async function claimBluesky(submitter: Signer, did: string) {
  return (await kol(submitter)).write<bigint>("claim", { did });
}

/** Simulates the on-chain verifier: instructions used and the result. */
export async function verifyCost(did: string, claimant: string, proof: KolProof) {
  return (await kol()).cost("verify", { did, claimant, proof: proofArg(proof) });
}

export async function pendingTips(did: string): Promise<KolTip[]> {
  return (await kol()).read<KolTip[]>("pending", { did });
}

export async function boundTo(did: string): Promise<string | undefined> {
  return (await kol()).read<string | undefined>("bound_to", { did });
}

/** All the USDC waiting in the contract, for every account together: a claimed or returned tip has left it. */
export async function waitingTips(token = TESTNET.usdcSac): Promise<bigint> {
  return (await ContractHandle.connect(token, {})).read<bigint>("balance", { id: TESTNET.kol });
}
