/**
 * Zinuk API: stores moments, asks Claude Haiku for their text, and sponsors
 * the fees for passkey accounts, gift claims and Bluesky claims. Every chain
 * call goes to Stellar testnet; nothing here is simulated.
 */
import "./names.js";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { xdr } from "@stellar/stellar-sdk";
import {
  TESTNET, keypairSigner, deployAccount, prepareAccountCall, finishAccountCall, claimGift, getGift, coinView, factory,
  bindBluesky, claimBluesky, boundTo, waitingFor, atproto, sampleAccount, type PreparedAccountCall, type WebAuthnAssertion,
} from "@zinuk/sdk";
import { PORT, sponsorKey, sponsorNow } from "./env.js";
import { haikuReady, writeMoment } from "./haiku.js";
import { addMoment, isWaiting, listMoments, mediaPath, ourPoster, receiveMedia, saveMedia, sweepMedia, updateMoment, EXT, MEDIA_TYPES, type Moment } from "./store.js";
import { Limit, Refusal, limits, visitor } from "./guard.js";
import { market, marketPacked, startIndexer, knownCoins } from "./indexer.js";
import { ask, askReady } from "./ask.js";
import * as social from "./social.js";
import { serveWeb } from "./static.js";
import { askOutside } from "./outside.js";
import { bellInfo, keepLocked, keptFor, mayOpen, ready, startBell } from "./bell.js";
import { openStop, startStop, stopAccounts, stopInfo, stopRun } from "./stop.js";
import { HouseBusy, HouseClosed, houseInfo, inviteBidders, openPractice, prepareHouse, resumeHouse, runOf } from "./house.js";

class HttpError extends Refusal {}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    n += (c as Buffer).length;
    if (n > limit) throw new HttpError(413, `body over ${Math.round(limit / 1048576)} MB`);
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}
const json = async <T>(req: IncomingMessage, limit = 2 * 1048576): Promise<T> => {
  try {
    return JSON.parse((await readBody(req, limit)).toString("utf8")) as T;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "body must be JSON");
  }
};

const spend = (req: IncomingMessage, on: Limit = limits.sponsored) => on.take(visitor(req));

const isHex = (s: unknown, bytes: number) => typeof s === "string" && new RegExp(`^[0-9a-f]{${bytes * 2}}$`).test(s);
const isAddr = (s: unknown) => typeof s === "string" && /^[GC][A-Z2-7]{55}$/.test(s);
const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

/**
 * One sponsored transaction at a time. Every sponsored call is sourced from
 * the same sponsor account, so two at once read the same sequence number and
 * the second is refused with tx_bad_seq.
 */
let sponsorTail: Promise<unknown> = Promise.resolve();
function sponsored<T>(run: () => Promise<T>): Promise<T> {
  const next = sponsorTail.then(run, run);
  sponsorTail = next.catch(() => undefined);
  return next;
}

/** Contracts a sponsored passkey call may touch: Zinuk's own, USDC, and coins the factory launched. */
/** A coin the factory launched, and nothing that only looks like one. */
async function isCoin(contract: string): Promise<boolean> {
  try {
    const v = await coinView(contract);
    const f = await factory();
    const bySlug = await f.read<string | undefined>("by_slug", { slug: v.meta.slug });
    return bySlug === contract;
  } catch {
    return false;
  }
}
/** Contracts whose calls Zinuk pays the fee for. */
const sponsorable = async (contract: string) => [TESTNET.gifts, TESTNET.kol, TESTNET.factory, TESTNET.usdcSac, TESTNET.launchpad].includes(contract) || (await isCoin(contract));

/** A post as the page gets it: `waiting` says that other people's lists leave it out for now. */
const shown = (m: Moment) => (isWaiting(m) ? { ...m, waiting: true } : m);

