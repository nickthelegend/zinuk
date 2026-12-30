import { Buffer } from "buffer";
import {
  buy as buyCoin,
  claimRefund,
  curve,
  bidBook,
  coin as coinHandle,
  addSampleAccounts,
  coinKind,
  kindOf,
  type CoinKind,
  coinNow,
  coinViews,
  commitBid,
  escrowFor,
  factory,
  launchMoment,
  momentFor,
  quoteBuy,
  redeem as redeemCoin,
  revealBid,
  sealBid,
  sell as sellCoin,
  settle as settleCoin,
  withdrawEarnings,
  balances as readBalances,
  type Bid,
  type CoinView,
  type SampleAccount,
  type Signer,
} from "@zinuk/sdk";
import { Keypair } from "@stellar/stellar-sdk";
import { sha256 } from "@noble/hashes/sha2.js";
import { Platform } from "react-native";

import { API_BASE, explorer, FACTORY, QUOTE, shortAddress } from "./chain";
import { portfolioHistory, positionAccounting } from "./accounting";

/**
 * The Zinuk client, on Stellar.
 *
 * Two sources, both real:
 * - **The chain.** Each post's coin contract is read live from Soroban RPC
 *   through `@zinuk/sdk` (`coinView`: meta, config, state, phase, spot and
 *   floor price). Every write is a contract call the wallet signs and sends.
 * - **Zinuk's API** (apps/api). Its `/api/market` is an index of the factory's
 *   launches and every coin's auction, trade, transfer and burn events, read
 *   from RPC `getEvents` and kept on disk; each row carries its ledger, time
 *   and transaction hash. Fills, holders, candles and depth are derived from
 *   those rows. It also stores media by sha256 (the hash the coin records)
 *   and keeps comments, likes, follows, threads and plans, each write signed
 *   by the wallet that made it.
 *
 * Amounts: a coin is a whole unit (the contract has 0 decimals; 200 in the
 * opening auction, 800 on the curve). USDC figures are numbers of USDC,
 * converted from 7-decimal units once, here.
 */

export class ApiError extends Error {
  readonly status: number;
  timedOut = false;
  body: unknown = null;
  constructor(message: string, status: number, body: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** Where the app itself is served (share links, Zinuk's own art). */
export const APP_URL =
  process.env.EXPO_PUBLIC_APP_URL?.replace(/\/$/, "") ??
  (Platform.OS === "web" && typeof window !== "undefined" ? `${window.location.origin}${appBase()}` : "");

function appBase(): string {
  if (typeof window === "undefined") return "";
  return window.location.pathname.startsWith("/mobile") ? "/mobile" : "";
}

/** Kept for the share link and anything that names the app's own origin. */
export const API_URL = APP_URL;

const { buyTotal, rangeCost, redeemPayout, sellPayout } = curve;

const UNIT = 10_000_000;
/** 7-decimal units → USDC, as a number for display. Exact bigints stay in the quotes. */
export function usdc(units: bigint | string | number): number {
  return Number(BigInt(units)) / UNIT;
}
export function toUnits(amount: number): bigint {
  return BigInt(Math.round(amount * UNIT));
}

async function guard<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const text = error instanceof Error ? error.message : String(error);
    if (/MissingValue|not found|404/i.test(text)) throw new ApiError("Not found on Stellar testnet", 404);
    if (/429|rate/i.test(text)) throw new ApiError("Stellar testnet RPC is rate limiting. Try again in a moment.", 429);
    if (/fetch|network|Failed/i.test(text)) throw new ApiError("Stellar testnet can't be reached right now. Check your connection and try again.", 0);
    throw new ApiError(text.slice(0, 200), 500);
  }
}

/* ------------------------------------------------------------------ */
/* Zinuk's API                                                          */
/* ------------------------------------------------------------------ */

function requireApi(): string {
  if (API_BASE === null) throw new ApiError("Setup required: EXPO_PUBLIC_ZINUK_API (Zinuk's API, apps/api)", 503);
  return API_BASE;
}

const API_DOWN = "Zinuk's API is not reachable. Start it with pnpm dev, then try again.";

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = requireApi();
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, init);
  } catch {
    throw new ApiError(API_DOWN, 0);
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    if (body.error) throw new ApiError(body.error, response.status, body);
    // No JSON error from Zinuk's API: a proxy or gateway answered for it (the
    // web app's /api proxy returns a bare 500 when apps/api is not running).
    if (response.status >= 500) throw new ApiError(API_DOWN, 0, body);
    throw new ApiError(`Zinuk's API answered ${response.status} for ${path.split("?")[0]}.`, response.status, body);
  }
  return body as T;
}

/** The keypair that signs social writes: the wallet provider binds it on sign-in. */
let bound: Keypair | null = null;
export function bindSigner(kp: Keypair | null) {
  bound = kp;
}

/**
 * A write stored against a wallet (a like, comment, follow, thread, plan):
 * signed with that wallet's own Stellar key, so the API can check who wrote
 * it. The API verifies `juno-social|METHOD|path|ts|sha256(body)`.
 */
async function authed<T>(method: "POST" | "PATCH", path: string, body: unknown, wallet?: string): Promise<T> {
  if (!bound) throw new ApiError("Sign in to continue.", 401);
  if (wallet && wallet !== bound.publicKey()) throw new ApiError("The signed-in wallet changed. Try again.", 401);
  const raw = JSON.stringify(body);
  const ts = String(Date.now());
  const pathname = path.split("?")[0]!;
  const digest = Buffer.from(sha256(new TextEncoder().encode(raw))).toString("hex");
  const sig = Buffer.from(bound.sign(Buffer.from(`juno-social|${method}|${pathname}|${ts}|${digest}`, "utf8"))).toString("base64");
  return request<T>(path, {
    method,
    body: raw,
    headers: { "content-type": "application/json", "x-juno-wallet": bound.publicKey(), "x-juno-ts": ts, "x-juno-sig": sig },
  });
}

export type IndexedEvent = {
  id: string;
  coin: string;
  kind: "launch" | "commit" | "reveal" | "settle" | "auction" | "buy" | "sell" | "redeem" | "transfer" | "burn";
  who?: string;
  to?: string;
  quantity?: string;
  value?: string;
  supply?: string;
  floorVault?: string;
  escrow?: string;
  amount?: string;
  maxPrice?: string;
  clearingPrice?: string;
  ledger: number;
  at: string;
  txHash: string;
};
type IndexedCoin = { id: string; slug: string; creator: string; index: number; launchTx: string | null; launchedAt: string };
type MarketIndex = { syncedLedger: number; latestLedger: number; coins: IndexedCoin[]; events: IndexedEvent[] };

export type Moment = {
  id: string;
  mediaHash: string;
  mime: string;
  bytes: number;
  seconds: number;
  author: string;
  title: string;
  caption: string;
  ticker: string;
  createdAt: string;
  coin: string | null;
  poster?: string;
};

/* ------------------------------------------------------------------ */
/* Shapes                                                              */
/* ------------------------------------------------------------------ */

export type CurveState = {
  progress: number;
  raisedUsd: number;
  thresholdUsd: number;
  raisedQuote?: number;
  thresholdQuote?: number;
  graduated: boolean;
};

export type QuoteAsset = { address: string; symbol: "USDC"; decimals: 7 };

