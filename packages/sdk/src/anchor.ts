/**
 * Cash-out through a SEP-24 anchor, for Zinuk's passkey (C...) accounts.
 *
 * Reused from Daka (projects/daka/packages/stellar/src/anchor.ts: SEP-1 toml,
 * SEP-24 /info, interactive withdraw, transaction lookup, splitting). What is
 * new here is SEP-45 (web auth for contract accounts): the anchor hands out a
 * `web_auth_verify` authorization entry, the passkey signs it like any other
 * Soroban auth entry, and the anchor returns a JWT.
 *
 * On testnet this is SDF's test anchor (testanchor.stellar.org). It pays out
 * no real money, its USDC is Circle's testnet USDC, and it allows 1 to 10 per
 * withdrawal. The interactive step is the anchor's own KYC / bank page: Zinuk
 * opens it for the person and never fills it in for them.
 */
import { Account, Address, Keypair, MuxedAccount, Networks, TransactionBuilder, WebAuth, authorizeEntry, buildAuthorizationEntryPreimage, hash, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { TESTNET } from "./network.js";
import { passkeySignatureScVal, type WebAuthnAssertion } from "./account.js";

export interface AnchorInfo {
  domain: string;
  webAuthEndpoint?: string;
  webAuthForContracts?: string;
  webAuthContractId?: string;
  signingKey: string;
  transferServer24: string;
  networkPassphrase: string;
}

export interface Sep24AssetLimits {
  enabled: boolean;
  minAmount: number;
  maxAmount: number;
  feeEnabled: boolean;
}

export interface Sep24Tx {
  id: string;
  kind: string;
  status: string;
  amount_in?: string;
  amount_out?: string;
  amount_fee?: string;
  withdraw_anchor_account?: string;
  withdraw_memo?: string;
  withdraw_memo_type?: string;
  stellar_transaction_id?: string;
  more_info_url?: string;
  message?: string;
}

function tomlValue(toml: string, key: string): string | undefined {
  const m = toml.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, "m"));
  return m?.[1];
}

export async function loadAnchor(domain = TESTNET.anchorDomain): Promise<AnchorInfo> {
  const res = await fetch(`https://${domain}/.well-known/stellar.toml`);
  if (!res.ok) throw new Error(`anchor ${domain}: stellar.toml HTTP ${res.status}`);
  const toml = await res.text();
  const signingKey = tomlValue(toml, "SIGNING_KEY");
  const transferServer24 = tomlValue(toml, "TRANSFER_SERVER_SEP0024");
  if (!signingKey || !transferServer24) throw new Error(`anchor ${domain} does not advertise SEP-24`);
  return {
    domain,
    webAuthEndpoint: tomlValue(toml, "WEB_AUTH_ENDPOINT"),
    webAuthForContracts: tomlValue(toml, "WEB_AUTH_FOR_CONTRACTS_ENDPOINT"),
    webAuthContractId: tomlValue(toml, "WEB_AUTH_CONTRACT_ID"),
    signingKey,
    transferServer24,
    networkPassphrase: tomlValue(toml, "NETWORK_PASSPHRASE") ?? Networks.TESTNET,
  };
}

export async function sep24Limits(a: AnchorInfo, assetCode = "USDC"): Promise<Sep24AssetLimits> {
  const res = await fetch(`${a.transferServer24}/info`);
  if (!res.ok) throw new Error(`SEP-24 /info HTTP ${res.status}`);
  const info = await res.json();
  const w = info.withdraw?.[assetCode];
  if (!w) throw new Error(`anchor does not offer withdrawal of ${assetCode}`);
  return { enabled: !!w.enabled, minAmount: Number(w.min_amount ?? 0), maxAmount: Number(w.max_amount ?? Infinity), feeEnabled: !!info.fee?.enabled };
}

/** A SEP-45 challenge: the entries and which one (with which payload) the account signs. */
export interface Sep45Challenge {
  entries: string[];
  index: number;
  payload: string;
  validUntil: number;
}

/**
 * Fetches and checks a SEP-45 challenge: every entry must call the anchor's
 * advertised web auth contract's `web_auth_verify` for this account and domain,
 * and the anchor's own entry must already be signed.
 */
export async function sep45Challenge(a: AnchorInfo, account: string, latestLedger: number): Promise<Sep45Challenge> {
  if (!a.webAuthForContracts || !a.webAuthContractId) throw new Error(`anchor ${a.domain} does not support SEP-45 (contract accounts)`);
  const res = await fetch(`${a.webAuthForContracts}?account=${account}&home_domain=${a.domain}`);
  const body = await res.json();
  if (!res.ok || !body.authorization_entries) throw new Error(`SEP-45 challenge refused: ${body.error ?? res.status}`);
  const arr = xdr.decodeArray(xdr.SorobanAuthorizationEntry, body.authorization_entries, "base64");
  let index = -1;
  arr.forEach((e, i) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inv: any = (e as any).rootInvocation;
    const f = inv?.function?.value;
    const contract = f?.contractAddress ? Address.fromScAddress(f.contractAddress).toString() : "";
    const fn = f?.functionName?.toString?.() ?? "";
    if (contract !== a.webAuthContractId || fn !== "web_auth_verify") throw new Error("SEP-45 challenge calls something other than web_auth_verify");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sc = (e as any).credentials?.value?.address;
    if (sc && Address.fromScAddress(sc).toString() === account) index = i;
  });
  if (index < 0) throw new Error("SEP-45 challenge has no entry for this account");
  const validUntil = latestLedger + 60;
  const payload = hash(buildAuthorizationEntryPreimage(arr[index], validUntil, a.networkPassphrase).toXDR());
  return { entries: arr.map((e) => e.toXDR("base64")), index, payload: Buffer.from(payload).toString("hex"), validUntil };
}