const pending = new Map<string, { accountId: string; publicKey: string; call: PreparedAccountCall; at: number }>();

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const p = url.pathname;
  const m = (re: RegExp) => re.exec(p);

  if (req.method === "GET" && p === "/api/health") {
    return send(res, 200, { network: "testnet", commit: process.env.ZINUK_COMMIT ?? null, sponsor: sponsorNow()?.publicKey() ?? null, haiku: haikuReady() ?? "ready", bell: bellInfo(), stop: stopInfo(), contracts: TESTNET });
  }

  // ---- media + moments -------------------------------------------------
  if (req.method === "POST" && p === "/api/media") {
    const mime = String(req.headers["content-type"] ?? "");
    if (!EXT[mime.split(";")[0]]) throw new HttpError(415, `unsupported media type ${mime || "(none)"}: send video/webm, video/mp4, video/quicktime, image/jpeg, image/png or image/webp`);
    spend(req, limits.uploads);
    const { hash, file, bytes } = await receiveMedia(req, mime, Number(req.headers["content-length"] ?? 0));
    return send(res, 200, { hash, url: `/media/${file}`, bytes });
  }
  let r = m(/^\/media\/([0-9a-f]{64}\.(?:webm|mp4|mov|jpg|png|webp))$/);
  if (req.method === "GET" && r) {
    const path = mediaPath(r[1]);
    if (!path) throw new HttpError(404, "no such media");
    let size: number;
    try {
      size = statSync(path).size;
    } catch {
      throw new HttpError(404, "no such media");
    }
    const type = MEDIA_TYPES[r[1].split(".")[1]];
    const range = /bytes=(\d*)-(\d*)/.exec(String(req.headers.range ?? ""));
    const headers = { "content-type": type, "accept-ranges": "bytes", "cache-control": "public, max-age=31536000, immutable" };
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end) return void res.writeHead(416, { "content-range": `bytes */${size}` }).end();
      res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
      createReadStream(path, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...headers, "content-length": size });
      createReadStream(path).pipe(res);
    }
    return;
  }
  if (req.method === "GET" && p === "/api/moments") return send(res, 200, { moments: listMoments().filter((x) => !x.coin || x.factory === TESTNET.factory).map(shown) });
  if (req.method === "POST" && p === "/api/moments/write") {
    const b = await json<{ frames: string[]; note?: string; seconds: number }>(req, 4 * 1048576);
    if (!Array.isArray(b.frames) || b.frames.length === 0) throw new HttpError(400, "send 1 to 3 frames");
    const ready = haikuReady();
    if (ready) throw new HttpError(503, ready);
    spend(req, limits.words);
    return send(res, 200, await writeMoment(b.frames, b.note ?? "", b.seconds ?? 0));
  }
  if (req.method === "POST" && p === "/api/moments") {
    const b = await json<Partial<Moment> & { poster?: string }>(req, 4 * 1048576);
    const ext = EXT[(b.mime ?? "").split(";")[0]];
    const clipPath = isHex(b.mediaHash, 32) && ext ? mediaPath(`${b.mediaHash}.${ext}`) : null;
    if (!clipPath || !existsSync(clipPath)) throw new HttpError(400, "upload the clip first");
    if (!isAddr(b.author)) throw new HttpError(400, "author must be a Stellar address");
    if (!b.title || !b.caption) throw new HttpError(400, "a moment needs a title and caption");
    spend(req, limits.posts);
    // One of our own clips keeps our picture.
    const ours = ourPoster(b.mediaHash!);
    if (b.poster && !ours) {
      const pm = /^data:image\/jpeg;base64,(.+)$/.exec(b.poster);
      if (pm) saveMedia(Buffer.from(pm[1], "base64"), "image/jpeg");
    }
    // One picture can be posted more than once, and each post is its own
    // moment: the first keeps the short id, later ones get a fresh one.
    const taken = new Set(listMoments().map((m) => m.id));
    const short = b.mediaHash!.slice(0, 16);
    const id = taken.has(short) ? randomBytes(8).toString("hex") : short;
    const mom: Moment = {
      id,
      mediaHash: b.mediaHash!,
      mime: b.mime ?? "video/webm",
      bytes: Number(b.bytes ?? 0),
      seconds: Number(b.seconds ?? 0),
      dual: !!b.dual,
      author: b.author!,
      note: String(b.note ?? "").slice(0, 300),
      title: String(b.title).slice(0, 80),
      caption: String(b.caption).slice(0, 200),
      summary: String(b.summary ?? "").slice(0, 300),
      tags: (b.tags ?? []).slice(0, 4).map(String),
      ticker: String(b.ticker ?? "").slice(0, 12),
      createdAt: new Date().toISOString(),
      coin: null,
      tipKey: id,
    };
    if (ours) mom.poster = ours;
    else if (b.poster) mom.poster = `/media/${atob64hash(b.poster)}.jpg`;
    try {
      addMoment(mom);
    } catch (e) {
      throw new HttpError(409, (e as Error).message);
    }
    return send(res, 200, shown(mom));
  }
  r = m(/^\/api\/moments\/([0-9a-f]{16})\/coin$/);
  if (req.method === "POST" && r) {
    const b = await json<{ coin: string }>(req);
    const mom = listMoments().find((x) => x.id === r![1]);
    if (!mom) throw new HttpError(404, "no such moment");
    if (!isAddr(b.coin) || !(await isCoin(b.coin))) throw new HttpError(400, "not a coin launched by Zinuk's factory");
    // Whoever looked at the post looked at this coin too, so it can't be exchanged later.
    if (mom.coin && mom.coin !== b.coin) throw new HttpError(409, "that moment has its coin already");
    const v = await coinView(b.coin);
    if (Buffer.from(v.meta.media_hash).toString("hex") !== mom.mediaHash) throw new HttpError(400, "that coin's media_hash is a different clip");
    // The coin carries its own name, and everybody's lists show it next to this post.
    if (v.meta.title !== mom.title.slice(0, 60) || v.meta.slug !== mom.ticker) throw new HttpError(400, "that coin has a different title or ticker than this moment");
    // Our own coins are listed as they are, so nobody hangs other words on one.
    if (sampleAccount(v.state.creator) || houseInfo().accounts.some((a) => a.address === v.state.creator)) throw new HttpError(403, "that coin was launched by Zinuk's own account");
    return send(res, 200, shown(updateMoment(mom.id, { coin: b.coin, factory: TESTNET.factory })));
  }

  // ---- passkey accounts (fee sponsored) ---------------------------------
  if (req.method === "POST" && p === "/api/accounts") {
    spend(req);
    const b = await json<{ publicKey: string }>(req);
    if (!isHex(b.publicKey, 65)) throw new HttpError(400, "publicKey must be a 65-byte uncompressed P-256 key (hex)");
    const out = await sponsored(async () => deployAccount(await sponsorKey(), new Uint8Array(Buffer.from(b.publicKey, "hex"))));
    return send(res, 200, out);
  }
  if (req.method === "POST" && p === "/api/accounts/prepare") {
    spend(req);
    const b = await json<{ accountId: string; publicKey: string; contract: string; fn: string; args: string[] }>(req);
    if (!isAddr(b.accountId) || !isHex(b.publicKey, 65)) throw new HttpError(400, "accountId and publicKey required");
    if (!(await sponsorable(b.contract))) throw new HttpError(403, "Zinuk only sponsors calls to its own contracts and USDC");
    const args = (b.args ?? []).map((a) => xdr.ScVal.fromXDR(a, "base64"));
    const call = await prepareAccountCall((await sponsorKey()).publicKey(), b.accountId, b.contract, b.fn, args);
    const id = randomBytes(12).toString("hex");
    pending.set(id, { accountId: b.accountId, publicKey: b.publicKey, call, at: Date.now() });
    for (const [k, v] of pending) if (Date.now() - v.at > 600_000) pending.delete(k);
    return send(res, 200, { id, toSign: call.toSign });
  }
  if (req.method === "POST" && p === "/api/accounts/submit") {
    spend(req);
    const b = await json<{ id: string; assertions: { authenticatorData: string; clientDataJSON: string; signature: string }[] }>(req);
    const pc = pending.get(b.id);
    if (!pc) throw new HttpError(404, "that call expired; start again");
    pending.delete(b.id);
    const assertions: WebAuthnAssertion[] = (b.assertions ?? []).map((a) => ({
      authenticatorData: b64(a.authenticatorData),
      clientDataJSON: b64(a.clientDataJSON),
      signature: b64(a.signature),
    }));
    const out = await sponsored(async () => finishAccountCall(await sponsorKey(), pc.accountId, new Uint8Array(Buffer.from(pc.publicKey, "hex")), pc.call, assertions));
    return send(res, 200, { txHash: out.txHash });
  }

  // ---- event index --------------------------------------------------------
  if (req.method === "GET" && p === "/api/market") {
    const coin = url.searchParams.get("coin");
    if (coin && !isAddr(coin)) throw new HttpError(400, "coin must be a Stellar contract id");
    try {
      if (url.searchParams.get("only") === "prices") return send(res, 200, { events: (await market()).events.filter((e) => e.kind === "settle" || e.kind === "buy" || e.kind === "sell") });
      if (!coin && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) {
        const { tag, gz } = await marketPacked();
        const head = { etag: tag, "cache-control": "no-cache", vary: "accept-encoding" };
        if (req.headers["if-none-match"] === tag) return void res.writeHead(304, head).end();
        return void res.writeHead(200, { ...head, "content-type": "application/json", "content-encoding": "gzip", "content-length": gz.length }).end(gz);
      }
      return send(res, 200, await market(coin ?? undefined));
    } catch (e) {
      throw new HttpError(502, `Stellar testnet RPC did not answer the event read: ${(e as Error).message}`);
    }
  }

  // ---- the house: sample bidders for a solo opening -------------------------
  if (req.method === "GET" && p === "/api/house") {
    const h = houseInfo();
    return send(res, 200, { ...h, accounts: [...h.accounts, ...stopAccounts()] });
  }
  if (req.method === "POST" && p === "/api/house/open") {
    spend(req, limits.launches);
    const b = await json<{ moment: string }>(req);
    const mom = listMoments().find((x) => x.id === b.moment);
    if (!mom) throw new HttpError(404, "no such moment");
    if (isWaiting(mom)) throw new HttpError(403, "A practice launch takes one of the sample clips.");
    return send(res, 200, await openPractice(mom, `${mom.title.slice(0, 40)} (practice opening)`));
  }
  if (req.method === "POST" && p === "/api/house/bid") {
    spend(req, limits.launches);
    const b = await json<{ coin: string }>(req);
    if (!isAddr(b.coin) || !(await isCoin(b.coin))) throw new HttpError(400, "not a coin launched by Zinuk's factory");
    return send(res, 200, await inviteBidders(b.coin));
  }
  r = m(/^\/api\/house\/run\/(C[A-Z2-7]{55})$/);
  if (req.method === "GET" && r) return send(res, 200, { run: runOf(r[1]) });

  // ---- a startup you can stop -----------------------------------------------
  if (req.method === "GET" && p === "/api/stop") return send(res, 200, stopInfo());
  if (req.method === "POST" && p === "/api/stop") {
    const { wallet } = await json<{ wallet: string }>(req);
    if (!isAddr(wallet) || wallet[0] !== "G") throw new HttpError(400, "not a Stellar address");
    spend(req, limits.stops);
    return send(res, 200, await openStop(wallet));
  }
  r = m(/^\/api\/stop\/(\d{1,9})$/);
  if (req.method === "GET" && r) return send(res, 200, { run: stopRun(Number(r[1])) });

  // ---- bids that open by themselves -----------------------------------------
  if (req.method === "GET" && p === "/api/bids") return send(res, 200, { ready: await ready() });
  r = m(/^\/api\/bids\/(C[A-Z2-7]{55})$/);
  if (req.method === "POST" && r) {
    const raw = await readBody(req, 4096);
    const wallet = social.verifyWrite(req.headers, "POST", p, raw);
    spend(req, limits.bids);
    if (!(await isCoin(r[1]))) throw new HttpError(400, "not a coin launched by Zinuk's factory");
    let text: unknown;
    try { text = (JSON.parse(raw.toString("utf8")) as { text?: unknown }).text; } catch { throw new HttpError(400, "that isn't a locked bid"); }
    return send(res, 200, await keepLocked(wallet, r[1], text));
  }
  r = m(/^\/api\/bids\/(C[A-Z2-7]{55})\/(G[A-Z2-7]{55})$/);
  if (req.method === "GET" && r) return send(res, 200, await keptFor(r[1], r[2]));
  r = m(/^\/api\/bids\/(C[A-Z2-7]{55})\/(G[A-Z2-7]{55})\/open$/);
  if (req.method === "POST" && r) return send(res, 200, mayOpen(r[1], r[2]));

  // ---- ask Zinuk (Claude Haiku over live reads) -----------------------------
  if (req.method === "POST" && p === "/api/ask") {
    spend(req, limits.questions);
    const b = await json<{ coin: string; question: string }>(req);
    if (!isAddr(b.coin) || !b.coin.startsWith("C")) throw new HttpError(400, "coin must be a Stellar contract id");
    if (typeof b.question !== "string" || !b.question.trim()) throw new HttpError(400, "ask a question");
    const ready = askReady();
    if (ready) throw new HttpError(503, ready);
    if (!(await isCoin(b.coin))) throw new HttpError(400, "not a coin launched by Zinuk's factory");
    return send(res, 200, await ask(b.coin, b.question.trim()));
  }

  // ---- social (writes signed by the actor's Stellar key) -------------------
  if (p.startsWith("/api/social/")) return socialRoute(req, res, url);

  // ---- gifts ------------------------------------------------------------
  r = m(/^\/api\/gifts\/(\d+)\/claim$/);
  if (req.method === "POST" && r) {
    spend(req);
    const b = await json<{ to: string; signature: string }>(req);
    if (!isAddr(b.to) || !isHex(b.signature, 64)) throw new HttpError(400, "to and a 64-byte signature (hex) required");
    const g = await getGift(BigInt(r[1]));
    if (!g) throw new HttpError(404, "no such gift");
    if (g.status !== 0) throw new HttpError(409, g.status === 1 ? "this gift was already claimed" : "this gift was refunded to its sender");
    const out = await sponsored(async () => claimGift(keypairSigner(await sponsorKey()), BigInt(r[1]), b.to, new Uint8Array(Buffer.from(b.signature, "hex"))));
    return send(res, 200, { txHash: out.txHash });
  }

  // ---- Kol (Bluesky) ----------------------------------------------------
  if (req.method === "GET" && p === "/api/kol/profile") {
    const handle = url.searchParams.get("handle") ?? "";
    if (!handle) throw new HttpError(400, "handle required");
    const did = await atproto.resolveHandle(handle);
    const [prof, waiting, bound, early] = await Promise.all([
      atproto.profile(did).catch(() => ({ did, handle })),
      waitingFor(did),
      boundTo(did),
      // The directory may be slow or down; then the contract says it at the claim.
      atproto.auditLog(did).then(atproto.isEarlyAccount, () => false),
    ]);
    return send(res, 200, { ...prof, did, waiting, bound: bound ?? null, early });
  }
  if (req.method === "POST" && p === "/api/kol/claim") {
    spend(req, limits.claims);
    const b = await json<{ post: string; claimant: string }>(req);
    if (!isAddr(b.claimant)) throw new HttpError(400, "claimant must be a Stellar address");
    const pm = /bsky\.app\/profile\/([^/]+)\/post\/([a-z0-9]+)/i.exec(b.post ?? "") ?? /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([a-z0-9]+)$/i.exec(b.post ?? "");
    if (!pm) throw new HttpError(400, "paste the link to your Bluesky post");
    const did = await atproto.resolveHandle(pm[1]);
    // Linked to this very address already: anybody may have the rest paid out.
    let bindTx: string | null = null;
    if ((await boundTo(did)) !== b.claimant) {
      const proof = await atproto.recordProof(did, "app.bsky.feed.post", pm[2], undefined, askOutside);
      if (!atproto.verifyCommitOffchain(proof)) throw new HttpError(400, "the post's repo signature did not verify");
      // Posts from before Dec 23 2026 say "juno:". The contract takes both.
      if (!["zinuk", "juno"].some((n) => proof.text?.includes(`${n}:${b.claimant}`))) throw new HttpError(400, `the post must contain zinuk:${b.claimant}`);
      bindTx = (await sponsored(async () => bindBluesky(keypairSigner(await sponsorKey()), did, b.claimant, proof))).txHash;
    }
    const { txHashes, amount, left } = await sponsored(async () => claimBluesky(keypairSigner(await sponsorKey()), did));
    return send(res, 200, { did, bindTx, claimTxs: txHashes, claimed: amount, left });
  }

  if (req.method === "GET" && !p.startsWith("/api/") && serveWeb(res, p)) return;
  throw new HttpError(404, "not found");
}

