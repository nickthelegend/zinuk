/**
 * Bids that open by themselves. The browser locks amount, price and secret to a
 * drand round shortly after bidding ends, and whoever holds the locked text can
 * read it only once drand's members have signed that round. The locking is
 * tlock-js, by drand (loaded when it is needed); the signature comes from
 * `drand.fetchRound`, which checks it.
 */
import { Buffer } from "buffer";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { QUICKNET, roundAt, roundTime, type DrandRound } from "./drand.js";

/**
 * Seconds between the end of bidding and the earliest moment a bid can be read.
 * Bidding ends by the ledger's own time, and a ledger is there a little after
 * that (docs: SECURITY.md has the measurement).
 */
export const BELL_MARGIN = 3;
/** The round a bid is locked to: the first one after the margin, so 3 to 6 seconds after bidding ends. */
export const bellRound = (commitEnds: number) => roundAt(commitEnds + BELL_MARGIN) + 1;
/** When the bids of a launch can be read and are opened, in unix seconds. */
export const bellTime = (commitEnds: number) => roundTime(bellRound(commitEnds));

export interface OpenBid {
  amount: number;
  maxPrice: bigint;
  salt: Uint8Array;
}
/** 4 bytes amount, 16 bytes price, 32 bytes secret: every bid is as long as every other. */
function pack(b: OpenBid): Uint8Array {
  const out = new Uint8Array(52), v = new DataView(out.buffer);
  v.setUint32(0, b.amount);
  v.setBigUint64(4, b.maxPrice >> 64n);
  v.setBigUint64(12, b.maxPrice & 0xffff_ffff_ffff_ffffn);
  out.set(b.salt, 20);
  return out;
}
function unpack(p: Uint8Array): OpenBid {
  if (p.length !== 52) throw new Error("not a locked bid");
  const v = new DataView(p.buffer, p.byteOffset, p.length);
  return { amount: v.getUint32(0), maxPrice: (v.getBigUint64(4) << 64n) | v.getBigUint64(12), salt: new Uint8Array(p.subarray(20)) };
}

const none = async (): Promise<never> => {
  throw new Error("locking a bid needs no network");
};
/** What tlock-js wants to know about drand's quicknet, from the constants we check rounds with. */
const quicknet = {
  options: { disableBeaconVerification: false, noCache: false },
  latest: none,
  get: none,
  chain: () => ({
    baseUrl: "",
    info: async () => ({
      public_key: QUICKNET.publicKey, hash: QUICKNET.chainHash, period: QUICKNET.period, genesis_time: QUICKNET.genesisTime,
      groupHash: "f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e", schemeID: QUICKNET.scheme, metadata: { beaconID: "quicknet" },
    }),
  }),
};

/** Locks a bid to a round. Works offline. */
export async function lockBid(bid: OpenBid, round: number): Promise<string> {
  const { timelockEncrypt } = await import("tlock-js");
  return timelockEncrypt(round, Buffer.from(pack(bid)), quicknet);
}
/** The round a text says it is locked to, or null when it isn't one of ours. */
export function lockedTo(text: string): number | null {
  const body = /^-----BEGIN AGE ENCRYPTED FILE-----\n([A-Za-z0-9+/=\n]+)\n-----END AGE ENCRYPTED FILE-----\n?$/.exec(text)?.[1];
  if (!body) return null;
  const head = /^age-encryption\.org\/v1\n-> tlock ([1-9]\d{0,11}) ([0-9a-f]{64})\n/.exec(Buffer.from(body, "base64").toString("latin1"));
  return head && head[2] === QUICKNET.chainHash ? Number(head[1]) : null;
}
/** Opens a locked bid with the signature of its round. Throws for any other round's, and for a text that was changed. */
export async function openLocked(text: string, r: DrandRound): Promise<OpenBid> {
  if (lockedTo(text) !== r.round) throw new Error("this bid is locked to another round");
  const [{ decryptAge }, { decodeArmor }, { decryptOnG2 }] = await Promise.all([
    import("tlock-js/age/age-encrypt-decrypt.js"), import("tlock-js/age/armor.js"), import("tlock-js/crypto/ibe.js"),
  ]);
  const plain = await decryptAge(decodeArmor(text), async ([lock]) => {
    const point = 96, half = (lock!.body.length - point) / 2;
    return decryptOnG2(Buffer.from(r.signature, "hex"), { U: lock!.body.subarray(0, point), V: lock!.body.subarray(point, point + half), W: lock!.body.subarray(point + half) });
  });
  return unpack(plain);
}
/** Names a text: the server says this back, so the browser knows that it holds the very same one. */
export const textHash = (text: string) => bytesToHex(sha256(new TextEncoder().encode(text)));
