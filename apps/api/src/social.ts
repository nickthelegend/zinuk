/**
 * Zinuk's social rows: likes, follows, comments, text posts and replies, the
 * watchlist and buy plans. Every write is signed by the actor's own Stellar
 * key (ed25519), so a row can only ever be written by the wallet it names.
 * Comments that announce a trade, and plan contributions, must point at a
 * transaction Horizon testnet says succeeded and was sent by that wallet.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { TESTNET } from "@zinuk/sdk";
import { DATA } from "./env.js";

export class SocialError extends Error {
  constructor(public status: number, message: string, public reason?: string) {
    super(message);
  }
}

export interface Comment {
  id: string;
  coinMint: string;
  wallet: string;
  body: string;
  side?: "buy" | "sell";
  txHash?: string;
  createdAt: string;
}
export interface Post {
  id: string;
  wallet: string;
  body: string;
  parentId: string | null;
  coin: string | null;
  createdAt: string;
}
export interface Watch {
  wallet: string;
  coin: string;
  watchedAt: string;
  alertPrice: number | null;
  alertSetAtPrice: number | null;
}
export interface Plan {
  id: string;
  wallet: string;
  baseMint: string;
  amount: number;
  cadence: "daily" | "weekly" | "monthly";
  target: number | null;
  contributed: number;
  fills: number;
  lastFilledAt: string | null;
  createdAt: string;
  active: boolean;
  txHashes: string[];
}
interface Store {
  likes: Record<string, string[]>; // coin -> wallets
  follows: Record<string, string[]>; // follower -> targets
  comments: Comment[];
  posts: Post[];
  watches: Watch[];
  plans: Plan[];
}

const FILE = () => join(DATA, "social.json");
let store: Store | null = null;
function db(): Store {
  if (store) return store;
  store = existsSync(FILE())
    ? (JSON.parse(readFileSync(FILE(), "utf8")) as Store)
    : { likes: {}, follows: {}, comments: [], posts: [], watches: [], plans: [] };
  return store;
}
function save() {
  writeFileSync(FILE() + ".part", JSON.stringify(store));
  renameSync(FILE() + ".part", FILE());
}

const G = /^G[A-Z2-7]{55}$/;
const C = /^C[A-Z2-7]{55}$/;
const HASH = /^[0-9a-f]{64}$/;
const id = () => randomBytes(8).toString("hex");
const now = () => new Date().toISOString();
const bad = (msg: string) => new SocialError(400, msg);
const isWallet = (s: unknown): s is string => typeof s === "string" && G.test(s);
const isCoin = (s: unknown): s is string => typeof s === "string" && C.test(s);

/** The string a wallet signs for one write. */
export function signedMessage(method: string, pathname: string, ts: string, body: Buffer | string): string {
  const digest = createHash("sha256").update(body).digest("hex");
  return `juno-social|${method.toUpperCase()}|${pathname}|${ts}|${digest}`;
}

/** Checks the x-juno-* headers and returns the signing wallet. */
export function verifyWrite(headers: Record<string, string | string[] | undefined>, method: string, pathname: string, body: Buffer): string {
  const h = (k: string) => {
    const v = headers[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const wallet = h("x-juno-wallet");
  const ts = h("x-juno-ts");
  const sig = h("x-juno-sig");
  const fail = (why: string) => new SocialError(401, why, "BadSignature");
  if (!isWallet(wallet) || !ts || !sig) throw fail("sign this write with your Stellar key (x-juno-wallet, x-juno-ts, x-juno-sig)");
  if (!/^\d{12,14}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > 5 * 60_000) throw fail("the signature's timestamp is more than 5 minutes off");
  let ok = false;
  try {
    ok = Keypair.fromPublicKey(wallet).verify(Buffer.from(signedMessage(method, pathname, ts, body)), Buffer.from(sig, "base64"));
  } catch {
    ok = false;
  }
  if (!ok) throw fail("the signature does not match this wallet and request");
  return wallet;
}

/** A transaction Horizon testnet says succeeded and was sent by `wallet`. */
async function requireTx(hash: unknown, wallet: string) {
  if (typeof hash !== "string" || !HASH.test(hash)) throw bad("txHash must be a 64-character hex transaction hash");
  const r = await fetch(`${TESTNET.horizonUrl}/transactions/${hash}`);
  if (r.status === 404) throw bad("Horizon testnet has no transaction with that hash");
  if (!r.ok) throw new SocialError(502, `Horizon testnet answered ${r.status}`);
  const t = (await r.json()) as { successful?: boolean; source_account?: string; fee_account?: string };
  if (t.successful !== true) throw bad("that transaction did not succeed");
  if (t.source_account !== wallet) throw bad("that transaction was not sent by this wallet");
}

const text = (v: unknown, max: number, what: string) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) throw bad(`${what} is empty`);
  if ([...s].length > max) throw bad(`${what} is over ${max} characters`);
  return s;
};