async function socialRoute(req: IncomingMessage, res: ServerResponse, url: URL) {
  const p = url.pathname;
  const q = (k: string) => url.searchParams.get(k);
  const write = async () => {
    const raw = await readBody(req, 64 * 1024);
    const wallet = social.verifyWrite(req.headers, req.method ?? "", p, raw);
    let body: Record<string, unknown>;
    try {
      body = raw.length ? (JSON.parse(raw.toString("utf8")) as Record<string, unknown>) : {};
    } catch {
      throw new HttpError(400, "body must be JSON");
    }
    return { wallet, body };
  };
  const get = req.method === "GET";
  if (get && p === "/api/social/likes") return send(res, 200, social.likes((q("coins") ?? "").split(",").filter(Boolean), q("viewer")));
  if (get && p === "/api/social/follow") return send(res, 200, social.follow(q("wallet") ?? "", q("viewer")));
  if (get && p === "/api/social/comments") return send(res, 200, social.comments(q("coin") ?? ""));
  if (get && p === "/api/social/posts") {
    // The index may be a few seconds behind; the moment knows its coin at once.
    const ours = new Set([...knownCoins(), ...listMoments().flatMap((x) => (x.factory === TESTNET.factory && x.coin ? [x.coin] : []))]);
    return send(res, 200, social.posts({ coin: q("coin"), author: q("author"), limit: Number(q("limit") ?? 30) }, (c) => ours.has(c)));
  }
  const pm = /^\/api\/social\/posts\/([0-9a-f]{16})$/.exec(p);
  if (get && pm) return send(res, 200, social.post(pm[1]));
  if (get && p === "/api/social/saved") return send(res, 200, social.saved(q("wallet") ?? "", q("coin") ?? ""));
  if (get && p === "/api/social/watchlist") return send(res, 200, social.watchlist(q("wallet") ?? ""));
  if (get && p === "/api/social/plans") return send(res, 200, social.plans(q("wallet") ?? ""));
  if (req.method === "POST" || req.method === "PATCH") {
    const { wallet, body } = await write();
    const post = req.method === "POST";
    if (post && p === "/api/social/likes") return send(res, 200, social.setLike(wallet, body));
    if (post && p === "/api/social/follow") return send(res, 200, social.setFollow(wallet, body));
    if (post && p === "/api/social/comments") return send(res, 200, await social.addComment(wallet, body));
    if (post && p === "/api/social/posts") return send(res, 200, social.addPost(wallet, body));
    if (post && p === "/api/social/watchlist") return send(res, 200, social.setWatch(wallet, body));
    if (post && p === "/api/social/plans") return send(res, 200, social.createPlan(wallet, body));
    if (!post && p === "/api/social/plans") return send(res, 200, await social.patchPlan(wallet, body));
  }
  throw new HttpError(404, "not found");
}

