import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import * as dagCbor from "@ipld/dag-cbor";
import { TESTNET, toUnits, fromUnits } from "../../src/network.js";
import { bidCommitment, escrowFor, addressXdr } from "../../src/coin.js";
import { claimMessage, newClaimKey, claimKeyFromSecret, signClaim, claimLink, CLAIM_DOMAIN } from "../../src/gifts.js";
import { roundAt, roundTime, ticketCommitment } from "../../src/raise.js";
import { parseDidKey, opSigners, verifyCommitOffchain, claimText, type PlcOp } from "../../src/atproto.js";
import { explain } from "../../src/errors.js";
import { COIN_ERRORS } from "../../src/errors.js";

const root = new URL("../../../../", import.meta.url);
const fx = (n: string) => JSON.parse(readFileSync(new URL(`fixtures/atproto/${n}.json`, root), "utf8"));
const unhex = (h: string) => new Uint8Array(Buffer.from(h, "hex"));

describe("deployment", () => {
  it("SDK constants match deployments/testnet.json", () => {
    const d = JSON.parse(readFileSync(new URL("deployments/testnet.json", root), "utf8"));
    expect(TESTNET.factory).toBe(d.factory.contract);
    expect(TESTNET.gifts).toBe(d.gifts.contract);
    expect(TESTNET.kol).toBe(d.kol.contract);
    expect(TESTNET.launchpad).toBe(d.launchpad.contract);
    expect(TESTNET.coinWasmHash).toBe(d.coinWasm.wasmHash);
    expect(TESTNET.coinWasmHashV1).toBe(d.coinWasmV1.wasmHash);
    expect(TESTNET.accountWasmHash).toBe(d.accountWasm.wasmHash);
    expect(TESTNET.usdcSac).toBe(d.usdc.sac);
    expect(TESTNET.beacon).toBe(d.beacon.contract);
  });
});

describe("contract binaries", () => {
  it("the committed wasm files are the ones deployed on testnet", () => {
    const d = JSON.parse(readFileSync(new URL("deployments/testnet.json", root), "utf8"));
    const sha = (n: string) => createHash("sha256").update(readFileSync(new URL(`contracts/wasm/out/juno_${n}.wasm`, root))).digest("hex");
    expect(sha("coin")).toBe(d.coinWasm.wasmHash);
    expect(sha("coin_v1")).toBe(d.coinWasmV1.wasmHash);
    expect(sha("factory")).toBe(d.factory.wasmHash);
    expect(sha("gifts")).toBe(d.gifts.wasmHash);
    expect(sha("kol")).toBe(d.kol.wasmHash);
    expect(sha("raise")).toBe(d.launchpad.wasmHash);
    expect(sha("account")).toBe(d.accountWasm.wasmHash);
  });
});

describe("amounts", () => {
  it("round-trips 7-decimal units", () => {
    expect(toUnits("1.5")).toBe(15_000_000n);
    expect(toUnits("0.0000001")).toBe(1n);
    expect(fromUnits(15_000_000n)).toBe("1.50");
    expect(fromUnits(123_456_789_000n, 7, 0)).toBe("12,345");
    expect(() => toUnits("-1")).toThrow();
  });
  it("escrow covers the bid in whole lots", () => {
    expect(escrowFor(10, 150_000n, 1_000_000n)).toBe(2_000_000n);
    expect(escrowFor(10, 100_000n, 1_000_000n)).toBe(1_000_000n);
  });
});

describe("sealed bids and tickets", () => {
  const a = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
  it("bind the bidder, amount, price and salt", () => {
    const salt = new Uint8Array(32).fill(9);
    const h = bidCommitment(a, 10, 100_000n, salt);
    expect(h).toHaveLength(32);
    expect(bidCommitment(a, 11, 100_000n, salt)).not.toEqual(h);
    expect(bidCommitment(a, 10, 100_001n, salt)).not.toEqual(h);
    const b = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
    expect(bidCommitment(b, 10, 100_000n, salt)).not.toEqual(h);
    expect(ticketCommitment(a, 5n, salt)).not.toEqual(ticketCommitment(a, 6n, salt));
  });
  it("address XDR is an ScVal address", () => {
    expect(addressXdr(a)).toHaveLength(44);
    expect(addressXdr(TESTNET.gifts)).toHaveLength(40); // contract ids are 4 bytes shorter
  });
});

