/** Moment coins: launch, sealed bids, settlement, curve trades and the floor vault. */
import { Address } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { sha256 } from "@noble/hashes/sha2.js";
import { ContractHandle, LIST_ROOM, READ_ACCOUNT, NEXT_NUMBER_AGAIN, type Signer } from "./chain.js";
import { COIN_ERRORS, FACTORY_ERRORS, ZinukError } from "./errors.js";
import type { NetworkFee } from "./fees.js";
import { TESTNET } from "./network.js";
import { concat, i128be, randomBytes, u32be } from "./bytes.js";

export interface CoinMeta {
  slug: string;
  title: string;
  media: string;
  media_hash: Buffer;
  kind: number;
}
export interface CoinConfig {
  quote: string;
  commit_secs: bigint;
  reveal_secs: bigint;
  auction_units: number;
  curve_units: number;
  base_price: bigint;
  escrow_lot: bigint;
  max_bids: number;
  /** The Kol contract the coin asks for its creator's Bluesky mark. */
  kol: string;
}
export interface CoinState {
  creator: string;
  opened_at: bigint;
  settled: boolean;
  clearing_price: bigint;
  curve_base: bigint;
  auction_sold: number;
  curve_sold: number;
  supply: bigint;
  floor_vault: bigint;
  curve_reserve: bigint;
  creator_earnings: bigint;
  bids: number;
  revealed: number;
  volume: bigint;
  trades: number;
  verified_did?: string;
}
export interface Bid {
  bidder: string;
  commitment: Buffer;
  escrow: bigint;
  amount: number;
  max_price: bigint;
  revealed: boolean;
  allocated: number;
  refund: bigint;
  claimed: boolean;
}
export interface Launched {
  coin: string;
  creator: string;
  slug: string;
  kind: number;
  at: bigint;
}
export type Phase = "bidding" | "revealing" | "settling" | "trading";
const PHASES: Phase[] = ["bidding", "revealing", "settling", "trading"];

export const addressXdr = (a: string) => new Uint8Array(Address.fromString(a).toScVal().toXDR());

/** The sealed-bid hash the coin contract checks: sha256(bidder XDR || amount u32 || max price i128 || salt). */
export function bidCommitment(bidder: string, amount: number, maxPrice: bigint, salt: Uint8Array): Uint8Array {
  return sha256(concat(addressXdr(bidder), u32be(amount), i128be(maxPrice), salt));
}

export function sealBid(bidder: string, amount: number, maxPrice: bigint) {
  const salt = randomBytes(32);
  return { salt, commitment: bidCommitment(bidder, amount, maxPrice, salt), amount, maxPrice };
}

/** Escrow (a multiple of the lot) that covers amount x max price. */
export function escrowFor(amount: number, maxPrice: bigint, lot: bigint): bigint {
  const need = BigInt(amount) * maxPrice;
  return ((need + lot - 1n) / lot) * lot;
}

export const factory = (signer?: Signer) => ContractHandle.connect(TESTNET.factory, FACTORY_ERRORS, signer);
export const coin = (id: string, signer?: Signer) => ContractHandle.connect(id, COIN_ERRORS, signer);

/** The factory's and the coin's own rules for texts, checked before anybody signs. */
export const MAX_TITLE = 200, MAX_MEDIA = 300;
const bytesOf = (s: string) => new TextEncoder().encode(s).length;
export function checkMeta({ slug, title, media }: Pick<CoinMeta, "slug" | "title" | "media">) {
  if (!/^[A-Z0-9-]{1,12}$/.test(slug)) throw new ZinukError("BadSlug", "A coin name has 1 to 12 characters: A to Z, 0 to 9 and dashes.");
  if (bytesOf(title) > MAX_TITLE) throw new ZinukError("BadConfig", "That title is too long.");
  if (bytesOf(media) > MAX_MEDIA) throw new ZinukError("BadConfig", "The clip's address is too long.");
}

export async function launchMoment(signer: Signer, meta: CoinMeta, commitSecs: number, revealSecs: number) {
  checkMeta(meta);
  const f = await factory(signer);
  return f.write<string>("launch", { creator: signer.publicKey, meta, commit_secs: BigInt(commitSecs), reveal_secs: BigInt(revealSecs) }, { retries: NEXT_NUMBER_AGAIN });
}

/** What launching a coin costs in network fees right now, from simulation. */
export async function launchFee(): Promise<NetworkFee> {
  const slug = `FEE${Date.now().toString(36).toUpperCase()}`;
  const meta: CoinMeta = { slug, title: "What a launch costs today", media: `https://zinuk.example/media/${"0".repeat(64)}.mp4`, media_hash: Buffer.alloc(32), kind: 0 };
  return (await factory()).networkFee("launch", { creator: READ_ACCOUNT, meta, commit_secs: 60n, reveal_secs: 60n });
}

export async function recentCoins(limit = 30): Promise<Launched[]> {
  return (await factory()).read<Launched[]>("recent", { limit });
}

export interface CoinView {
  id: string;
  meta: CoinMeta;
  config: CoinConfig;
  state: CoinState;
  phase: Phase;
  spot: bigint;
  floor: bigint;
  /** The coin's own wasm hash (known when read through `coinViews`). */
  wasm?: string;
}

export async function coinView(id: string): Promise<CoinView> {
  const c = await coin(id);
  const [meta, config, state, phase, spot, floor] = await Promise.all([
    c.read<CoinMeta>("meta"),
    c.read<CoinConfig>("config"),
    c.read<CoinState>("state"),
    c.read<number>("phase"),
    c.read<bigint>("spot_price"),
    c.read<bigint>("floor_price"),
  ]);
  return { id, meta, config, state, phase: PHASES[phase], spot, floor };
}