function atob64hash(dataUrl: string) {
  const pm = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl);
  return pm ? saveMedia(Buffer.from(pm[1], "base64"), "image/jpeg").hash : "";
}

export const server = createServer((req, res) => {
  res.setHeader("access-control-allow-origin", process.env.ZINUK_ORIGIN ?? "*");
  res.setHeader("access-control-allow-headers", "content-type, x-juno-wallet, x-juno-ts, x-juno-sig");
  res.setHeader("access-control-allow-methods", "GET, POST, PATCH, OPTIONS");
  if (req.method === "OPTIONS") return void res.writeHead(204).end();
  route(req, res).catch((e) => {
    const noHandle = e instanceof atproto.HandleError;
    const known = e instanceof Refusal || e instanceof social.SocialError || e instanceof HouseBusy || e instanceof HouseClosed || noHandle;
    const status = e instanceof HouseBusy || e instanceof HouseClosed ? 409 : noHandle ? (e.unknown ? 404 : 502) : known ? (e as HttpError).status : 502;
    const msg = (e as Error).message ?? String(e);
    if (!known) console.error(`${req.method} ${req.url}: ${msg.slice(0, 300)}`);
    const reason = e instanceof social.SocialError ? e.reason : undefined;
    if (!res.headersSent && e instanceof HouseBusy) return send(res, status, { error: msg, wait: e.wait });
    if (!res.headersSent) send(res, status, reason ? { error: msg.slice(0, 500), reason } : { error: msg.slice(0, 500) });
  });
});

