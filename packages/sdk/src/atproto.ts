/**
 * Bluesky (ATProto) ownership proofs for the Kol contract.
 *
 * A proof says: "the account with DID d published record r, and r contains
 * `zinuk:<stellar address>`". It is made only of public data:
 *
 * 1. the DID's PLC audit log (plc.directory), each operation re-encoded as
 *    DAG-CBOR. The contract checks did = base32(sha256(genesis))[:24], every
 *    `prev` link and every rotation-key signature, and takes the atproto
 *    signing key from the last operation;
 * 2. the repo's signed commit, the MST nodes from the root to the record, and
 *    the record block, from `com.atproto.sync.getRecord` on the user's PDS.
 *    The contract checks the commit signature and walks the Merkle path.
 *
 * Nothing here signs anything, and no Bluesky login or OAuth is involved: the
 * author proves ownership by posting, and anyone can submit the proof.
 */
import { CarReader } from "@ipld/car";
import * as dagCbor from "@ipld/dag-cbor";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { CID } from "multiformats/cid";
import { base58btc } from "multiformats/bases/base58";
import * as Digest from "multiformats/hashes/digest";

export const PLC_DIRECTORY = "https://plc.directory";
export const PUBLIC_APPVIEW = "https://public.api.bsky.app";

export interface PlcOp {
  cid: string;
  operation: Record<string, unknown>;
  nullified: boolean;
  createdAt: string;
}