export type Phase = "commit" | "reveal" | "settle" | "curve" | "graduated";

/** The Stellar state of a post's coin: its opening auction, curve and floor. */
export type ChainState = {
  phase: Phase;
  commitEndMs: number;
  revealEndMs: number;
  sealedBids: number;
  revealedBids: number;
  /** USDC per coin the auction cleared at; 0 before settlement. */
  clearingPrice: number;
  /** USDC held for holders, and what each coin can redeem against it. */
  floorVault: number;
  floorPerToken: number;
  totalSupply: number;
  curveSold: number;
  curveUnits: number;
  auctionUnits: number;
  auctionSold: number;
  curveReserve: number;
  creatorEarnings: number;
  /** A sealed bid escrows whole lots of this many USDC. */
  escrowLot: number;
  basePrice: number;
  maxBids: number;
  /** Kept so the shared card shapes still compile; Stellar coins never graduate. */
  graduationEscrow: number;
  proof: string;
  mediaHash: string;
  launchTx: string | null;
  /** Exact on-chain view, for quotes. */
  raw: CoinView;
};

export type Coin = {
  /** A post here, or a practice, test or copied one kept behind a switch. */
  kind: CoinKind;
  /** The coin's contract id (C…). */
  address: string;
  format: "post" | "reel";
  name: string;
  symbol: string;
  description?: string;
  media: { kind: "image" | "video"; url: string; posterUrl?: string; width: number; height: number };
  creator: { handle: string; displayName: string; avatarUrl: string; wallet: string };
  createdAt: string;
  pool: string;
  chainId: number;
  quote: QuoteAsset;
  graduatedPool?: string | null;
  /** Test USDC is the quote; there is no USD feed, so this is always null. */
  quoteUsdRate: number | null;
  marketCap: number;
  marketCapQuote?: number;
  marketCapCurrency: string;
  marketCapChangePct: number | null;
  volume24h: number | null;
  volume24hQuote?: number | null;
  totalVolume: number | null;
  totalVolumeQuote?: number | null;
  creatorRewards: number;
  creatorFeesQuote?: number;
  holders: number | null;
  /** USDC per coin (named for the shape the screens were written against). */
  priceUsd: number;
  priceQuote?: number;
  graduation?: { txHash: string | null; timestamp: string } | null;
  priceHistory?: Array<{ t: string; price: number; volume: number; side: "buy" | "sell" }>;
  priceHistoryPartial?: boolean;
  curve: CurveState;
  curvePreset: string;
  likes?: number;
  commentCount?: number;
  viewerLiked?: boolean | null;
  chain: ChainState;
};

export type FillKind = "auction" | "buy" | "sell" | "redeem";

export type Activity = {
  id: string;
  side: "buy" | "sell";
  kind: FillKind;
  actor: { handle: string; avatarUrl: string };
  wallet: string;
  amount: number;
  valueUsd: number;
  valueQuote?: number;
  timestamp: string;
  txHash?: string;
};

export type Holder = {
  rank: number;
  actor: { handle: string; avatarUrl: string };
  wallet: string;
  balance: number;
  share: number;
};

export type FeedItem = {
  kind: "trade";
  fill: FillKind;
  id: string;
  timestamp: string;
  side: "buy" | "sell";
  amount: number;
  valueUsd: number;
  price: number;
  priceNow: number | null;
  currency: string;
  note: string | null;
  txHash?: string;
  actor: { wallet: string; handle: string; avatarUrl: string };
  coin: { address: string; name: string; symbol: string; mediaUrl: string | null; mediaKind: string; posterUrl: string | null };
};

export type PositionTrade = { t: string; side: "buy" | "sell"; base: number; price: number };

export type Position = {
  baseMint: string;
  poolAddress: string;
  name: string;
  symbol: string;
  mediaUrl: string | null;
  mediaMime: string | null;
  curvePreset: string;
  balance: number;
  price: number;
  value: number;
  averageCost: number | null;
  unrealisedPnl: number | null;
  unrealisedPnlPct: number | null;
  realisedPnl: number | null;
  currency: string;
  graduated: boolean;
  trades: PositionTrade[];
  /** What this many coins redeem against the floor right now. */
  floorValue: number;
  partial: boolean;
};

export type Portfolio = {
  wallet: string;
  positions: Position[];
  missing: number;
  totalValue: number | null;
  totalPnl: number | null;
  totalPnlPct: number | null;
  currency: string;
  partial: boolean;
  history: Array<{ t: string; value: number }>;
};

export type Crowd = {
  currency: string;
  quoteUsdRate: number;
  traders: number;
  holdersStill: number;
  firstBuyer: { wallet: string; price: number; timestamp: string; multiple: number | null } | null;
  biggestBuy: number | null;
  partial: boolean;
};

export type DepthPoint = {
  amountIn: number;
  amountOut: number;
  averagePrice: number;
  priceImpact: number;
  curveImpact: number;
  fee: number;
  allowed?: boolean;
};

/**
 * One contract call for the wallet to approve, sign and send. `run` does the
 * call with the signer the wallet hands it and resolves with the tx hash;
 * the other fields are what the approval sheet shows.
 */
export type TxStep = {
  label: string;
  /** The contract (C…) or, for a classic payment, the account it goes to. */
  receiverId: string;
  methodName: string;
  /** Human-readable arguments for the approval sheet. */
  args: Record<string, string>;
  /** The most USDC this call can take from the wallet, as text, or null. */
  spend: string | null;
  /**
   * The network cost in stroops, for steps that sign a classic transaction
   * before (or instead of) their contract call. The rest are simulated inside
   * `run`, and the wallet asks before it signs.
   */
  fee?: () => Promise<bigint>;
  run: (signer: Signer) => Promise<string>;
};

export type SwapQuote = {
  side: "buy" | "sell" | "redeem";
  /** Coins for a buy, USDC for a sell or redeem. */
  amountOut: number;
  /** USDC a buy costs (fee and floor share included). */
  amountIn: number;
  fee: number;
  /** USDC a buy adds to the redeemable floor. */
  toFloor: number;
  /** USDC the same coins would bring if they were sold back right after the buy. */
  back?: number;
  priceImpact: number;
  /** Paid from the floor rather than the curve (the floor is higher). */
  fromFloor: boolean;
};

export type SwapBuild = { steps: TxStep[]; quote: SwapQuote };

export type Balances = {
  /** USDC (the quote). Named `near` in the screens' original shape; read as the wallet's quote balance. */
  near: number | null;
  usdc: number | null;
  xlm: number | null;
  /** One coin's balance, when asked for with `token`. */
  token: number | null;
};

export type Trader = {
  wallet: string;
  realised: number | null;
  unrealised: number | null;
  trades: number;
  coins: number;
  winRate: number | null;
  bestExit: number | null;
  holding: number;
  isCreator: boolean;
  followers: number;
};

export type PostDetail = {
  id: string;
  body: string;
  timestamp: string;
  author: { wallet: string; handle: string; avatarUrl: string };
  mediaUrl: string | null;
  mediaKind: string | null;
  parentId?: string | null;
  coin?: string | null;
  replyCount?: number;
};

export type CoinComment = {
  id: string;
  coinMint: string;
  wallet: string;
  body: string;
  side?: "buy" | "sell";
  txHash?: string;
  signature?: string;
  createdAt: string;
};