/* ---------------------------------------------------------------- reads */

export function likes(coins: string[], viewer: string | null) {
  const s = db();
  const counts: Record<string, { likes: number; comments: number; viewerLiked: boolean | null }> = {};
  for (const c of coins.filter(isCoin).slice(0, 100)) {
    const who = s.likes[c] ?? [];
    counts[c] = {
      likes: who.length,
      comments: s.comments.filter((x) => x.coinMint === c).length,
      viewerLiked: viewer && isWallet(viewer) ? who.includes(viewer) : null,
    };
  }
  return { counts };
}

export function follow(wallet: string, viewer: string | null) {
  if (!isWallet(wallet)) throw bad("wallet must be a Stellar G address");
  const s = db();
  const followers = Object.values(s.follows).filter((t) => t.includes(wallet)).length;
  const list = s.follows[wallet] ?? [];
  return {
    wallet,
    followers,
    following: list.length,
    viewerFollows: viewer && isWallet(viewer) ? (s.follows[viewer] ?? []).includes(wallet) : null,
    followingList: list,
  };
}

export function comments(coin: string) {
  if (!isCoin(coin)) throw bad("coin must be a Stellar contract id (C…)");
  return { comments: db().comments.filter((c) => c.coinMint === coin).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}

const detail = (p: Post) => ({
  id: p.id,
  body: p.body,
  timestamp: p.createdAt,
  author: { wallet: p.wallet, handle: p.wallet, avatarUrl: "" },
  mediaUrl: null,
  mediaKind: null,
  parentId: p.parentId,
  coin: p.coin,
});

export function post(pid: string) {
  const s = db();
  const p = s.posts.find((x) => x.id === pid);
  if (!p) throw new SocialError(404, "no such post");
  const replies = s.posts.filter((x) => x.parentId === pid).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { post: detail(p), replies: replies.map(detail), replyCount: replies.length, coin: p.coin };
}

/** `ours` says whether a coin is one of today's factory: a post about an earlier one is no longer shown. */
export function posts(q: { coin?: string | null; author?: string | null; limit?: number }, ours: (coin: string) => boolean = () => true) {
  const s = db();
  const list = s.posts
    .filter((p) => !p.parentId && (!p.coin || ours(p.coin)) && (!q.coin || p.coin === q.coin) && (!q.author || p.wallet === q.author))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, Math.min(100, q.limit ?? 30));
  return { posts: list.map((p) => ({ ...detail(p), replyCount: s.posts.filter((x) => x.parentId === p.id).length })) };
}

export function saved(wallet: string, coin: string) {
  if (!isWallet(wallet) || !isCoin(coin)) throw bad("wallet (G…) and coin (C…) required");
  const s = db();
  const w = s.watches.find((x) => x.wallet === wallet && x.coin === coin);
  return {
    wallet,
    baseMint: coin,
    watching: !!w,
    alertPrice: w?.alertPrice ?? null,
    alertSetAtPrice: w?.alertSetAtPrice ?? null,
    plans: s.plans.filter((p) => p.wallet === wallet && p.baseMint === coin).map(planView),
  };
}

export function watchlist(wallet: string) {
  if (!isWallet(wallet)) throw bad("wallet must be a Stellar G address");
  return {
    wallet,
    items: db()
      .watches.filter((w) => w.wallet === wallet)
      .map((w) => ({ baseMint: w.coin, watchedAt: w.watchedAt, alertPrice: w.alertPrice, alertSetAtPrice: w.alertSetAtPrice })),
  };
}

const PERIOD = { daily: 86_400_000, weekly: 7 * 86_400_000, monthly: 30 * 86_400_000 };
function planView(p: Plan) {
  const from = Date.parse(p.lastFilledAt ?? p.createdAt);
  const next = p.lastFilledAt ? from + PERIOD[p.cadence] : from;
  return { ...p, nextDueAt: new Date(next).toISOString(), due: p.active && next <= Date.now() };
}

export function plans(wallet: string) {
  if (!isWallet(wallet)) throw bad("wallet must be a Stellar G address");
  return { wallet, plans: db().plans.filter((p) => p.wallet === wallet).map(planView) };
}

/* --------------------------------------------------------------- writes */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

export function setLike(wallet: string, b: Body) {
  if (!isCoin(b.coin)) throw bad("coin must be a Stellar contract id (C…)");
  const s = db();
  const who = new Set(s.likes[b.coin] ?? []);
  if (b.like === false) who.delete(wallet);
  else who.add(wallet);
  s.likes[b.coin] = [...who];
  save();
  return { coin: b.coin, likes: who.size, liked: who.has(wallet) };
}

