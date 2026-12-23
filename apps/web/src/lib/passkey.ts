/**
 * Platform passkeys (WebAuthn, P-256) for Zinuk accounts. Adapted from Pitayon
 * (projects/pitayon/packages/sdk/src/webauthn.ts).
 */
import { Buffer } from "buffer";
import type { WebAuthnAssertion } from "@zinuk/sdk";

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const toB64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const bigFrom = (b: Uint8Array) => BigInt("0x" + (Buffer.from(b).toString("hex") || "0"));
const to32 = (n: bigint) => Uint8Array.from(Buffer.from(n.toString(16).padStart(64, "0"), "hex"));

/** DER ECDSA signature -> compact r||s with s in the low half (what the host verifies). */
export function derToCompactLowS(der: Uint8Array): Uint8Array {
  if (der[0] !== 0x30) throw new Error("Not a DER signature");
  let o = 2;
  const rLen = der[o + 1];
  const r = bigFrom(der.slice(o + 2, o + 2 + rLen));
  o = o + 2 + rLen;
  const sLen = der[o + 1];
  let s = bigFrom(der.slice(o + 2, o + 2 + sLen));
  if (s > N / 2n) s = N - s;
  const out = new Uint8Array(64);
  out.set(to32(r), 0);
  out.set(to32(s), 32);
  return out;
}

export interface StoredPasskey {
  credentialId: string;
  publicKey: string; // hex, 65 bytes
  accountId?: string;
}

const KEY = "juno.passkey.v1";
export const loadPasskey = (): StoredPasskey | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
};
export const savePasskey = (p: StoredPasskey) => localStorage.setItem(KEY, JSON.stringify(p));

export const passkeysSupported = () => typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;

export async function createPasskey(name: string): Promise<StoredPasskey> {
  if (!passkeysSupported()) throw new Error("This browser has no passkeys (WebAuthn).");
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "Zinuk" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
      attestation: "none",
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Passkey creation was cancelled.");
  const res = cred.response as AuthenticatorAttestationResponse;
  const spki = res.getPublicKey?.();
  if (!spki) throw new Error("This browser does not expose the passkey's public key.");
  const b = new Uint8Array(spki);
  const pk = b.slice(b.length - 65);
  if (pk[0] !== 0x04) throw new Error("This passkey is not P-256 (ES256).");
  return { credentialId: toB64url(new Uint8Array(cred.rawId)), publicKey: Buffer.from(pk).toString("hex") };
}

export async function passkeySign(credentialId: string, challenge: Uint8Array): Promise<WebAuthnAssertion> {
  const cred = (await navigator.credentials.get({
    publicKey: { challenge: challenge as BufferSource, allowCredentials: [{ type: "public-key", id: fromB64url(credentialId) }], userVerification: "preferred" },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Passkey signing was cancelled.");
  const r = cred.response as AuthenticatorAssertionResponse;
  return { authenticatorData: new Uint8Array(r.authenticatorData), clientDataJSON: new Uint8Array(r.clientDataJSON), signature: derToCompactLowS(new Uint8Array(r.signature)) };
}

export const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
