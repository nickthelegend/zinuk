/**
 * Builds a small, cryptographically real ATProto identity + repo for the Kol
 * contract tests, following the did:plc and repository specs byte for byte:
 * a signed PLC genesis op (so the DID is derived from its hash), a one-entry
 * MST, a signed commit and a claim post naming a Stellar address. Keys are
 * fixed test seeds, so the fixture is reproducible. The REAL-network fixture
 * (bsky-app-post.json, from Bluesky's own PDS) is fetched separately.
 *
 *   tsx scripts/make-atproto-test-repo.ts
 */
import { writeFileSync } from "node:fs";
import * as dagCbor from "@ipld/dag-cbor";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { CID } from "multiformats/cid";
import * as Digest from "multiformats/hashes/digest";
import { base58btc } from "multiformats/bases/base58";
import { base32 } from "multiformats/bases/base32";
import { StrKey } from "@stellar/stellar-sdk";
import { claimText, hex } from "../src/atproto.ts";

type Curve = "k256" | "p256";
const lib = (c: Curve) => (c === "k256" ? secp256k1 : p256);
const seed = (n: number) => new Uint8Array(32).fill(n);
const didKey = (c: Curve, sk: Uint8Array) => {
  const pub = lib(c).getPublicKey(sk, true);
  const prefix = c === "k256" ? [0xe7, 0x01] : [0x80, 0x24];
  return "did:key:" + base58btc.encode(new Uint8Array([...prefix, ...pub]));
};
const sign = (c: Curve, sk: Uint8Array, msg: Uint8Array) => lib(c).sign(sha256(msg), sk, { prehash: false, lowS: true });
const cidOf = (b: Uint8Array) => CID.createV1(dagCbor.code, Digest.create(0x12, sha256(b)));
const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64url");

function build(name: string, signCurve: Curve, rotCurve: Curve, address: string, opts: { rotate?: boolean } = {}) {
  const rot = seed(11), rot2 = seed(12), signing = seed(13);
  const genesisUnsigned: any = {
    type: "plc_operation",
    rotationKeys: [didKey(rotCurve, rot), didKey(rotCurve, rot2)],
    verificationMethods: { atproto: didKey(signCurve, signing) },
    alsoKnownAs: ["at://juno-test.invalid"],
    services: { atproto_pds: { type: "AtprotoPersonalDataServer", endpoint: "https://pds.invalid" } },
    prev: null,
  };
  const genesis = { ...genesisUnsigned, sig: b64url(sign(rotCurve, rot, dagCbor.encode(genesisUnsigned))) };
  const genesisBytes = dagCbor.encode(genesis);
  const did = "did:plc:" + base32.encode(sha256(genesisBytes)).slice(1, 25);
  const ops = [genesisBytes];
  const opSigners = [0];
  if (opts.rotate) {
    // Second op signed by rotation key #1 of the genesis op.
    const u: any = { ...genesisUnsigned, alsoKnownAs: ["at://juno-test-2.invalid"], prev: cidOf(genesisBytes).toString() };
    ops.push(dagCbor.encode({ ...u, sig: b64url(sign(rotCurve, rot2, dagCbor.encode(u))) }));
    opSigners.push(1);
  }
  const record = dagCbor.encode({ $type: "app.bsky.feed.post", text: claimText(address), createdAt: "2026-12-17T12:00:00.000Z" });
  const key = "app.bsky.feed.post/3lzjunoclaim2";
  const node = dagCbor.encode({ e: [{ k: new TextEncoder().encode(key), p: 0, t: null, v: cidOf(record) }], l: null });
  const unsignedCommit = { did, rev: "3lzjunoclaim2", data: cidOf(node), prev: null, version: 3 };
  const commit = dagCbor.encode({ ...unsignedCommit, sig: sign(signCurve, signing, dagCbor.encode(unsignedCommit)) });
  const p256Keys = [rot, rot2, signing]
    .map((sk, i) => (i < 2 ? rotCurve : signCurve) === "p256" ? p256.getPublicKey(sk, false) : null)
    .filter(Boolean) as Uint8Array[];
  const out = { source: "synthetic test identity (scripts/make-atproto-test-repo.ts)", did, key, rev: "3lzjunoclaim2", address, text: claimText(address), ops: ops.map(hex), opSigners, commit: hex(commit), nodes: [hex(node)], record: hex(record), p256Keys: p256Keys.map(hex) };
  writeFileSync(new URL(`../../../fixtures/atproto/${name}.json`, import.meta.url), JSON.stringify(out, null, 2));
  console.log(name, did);
}

// A contract address, like a Juno passkey account (C...).
const address = StrKey.encodeContract(Buffer.alloc(32, 7));
build("test-k256", "k256", "k256", address, { rotate: true });
build("test-p256", "p256", "p256", address);
