/**
 * A small, cryptographically real ATProto identity + repo built to the
 * did:plc and repository specs byte for byte: a signed PLC genesis op (the
 * DID is derived from its hash), a one-entry MST, a signed commit and a claim
 * post naming a Stellar address. For tests and the testnet e2e script ONLY:
 * it is labelled "synthetic test identity" wherever it is used, and real
 * Bluesky accounts go through recordProof() instead.
 */
import * as dagCbor from "@ipld/dag-cbor";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { CID } from "multiformats/cid";
import * as Digest from "multiformats/hashes/digest";
import { base58btc } from "multiformats/bases/base58";
import { base32 } from "multiformats/bases/base32";
import { claimText, type KolProof } from "./atproto.js";

type Curve = "k256" | "p256";
const lib = (c: Curve) => (c === "k256" ? secp256k1 : p256);
const didKey = (c: Curve, sk: Uint8Array) => {
  const pub = lib(c).getPublicKey(sk, true);
  const prefix = c === "k256" ? [0xe7, 0x01] : [0x80, 0x24];
  return "did:key:" + base58btc.encode(new Uint8Array([...prefix, ...pub]));
};
const sign = (c: Curve, sk: Uint8Array, msg: Uint8Array) => lib(c).sign(sha256(msg), sk, { prehash: false, lowS: true });
const cidOf = (b: Uint8Array) => CID.createV1(dagCbor.code, Digest.create(0x12, sha256(b)));
const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64url");

/** A record key and revision for a moment in time, as a Bluesky server makes them: 53 bits of microseconds, 10 bits of clock id. */
export function tid(ms: number): string {
  let n = (BigInt(ms) * 1000n) << 10n;
  let out = "";
  for (let i = 0; i < 13; i++, n >>= 5n) out = "234567abcdefghijklmnopqrstuvwxyz"[Number(n & 31n)] + out;
  return out;
}

export function buildTestRepo(
  address: string,
  opts: { signCurve?: Curve; rotCurve?: Curve; rotate?: boolean; seeds?: [number, number, number]; rev?: string; rkey?: string; createdAt?: string } = {},
): KolProof {
  const signCurve = opts.signCurve ?? "k256", rotCurve = opts.rotCurve ?? "k256";
  const [s1, s2, s3] = opts.seeds ?? [11, 12, 13];
  const rot = new Uint8Array(32).fill(s1), rot2 = new Uint8Array(32).fill(s2), signing = new Uint8Array(32).fill(s3);
  const genesisUnsigned: Record<string, unknown> = {
    type: "plc_operation",
    rotationKeys: [didKey(rotCurve, rot), didKey(rotCurve, rot2)],
    verificationMethods: { atproto: didKey(signCurve, signing) },
    alsoKnownAs: ["at://juno-test.invalid"],
    services: { atproto_pds: { type: "AtprotoPersonalDataServer", endpoint: "https://pds.invalid" } },
    prev: null,
  };
  const genesisBytes = dagCbor.encode({ ...genesisUnsigned, sig: b64url(sign(rotCurve, rot, dagCbor.encode(genesisUnsigned))) });
  const did = "did:plc:" + base32.encode(sha256(genesisBytes)).slice(1, 25);
  const ops = [genesisBytes];
  const opSigners = [0];
  if (opts.rotate) {
    const u = { ...genesisUnsigned, alsoKnownAs: ["at://juno-test-2.invalid"], prev: cidOf(genesisBytes).toString() };
    ops.push(dagCbor.encode({ ...u, sig: b64url(sign(rotCurve, rot2, dagCbor.encode(u))) }));
    opSigners.push(1);
  }
  const text = claimText(address);
  const record = dagCbor.encode({ $type: "app.bsky.feed.post", text, createdAt: opts.createdAt ?? "2026-12-17T12:00:00.000Z" });
  const rev = opts.rev ?? "3lzjunoclaim2";
  const key = `app.bsky.feed.post/${opts.rkey ?? rev}`;
  const node = dagCbor.encode({ e: [{ k: new TextEncoder().encode(key), p: 0, t: null, v: cidOf(record) }], l: null });
  const unsignedCommit = { did, rev, data: cidOf(node), prev: null, version: 3 };
  const commit = dagCbor.encode({ ...unsignedCommit, sig: sign(signCurve, signing, dagCbor.encode(unsignedCommit)) });
  const p256Keys = [rot, rot2, signing]
    .map((sk, i) => ((i < 2 ? rotCurve : signCurve) === "p256" ? p256.getPublicKey(sk, false) : null))
    .filter(Boolean) as Uint8Array[];
  return { did, key, ops, commit, nodes: [node], record, p256Keys, opSigners, rev, text };
}