describe("gift links", () => {
  it("claim message = domain || contract || id || destination", () => {
    const to = TESTNET.factory;
    const m = claimMessage(7n, to);
    expect(m.length).toBe(CLAIM_DOMAIN.length + 40 + 8 + 40);
    expect(new TextDecoder().decode(m.slice(0, CLAIM_DOMAIN.length))).toBe("juno-gift-claim-v1");
    expect(m[CLAIM_DOMAIN.length + 40 + 7]).toBe(7);
  });
  it("the link secret reproduces the claim key and signs for one destination", () => {
    const k = newClaimKey();
    const link = claimLink("https://juno.test/", 3n, k.secret);
    expect(link).toMatch(/^https:\/\/juno\.test\/claim\/3#k=[A-Za-z0-9_-]{43}$/);
    const again = claimKeyFromSecret(k.secret);
    expect(again.publicKey()).toBe(k.keypair.publicKey());
    const sig = signClaim(again, 3n, TESTNET.factory);
    expect(again.verify(Buffer.from(claimMessage(3n, TESTNET.factory)), Buffer.from(sig))).toBe(true);
    expect(again.verify(Buffer.from(claimMessage(3n, TESTNET.gifts)), Buffer.from(sig))).toBe(false);
  });
});

describe("drand rounds", () => {
  it("matches the beacon contract's round arithmetic", () => {
    expect(roundAt(1_692_803_367)).toBe(1);
    expect(roundTime(34_901_231)).toBe(1_797_507_057);
    expect(roundAt(roundTime(34_901_231))).toBe(34_901_231);
  });
});

describe("ATProto proofs", () => {
  it("parses did:key for secp256k1 and P-256", () => {
    expect(parseDidKey("did:key:zQ3shQo6TF2moaqMTrUZEM1jeuYRQXeHEx4evX9751y2qPqRA").curve).toBe("k256");
    const p = fx("test-p256");
    const op = dagCbor.decode(unhex(p.ops[0])) as { verificationMethods: { atproto: string } };
    const k = parseDidKey(op.verificationMethods.atproto);
    expect(k.curve).toBe("p256");
    expect(k.key).toHaveLength(33);
  });
  it("the real @bsky.app commit verifies off chain and the PLC signers are found", () => {
    const f = fx("bsky-app-post");
    const ok = verifyCommitOffchain({ ops: f.ops.map(unhex), commit: unhex(f.commit) } as never);
    expect(ok).toBe(true);
    const log = JSON.parse(readFileSync(new URL("fixtures/atproto/bsky-app.audit.json", root), "utf8")) as PlcOp[];
    expect(opSigners(log)).toEqual(f.opSigners);
  });
  it("a tampered commit fails off chain too", () => {
    const f = fx("bsky-app-post");
    const c = unhex(f.commit);
    c[c.length - 60] ^= 1;
    expect(verifyCommitOffchain({ ops: f.ops.map(unhex), commit: c } as never)).toBe(false);
  });
  it("claim text names the address the contract looks for", () => {
    const addr = StrKey.encodeContract(Buffer.alloc(32, 7));
    expect(claimText(addr)).toContain(`juno:${addr}`);
    expect(fx("test-k256").text).toContain(`juno:${addr}`);
  });
});

describe("errors", () => {
  it("names contract errors", () => {
    const e = explain(new Error("HostError: Error(Contract, #16)"), COIN_ERRORS);
    expect(e.code).toBe("Slippage");
    expect(e.message).toMatch(/price moved/);
  });
});
