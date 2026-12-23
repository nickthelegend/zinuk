import { Platform } from "react-native";
/**
 * The chain the app talks to, and everything that depends on which one it is.
 *
 * Zinuk on Stellar runs on Stellar testnet. Every post is a coin contract the
 * Zinuk factory deploys (one Soroban contract per post): it holds the
 * sealed-bid opening auction, the bonding curve priced in test USDC and the
 * floor vault any holder can redeem against. One place, so no screen
 * hardcodes an explorer, a network name or an RPC.
 */
import { ZinukError, TESTNET } from "@zinuk/sdk";

export const RPC_URL = TESTNET.rpcUrl;
export const HORIZON_URL = TESTNET.horizonUrl;
/** The coin factory every post is launched from. */
export const FACTORY: string | null = TESTNET.factory;
/**
 * Zinuk's API (apps/api): stores photos and clips by sha256, indexes the
 * contracts' events, keeps comments, likes and follows (each signed by the
 * wallet that wrote it) and sponsors fees for passkey and gift claims.
 * Null means Setup required.
 */
export const API_BASE: string | null = (() => {
  const env = process.env.EXPO_PUBLIC_ZINUK_API?.replace(/\/$/, "");
  if (env) return env;
  if (typeof window === "undefined" || !window.location?.hostname) return null;
  // Served at /mobile next to the Zinuk site: the site's own /api (proxied to apps/api).
  // Absolute, because the web build prefixes a root-relative image source
  // with its /mobile base, which would send /media/<sha> to the app shell.
  if (window.location.pathname.startsWith("/mobile")) return window.location.origin;
  // `expo start --web` on its own port: the API on this machine.
  if (/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) return "http://127.0.0.1:8787";
  return null;
})();

export const IS_TESTNET = true;
export const IS_FORK = false;
export const NETWORK_NAME = "Stellar testnet";
/** What the money is, said once wherever a balance is shown. */
export const NETWORK_LABEL = "Stellar testnet · test USDC, no real money";
export const QUOTE = "USDC";
export const EXPLORER_NAME = "stellar.expert";
const EXPLORER = "https://stellar.expert/explorer/testnet";

/** An explorer link. Contracts (C…) and accounts (G…) live under different paths. */
export function explorer(kind: "tx" | "address" | "token", id: string): string {
  if (kind === "tx") return `${EXPLORER}/tx/${id}`;
  return id.startsWith("C") ? `${EXPLORER}/contract/${id}` : `${EXPLORER}/account/${id}`;
}

export function validAddress(value: string | null | undefined): value is string {
  return !!value && /^[GC][A-Z2-7]{55}$/.test(value);
}

export function displayAddress(value: string): string {
  return value;
}

/** A Stellar address, short enough for a row: head and tail. */
export function shortAddress(value: string, head = 4, tail = 4): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}

export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a === b;
}

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export type TxFailure = {
  /** Copy to show. Empty when `cancelled`. */
  message: string;
  /** The person backed out. Say nothing. */
  cancelled: boolean;
  /** The contract's error name, when there was one. */
  reason: string | null;
};

export class TxError extends Error {
  readonly cancelled: boolean;
  readonly reason: string | null;
  constructor(failure: TxFailure) {
    super(failure.message || "Cancelled");
    this.name = "TxError";
    this.cancelled = failure.cancelled;
    this.reason = failure.reason;
  }
}

/** The contracts' errors, one line each (names from packages/sdk/src/errors.ts). */
const REASONS: Record<string, string> = {
  CommitClosed: "The sealed-bid window has closed.",
  DuplicateBid: "You already placed a sealed bid on this post.",
  TooManyBids: "This auction is full.",
  BadEscrow: "A sealed bid escrows a whole number of lots.",
  RevealWindow: "Bids can only be revealed in the reveal window, after bidding closes.",
  NoBid: "This account has no bid here.",
  AlreadyRevealed: "That bid is already revealed.",
  HashMismatch: "That reveal does not match your sealed bid.",
  BadBid: "Amount and max price must both be above zero.",
  EscrowTooSmall: "Amount × max price is more than the escrow you put in.",
  SettleWindow: "The auction can be settled once the reveal window ends.",
  AlreadySettled: "This auction is already settled.",
  NotSettled: "The curve opens when the sealed-bid auction settles.",
  NothingToClaim: "Nothing left to claim for this account.",
  BadQuantity: "That is more than the curve has, or less than one.",
  Slippage: "The price moved. Check the new quote and try again.",
  Balance: "You do not hold that many.",
  NotCreator: "Only the creator can do that.",
  Reserve: "The reserve cannot cover that sale right now.",
  SlugTaken: "A post with that name already exists.",
  BadSlug: "Names are 2–32 lowercase letters, digits or dashes.",
  BadWindow: "The bid and reveal windows must be between one minute and a day.",
  BadAmount: "Enter an amount above zero.",
  NotOpen: "This gift was already claimed or returned.",
  Expired: "This gift expired and went back to the sender.",
  SelfTip: "You cannot tip yourself.",
  NoClaimText: "The post doesn't contain zinuk:<your address>.",
  NotBound: "This Bluesky account hasn't claimed yet.",
  Window: "That step isn't open right now.",
  NotAllowlisted: "This wallet isn't on the private round's allowlist.",
  RoundNotPublished: "The drand round for this lottery hasn't been submitted yet.",
};

export function describeTxError(error: unknown): TxFailure {
  if (error instanceof TxError) {
    return { message: error.cancelled ? "" : error.message, cancelled: error.cancelled, reason: error.reason };
  }
  if (error instanceof ZinukError && error.code !== "Network") {
    return { message: REASONS[error.code] ?? error.message ?? `The contract refused it (${error.code}).`, cancelled: false, reason: error.code };
  }
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "The transaction failed";
  if (/cancel/i.test(text) && /sign|approv/i.test(text)) return { message: "", cancelled: true, reason: null };
  if (/op_underfunded|underfunded|insufficient|resulting balance is not within/i.test(text)) {
    return { message: "Not enough USDC (or XLM for fees) for this.", cancelled: false, reason: null };
  }
  if (/trustline/i.test(text)) return { message: "This wallet has no USDC trustline yet. Add funds from your profile first.", cancelled: false, reason: null };
  if (/429|rate limit|too many requests|timeout|timed out|fetch failed|network request failed|Failed to fetch/i.test(text)) {
    return { message: "Stellar testnet is busy or unreachable. Try again in a moment.", cancelled: false, reason: null };
  }
  return { message: text.split("\n")[0]!.slice(0, 220), cancelled: false, reason: null };
}

/**
 * A file from the app's own `public/` folder. The web build is served under
 * `/mobile` next to the Zinuk site, so its files are too; native builds load
 * them from the hosted web app (EXPO_PUBLIC_APP_URL), and show nothing when
 * that is not set.
 */
export function asset(path: string): string {
  if (Platform.OS !== "web") {
    const host = process.env.EXPO_PUBLIC_APP_URL?.replace(/\/$/, "");
    return host ? `${host}${path}` : "";
  }
  const base = typeof window !== "undefined" && window.location.pathname.startsWith("/mobile") ? "/mobile" : "";
  return `${base}${path}`;
}