export type Plan = {
  id: string;
  baseMint: string;
  amount: number;
  cadence: "daily" | "weekly" | "monthly";
  target: number | null;
  contributed: number;
  fills: number;
  lastFilledAt: string | null;
  nextDueAt: string;
  due: boolean;
  active: boolean;
  coin: {
    address: string;
    name: string;
    symbol: string;
    priceUsd: number;
    currency: string;
    quoteSymbol: string;
    quoteUsdRate: number | null;
    media?: { kind: "image" | "video"; url: string; posterUrl?: string };
  } | null;
};

export type WatchItem = {
  baseMint: string;
  watchedAt: string;
  alertPrice: number | null;
  alertSetAtPrice: number | null;
  alertCrossed: "up" | "down" | null;
  coin: {
    address: string;
    name: string;
    symbol: string;
    priceUsd: number;
    marketCap: number;
    currency: string;
    changePct: number | null;
    progress: number;
    graduated: boolean;
    media: { kind: "image" | "video"; url: string; posterUrl?: string };
  } | null;
};

/** A floor redemption: coins burned for their share of the vault. */
export type BurnEvent = {
  id: string;
  coin: { address: string; symbol: string; name: string };
  /** From a coin our automated runs or a practice opening left behind. */
  test: boolean;
  wallet: string;
  quantity: number;
  paid: number;
  timestamp: string;
  txHash: string;
};
export type Burns = { total: number; coinsBurned: number; paid: number; events: BurnEvent[] };

/* ------------------------------------------------------------------ */
/* Reading a post                                                      */
/* ------------------------------------------------------------------ */

type Raw = { id: string; view: CoinView; events: IndexedEvent[]; launch: IndexedCoin | null; moment: Moment | null };

const VIDEO = /\.(mp4|webm|mov)(\?|$)/i;
const PHASE: Record<CoinView["phase"], Phase> = { bidding: "commit", revealing: "reveal", settling: "settle", trading: "curve" };

