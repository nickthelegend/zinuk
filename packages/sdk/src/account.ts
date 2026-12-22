/**
 * Juno passkey accounts (contracts/account): deploy one for a public key, and
 * authorize Soroban calls with a WebAuthn assertion. A fee sponsor (any
 * funded G account, e.g. Juno's API) is the transaction source, so the
 * passkey account needs no XLM; the account still has to sign every call.
 */
import { Address, Keypair, Operation, TransactionBuilder, authorizeEntry, buildAuthorizationEntryPreimage, hash, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { LIST_ROOM, SHARED_LIST_CALLS, makeRoom } from "./chain.js";
import { TESTNET, type JunoNetwork } from "./network.js";
import { b64url, concat, randomBytes } from "./bytes.js";
import { sorobanCall } from "./raise.js";

export interface WebAuthnAssertion {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  /** compact r||s, low-S */
  signature: Uint8Array;
}

/** Signs a 32-byte challenge with the account's passkey. */
export type PasskeySign = (challenge: Uint8Array) => Promise<WebAuthnAssertion>;

/** Deterministic salt per passkey public key, so a key maps to one account. */
export const accountSalt = (publicKey: Uint8Array) => sha256(concat(new TextEncoder().encode("juno-account-v1"), publicKey));

export async function deployAccount(sponsor: Keypair, publicKey: Uint8Array, net: JunoNetwork = TESTNET): Promise<{ contractId: string; txHash: string }> {
  if (publicKey.length !== 65 || publicKey[0] !== 4) throw new Error("passkey key must be an uncompressed P-256 point (65 bytes)");
  const op = Operation.createCustomContract({
    address: Address.fromString(sponsor.publicKey()),
    wasmHash: Buffer.from(net.accountWasmHash, "hex"),
    salt: Buffer.from(accountSalt(publicKey)),
    constructorArgs: [nativeToScVal(Buffer.from(publicKey))],
  });
  const { hash: txHash, returnValue } = await sorobanCall(sponsor, op, net);
  if (!returnValue) throw new Error("deploy returned no address");
  return { contractId: scValToNative(returnValue) as string, txHash };
}

/** The signature struct contracts/account expects: { key, proof: { authenticator_data, client_data_json, signature } }. */
export function passkeySignatureScVal(publicKey: Uint8Array, a: WebAuthnAssertion): xdr.ScVal {
  // Struct fields are symbol keys in sorted order (nativeToScVal would make string keys).
  const sym = (k: string) => xdr.ScVal.scvSymbol(k);
  const bytes = (b: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(b));
  const entry = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
  const proof = xdr.ScVal.scvMap([
    entry("authenticator_data", bytes(a.authenticatorData)),
    entry("client_data_json", bytes(a.clientDataJSON)),
    entry("signature", bytes(a.signature)),
  ]);
  return xdr.ScVal.scvMap([entry("key", bytes(publicKey)), entry("proof", proof)]);
}

/** A sponsored call waiting for the account's passkey signature(s). */
export interface PreparedAccountCall {
  contract: string;
  fn: string;
  /** base64 ScVal args */
  args: string[];
  /** base64 SorobanAuthorizationEntry, as simulated */
  entries: string[];
  /** indexes of `entries` the account must sign, with the 32-byte payload (hex) each signature covers */
  toSign: { index: number; payload: string }[];
  validUntil: number;
}

/**
 * Step 1 (server or script): simulate `contract.fn(args)` with the sponsor as
 * source and work out what the passkey must sign.
 */
export async function prepareAccountCall(sponsorPublicKey: string, accountId: string, contract: string, fn: string, args: xdr.ScVal[], net: JunoNetwork = TESTNET): Promise<PreparedAccountCall> {
  const server = new rpc.Server(net.rpcUrl);
  const op = Operation.invokeContractFunction({ contract, function: fn, args });
  const src = await server.getAccount(sponsorPublicKey);
  const draft = new TransactionBuilder(src, { fee: "100000", networkPassphrase: net.passphrase }).addOperation(op).setTimeout(120).build();
  const sim = await server.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation failed: ${sim.error}`);
  const validUntil = (await server.getLatestLedger()).sequence + 60;
  const entries = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.auth ?? [];
  const toSign: PreparedAccountCall["toSign"] = [];
  entries.forEach((e, index) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sc = (e as any).credentials?.value?.address; // address / addressV2 credentials
    if (sc && Address.fromScAddress(sc).toString() === accountId) {
      const payload = hash(buildAuthorizationEntryPreimage(e, validUntil, net.passphrase).toXDR());
      toSign.push({ index, payload: Buffer.from(payload).toString("hex") });
    }
  });
  if (toSign.length === 0) throw new Error(`${fn} does not need ${accountId}'s signature`);
  return {
    contract,
    fn,
    args: args.map((a) => a.toXDR("base64")),
    entries: entries.map((e) => e.toXDR("base64")),
    toSign,
    validUntil,
  };
}

/**
 * Step 2 (sponsor): put the passkey signatures on the entries, then sign the
 * transaction as fee payer and submit it.
 */
export async function finishAccountCall(
  sponsor: Keypair,
  accountId: string,
  publicKey: Uint8Array,
  p: PreparedAccountCall,
  assertions: WebAuthnAssertion[],
  net: JunoNetwork = TESTNET,
): Promise<{ txHash: string; returnValue?: xdr.ScVal }> {
  if (assertions.length !== p.toSign.length) throw new Error(`expected ${p.toSign.length} passkey signature(s), got ${assertions.length}`);
  const entries = p.entries.map((b) => xdr.SorobanAuthorizationEntry.fromXDR(b, "base64"));
  for (const [k, t] of p.toSign.entries()) {
    const sigVal = passkeySignatureScVal(publicKey, assertions[k]);
    entries[t.index] = await authorizeEntry(
      entries[t.index],
      async (_pre, payload) => {
        if (Buffer.from(payload).toString("hex") !== t.payload) throw new Error("auth payload changed since it was signed");
        return { signatureScVal: sigVal, address: accountId };
      },
      p.validUntil,
      net.passphrase,
      accountId,
    );
  }
  const server = new rpc.Server(net.rpcUrl);
  const args = p.args.map((a) => xdr.ScVal.fromXDR(a, "base64"));
  const op = Operation.invokeContractFunction({ contract: p.contract, function: p.fn, args, auth: entries });
  const src = await server.getAccount(sponsor.publicKey());
  const tx = new TransactionBuilder(src, { fee: "100000", networkPassphrase: net.passphrase }).addOperation(op).setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation failed: ${sim.error}`);
  const ok = sim as rpc.Api.SimulateTransactionSuccessResponse;
  // A passkey bid can land behind other bids just like any other: leave the same room.
  const fee = (BigInt(ok.minResourceFee) * 5n) / 4n;
  ok.transactionData = makeRoom(ok.transactionData.build(), fee, SHARED_LIST_CALLS.has(p.fn) ? LIST_ROOM : 0);
  ok.minResourceFee = String(ok.transactionData.build().resourceFee);
  const prepared = rpc.assembleTransaction(tx, ok).build();
  prepared.sign(sponsor);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`send failed: ${sent.errorResult?.toXDR("base64")}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`tx ${sent.hash} ${res.status}`);
  return { txHash: sent.hash, returnValue: (res as rpc.Api.GetSuccessfulTransactionResponse).returnValue };
}