/** Sends the passkey-signed challenge back and returns the anchor's JWT. */
export async function sep45Token(a: AnchorInfo, account: string, publicKey: Uint8Array, c: Sep45Challenge, assertion: WebAuthnAssertion): Promise<string> {
  const arr = c.entries.map((b) => xdr.SorobanAuthorizationEntry.fromXDR(b, "base64"));
  arr[c.index] = await authorizeEntry(
    arr[c.index],
    async (_pre, payload) => {
      if (Buffer.from(payload).toString("hex") !== c.payload) throw new Error("SEP-45 payload changed since it was signed");
      return { signatureScVal: passkeySignatureScVal(publicKey, assertion), address: account };
    },
    c.validUntil,
    a.networkPassphrase,
    account,
  );
  const packed = xdr.encodeArray(xdr.SorobanAuthorizationEntry, arr, "base64");
  const res = await fetch(a.webAuthForContracts!, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ authorization_entries: packed }) });
  const body = await res.json();
  if (!res.ok || !body.token) throw new Error(`SEP-45 token refused: ${body.error ?? res.status}`);
  return body.token as string;
}

/** SEP-10 for classic (G...) accounts, from Daka: verify the anchor's challenge, sign it, get a JWT. */
export async function sep10Token(a: AnchorInfo, account: Keypair): Promise<string> {
  if (!a.webAuthEndpoint) throw new Error(`anchor ${a.domain} does not support SEP-10`);
  const res = await fetch(`${a.webAuthEndpoint}?account=${account.publicKey()}`);
  if (!res.ok) throw new Error(`SEP-10 challenge HTTP ${res.status}`);
  const { transaction } = await res.json();
  WebAuth.readChallengeTx(transaction, a.signingKey, a.networkPassphrase, a.domain, new URL(a.webAuthEndpoint).host);
  const tx = TransactionBuilder.fromXDR(transaction, a.networkPassphrase);
  tx.sign(account);
  const post = await fetch(a.webAuthEndpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transaction: tx.toXDR() }) });
  const body = await post.json();
  if (!post.ok || !body.token) throw new Error(`SEP-10 token refused: ${body.error ?? post.status}`);
  return body.token as string;
}

/** Starts an interactive withdrawal; returns the anchor's page URL for the person to complete. */
export async function startWithdraw(a: AnchorInfo, jwt: string, p: { account: string; amount: string; assetCode?: string }): Promise<{ id: string; url: string }> {
  const res = await fetch(`${a.transferServer24}/transactions/withdraw/interactive`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jwt}` },
    body: JSON.stringify({ asset_code: p.assetCode ?? "USDC", amount: p.amount, account: p.account }),
  });
  const body = await res.json();
  if (!res.ok || !body.url) throw new Error(`SEP-24 withdraw refused: ${body.error ?? res.status}`);
  return { id: body.id, url: body.url };
}

export async function getWithdraw(a: AnchorInfo, jwt: string, id: string): Promise<Sep24Tx> {
  const res = await fetch(`${a.transferServer24}/transaction?id=${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${jwt}` } });
  const body = await res.json();
  if (!res.ok || !body.transaction) throw new Error(`SEP-24 transaction lookup failed: ${body.error ?? res.status}`);
  return body.transaction as Sep24Tx;
}

/** Splits an amount into anchor-sized chunks (the test anchor allows at most 10 per withdrawal). */
export function splitForAnchor(total: number, limits: Sep24AssetLimits): number[] {
  if (total < limits.minAmount) return [];
  const out: number[] = [];
  let left = Math.floor(total * 1e7) / 1e7;
  while (left >= limits.minAmount) {
    const take = Math.min(left, limits.maxAmount);
    out.push(Math.floor(take * 1e7) / 1e7);
    left = Math.round((left - take) * 1e7) / 1e7;
  }
  return out;
}

/**
 * Where a passkey account sends the withdrawal. Contract accounts can't attach
 * a transaction memo, so an `id` memo becomes a muxed (M...) destination for
 * the USDC contract's transfer (CAP-67); other memo types are refused loudly.
 */
export function anchorDestination(t: Sep24Tx): string {
  if (t.status !== "pending_user_transfer_start") throw new Error(`anchor is not waiting for funds (status ${t.status})`);
  if (!t.withdraw_anchor_account || !t.amount_in) throw new Error("anchor did not give an account and amount");
  if (!t.withdraw_memo) return t.withdraw_anchor_account;
  if (t.withdraw_memo_type !== "id") throw new Error(`anchor asked for a ${t.withdraw_memo_type} memo; a contract account can only pay with an id memo (muxed address)`);
  return new MuxedAccount(new Account(t.withdraw_anchor_account, "0"), t.withdraw_memo).accountId();
}