export interface KolProof {
  did: string;
  /** collection/rkey */
  key: string;
  /** signed PLC operations, genesis first, DAG-CBOR */
  ops: Uint8Array[];
  commit: Uint8Array;
  /** MST nodes, root first, down to the node holding the key */
  nodes: Uint8Array[];
  record: Uint8Array;
  /** Uncompressed (65-byte) forms of every P-256 key used, so the contract can
   *  hand them to secp256r1_verify; it checks each against its compressed form. */
  p256Keys: Uint8Array[];
  /** For each PLC op, the index of the rotation key that signed it. */
  opSigners: number[];
  /** Repo revision of the commit (a TID; newer proofs must carry a newer rev). */
  rev: string;
  /** The record's text, for display. */
  text: string;
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

export async function resolveHandle(handle: string): Promise<string> {
  const h = handle.replace(/^@/, "").trim().toLowerCase();
  if (h.startsWith("did:")) return h;
  // Both of Bluesky's public servers answer this. Either one can fail for a moment, even for a real account.
  let answered = false;
  for (const host of [PUBLIC_APPVIEW, "https://bsky.social"]) {
    const res = await fetch(`${host}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(h)}`).catch(() => null);
    const r = await res?.json().catch(() => null);
    if (res?.ok && typeof r?.did === "string") return r.did;
    if (res?.status === 400) answered = true;
  }
  throw new HandleError(answered ? `Bluesky can't find @${h}. Check the spelling, including the part after the dot.` : "Bluesky isn't answering right now. Try again in a moment.", answered);
}

/** `unknown`: Bluesky answered and has no such account, rather than not answering. */
export class HandleError extends Error {
  constructor(message: string, readonly unknown: boolean) {
    super(message);
    this.name = "HandleError";
  }
}

export interface Profile {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string;
}

export async function profile(actor: string): Promise<Profile> {
  const r = await getJson(`${PUBLIC_APPVIEW}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor.replace(/^@/, ""))}`);
  return { did: r.did, handle: r.handle, displayName: r.displayName, avatar: r.avatar };
}

export async function pdsOf(did: string): Promise<string> {
  if (!did.startsWith("did:plc:")) throw new Error(`only did:plc is supported on chain (got ${did})`);
  const doc = await getJson(`${PLC_DIRECTORY}/${did}`);
  const svc = (doc.service ?? []).find((s: any) => s.id === "#atproto_pds");
  if (!svc) throw new Error(`${did} has no PDS`);
  return svc.serviceEndpoint as string;
}

export async function auditLog(did: string): Promise<PlcOp[]> {
  const ops = (await getJson(`${PLC_DIRECTORY}/${did}/log/audit`)) as PlcOp[];
  return ops.filter((o) => !o.nullified);
}

/** Accounts from Bluesky's first months begin with an older kind of entry, which the contract can't read yet: they can't claim. */
export const isEarlyAccount = (log: PlcOp[]) => (log[0]?.operation as { type?: string } | undefined)?.type === "create";

/** Re-encode a PLC operation as DAG-CBOR and check it hashes to the published CID. */
export function encodeOp(op: PlcOp): Uint8Array {
  const bytes = dagCbor.encode(op.operation);
  const cid = CID.createV1(dagCbor.code, Digest.create(0x12, sha256(bytes)));
  if (cid.toString() !== op.cid) throw new Error(`PLC op re-encoding mismatch: ${cid} != ${op.cid}`);
  return bytes;
}

/** did:key:z... -> { curve, compressed 33-byte key } */
export function parseDidKey(didKey: string): { curve: "k256" | "p256"; key: Uint8Array } {
  const mb = didKey.replace(/^did:key:/, "");
  const raw = base58btc.decode(mb);
  if (raw[0] === 0xe7 && raw[1] === 0x01) return { curve: "k256", key: raw.slice(2) };
  if (raw[0] === 0x80 && raw[1] === 0x24) return { curve: "p256", key: raw.slice(2) };
  throw new Error(`unsupported did:key type ${didKey.slice(0, 20)}`);
}

function keysOf(op: Record<string, any>): string[] {
  const out: string[] = [];
  if (Array.isArray(op.rotationKeys)) out.push(...op.rotationKeys);
  if (op.verificationMethods?.atproto) out.push(op.verificationMethods.atproto);
  if (op.signingKey) out.push(op.signingKey);
  if (op.recoveryKey) out.push(op.recoveryKey);
  return out;
}

/** MST key comparison is bytewise on UTF-8. */
function cmp(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

/** How a repo's own server is asked. A public API passes one that refuses addresses inside its network. */
export type Ask = (url: string) => Promise<Response>;

export async function recordProof(did: string, collection: string, rkey: string, pds?: string, ask: Ask = fetch): Promise<KolProof> {
  const host = pds ?? (await pdsOf(did));
  const url = `${host}/xrpc/com.atproto.sync.getRecord?did=${encodeURIComponent(did)}&collection=${encodeURIComponent(collection)}&rkey=${encodeURIComponent(rkey)}`;
  const res = await ask(url);
  if (!res.ok) throw new Error(`getRecord HTTP ${res.status}`);
  const car = await CarReader.fromBytes(new Uint8Array(await res.arrayBuffer()));
  return proofFromCar(did, `${collection}/${rkey}`, car, await auditLog(did));
}

export async function proofFromCar(did: string, key: string, car: CarReader, log: PlcOp[]): Promise<KolProof> {
  const [root] = await car.getRoots();
  const get = async (c: CID) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b = await car.get(c as any);
    if (!b) throw new Error(`CAR is missing block ${c}`);
    return b.bytes;
  };
  const commit = await get(root);
  const commitObj = dagCbor.decode(commit) as any;
  if (commitObj.did !== did) throw new Error("commit belongs to another DID");
  const target = new TextEncoder().encode(key);
  const nodes: Uint8Array[] = [];
  let cur: CID | null = commitObj.data;
  let recordCid: CID | null = null;
  while (cur && !recordCid) {
    const bytes = await get(cur);
    nodes.push(bytes);
    const node = dagCbor.decode(bytes) as any;
    let prev = new Uint8Array(0);
    let next: CID | null = node.l ?? null;
    for (const e of node.e as any[]) {
      const full = new Uint8Array([...prev.slice(0, e.p), ...e.k]);
      prev = full;
      const c = cmp(full, target);
      if (c === 0) {
        recordCid = e.v;
        break;
      }
      if (c < 0) next = e.t ?? null;
      else break;
    }
    if (!recordCid) cur = next;
  }
  if (!recordCid) throw new Error(`record ${key} is not in the repo`);
  const record = await get(recordCid);
  const recObj = dagCbor.decode(record) as any;
  const ops = log.map(encodeOp);
  const p256Keys: Uint8Array[] = [];
  for (const op of log) {
    for (const k of keysOf(op.operation)) {
      const { curve, key: ck } = parseDidKey(k);
      if (curve === "p256") {
        const u = p256.Point.fromBytes(ck).toBytes(false);
        if (!p256Keys.some((x) => x.every((v, i) => v === u[i]))) p256Keys.push(u);
      }
    }
  }
  return { did, key, ops, commit, nodes, record, p256Keys, opSigners: opSigners(log), rev: commitObj.rev, text: String(recObj.text ?? "") };
}

function b64url(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
}

function verifyWith(didKey: string, msg: Uint8Array, sig: Uint8Array): boolean {
  const { curve, key } = parseDidKey(didKey);
  const lib = curve === "k256" ? secp256k1 : p256;
  try {
    return lib.verify(sig, sha256(msg), key, { prehash: false, lowS: true });
  } catch {
    return false;
  }
}

/** Which rotation key signed each PLC op (genesis signs itself). */
export function opSigners(log: PlcOp[]): number[] {
  return log.map((o, i) => {
    const { sig, ...unsigned } = o.operation as any;
    const set: string[] = (i === 0 ? o.operation : log[i - 1].operation).rotationKeys as string[];
    const msg = dagCbor.encode(unsigned);
    const idx = set.findIndex((k) => verifyWith(k, msg, b64url(sig)));
    if (idx < 0) throw new Error(`no rotation key verifies PLC op ${i}`);
    return idx;
  });
}

/** Off-chain check of the commit signature (the contract does the same on chain). */
export function verifyCommitOffchain(p: KolProof): boolean {
  const last = dagCbor.decode(p.ops[p.ops.length - 1]) as any;
  const atproto = last.verificationMethods?.atproto ?? last.signingKey;
  const { curve, key } = parseDidKey(atproto);
  const c = dagCbor.decode(p.commit) as any;
  const { sig, ...unsigned } = c;
  const digest = sha256(dagCbor.encode(unsigned));
  const lib = curve === "k256" ? secp256k1 : p256;
  return lib.verify(sig, digest, key, { prehash: false, lowS: true });
}

/** The text a creator posts to bind their Bluesky account to a Stellar address. */
export function claimText(address: string): string {
  return `Claiming my Zinuk tips on Stellar. zinuk:${address}`;
}

export const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