function titleCase(slug: string): string {
  return slug
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/** A stored clip or photo resolves against Zinuk's API wherever the app runs: the path is its sha256. */
function mediaFrom(address: string): string {
  const url = address.split("#")[0]!; // what follows is the fingerprint of the coin's drop for holders
  const m = /\/media\/([0-9a-f]{64}\.[a-z0-9]+)$/.exec(url);
  if (m && API_BASE !== null) return `${API_BASE}/media/${m[1]}`;
  return url;
}

const fills = (raw: Raw) => raw.events.filter((e): e is IndexedEvent & { kind: FillKind } => e.kind === "auction" || e.kind === "buy" || e.kind === "sell" || e.kind === "redeem");

/** Gross USDC per coin of one fill: the price the curve (or floor, or auction) charged, before fee and floor share. */
function fillPrice(e: IndexedEvent): number | null {
  const quantity = Number(e.quantity ?? 0);
  if (!quantity || !e.value) return null;
  const total = BigInt(e.value);
  if (e.kind === "auction") return usdc(total) / quantity;
  if (e.kind === "buy") return usdc((total * 100n) / 121n) / quantity;
  if (e.kind === "sell") return usdc((total * 100n) / 99n) / quantity;
  return null;
}

/** Balances from the events: auction allocations, curve buys and sells, redemptions, transfers and burns. */
function holdings(events: IndexedEvent[]): Map<string, bigint> {
  const b = new Map<string, bigint>();
  const add = (who: string | undefined, n: bigint) => {
    if (!who) return;
    b.set(who, (b.get(who) ?? 0n) + n);
  };
  for (const e of events) {
    const q = BigInt(e.quantity ?? e.amount ?? "0");
    if (e.kind === "auction" || e.kind === "buy") add(e.who, q);
    else if (e.kind === "sell" || e.kind === "redeem") add(e.who, -q);
    else if (e.kind === "transfer") {
      add(e.who, -BigInt(e.amount ?? e.quantity ?? "0"));
      add(e.to, BigInt(e.amount ?? e.quantity ?? "0"));
    } else if (e.kind === "burn") add(e.who, -BigInt(e.amount ?? e.quantity ?? "0"));
  }
  for (const [k, v] of b) if (v <= 0n) b.delete(k);
  return b;
}

function priceNow(v: CoinView): number {
  if (v.phase !== "trading") return usdc(v.config.base_price);
  const floor = v.floor;
  return usdc(v.spot > floor ? v.spot : floor);
}

function toCoin(raw: Raw): Coin {
  const v = raw.view;
  const s = v.state;
  const price = priceNow(v);
  const supply = Number(s.supply);
  const trades = fills(raw);
  const history = trades.flatMap((e) => {
    const p = fillPrice(e);
    return p === null ? [] : [{ t: e.at, price: p, volume: usdc(e.value ?? "0"), side: (e.kind === "sell" ? "sell" : "buy") as "buy" | "sell" }];
  });
  const dayAgo = Date.now() - 86_400_000;
  const reference = history.find((point) => Date.parse(point.t) >= dayAgo) ?? history[0];
  const change = reference && reference.price > 0 && history.length > 0 ? ((price - reference.price) / reference.price) * 100 : null;
  const volume = usdc(s.volume);
  const volume24 = trades.filter((e) => e.kind !== "redeem" && Date.parse(e.at) >= dayAgo).reduce((sum, e) => sum + usdc(e.value ?? "0"), 0);
  const url = v.meta.media ? mediaFrom(v.meta.media) : "";
  const video = VIDEO.test(url) || (raw.moment?.mime.startsWith("video/") ?? false);
  const marketCap = price * supply;
  const opened = Number(s.opened_at) * 1000;
  const commitEnd = opened + Number(v.config.commit_secs) * 1000;
  const revealEnd = commitEnd + Number(v.config.reveal_secs) * 1000;
  const curveUnits = Number(v.config.curve_units);
  const fullCurve = usdc(rangeCost(v.state.curve_base || v.config.base_price, BigInt(curveUnits), 0n, BigInt(curveUnits), true) ?? 0n);
  const holders = holdings(raw.events);
  const poster = raw.moment?.poster ? mediaFrom(raw.moment.poster) : undefined;

  return {
    kind: kindOf(v, raw.moment),
    address: raw.id,
    format: video ? "reel" : "post",
    name: v.meta.title || titleCase(v.meta.slug),
    symbol: v.meta.slug.toUpperCase(),
    description: raw.moment?.caption || undefined,
    media: { kind: video ? "video" : "image", url, posterUrl: poster, width: 1, height: 1 },
    creator: { handle: s.creator, displayName: s.creator, avatarUrl: "", wallet: s.creator },
    createdAt: new Date(raw.launch ? Date.parse(raw.launch.launchedAt) : opened).toISOString(),
    pool: raw.id,
    chainId: 0,
    quote: { address: "", symbol: "USDC", decimals: 7 },
    graduatedPool: null,
    quoteUsdRate: null,
    marketCap,
    marketCapQuote: marketCap,
    marketCapCurrency: QUOTE,
    marketCapChangePct: change === null || !Number.isFinite(change) ? null : change,
    volume24h: volume24,
    volume24hQuote: volume24,
    totalVolume: volume,
    totalVolumeQuote: volume,
    creatorRewards: usdc(s.creator_earnings),
    creatorFeesQuote: usdc(s.creator_earnings),
    holders: holders.size,
    priceUsd: price,
    priceQuote: price,
    graduation: null,
    priceHistory: history,
    priceHistoryPartial: false,
    curve: {
      progress: curveUnits ? s.curve_sold / curveUnits : 0,
      raisedUsd: usdc(s.curve_reserve),
      thresholdUsd: fullCurve,
      raisedQuote: usdc(s.curve_reserve),
      thresholdQuote: fullCurve,
      graduated: false,
    },
    curvePreset: "sealed-bid",
    chain: {
      phase: PHASE[v.phase],
      commitEndMs: commitEnd,
      revealEndMs: revealEnd,
      sealedBids: s.bids,
      revealedBids: s.revealed,
      clearingPrice: usdc(s.clearing_price),
      floorVault: usdc(s.floor_vault),
      floorPerToken: usdc(v.floor),
      totalSupply: supply,
      curveSold: s.curve_sold,
      curveUnits,
      auctionUnits: Number(v.config.auction_units),
      auctionSold: s.auction_sold,
      curveReserve: usdc(s.curve_reserve),
      creatorEarnings: usdc(s.creator_earnings),
      escrowLot: usdc(v.config.escrow_lot),
      basePrice: usdc(v.config.base_price),
      maxBids: Number(v.config.max_bids),
      graduationEscrow: 0,
      proof: "",
      mediaHash: Buffer.from(v.meta.media_hash).toString("hex"),
      launchTx: raw.launch?.launchTx ?? null,
      raw: v,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Reads, shared for a few seconds between screens                     */
/* ------------------------------------------------------------------ */

let marketShared: { at: number; value: Promise<MarketIndex> } | null = null;
function market(fresh = false): Promise<MarketIndex> {
  if (!fresh && marketShared && Date.now() - marketShared.at < 4000) return marketShared.value;
  const value = request<MarketIndex>("/api/market");
  marketShared = { at: Date.now(), value };
  value.catch(() => {
    if (marketShared?.value === value) marketShared = null;
  });
  return value;
}

let momentsShared: { at: number; value: Promise<Moment[]> } | null = null;
function moments(): Promise<Moment[]> {
  if (momentsShared && Date.now() - momentsShared.at < 15_000) return momentsShared.value;
  const value = request<{ moments: Moment[] }>("/api/moments").then((r) => r.moments);
  momentsShared = { at: Date.now(), value };
  value.catch(() => {
    if (momentsShared?.value === value) momentsShared = null;
  });
  return value;
}

/** A view read from the chain, shared briefly so a burst of screens costs one read per coin. */
const views = new Map<string, { at: number; value: Promise<CoinView> }>();
function view(id: string, fresh = false): Promise<CoinView> {
  const hit = views.get(id);
  if (!fresh && hit && Date.now() - hit.at < 5000) return hit.value;
  const value = coinNow(id);
  views.set(id, { at: Date.now(), value });
  value.catch(() => views.delete(id));
  return value;
}

const mediaHash = (v: CoinView) => Buffer.from(v.meta.media_hash).toString("hex");

async function readOne(id: string, fresh = false): Promise<Raw> {
  const [idx, v, list] = await Promise.all([market(fresh), guard(view(id, fresh)), moments().catch(() => [] as Moment[])]);
  return { id, view: v, events: idx.events.filter((e) => e.coin === id), launch: idx.coins.find((c) => c.id === id) ?? null, moment: momentFor(list, id, mediaHash(v)) };
}

/** The accounts this API runs as sample bidders, so the app can label them. Once per session is enough. */
let houseShared: Promise<void> | null = null;
const house = () =>
  (houseShared ??= request<{ accounts?: SampleAccount[] }>("/api/house").then(
    (h) => addSampleAccounts(h.accounts ?? []),
    () => {
      houseShared = null;
    },
  ));

let allShared: { at: number; value: Promise<{ raws: Raw[]; missing: number }> } | null = null;
async function readAll(fresh = false): Promise<{ raws: Raw[]; missing: number }> {
  if (!fresh && allShared && Date.now() - allShared.at < 8000) return allShared.value;
  const value = (async () => {
    const [idx, list] = await Promise.all([market(fresh), moments().catch(() => [] as Moment[]), house()]);
    // Every coin in one ledger read; each lands in the per-coin cache too.
    const now = await guard(coinViews(idx.coins.map((c) => c.id)));
    const at = Date.now();
    for (const [id, v] of now) views.set(id, { at, value: Promise.resolve(v) });
    const read = idx.coins.map((c): Raw | null => {
      const v = now.get(c.id);
      return v ? { id: c.id, view: v, events: idx.events.filter((e) => e.coin === c.id), launch: c, moment: momentFor(list, c.id, mediaHash(v)) } : null;
    });
    const raws = read.filter((r): r is Raw => r !== null).sort((a, b) => Date.parse(b.launch!.launchedAt) - Date.parse(a.launch!.launchedAt));
    return { raws, missing: read.length - raws.length };
  })();
  allShared = { at: Date.now(), value };
  value.catch(() => {
    if (allShared?.value === value) allShared = null;
  });
  return value;
}

export function invalidateReads() {
  allShared = null;
  marketShared = null;
  momentsShared = null;
  views.clear();
}

function activityOf(raw: Raw): Activity[] {
  return [...fills(raw)].reverse().map((e) => ({
    id: e.id,
    side: e.kind === "sell" || e.kind === "redeem" ? "sell" : "buy",
    kind: e.kind,
    actor: { handle: e.who ?? "", avatarUrl: "" },
    wallet: e.who ?? "",
    amount: Number(e.quantity ?? 0),
    valueUsd: usdc(e.value ?? "0"),
    valueQuote: usdc(e.value ?? "0"),
    timestamp: e.at,
    txHash: e.txHash,
  }));
}

function holdersOf(raw: Raw): Holder[] {
  const list = [...holdings(raw.events).entries()].sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  const total = list.reduce((sum, [, b]) => sum + Number(b), 0) || 1;
  return list.map(([wallet, balance], i) => ({
    rank: i + 1,
    actor: { handle: wallet, avatarUrl: "" },
    wallet,
    balance: Number(balance),
    share: Number(balance) / total,
  }));
}

function crowdOf(raw: Raw, coin: Coin): Crowd {
  const list = fills(raw);
  const buys = list.filter((e) => e.kind === "buy" || e.kind === "auction");
  const traders = new Set(list.map((e) => e.who));
  const held = holdings(raw.events);
  const first = buys[0];
  const firstPrice = first ? fillPrice(first) : null;
  return {
    currency: QUOTE,
    quoteUsdRate: 0,
    traders: traders.size,
    holdersStill: [...held.keys()].filter((w) => traders.has(w)).length,
    firstBuyer:
      first && firstPrice
        ? { wallet: first.who ?? "", price: firstPrice, timestamp: first.at, multiple: coin.priceQuote && firstPrice > 0 ? coin.priceQuote / firstPrice : null }
        : null,
    biggestBuy: buys.length ? Math.max(...buys.map((e) => usdc(e.value ?? "0"))) : null,
    partial: false,
  };
}

/** The bid book of a post, read straight from the coin contract, and the viewer's own bid. */
export type AuctionSnapshot = {
  accountId: string | null;
  settled: boolean;
  nowMs: number;
  bidders: Array<{ owner: string; revealed: boolean; allocated: number; refund: number; claimed: boolean; escrow: number }>;
  mine: Bid | null;
};

/* ------------------------------------------------------------------ */
/* Quotes (mirrors of the contract's maths; the contract re-checks)     */
/* ------------------------------------------------------------------ */

function quoteFor(coin: Coin, side: "buy" | "sell" | "redeem", quantity: number): SwapQuote {
  const v = coin.chain.raw;
  const q = BigInt(Math.max(0, Math.floor(quantity)));
  const base = v.state.curve_base || v.config.base_price;
  const units = BigInt(v.config.curve_units);
  const sold = BigInt(v.state.curve_sold);
  const vault = v.state.floor_vault;
  const supply = v.state.supply;
  const spotNow = coin.priceQuote ?? 0;
  const empty: SwapQuote = { side, amountOut: 0, amountIn: 0, fee: 0, toFloor: 0, priceImpact: 0, fromFloor: false };
  if (q <= 0n) return empty;
  if (side === "buy") {
    const b = buyTotal(base, units, sold, q, vault, supply);
    if (!b) return empty;
    const average = usdc(b.gross) / quantity;
    return { side, amountOut: quantity, amountIn: usdc(b.total), fee: usdc(b.fee), toFloor: usdc(b.floor), priceImpact: spotNow > 0 ? Math.max(0, average / spotNow - 1) : 0, fromFloor: false };
  }
  if (side === "sell") {
    const s = sellPayout(base, units, sold, q, vault, supply);
    if (!s) return empty;
    const average = usdc(s.actual) / quantity;
    return { side, amountOut: usdc(s.payout), amountIn: 0, fee: usdc(s.fee), toFloor: 0, priceImpact: spotNow > 0 ? Math.max(0, 1 - average / spotNow) : 0, fromFloor: s.fromFloor };
  }
  const out = redeemPayout(vault, supply, q);
  return { side, amountOut: usdc(out), amountIn: 0, fee: usdc(out / 99n), toFloor: 0, priceImpact: 0, fromFloor: true };
}

/** A buy as the contract prices it: price, floor part and fee, and what the coins would bring if sold back at once. */
async function contractBuy(coin: Coin, quantity: number): Promise<SwapQuote> {
  const q = await quoteBuy(coin.address, quantity);
  const average = usdc(q.price) / quantity;
  const spotNow = coin.priceQuote ?? 0;
  return { side: "buy", amountOut: quantity, amountIn: usdc(q.total), fee: usdc(q.fee), toFloor: usdc(q.floor), back: usdc(q.back), priceImpact: spotNow > 0 ? Math.max(0, average / spotNow - 1) : 0, fromFloor: false };
}

/* ------------------------------------------------------------------ */
/* Steps                                                               */
/* ------------------------------------------------------------------ */

const fmt = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 7 })} ${QUOTE}`;

function step(label: string, receiverId: string, methodName: string, args: Record<string, string>, spend: string | null, run: TxStep["run"]): TxStep {
  return { label, receiverId, methodName, args, spend, run };
}

/** Bid secrets: a sealed bid can only be opened with its salt, so it stays on this device until the reveal. */
export type BidSecret = { amount: number; maxPrice: string; salt: string; escrow: string };

/* ------------------------------------------------------------------ */
/* The client                                                          */
/* ------------------------------------------------------------------ */

export const juno = {
  /** The opening auction's book and the viewer's own bid, read from the coin contract. */
  lifecycle: async (post: string, account: string | null): Promise<AuctionSnapshot> => {
    const v = await guard(view(post, true));
    const bids = await guard(bidBook(v));
    return {
      accountId: account,
      settled: v.state.settled,
      nowMs: Date.now(),
      bidders: bids.map((b) => ({ owner: b.bidder, revealed: b.revealed, allocated: b.allocated, refund: usdc(b.refund), claimed: b.claimed, escrow: usdc(b.escrow) })),
      mine: account ? (bids.find((b) => b.bidder === account) ?? null) : null,
    };
  },

  /** Every post on the factory, as markets. `missing` counts coins whose read failed. */
  coins: async (_limit?: number, opts: { viewer?: string | null; fresh?: boolean } = {}) => {
    const { raws, missing } = await readAll(opts.fresh);
    const coins = raws.map(toCoin);
    try {
      const { counts } = await juno.likes(coins.map((c) => c.address), opts.viewer ?? null);
      for (const c of coins) {
        const n = counts[c.address];
        c.likes = n?.likes ?? 0;
        c.commentCount = n?.comments ?? 0;
        c.viewerLiked = n?.viewerLiked ?? null;
      }
    } catch {
      /* social counts are optional; the market is not */
    }
    return { coins, missing };
  },

  /** One post with its fills, holders and crowd. */
  coin: async (token: string, fresh = false) => {
    const raw = await guard(readOne(token, fresh));
    const coin = toCoin(raw);
    return {
      coin,
      activity: activityOf(raw),
      activityPartial: false,
      holders: holdersOf(raw),
      holdersUnreadable: false,
      crowd: crowdOf(raw, coin) as Crowd | null,
      launchTxHash: raw.launch?.launchTx ?? null,
    };
  },

  /** The newest fills across every post, for "Bought by". */
  feed: async (limit = 60) => {
    const { raws } = await readAll();
    const items: FeedItem[] = raws
      .flatMap((raw) => {
        const coin = toCoin(raw);
        return fills(raw).map((e) => ({
          kind: "trade" as const,
          fill: e.kind,
          id: e.id,
          timestamp: e.at,
          side: (e.kind === "sell" || e.kind === "redeem" ? "sell" : "buy") as "buy" | "sell",
          amount: Number(e.quantity ?? 0),
          valueUsd: usdc(e.value ?? "0"),
          price: fillPrice(e) ?? 0,
          priceNow: coin.priceQuote ?? null,
          currency: QUOTE,
          note: null,
          txHash: e.txHash,
          actor: { wallet: e.who ?? "", handle: e.who ?? "", avatarUrl: "" },
          coin: { address: coin.address, name: coin.name, symbol: coin.symbol, mediaUrl: coin.media.url || null, mediaKind: coin.media.kind, posterUrl: coin.media.posterUrl ?? null },
        }));
      })
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, limit);
    return { items };
  },

  /** What a buy or sell of each size does to the price, from the same curve maths as the contract. */
  depth: async (mint: string, side: "buy" | "sell" = "buy", impact?: number) => {
    const { coin } = await juno.coin(mint);
    const room = side === "buy" ? coin.chain.curveUnits - coin.chain.curveSold : coin.chain.curveSold;
    const sizes = [1, 5, 10, 25, 50, 100, 200, 400, 800].filter((n) => n <= room);
    const points: DepthPoint[] = sizes.map((n) => {
      const q = quoteFor(coin, side, n);
      return {
        amountIn: side === "buy" ? q.amountIn : n,
        amountOut: side === "buy" ? n : q.amountOut,
        averagePrice: side === "buy" ? q.amountIn / n : q.amountOut / n,
        priceImpact: q.priceImpact,
        curveImpact: q.priceImpact,
        fee: q.fee,
        allowed: coin.chain.phase === "curve",
      };
    });
    const budget = impact ?? 0.01;
    const within = points.filter((p) => p.curveImpact <= budget);
    const best = within[within.length - 1];
    return {
      side,
      quoteUsdRate: null as number | null,
      points,
      suggestion: best ? { amountIn: side === "buy" ? best.amountOut : best.amountIn, curveImpact: best.curveImpact, ceilingReached: within.length === points.length } : null,
    };
  },

  /** Every post this account holds, priced at the curve and at the floor. */
  portfolio: async (wallet: string): Promise<Portfolio> => {
    const { raws } = await readAll();
    const positions: Position[] = [];
    for (const raw of raws) {
      const held = holdings(raw.events).get(wallet) ?? 0n;
      const mine = fills(raw).filter((e) => e.who === wallet);
      if (held === 0n && mine.length === 0) continue;
      const coin = toCoin(raw);
      const balance = Number(held);
      const price = coin.priceQuote ?? 0;
      const value = balance * price;
      const accounting = positionAccounting(
        mine.map((e) => ({ kind: e.kind, quantity: e.quantity ?? "0", total: e.value ?? "0", ms: Date.parse(e.at) })),
        balance,
        price,
        false,
      );
      positions.push({
        baseMint: coin.address,
        poolAddress: coin.address,
        name: coin.name,
        symbol: coin.symbol,
        mediaUrl: coin.media.url || null,
        mediaMime: coin.media.kind === "video" ? "video/mp4" : null,
        curvePreset: coin.curvePreset,
        balance,
        price,
        value,
        averageCost: accounting.averageCost,
        unrealisedPnl: accounting.unrealised,
        unrealisedPnlPct: accounting.unrealisedPct,
        realisedPnl: accounting.realised,
        currency: QUOTE,
        graduated: false,
        trades: mine.map((e) => ({ t: e.at, side: e.kind === "sell" || e.kind === "redeem" ? "sell" : "buy", base: Number(e.quantity ?? 0), price: fillPrice(e) ?? 0 })),
        floorValue: usdc(redeemPayout(raw.view.state.floor_vault, raw.view.state.supply, held)),
        partial: false,
      });
    }
    const held = positions.filter((p) => p.balance > 0);
    const totalValue = held.reduce((s, p) => s + p.value, 0);
    const totalPnl = positions.some((p) => p.realisedPnl === null || p.unrealisedPnl === null) ? null : positions.reduce((s, p) => s + p.realisedPnl! + p.unrealisedPnl!, 0);
    const cost = held.reduce((s, p) => s + (p.averageCost ?? 0) * p.balance, 0);
    return {
      wallet,
      positions,
      missing: 0,
      totalValue,
      totalPnl,
      totalPnlPct: cost > 0 && totalPnl !== null ? totalPnl / cost : null,
      currency: QUOTE,
      partial: false,
      history: positions.some((p) => p.realisedPnl === null)
        ? []
        : [
            ...portfolioHistory(
              raws.flatMap((raw) => fills(raw).map((e) => ({ market: raw.id, account: e.who ?? "", ms: Date.parse(e.at), kind: e.kind, quantity: Number(e.quantity ?? 0), price: fillPrice(e) }))),
              wallet,
            ),
            ...(positions.length ? [{ t: new Date().toISOString(), value: totalValue }] : []),
          ],
    };
  },

  /** Traders ranked by realised USDC profit, with open value shown separately. Fees are excluded. */
  leaderboard: async (limit = 20) => {
    // Our own test-run coins don't count towards anyone's rank.
    const raws = (await readAll()).raws.filter((raw) => coinKind(raw.view.meta) !== "test");
    const creators = new Set(raws.map((raw) => raw.view.state.creator));
    const rows = new Map<string, Trader>();
    const exits = new Map<string, number[]>();
    for (const raw of raws) {
      const coin = toCoin(raw);
      const held = holdings(raw.events);
      const list = fills(raw);
      const accounts = new Set([...list.map((e) => e.who ?? ""), ...held.keys()].filter(Boolean));
      for (const account of accounts) {
        const mine = list.filter((e) => e.who === account);
        const balance = Number(held.get(account) ?? 0n);
        const accounting = positionAccounting(
          mine.map((e) => ({ kind: e.kind, quantity: e.quantity ?? "0", total: e.value ?? "0", ms: Date.parse(e.at) })),
          balance,
          coin.priceQuote ?? 0,
          false,
        );
        const row = rows.get(account) ?? { wallet: account, realised: 0, unrealised: 0, trades: 0, coins: 0, winRate: null, bestExit: null, holding: 0, isCreator: creators.has(account), followers: 0 };
        row.trades += mine.length;
        row.coins += 1;
        row.holding += balance * (coin.priceQuote ?? 0);
        row.realised = row.realised === null || accounting.realised === null ? null : row.realised + accounting.realised;
        row.unrealised = row.unrealised === null || accounting.unrealised === null ? null : row.unrealised + accounting.unrealised;
        if (accounting.exits) exits.set(account, [...(exits.get(account) ?? []), ...accounting.exits]);
        rows.set(account, row);
      }
    }
    const traders = [...rows.values()]
      .map((row) => {
        const closed = exits.get(row.wallet) ?? [];
        return { ...row, winRate: row.realised !== null && closed.length ? closed.filter((pnl) => pnl > 0).length / closed.length : null, bestExit: row.realised !== null && closed.length ? Math.max(...closed) : null };
      })
      .sort((a, b) => (b.realised ?? -Infinity) - (a.realised ?? -Infinity))
      .slice(0, limit);
    return { traders, currency: QUOTE, partial: false, poolsRead: raws.length };
  },

  /** A wallet's USDC and XLM, and optionally one coin's balance (read from the coin contract). */
  balances: async (wallet: string, token?: string | null): Promise<Balances> => {
    const [b, held] = await Promise.all([
      readBalances(wallet).catch(() => null),
      token ? coinHandle(token).then((c) => c.read<bigint>("balance", { id: wallet })).then(Number).catch(() => null) : Promise.resolve(null),
    ]);
    const u = b?.usdc != null ? Number(b.usdc) : b ? 0 : null;
    return { near: u, usdc: u, xlm: b ? Number(b.xlm) : null, token: held };
  },

  /** A buy, sell or floor redemption, quoted against the coin's live state and built as one contract call. */
  buildSwap: async (input: { curve: string; side: "buy" | "sell" | "redeem"; amountOut: number }): Promise<SwapBuild> => {
    const { coin } = await juno.coin(input.curve, true);
    const quantity = Math.floor(input.amountOut);
    if (!(quantity > 0)) throw new ApiError("Enter a whole number of coins", 400);
    if (input.side !== "redeem" && coin.chain.phase !== "curve") throw new ApiError("The curve opens when the sealed-bid auction settles.", 409);
    const left = coin.chain.curveUnits - coin.chain.curveSold;
    if (input.side === "buy" && quantity > left) throw new ApiError(`Only ${left} coins are left on the curve`, 400);
    if (input.side === "sell" && quantity > coin.chain.curveSold) throw new ApiError(`At most ${coin.chain.curveSold} can be sold back to the curve`, 400);
    const id = coin.address;
    const quote = input.side === "buy" ? await contractBuy(coin, quantity) : quoteFor(coin, input.side, quantity);
    if (input.side === "buy") {
      // 1% headroom for a buy that lands first; the contract refuses anything above max_cost (Slippage).
      const maxCost = toUnits(quote.amountIn) + toUnits(quote.amountIn) / 100n + 1n;
      return {
        quote,
        steps: [step("Buy", id, "buy", { Coins: `${quantity} $${coin.symbol}` }, `up to ${fmt(usdc(maxCost))}`, async (s) => (await buyCoin(s, id, quantity, maxCost)).txHash)],
      };
    }
    if (input.side === "sell") {
      const minOut = (toUnits(quote.amountOut) * 99n) / 100n;
      return {
        quote,
        steps: [step("Sell", id, "sell", { Coins: `${quantity} $${coin.symbol}`, "At least": fmt(usdc(minOut)) }, null, async (s) => (await sellCoin(s, id, quantity, minOut)).txHash)],
      };
    }
    return {
      quote,
      steps: [step("Redeem", id, "redeem", { Coins: `${quantity} $${coin.symbol}`, Pays: `about ${fmt(quote.amountOut)}` }, null, async (s) => (await redeemCoin(s, id, BigInt(quantity))).txHash)],
    };
  },

  /** Quote only, for a signed-out visitor or while typing. */
  quoteSwap: async (input: { curve: string; side: "buy" | "sell" | "redeem"; amountOut: number }) => {
    const { coin } = await juno.coin(input.curve);
    const quantity = Math.floor(input.amountOut);
    // A buy is priced by the contract, with its parts. While the opening still runs there is no price to ask for.
    return input.side === "buy" && coin.chain.phase === "curve" && quantity > 0 && quantity <= coin.chain.curveUnits - coin.chain.curveSold ? contractBuy(coin, quantity) : quoteFor(coin, input.side, quantity);
  },

  /** True when a coin already uses this ticker (the factory keeps tickers unique). */
  nameTaken: async (slug: string) => {
    const f = await factory();
    const hit = await f.read<string | undefined>("by_slug", { slug });
    return !!hit;
  },

  /** Upload a photo or clip to Zinuk's API: stored under its sha256, the hash the coin will record. */
  upload: async (bytes: Uint8Array, mime: string) => {
    const base = requireApi();
    let response: Response;
    try {
      response = await fetch(`${base}/api/media`, { method: "POST", headers: { "content-type": mime }, body: bytes as unknown as BodyInit });
    } catch {
      throw new ApiError("Zinuk's API is not reachable, so the photo could not be stored.", 0);
    }
    const body = (await response.json().catch(() => ({}))) as { hash?: string; url?: string; bytes?: number; error?: string };
    if (!response.ok || !body.hash || !body.url) throw new ApiError(body.error ?? `Upload failed (${response.status})`, response.status);
    return { hash: body.hash, url: `${base || (typeof window !== "undefined" ? window.location.origin : "")}${body.url}`, bytes: body.bytes ?? bytes.length };
  },

  /** Record the post's words next to its media, so the feed can show the caption. */
  addMoment: (m: { mediaHash: string; mime: string; bytes: number; author: string; title: string; caption: string; ticker: string; poster?: string; seconds?: number }) =>
    request<Moment>("/api/moments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...m, seconds: m.seconds ?? 0 }) }),
  linkMoment: (id: string, coin: string) => request<Moment>(`/api/moments/${id}/coin`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coin }) }),

  /** Launch a post: the factory deploys its coin contract, which opens with a sealed-bid auction. */
  buildLaunch: (input: { slug: string; title: string; mediaUrl: string; mediaHash: string; video: boolean; commitSecs: number; revealSecs: number }): { steps: TxStep[]; result: { coin: string | null } } => {
    const result = { coin: null as string | null };
    const meta = { slug: input.slug, title: input.title.slice(0, 60), media: input.mediaUrl, media_hash: Buffer.from(input.mediaHash, "hex"), kind: input.video ? 0 : 1 };
    return {
      result,
      steps: [
        step(
          "Launch",
          FACTORY ?? "",
          "launch",
          { Coin: `$${input.slug}`, Bidding: `${input.commitSecs} s`, Reveal: `${input.revealSecs} s` },
          null,
          async (s) => {
            const sent = await launchMoment(s, meta, input.commitSecs, input.revealSecs);
            result.coin = sent.result;
            return sent.txHash;
          },
        ),
      ],
    };
  },

  /** A sealed bid: only a hash goes on chain; the amount, price and salt stay on this device. */
  buildCommit: (coin: Coin, bidder: string, amount: number, maxPriceUsdc: number, keep: (secret: BidSecret) => void): TxStep => {
    const maxPrice = toUnits(maxPriceUsdc);
    if (!(amount > 0) || maxPrice <= 0n) throw new ApiError("Enter how many coins and the most you would pay for each.", 400);
    const lot = coin.chain.raw.config.escrow_lot;
    const escrow = escrowFor(amount, maxPrice, lot);
    const sealed = sealBid(bidder, amount, maxPrice);
    const secret: BidSecret = { amount, maxPrice: maxPrice.toString(), salt: Buffer.from(sealed.salt).toString("hex"), escrow: escrow.toString() };
    return step("Sealed bid", coin.address, "commit", { Bid: "sealed until the reveal" }, fmt(usdc(escrow)), async (s) => {
      keep(secret);
      return (await commitBid(s, coin.address, sealed.commitment, escrow)).txHash;
    });
  },
  buildReveal: (coin: Coin, bidder: string, secret: BidSecret): TxStep =>
    step("Reveal", coin.address, "reveal", { Bid: `${secret.amount} coins`, "At most": `${fmt(usdc(secret.maxPrice))} each` }, null, async (s) =>
      (await revealBid(s, coin.address, bidder, secret.amount, BigInt(secret.maxPrice), Uint8Array.from(Buffer.from(secret.salt, "hex")))).txHash,
    ),
  buildSettle: (coin: Coin): TxStep => step("Settle", coin.address, "settle", { Clears: "every open bid, one price" }, null, async (s) => (await settleCoin(s, coin.address)).txHash),
  buildRefund: (coin: Coin, bidder: string, refund: number): TxStep =>
    step("Claim auction refund", coin.address, "claim", { To: shortAddress(bidder), Refund: fmt(refund) }, null, async (s) => (await claimRefund(s, coin.address, bidder)).txHash),

  /** The creator's fee share. */
  buildClaim: (input: { curve: string }) => ({
    steps: [step("Claim", input.curve, "withdraw_earnings", { To: "the creator" }, null, async (s) => (await withdrawEarnings(s, input.curve)).txHash)],
  }),

  /** Every floor redemption across Zinuk: coins burned for their share of a vault. */
  burns: async (limit = 50): Promise<Burns> => {
    const { raws } = await readAll();
    const events: BurnEvent[] = raws
      .flatMap((raw) =>
        fills(raw)
          .filter((e) => e.kind === "redeem")
          .map((e) => ({
            id: e.id,
            coin: { address: raw.id, symbol: raw.view.meta.slug.toUpperCase(), name: raw.view.meta.title || titleCase(raw.view.meta.slug) },
            test: kindOf(raw.view, raw.moment) !== "moment",
            wallet: e.who ?? "",
            quantity: Number(e.quantity ?? 0),
            paid: usdc(e.value ?? "0"),
            timestamp: e.at,
            txHash: e.txHash,
          })),
      )
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    return { total: events.length, coinsBurned: events.reduce((s, e) => s + e.quantity, 0), paid: events.reduce((s, e) => s + e.paid, 0), events: events.slice(0, limit) };
  },

  /* Social (Zinuk's API; every write signed by the wallet). */
  likes: (coins: string[], viewer?: string | null) =>
    coins.length
      ? request<{ counts: Record<string, { likes: number; comments: number; viewerLiked: boolean | null }> }>(`/api/social/likes?coins=${coins.join(",")}${viewer ? `&viewer=${viewer}` : ""}`)
      : Promise.resolve({ counts: {} as Record<string, { likes: number; comments: number; viewerLiked: boolean | null }> }),
  setLike: (input: { coin: string; wallet: string; like: boolean }) => authed<{ coin: string; likes: number; liked: boolean }>("POST", "/api/social/likes", { coin: input.coin, like: input.like }, input.wallet),
  followStats: (wallet: string, viewer?: string | null) =>
    request<{ wallet: string; followers: number; following: number; viewerFollows: boolean | null; followingList: string[] }>(`/api/social/follow?wallet=${wallet}${viewer ? `&viewer=${viewer}` : ""}`),
  setFollow: (follower: string, target: string, on: boolean) =>
    authed<{ target: string; isFollowing: boolean; followers: number; following: number }>("POST", "/api/social/follow", { target, follow: on }, follower),
  comments: (mint: string) => request<{ comments: CoinComment[] }>(`/api/social/comments?coin=${mint}`),
  addComment: (input: { coin: string; wallet: string; body: string; side?: "buy" | "sell"; txHash?: string }) =>
    authed<{ comment: CoinComment }>("POST", "/api/social/comments", { coin: input.coin, body: input.body, side: input.side, txHash: input.txHash }, input.wallet),
  posts: (opts: { coin?: string; author?: string; limit?: number } = {}) =>
    request<{ posts: PostDetail[] }>(`/api/social/posts?limit=${opts.limit ?? 30}${opts.coin ? `&coin=${opts.coin}` : ""}${opts.author ? `&author=${opts.author}` : ""}`),
  /** A thread, with the coin it is about read live from the chain (never a stored price). */
  post: async (id: string) => {
    const body = await request<{ post: PostDetail; replies: PostDetail[]; replyCount: number; coin: string | null }>(`/api/social/posts/${id}`);
    const c = body.coin ? await juno.coin(body.coin).then((r) => r.coin).catch(() => null) : null;
    return {
      ...body,
      coin: c
        ? { address: c.address, name: c.name, symbol: c.symbol, marketCap: c.marketCap, currency: QUOTE, changePct: c.marketCapChangePct, graduated: false, progress: c.curve.progress }
        : null,
    };
  },
  createPost: (input: { authorWallet: string; body: string; parentId?: string; coin?: string }) =>
    authed<{ post: PostDetail }>("POST", "/api/social/posts", { body: input.body, parentId: input.parentId, coin: input.coin }, input.authorWallet),
  saved: (wallet: string, baseMint: string) =>
    request<{ wallet: string; baseMint: string; watching: boolean; alertPrice: number | null; alertSetAtPrice: number | null; plans: Omit<Plan, "coin">[] }>(`/api/social/saved?wallet=${wallet}&coin=${baseMint}`),
  watchlist: async (wallet: string) => {
    const body = await request<{ wallet: string; items: Array<Omit<WatchItem, "coin" | "alertCrossed">> }>(`/api/social/watchlist?wallet=${wallet}`);
    const { coins, missing } = await juno.coins();
    const items: WatchItem[] = body.items.map((it) => {
      const c = coins.find((x) => x.address === it.baseMint) ?? null;
      const crossed = c && it.alertPrice !== null && it.alertSetAtPrice !== null ? (it.alertPrice >= it.alertSetAtPrice ? (c.priceUsd >= it.alertPrice ? "up" : null) : c.priceUsd <= it.alertPrice ? "down" : null) : null;
      return {
        ...it,
        alertCrossed: crossed,
        coin: c ? { address: c.address, name: c.name, symbol: c.symbol, priceUsd: c.priceUsd, marketCap: c.marketCap, currency: QUOTE, changePct: c.marketCapChangePct, progress: c.curve.progress, graduated: false, media: c.media } : null,
      };
    });
    return { wallet, items, missing };
  },
  setWatch: (input: { wallet: string; baseMint: string; watch: boolean; alertPrice?: number; priceNow?: number }) =>
    authed<{ baseMint: string; watching: boolean }>("POST", "/api/social/watchlist", { baseMint: input.baseMint, watch: input.watch, alertPrice: input.alertPrice, priceNow: input.priceNow }, input.wallet),
  plans: async (wallet: string) => {
    const body = await request<{ wallet: string; plans: Array<Omit<Plan, "coin">> }>(`/api/social/plans?wallet=${wallet}`);
    const { coins } = await juno.coins();
    const plans: Plan[] = body.plans.map((p) => {
      const c = coins.find((x) => x.address === p.baseMint) ?? null;
      return { ...p, coin: c ? { address: c.address, name: c.name, symbol: c.symbol, priceUsd: c.priceUsd, currency: QUOTE, quoteSymbol: QUOTE, quoteUsdRate: null, media: c.media } : null };
    });
    return { wallet, plans, missing: plans.filter((p) => !p.coin).length };
  },
  createPlan: (input: { wallet: string; baseMint: string; amount: number; cadence: "daily" | "weekly" | "monthly"; target?: number | null }) =>
    authed<{ id: string }>("POST", "/api/social/plans", { baseMint: input.baseMint, amount: input.amount, cadence: input.cadence, target: input.target ?? null }, input.wallet),
  /** Called only after a buy confirms, with its hash, so progress records real transactions. */
  recordContribution: (id: string, contributed: number, txHash: string) => authed<{ plan: Plan }>("PATCH", "/api/social/plans", { id, contributed, txHash }),
  setPlanActive: (id: string, active: boolean) => authed<{ id: string; active: boolean }>("PATCH", "/api/social/plans", { id, active }),

  /** Ask Claude Haiku about one coin; it answers from live reads only (apps/api/src/ask.ts). */
  ask: (coin: string, question: string) => request<{ answer: string; reads: { label: string; value: string }[] }>("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coin, question }) }),

  /**
   * A URL `<Image>` can load. Zinuk's own art lives under the app's /art;
   * stored media resolves against the API by its sha256.
   */
  media: (url: string | null | undefined): string | null => {
    if (!url) return null;
    if (url.startsWith("data:image/svg")) return null;
    if (/^https?:\/\//.test(url)) return mediaFrom(url);
    return url.startsWith("/") ? `${APP_URL}${url}` : `${APP_URL}/${url}`;
  },
  still: (media: { kind: "image" | "video"; url: string; posterUrl?: string }): string | null => {
    const poster = media.posterUrl && media.posterUrl !== media.url ? media.posterUrl : null;
    if (poster) return juno.media(poster);
    return media.kind === "video" ? null : juno.media(media.url);
  },

  explorer: (kind: "tx" | "address" | "token", id: string) => explorer(kind, id),
};
