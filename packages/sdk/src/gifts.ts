/**
 * Money inside a moment: gifts claimed with a link key, and tips.
 *
 * The claim key's secret lives only in the link's #fragment (browsers never
 * send it to a server). The recipient signs "pay gift N to address X" with it;
 * the contract checks that ed25519 signature, so a copied claim can't be
 * redirected.
 */
import { Contract, Keypair, rpc, scValToNative } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { ContractHandle, NEXT_NUMBER_AGAIN, type Signer } from "./chain.js";
import { GIFT_ERRORS } from "./errors.js";
import { TESTNET } from "./network.js";
import { b64url, concat, fromB64url, u64be } from "./bytes.js";
import { addressXdr } from "./coin.js";
import { rpcFor } from "./submit.js";

export const CLAIM_DOMAIN = new TextEncoder().encode("juno-gift-claim-v1");

export interface Gift {
  id: bigint;
  from: string;
  token: string;
  amount: bigint;
  claim_key: Buffer;
  moment: string;
  media_hash: Buffer;
  created_at: bigint;
  expires_at: bigint;
  status: number;
  claimed_by?: string;
}

export const gifts = (signer?: Signer) => ContractHandle.connect(TESTNET.gifts, GIFT_ERRORS, signer);

export function newClaimKey() {
  const kp = Keypair.random();
  return { keypair: kp, secret: b64url(new Uint8Array(kp.rawSecretKey())), publicKey: new Uint8Array(kp.rawPublicKey()) };
}

export function claimKeyFromSecret(secret: string): Keypair {
  return Keypair.fromRawEd25519Seed(Buffer.from(fromB64url(secret)));
}

export function claimLink(origin: string, id: bigint | number, secret: string): string {
  return `${origin.replace(/\/$/, "")}/claim/${id}#k=${secret}`;
}

export function claimMessage(id: bigint | number, to: string, contract = TESTNET.gifts): Uint8Array {
  return concat(CLAIM_DOMAIN, addressXdr(contract), u64be(BigInt(id)), addressXdr(to));
}

export function signClaim(key: Keypair, id: bigint | number, to: string): Uint8Array {
  return new Uint8Array(key.sign(Buffer.from(claimMessage(id, to))));
}

export async function sendGift(
  signer: Signer,
  p: { token?: string; amount: bigint; claimKey: Uint8Array; moment: string; mediaHash: Uint8Array; expiresIn?: number },
) {
  return (await gifts(signer)).write<bigint>("send", {
    from: signer.publicKey,
    token: p.token ?? TESTNET.usdcSac,
    amount: p.amount,
    claim_key: Buffer.from(p.claimKey),
    moment: p.moment,
    media_hash: Buffer.from(p.mediaHash),
    expires_in: BigInt(p.expiresIn ?? 7 * 86_400),
  }, { retries: NEXT_NUMBER_AGAIN });
}

/** Anyone can submit a claim (a fee sponsor does); the money only goes to `to`. */
export async function claimGift(submitter: Signer, id: bigint, to: string, signature: Uint8Array) {
  return (await gifts(submitter)).write<bigint>("claim", { id, to, signature: Buffer.from(signature) });
}

export async function refundGift(submitter: Signer, id: bigint) {
  return (await gifts(submitter)).write<bigint>("refund", { id });
}

export async function getGift(id: bigint): Promise<Gift | undefined> {
  return (await gifts()).read<Gift | undefined>("gift", { id });
}

/** The newest gifts on the contract. Ids count up from 1, and `next` in instance storage is one past the last. */
export async function recentGifts(n: number): Promise<Gift[]> {
  const s = rpcFor(TESTNET);
  const res = await s.getLedgerEntries(new Contract(TESTNET.gifts).getFootprint());
  const d = res.entries[0]?.val;
  if (d?.type !== "contractData" || d.contractData.val.type !== "scvContractInstance") return [];
  const next = d.contractData.val.instance.storage?.find((e) => String(scValToNative(e.key)) === "Next");
  const last = next ? (BigInt(scValToNative(next.val) as bigint) - 1n) : 0n;
  const ids = Array.from({ length: n }, (_, i) => last - BigInt(i)).filter((i) => i > 0n);
  const list = await Promise.all(ids.map((id) => getGift(id).catch(() => undefined)));
  return list.filter((g): g is Gift => !!g);
}

export async function tip(signer: Signer, to: string, amount: bigint, moment: string, token = TESTNET.usdcSac) {
  return (await gifts(signer)).write<void>("tip", { from: signer.publicKey, to, token, amount, moment });
}

export async function tipTotals(moment: string, token = TESTNET.usdcSac): Promise<{ count: number; amount: bigint }> {
  return (await gifts()).read("tips", { moment, token });
}