// A proxy keeps idle connections for up to 90 seconds. If Node closes them first (its default is 5), a call now and
// then meets one that is just closing, and the visitor gets a 502 that this server never saw.
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  // Lets running answers finish, then goes. Launches are on disk and go on after the next start.
  for (const sig of ["SIGTERM", "SIGINT"] as const)
    process.once(sig, () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
      setTimeout(() => process.exit(0), 8_000).unref();
    });
  startIndexer();
  startBell();
  if (process.env.ZINUK_STOP !== "off") startStop();
  sweepMedia();
  setInterval(sweepMedia, 3_600_000).unref();
  // Funds the sample bidders while you read the first page, so an opening starts at once.
  prepareHouse().then(
    async () => {
      console.log("zinuk api: sample bidders ready");
      const n = await resumeHouse();
      if (n) console.log(`zinuk api: went on with ${n} launch${n === 1 ? "" : "es"} from before the restart`);
    },
    (e) => console.error(`zinuk api: sample bidders not ready: ${(e as Error).message.slice(0, 200)}`),
  );
  server.listen(PORT, () => {
    console.log(`zinuk api on :${PORT} (testnet, Claude Haiku captions ${haikuReady() ? "need ANTHROPIC_API_KEY" : "ready"})`);
    // Everything that only reads works without it, so a testnet that refuses writes doesn't stop the app.
    sponsorKey().then(
      (sp) => console.log(`zinuk api: fee sponsor ${sp.publicKey()} ready`),
      (e) => console.error(`zinuk api: no fee sponsor yet, so gifts can't be claimed: ${(e as Error).message.slice(0, 200)} The next claim tries again.`),
    );
  });
}