export function setFollow(wallet: string, b: Body) {
  if (!isWallet(b.target)) throw bad("target must be a Stellar G address");
  if (b.target === wallet) throw bad("you can't follow yourself");
  const s = db();
  const set = new Set(s.follows[wallet] ?? []);
  if (b.follow === false) set.delete(b.target);
  else set.add(b.target);
  s.follows[wallet] = [...set];
  save();
  const t = follow(b.target, null);
  return { target: b.target, isFollowing: set.has(b.target), followers: t.followers, following: set.size };
}

export async function addComment(wallet: string, b: Body) {
  if (!isCoin(b.coin)) throw bad("coin must be a Stellar contract id (C…)");
  const body = text(b.body, 280, "comment");
  if (b.side !== undefined && b.side !== "buy" && b.side !== "sell") throw bad("side must be buy or sell");
  if (b.txHash !== undefined) await requireTx(b.txHash, wallet);
  const c: Comment = { id: id(), coinMint: b.coin, wallet, body, createdAt: now() };
  if (b.side) c.side = b.side;
  if (b.txHash) c.txHash = b.txHash;
  db().comments.push(c);
  save();
  return { comment: c };
}

export function addPost(wallet: string, b: Body) {
  const body = text(b.body, 500, "post");
  const s = db();
  let parentId: string | null = null;
  let coin: string | null = null;
  if (b.parentId) {
    const parent = s.posts.find((p) => p.id === b.parentId);
    if (!parent) throw bad("the post you're replying to doesn't exist");
    parentId = parent.id;
    coin = parent.coin;
  } else if (b.coin !== undefined && b.coin !== null) {
    if (!isCoin(b.coin)) throw bad("coin must be a Stellar contract id (C…)");
    coin = b.coin;
  }
  const p: Post = { id: id(), wallet, body, parentId, coin, createdAt: now() };
  s.posts.push(p);
  save();
  return { post: detail(p) };
}

export function setWatch(wallet: string, b: Body) {
  if (!isCoin(b.baseMint)) throw bad("baseMint must be a Stellar contract id (C…)");
  const s = db();
  s.watches = s.watches.filter((w) => !(w.wallet === wallet && w.coin === b.baseMint));
  if (b.watch !== false) {
    const alert = b.alertPrice === undefined || b.alertPrice === null ? null : Number(b.alertPrice);
    if (alert !== null && !(alert > 0)) throw bad("alertPrice must be a positive USDC price");
    const at = b.priceNow === undefined || b.priceNow === null ? null : Number(b.priceNow);
    s.watches.push({ wallet, coin: b.baseMint, watchedAt: now(), alertPrice: alert, alertSetAtPrice: alert !== null && at && at > 0 ? at : null });
  }
  save();
  return { baseMint: b.baseMint, watching: b.watch !== false };
}

export function createPlan(wallet: string, b: Body) {
  if (!isCoin(b.baseMint)) throw bad("baseMint must be a Stellar contract id (C…)");
  const amount = Number(b.amount);
  if (!(amount > 0) || amount > 10_000) throw bad("amount must be between 0 and 10,000 USDC");
  if (!["daily", "weekly", "monthly"].includes(b.cadence)) throw bad("cadence must be daily, weekly or monthly");
  const target = b.target === undefined || b.target === null ? null : Number(b.target);
  if (target !== null && !(target >= amount)) throw bad("target must be at least the amount");
  const s = db();
  if (s.plans.filter((p) => p.wallet === wallet).length >= 50) throw bad("at most 50 plans per wallet");
  const p: Plan = { id: id(), wallet, baseMint: b.baseMint, amount, cadence: b.cadence, target, contributed: 0, fills: 0, lastFilledAt: null, createdAt: now(), active: true, txHashes: [] };
  s.plans.push(p);
  save();
  return { id: p.id };
}

export async function patchPlan(wallet: string, b: Body) {
  const s = db();
  const p = s.plans.find((x) => x.id === b.id);
  if (!p) throw new SocialError(404, "no such plan");
  if (p.wallet !== wallet) throw new SocialError(403, "this plan belongs to another wallet");
  if (typeof b.active === "boolean" && b.contributed === undefined) {
    p.active = b.active;
    save();
    return { id: p.id, active: p.active };
  }
  const add = Number(b.contributed);
  if (!(add > 0) || add > 10_000) throw bad("contributed must be the USDC a confirmed buy spent");
  await requireTx(b.txHash, wallet);
  if (p.txHashes.includes(b.txHash)) throw bad("that transaction was already counted");
  p.contributed = Math.round((p.contributed + add) * 1e7) / 1e7;
  p.fills += 1;
  p.lastFilledAt = now();
  p.txHashes.push(b.txHash);
  save();
  return { plan: planView(p) };
}
