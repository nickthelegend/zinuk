/** Zinuk API client (apps/api). Errors carry the server's readable message. */
import { Buffer } from "buffer";
import type { Keypair } from "@stellar/stellar-sdk";
import { writeMessage, type SampleAccount } from "@zinuk/sdk";

export const API = (import.meta.env.VITE_ZINUK_API as string | undefined) ?? (import.meta.env.VITE_JUNO_API as string | undefined) ?? "";

export interface Moment {
  id: string;
  mediaHash: string;
  mime: string;
  bytes: number;
  seconds: number;
  dual: boolean;
  author: string;
  note: string;
  title: string;
  caption: string;
  summary: string;
  tags: string[];
  ticker: string;
  createdAt: string;
  coin: string | null;
  tipKey: string;
  poster?: string;
  /** A stranger's clip that nobody has looked at yet. */
  waiting?: boolean;
}

export interface Health {
  network: string;
  sponsor: string;
  haiku: string;
}

/** The sample bidders the local API runs (apps/api/src/house.ts). */
export interface House {
  state: "starting" | "ready" | "error";
  error?: string;
  accounts: SampleAccount[];
  windowSecs: number;
  live: { coin: string; slug: string }[];
}
export interface HouseStep {
  at: string;
  kind: "launch" | "bid" | "reveal" | "settle" | "refund" | "error";
  who: string;
  text: string;
  txHash: string | null;
}
export interface HouseRun {
  coin: string;
  slug: string;
  practice: boolean;
  steps: HouseStep[];
  done: boolean;
}
/** A sample startup that its visitor can stop (apps/api/src/stop.ts). */
export interface StopRun {
  visitor: string;
  steps: { at: string; kind: "open" | "invest" | "draw" | "claim" | "stopped" | "refund" | "error"; who: string; txHash: string | null }[];
}
export interface MarketEvent {
  id: string;
  coin: string;
  kind: "launch" | "commit" | "reveal" | "settle" | "auction" | "buy" | "sell" | "redeem" | "transfer" | "burn";
  who?: string;
  quantity?: string;
  value?: string;
  clearingPrice?: string;
  at: string;
  txHash: string;
}

const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
/** Photo moments (posted from the phone app) are images, not clips. */
export const isPhoto = (m: Pick<Moment, "mime">) => m.mime.startsWith("image/");
export const mediaUrl = (m: Pick<Moment, "mediaHash" | "mime">) => `${API}/media/${m.mediaHash}.${EXT[m.mime.split(";")[0]] ?? "webm"}`;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${API}${path}`, init);
  } catch {
    throw new Error(API ? "Zinuk's server isn't answering. Try again in a minute." : "Zinuk's API is not reachable. Start it with `pnpm start`.");
  }
  const j = await r.json().catch(() => ({}));
  // No words of its own: the answer came from whatever stands before the server.
  if (!r.ok) throw Object.assign(new Error(j.error ?? (r.status >= 500 ? "Zinuk's server isn't answering. Try again in a minute." : `API ${r.status}`)), { wait: typeof j.wait === "number" ? j.wait : undefined, answered: !!j.error });
  return j as T;
}
const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  health: () => call<Health>("/api/health"),
  moments: () => call<{ moments: Moment[] }>("/api/moments").then((r) => r.moments.map((m) => (m.poster?.startsWith("/media/") ? { ...m, poster: API + m.poster } : m))),
  upload: (blob: Blob) => call<{ hash: string; url: string; bytes: number }>("/api/media", { method: "POST", headers: { "content-type": blob.type.split(";")[0] }, body: blob }),
  write: (frames: string[], note: string, seconds: number) => post<{ title: string; caption: string; summary: string; tags: string[]; ticker: string }>("/api/moments/write", { frames, note, seconds }),
  addMoment: (m: Partial<Moment> & { poster?: string }) => post<Moment>("/api/moments", m),
  linkCoin: (id: string, coin: string) => post<Moment>(`/api/moments/${id}/coin`, { coin }),
  house: () => call<House>("/api/house"),
  openPractice: (moment: string) => post<{ coin: string; slug: string; txHash: string }>("/api/house/open", { moment }),
  inviteBidders: (coin: string) => post<HouseRun>("/api/house/bid", { coin }),
  /** Hands over a bid locked until the bell, signed by the bidder. Says back the hash of the text it holds. */
  keepBid: (kp: Keypair, coin: string, text: string) => {
    const path = `/api/bids/${coin}`, body = JSON.stringify({ text }), ts = String(Date.now());
    const sig = Buffer.from(kp.sign(Buffer.from(writeMessage("POST", path, ts, body)))).toString("base64");
    return call<{ kept: string; ready: boolean }>(path, { method: "POST", headers: { "content-type": "application/json", "x-juno-wallet": kp.publicKey(), "x-juno-ts": ts, "x-juno-sig": sig }, body, signal: AbortSignal.timeout(12_000) });
  },
  /** Which text the server holds for a bid, and whether it could open it now. */
  keptBid: (coin: string, bidder: string) => call<{ kept: string | null; ready: boolean }>(`/api/bids/${coin}/${bidder}`, { signal: AbortSignal.timeout(6000) }),
  /** Asked before a tab opens its own bid: false when the server is at it already. */
  mayOpen: (coin: string, bidder: string) => call<{ yours: boolean }>(`/api/bids/${coin}/${bidder}/open`, { method: "POST", signal: AbortSignal.timeout(2500) }),
  /** Whether bids would open by themselves right now. */
  bell: () => call<{ ready: boolean }>("/api/bids", { signal: AbortSignal.timeout(6000) }),
  openStop: (wallet: string) => post<{ id: number; txHash: string }>("/api/stop", { wallet }),
  stopRun: (id: number) => call<{ run: StopRun | null }>(`/api/stop/${id}`).then((r) => r.run),
  houseRun: (coin: string) => call<{ run: HouseRun | null }>(`/api/house/run/${coin}`).then((r) => r.run),
  market: () => call<{ coins: { id: string; slug: string; launchTx: string | null; launchedAt: string; creator: string }[]; events: MarketEvent[] }>("/api/market"),
  /** Every settled opening and every buy and sale: what a price is made of. */
  prices: () => call<{ events: MarketEvent[] }>("/api/market?only=prices").then((r) => r.events),
  /** One coin's own events, oldest first. */
  coinEvents: (coin: string) => call<{ events: MarketEvent[] }>(`/api/market?coin=${coin}`).then((r) => r.events),
  deployAccount: (publicKey: string) => post<{ contractId: string; txHash: string }>("/api/accounts", { publicKey }),
  prepare: (b: { accountId: string; publicKey: string; contract: string; fn: string; args: string[] }) => post<{ id: string; toSign: { index: number; payload: string }[] }>("/api/accounts/prepare", b),
  submit: (id: string, assertions: { authenticatorData: string; clientDataJSON: string; signature: string }[]) => post<{ txHash: string }>("/api/accounts/submit", { id, assertions }),
  claimGift: (id: string, to: string, signature: string) => post<{ txHash: string }>(`/api/gifts/${id}/claim`, { to, signature }),
  kolProfile: (handle: string) => call<{ did: string; handle: string; displayName?: string; avatar?: string; waiting: { count: number; amount: string }; bound: string | null; early: boolean }>(`/api/kol/profile?handle=${encodeURIComponent(handle)}`),
  /** Up to 300 tips a call; `left` is how many still wait. */
  kolClaim: (post_: string, claimant: string) => post<{ did: string; bindTx: string | null; claimTxs: string[]; claimed: string; left: number }>("/api/kol/claim", { post: post_, claimant }),
};