/** Seconds until the commit / reveal windows close (negative once passed). */
export function windows(v: Pick<CoinView, "config" | "state">, nowSecs = Math.floor(Date.now() / 1000)) {
  const open = Number(v.state.opened_at);
  const commitEnds = open + Number(v.config.commit_secs);
  const revealEnds = commitEnds + Number(v.config.reveal_secs);
  return { commitEnds, revealEnds, commitLeft: commitEnds - nowSecs, revealLeft: revealEnds - nowSecs };
}

/**
 * A window opens by ledger time, which trails the wall clock by a few seconds,
 * so a call made the moment a countdown hits zero is refused. Ask again until
 * the ledger catches up (at most `ms`), then let the refusal through.
 */
export async function whenOpen<T>(codes: string[], call: () => Promise<T>, ms = 25_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof ZinukError) || !codes.includes(e.code) || Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

export async function commitBid(signer: Signer, id: string, commitment: Uint8Array, escrow: bigint) {
  return (await coin(id, signer)).write<number>("commit", { bidder: signer.publicKey, commitment: Buffer.from(commitment), escrow }, { retries: 2, grow: LIST_ROOM });
}
export async function revealBid(signer: Signer, id: string, bidder: string, amount: number, maxPrice: bigint, salt: Uint8Array, waitMs = 0) {
  const c = await coin(id, signer);
  return whenOpen(["RevealWindow"], () => c.write<void>("reveal", { bidder, amount, max_price: maxPrice, salt: Buffer.from(salt) }, { retries: 2 }), waitMs);
}
export async function settle(signer: Signer, id: string, waitMs = 0) {
  const c = await coin(id, signer);
  return whenOpen(["SettleWindow"], () => c.write<bigint>("settle"), waitMs);
}
export async function claimRefund(signer: Signer, id: string, bidder: string) {
  return (await coin(id, signer)).write<bigint>("claim", { bidder });
}
/** A buy in its parts, all from the contract. */
export interface BuyQuote {
  /** What the curve asks for the coins. */
  price: bigint;
  /** What goes into the floor vault on top. */
  floor: bigint;
  fee: bigint;
  /** What the buyer pays: price + floor + fee. */
  total: bigint;
  /** What the same coins would bring if they were sold back right after. */
  back: bigint;
}
export async function quoteBuy(id: string, quantity: number) {
  return (await coin(id)).read<BuyQuote>("quote_buy_parts", { quantity });
}
export async function quoteSell(id: string, quantity: number) {
  return (await coin(id)).read<bigint>("quote_sell", { quantity });
}
export interface Exit {
  via: "sell" | "redeem";
  pays: bigint;
}
/**
 * A holder has two ways out: selling to the curve, and taking their share of
 * the floor vault. Both amounts are asked from the contract, and the one that
 * pays more is returned. The curve buys back only what it has sold, so for
 * coins won in the opening it can be the floor alone. Whoever sells the very
 * last coins leaves the vault behind, so for them the floor pays the most.
 */
export async function bestExit(id: string, holder: string, quantity: number): Promise<Exit> {
  const c = await coin(id);
  const [curve, floor] = await Promise.all([
    c.read<bigint>("quote_sell", { quantity }).catch((e: ZinukError) => {
      if (e.code === "BadQuantity") return null;
      throw e;
    }),
    // Simulated, not sent.
    c.read<bigint>("redeem", { holder, quantity: BigInt(quantity) }),
  ]);
  return curve !== null && curve >= floor ? { via: "sell", pays: curve } : { via: "redeem", pays: floor };
}
/**
 * Testnet's nodes are a ledger or two apart. Right after a trade one may still
 * see the coin as it was before and refuse the next one, so a refused price is
 * asked for again for a few seconds, always with the limit you agreed to.
 */
export async function buy(signer: Signer, id: string, quantity: number, maxCost: bigint) {
  const c = await coin(id, signer);
  return whenOpen(["Slippage"], () => c.write<bigint>("buy", { buyer: signer.publicKey, quantity, max_cost: maxCost }), 6000);
}
export async function sell(signer: Signer, id: string, quantity: number, minOut: bigint) {
  const c = await coin(id, signer);
  return whenOpen(["Slippage", "Balance"], () => c.write<bigint>("sell", { seller: signer.publicKey, quantity, min_out: minOut }), 6000);
}
export async function redeem(signer: Signer, id: string, quantity: bigint) {
  return (await coin(id, signer)).write<bigint>("redeem", { holder: signer.publicKey, quantity });
}
/** Marks the coin with its creator's Bluesky account, if the Kol contract knows the two belong together. The creator signs. */
export async function verifyCreator(signer: Signer, id: string, did: string) {
  return (await coin(id, signer)).write<void>("verify_creator", { did });
}
export async function withdrawEarnings(signer: Signer, id: string) {
  return (await coin(id, signer)).write<bigint>("withdraw_earnings");
}
export async function coinBalance(id: string, who: string) {
  return (await coin(id)).read<bigint>("balance", { id: who });
}
export async function bidOf(id: string, who: string) {
  return (await coin(id)).read<Bid | undefined>("bid_of", { bidder: who });
}
export async function bids(id: string, count: number): Promise<Bid[]> {
  const c = await coin(id);
  const out: Bid[] = [];
  for (let i = 0; i < count; i++) {
    const b = await c.read<Bid | undefined>("bid", { index: i });
    if (b) out.push(b);
  }
  return out;
}
