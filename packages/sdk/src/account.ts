/**
 * Juno passkey accounts (contracts/account): deploy one for a public key, and
 * authorize Soroban calls with a WebAuthn assertion. A fee sponsor (any
 * funded G account, e.g. Juno's API) is the transaction source, so the
 * passkey account needs no XLM; the account still has to sign every call.
 */
import { Address, Keypair, Operation, TransactionBuilder, authorizeEntry, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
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

/**
 * Calls `contract.fn(args)` as the passkey account: the sponsor pays the fee,
 * the passkey signs the account's auth entry.
 */
export async function invokeAsAccount(
  sponsor: Keypair,
  account: { contractId: string; publicKey: Uint8Array; sign: PasskeySign },
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  net: JunoNetwork = TESTNET,
): Promise<{ txHash: string; returnValue?: xdr.ScVal }> {
  const server = new rpc.Server(net.rpcUrl);
  const op = Operation.invokeContractFunction({ contract, function: fn, args });
  const src = await server.getAccount(sponsor.publicKey());
  const draft = new TransactionBuilder(src, { fee: "100000", networkPassphrase: net.passphrase }).addOperation(op).setTimeout(120).build();
  const sim = await server.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation failed: ${sim.error}`);
  const latest = await server.getLatestLedger();
  const entries = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.auth ?? [];
  const signed = [];
  for (const e of entries) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cr: any = (e as any).credentials;
    const sc = cr?.value?.address; // address / addressV2 credentials; undefined for source-account credentials
    if (sc && Address.fromScAddress(sc).toString() === account.contractId) {
      signed.push(
        await authorizeEntry(
          e,
          async (_pre, payload) => ({ signatureScVal: passkeySignatureScVal(account.publicKey, await account.sign(payload)), address: account.contractId }),
          latest.sequence + 60,
          net.passphrase,
          account.contractId,
        ),
      );
    } else {
      signed.push(e);
    }
  }
  const op2 = Operation.invokeContractFunction({ contract, function: fn, args, auth: signed });
  const src2 = await server.getAccount(sponsor.publicKey());
  const tx = new TransactionBuilder(src2, { fee: "100000", networkPassphrase: net.passphrase }).addOperation(op2).setTimeout(120).build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(sponsor);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`send failed: ${sent.errorResult?.toXDR("base64")}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`tx ${sent.hash} ${res.status}`);
  return { txHash: sent.hash, returnValue: (res as rpc.Api.GetSuccessfulTransactionResponse).returnValue };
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