/** Both steps in one go, for scripts that hold the passkey themselves. */
export async function invokeAsAccount(
  sponsor: Keypair,
  account: { contractId: string; publicKey: Uint8Array; sign: PasskeySign },
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  net: JunoNetwork = TESTNET,
) {
  const p = await prepareAccountCall(sponsor.publicKey(), account.contractId, contract, fn, args, net);
  const assertions = [];
  for (const t of p.toSign) assertions.push(await account.sign(new Uint8Array(Buffer.from(t.payload, "hex"))));
  return finishAccountCall(sponsor, account.contractId, account.publicKey, p, assertions, net);
}

/**
 * A software P-256 "passkey" that produces WebAuthn-shaped assertions, for
 * scripts and tests only. The web app uses the platform passkey
 * (navigator.credentials) instead.
 */
export function softwarePasskey(secret: Uint8Array = randomBytes(32), origin = "https://juno.local") {
  const publicKey = p256.getPublicKey(secret, false);
  const sign: PasskeySign = async (challenge) => {
    const authenticatorData = new Uint8Array(37);
    authenticatorData.set(sha256(new TextEncoder().encode(new URL(origin).hostname)), 0);
    authenticatorData[32] = 0x05; // user present + verified
    const clientDataJSON = new TextEncoder().encode(JSON.stringify({ type: "webauthn.get", challenge: b64url(challenge), origin, crossOrigin: false }));
    const digest = sha256(concat(authenticatorData, sha256(clientDataJSON)));
    const signature = p256.sign(digest, secret, { prehash: false, lowS: true });
    return { authenticatorData, clientDataJSON, signature };
  };
  return { publicKey, sign };
}
