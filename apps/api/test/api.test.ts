/**
 * The API against Stellar testnet: no mocks, no stub RPC. A fresh testnet
 * key signs the social writes; the indexer reads the real factory's events.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Account, BASE_FEE, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, friendbot, sampleAccount } from "@zinuk/sdk";

process.env.ZINUK_DATA = mkdtempSync(join(tmpdir(), "juno-api-test-"));

// The coin of the last scripted run on today's factory (packages/sdk/scripts/e2e-testnet.ts coins): it went through every kind of trade.
const RUNS = new URL("../../../deployments/e2e/", import.meta.url);
const run = readdirSync(RUNS).filter((f) => f.endsWith("-coins.json")).sort().reverse()
  .map((f) => JSON.parse(readFileSync(new URL(f, RUNS), "utf8")) as { factory?: string; facts: { coin: string }; txs: { label: string; tx: string }[] })
  .find((r) => r.factory === TESTNET.factory);
if (!run) throw new Error("no scripted coin on today's factory: run `tsx --conditions=source scripts/e2e-testnet.ts coins` in packages/sdk");
const COIN = run.facts.coin;
const txOf = (label: string) => run.txs.find((t) => t.label.startsWith(label))!;
const LAUNCH = txOf("launch coin ");
const LAUNCH_TX = LAUNCH.tx;
let base = "";
let server: Server;
const me = Keypair.random();
const other = Keypair.random();

function sign(kp: Keypair, method: string, path: string, body: string, ts = String(Date.now())) {
  const digest = createHash("sha256").update(body).digest("hex");
  const msg = `juno-social|${method}|${path}|${ts}|${digest}`;
  return { "x-juno-wallet": kp.publicKey(), "x-juno-ts": ts, "x-juno-sig": Buffer.from(kp.sign(Buffer.from(msg))).toString("base64") };
}
async function write(kp: Keypair, method: "POST" | "PATCH", path: string, body: object) {
  const raw = JSON.stringify(body);
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...sign(kp, method, path, raw) }, body: raw });
  return { status: r.status, json: (await r.json()) as any };
}
const get = async (path: string) => {
  const r = await fetch(base + path);
  return { status: r.status, json: (await r.json()) as any };
};

beforeAll(async () => {
  ({ server } = await import("../src/server.ts"));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

describe("signed social writes", () => {
  it("rejects an unsigned write", async () => {
    const r = await fetch(`${base}/api/social/likes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coin: COIN }) });
    expect(r.status).toBe(401);
    expect((await r.json()).reason).toBe("BadSignature");
  });

  it("rejects a signature by a different key than the named wallet", async () => {
    const raw = JSON.stringify({ coin: COIN, like: true });
    const h = sign(other, "POST", "/api/social/likes", raw);
    h["x-juno-wallet"] = me.publicKey();
    const r = await fetch(`${base}/api/social/likes`, { method: "POST", headers: { "content-type": "application/json", ...h }, body: raw });
    expect(r.status).toBe(401);
  });

  it("rejects a body changed after signing", async () => {
    const h = sign(me, "POST", "/api/social/likes", JSON.stringify({ coin: COIN, like: true }));
    const r = await fetch(`${base}/api/social/likes`, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify({ coin: COIN, like: false }) });
    expect(r.status).toBe(401);
  });

  it("rejects a stale timestamp", async () => {
    const raw = JSON.stringify({ coin: COIN, like: true });
    const h = sign(me, "POST", "/api/social/likes", raw, String(Date.now() - 10 * 60_000));
    const r = await fetch(`${base}/api/social/likes`, { method: "POST", headers: { "content-type": "application/json", ...h }, body: raw });
    expect(r.status).toBe(401);
  });

  it("likes and unlikes, counted per signer", async () => {
    expect((await write(me, "POST", "/api/social/likes", { coin: COIN, like: true })).json).toEqual({ coin: COIN, likes: 1, liked: true });
    expect((await write(other, "POST", "/api/social/likes", { coin: COIN })).json.likes).toBe(2);
    const counts = (await get(`/api/social/likes?coins=${COIN}&viewer=${me.publicKey()}`)).json.counts[COIN];
    expect(counts).toEqual({ likes: 2, comments: 0, viewerLiked: true });
    expect((await write(me, "POST", "/api/social/likes", { coin: COIN, like: false })).json).toEqual({ coin: COIN, likes: 1, liked: false });
  });

  it("follows and unfollows", async () => {
    const r = await write(me, "POST", "/api/social/follow", { target: other.publicKey(), follow: true });
    expect(r.json).toEqual({ target: other.publicKey(), isFollowing: true, followers: 1, following: 1 });
    const s = (await get(`/api/social/follow?wallet=${other.publicKey()}&viewer=${me.publicKey()}`)).json;
    expect(s.followers).toBe(1);
    expect(s.viewerFollows).toBe(true);
    expect((await write(me, "POST", "/api/social/follow", { target: me.publicKey() })).status).toBe(400);
    expect((await write(me, "POST", "/api/social/follow", { target: other.publicKey(), follow: false })).json.isFollowing).toBe(false);
  });

  it("stores comments newest first under the signer, and validates them", async () => {
    await write(me, "POST", "/api/social/comments", { coin: COIN, body: "first" });
    await new Promise((r) => setTimeout(r, 5));
    await write(other, "POST", "/api/social/comments", { coin: COIN, body: "second" });
    const list = (await get(`/api/social/comments?coin=${COIN}`)).json.comments;
    expect(list.map((c: any) => [c.body, c.wallet])).toEqual([["second", other.publicKey()], ["first", me.publicKey()]]);
    expect((await write(me, "POST", "/api/social/comments", { coin: COIN, body: "" })).status).toBe(400);
    expect((await write(me, "POST", "/api/social/comments", { coin: COIN, body: "x".repeat(281) })).status).toBe(400);
    expect((await write(me, "POST", "/api/social/comments", { coin: "not-a-coin", body: "hi" })).status).toBe(400);
  });

  it("refuses a trade comment whose transaction another wallet sent (checked on Horizon)", async () => {
    const r = await write(me, "POST", "/api/social/comments", { coin: COIN, body: "bought", side: "buy", txHash: LAUNCH_TX });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/not sent by this wallet/);
  });

  it("accepts a comment carrying the signer's own successful testnet transaction", async () => {
    await friendbot(me.publicKey());
    const horizon = new Horizon.Server(TESTNET.horizonUrl);
    const acct = await horizon.loadAccount(me.publicKey());
    const tx = new TransactionBuilder(new Account(acct.accountId(), acct.sequence), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
      .addOperation(Operation.bumpSequence({ bumpTo: "0" }))
      .setTimeout(60)
      .build();
    tx.sign(me);
    const sent = await horizon.submitTransaction(tx);
    const r = await write(me, "POST", "/api/social/comments", { coin: COIN, body: "my own tx", side: "buy", txHash: sent.hash });
    expect(r.status).toBe(200);
    expect(r.json.comment.txHash).toBe(sent.hash);
    // A plan contribution needs the same proof, and counts a transaction once.
    const plan = (await write(me, "POST", "/api/social/plans", { baseMint: COIN, amount: 1, cadence: "weekly", target: 4 })).json;
    const p1 = await write(me, "PATCH", "/api/social/plans", { id: plan.id, contributed: 1, txHash: sent.hash });
    expect(p1.json.plan.contributed).toBe(1);
    expect(p1.json.plan.fills).toBe(1);
    expect((await write(me, "PATCH", "/api/social/plans", { id: plan.id, contributed: 1, txHash: sent.hash })).status).toBe(400);
    expect((await write(other, "PATCH", "/api/social/plans", { id: plan.id, active: false })).status).toBe(403);
    expect((await write(me, "PATCH", "/api/social/plans", { id: plan.id, active: false })).json.active).toBe(false);
  });

  it("threads posts and replies", async () => {
    const root = (await write(me, "POST", "/api/social/posts", { body: "is this coin early?", coin: COIN })).json.post;
    expect(root.author.wallet).toBe(me.publicKey());
    await write(other, "POST", "/api/social/posts", { body: "auction cleared at 0.002", parentId: root.id });
    const d = (await get(`/api/social/posts/${root.id}`)).json;
    expect(d.coin).toBe(COIN);
    expect(d.replyCount).toBe(1);
    expect(d.replies[0].author.wallet).toBe(other.publicKey());
    expect((await get(`/api/social/posts?coin=${COIN}`)).json.posts.map((x: any) => x.id)).toEqual([root.id]);
    expect((await write(me, "POST", "/api/social/posts", { body: "orphan", parentId: "0000000000000000" })).status).toBe(400);
  });

  it("keeps a watch with an alert", async () => {
    await write(me, "POST", "/api/social/watchlist", { baseMint: COIN, watch: true, alertPrice: 0.01, priceNow: 0.002 });
    const s = (await get(`/api/social/saved?wallet=${me.publicKey()}&coin=${COIN}`)).json;
    expect(s).toMatchObject({ watching: true, alertPrice: 0.01, alertSetAtPrice: 0.002 });
    expect((await get(`/api/social/watchlist?wallet=${me.publicKey()}`)).json.items).toHaveLength(1);
  });
});

describe("event index (live testnet)", () => {
  it("finds the factory's first coin with its auction, trades and redemption", async () => {
    const r = await get(`/api/market?coin=${COIN}`);
    expect(r.status).toBe(200);
    const coin = r.json.coins.find((c: any) => c.id === COIN);
    expect(coin).toMatchObject({ slug: LAUNCH.label.split(" ")[2], launchTx: LAUNCH_TX });
    const kinds = r.json.events.map((e: any) => e.kind);
    for (const k of ["launch", "commit", "reveal", "auction", "settle", "buy", "sell", "redeem"]) expect(kinds).toContain(k);
    const buy = r.json.events.find((e: any) => e.kind === "buy");
    expect(buy).toMatchObject({ quantity: "20", txHash: txOf("A buys 20").tx });
    // Everybody who won stands in the settlement's own event, at the one price.
    const settled = r.json.events.find((e: any) => e.kind === "settle");
    const won = r.json.events.filter((e: any) => e.kind === "auction");
    expect(won.reduce((n: number, e: any) => n + Number(e.quantity), 0)).toBe(settled.sold);
    expect(won.every((e: any) => BigInt(e.value) === BigInt(e.quantity) * BigInt(settled.clearingPrice))).toBe(true);
    expect(r.json.syncedLedger).toBeGreaterThanOrEqual(buy.ledger);
  });

  it("rejects a malformed coin filter", async () => {
    expect((await get("/api/market?coin=nope")).status).toBe(400);
  });
});

describe("media types", () => {
  it("stores and serves a PNG by its sha256", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAPUlEQVR4nGP8z8DwnwEJMDIwMDAyMDAwYGBgYGAgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGAAAH8ACQnJbqJ0AAAAAElFTkSuQmCC",
      "base64",
    );
    const body = Buffer.concat([png, Buffer.alloc(300)]);
    const r = await fetch(`${base}/api/media`, { method: "POST", headers: { "content-type": "image/png" }, body });
    const j = (await r.json()) as any;
    expect(r.status).toBe(200);
    expect(j.url).toMatch(/\.png$/);
    const back = await fetch(base + j.url);
    expect(back.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await back.arrayBuffer()).equals(body)).toBe(true);
    expect((await fetch(`${base}/api/media`, { method: "POST", headers: { "content-type": "text/plain" }, body })).status).toBe(415);
  });
});

describe("a stranger's clip", () => {
  const command = (...args: string[]) => spawnSync("pnpm", ["--silent", ...args], { cwd: fileURLToPath(new URL("..", import.meta.url)), env: process.env, encoding: "utf8" });
  const send = async (path: string, body: object) => {
    const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as any };
  };
  const upload = async (body: Uint8Array<ArrayBuffer>, type: string) => (await (await fetch(`${base}/api/media`, { method: "POST", headers: { "content-type": type }, body })).json()) as any;
  const picture = (n: number) => `data:image/jpeg;base64,${Buffer.alloc(400, n).toString("base64")}`;
  const listed = async (id: string) => (await get("/api/moments")).json.moments.find((x: any) => x.id === id);

  it("waits until somebody has looked at it, and one command lists it", async () => {
    const { hash } = await upload(Buffer.alloc(2_000, 21), "video/mp4");
    const { json: m } = await send("/api/moments", { mediaHash: hash, mime: "video/mp4", author: me.publicKey(), title: "Hello\u001b[2J there", caption: "x", ticker: "HELLO", poster: picture(3) });
    expect(m.waiting).toBe(true);
    expect(await listed(m.id)).toMatchObject({ waiting: true, title: "Hello\u001b[2J there", poster: m.poster });
    // It is no sample clip, so nobody opens a practice launch with it.
    expect(await send("/api/house/open", { moment: m.id })).toMatchObject({ status: 403, json: { error: "A practice launch takes one of the sample clips." } });

    const what = command("waiting");
    expect(what.stdout).toContain("1 waiting");
    expect(what.stdout).toContain(m.id);
    expect(what.stdout).toContain('"Hello\\u001b[2J there"');
    expect(what.stdout).not.toContain("\u001b");
    expect(command("letin", "nothing-here")).toMatchObject({ status: 1, stderr: expect.stringContaining('Nothing here is called "nothing-here"') });
    expect(command("letin", m.id).status).toBe(0);
    expect(await listed(m.id)).not.toHaveProperty("waiting");
    expect(command("waiting").stdout).toContain("Nothing is waiting.");

    // Only that post was looked at: the same clip under other words waits again.
    const { json: again } = await send("/api/moments", { mediaHash: hash, mime: "video/mp4", author: other.publicKey(), title: "Other words", caption: "x", ticker: "HELLO" });
    expect(again.waiting).toBe(true);
    expect(command("takedown", again.id, "a test").status).toBe(0);
    expect(await listed(m.id)).toBeUndefined();
  }, 60_000);

  it("doesn't get in by naming a sample account as its author", async () => {
    const { hash } = await upload(Buffer.alloc(2_000, 22), "video/mp4");
    expect((await send("/api/moments", { mediaHash: hash, mime: "video/mp4", author: sample.author, title: "x", caption: "x" })).json.waiting).toBe(true);
  });

  const seeds = new URL("../../../fixtures/api-seed/", import.meta.url);
  const [sample] = (JSON.parse(readFileSync(new URL("moments.json", seeds), "utf8")) as any[]).filter((m) => sampleAccount(m.author));
  /** Our first sample clip, posted again the way the page does it: under its own words, or under others. */
  let there: Promise<unknown> | undefined;
  const again = async (words: object = {}) => {
    await (there ??= upload(new Uint8Array(readFileSync(new URL(`media/${sample.mediaHash}.mp4`, seeds))), "video/mp4"));
    const { title, caption, summary, tags, mediaHash } = sample;
    return (await send("/api/moments", { mediaHash, mime: "video/mp4", author: me.publicKey(), title, caption, summary, tags, ticker: `${sample.ticker}7K2`, poster: picture(4), ...words })).json;
  };

  it("doesn't wait when it is one of our sample clips under its own words, and waits under any others", async () => {
    const same = await again();
    expect(same).not.toHaveProperty("waiting");
    expect(same.poster).toBe(sample.poster);
    for (const words of [{ title: "Not our title" }, { caption: "Not our caption" }, { tags: ["not ours"] }, { ticker: "NOTOURS" }, { ticker: `${sample.ticker}0O1` }]) {
      const other = await again(words);
      expect(other, JSON.stringify(words)).toMatchObject({ waiting: true, poster: sample.poster });
      expect(await listed(other.id)).toMatchObject({ waiting: true });
    }
    expect(command("waiting").stdout).toContain('"Not our title"');
  }, 60_000);

  it("takes no coin that is called something else on chain, and none of our own", async () => {
    // Launched on testnet by a test wallet, with our first sample's clip and title.
    const coin = "CB5HUT4TLJVPCFBHUZ6R3BDRVOSDITSQGVKZ2M73QQ4XKS7XPRW6B22J", ticker = "E2E0SSDEF";
    const link = async (words: object, c = coin) => send(`/api/moments/${(await again(words)).id}/coin`, { coin: c });
    const refused = { status: 400, json: { error: "that coin has a different title or ticker than this moment" } };
    expect(await link({ ticker, title: "Something harmless" })).toMatchObject(refused);
    expect(await link({ ticker: "HARMLESS" })).toMatchObject(refused);
    expect(await link({ ticker })).toMatchObject({ status: 200, json: { coin, waiting: true } });
    expect(await link({ ticker: sample.ticker, caption: "Not our caption" }, sample.coin)).toMatchObject({ status: 403, json: { error: "that coin was launched by Zinuk's own account" } });
  }, 60_000);
});

describe("taking a clip down", () => {
  it("removes the file, its poster and its words with one command, and refuses the same file afterwards", async () => {
    const body = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(500, 7)]);
    const up = () => fetch(`${base}/api/media`, { method: "POST", headers: { "content-type": "image/png" }, body });
    const { hash, url } = (await (await up()).json()) as any;
    const poster = Buffer.alloc(400, 9);
    const post = await fetch(`${base}/api/moments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mediaHash: hash, mime: "image/png", author: me.publicKey(), title: "To be taken down", caption: "x", poster: `data:image/jpeg;base64,${poster.toString("base64")}` }),
    });
    const m = (await post.json()) as any;
    expect((await fetch(base + url)).status).toBe(200);
    expect((await fetch(base + m.poster)).status).toBe(200);

    // The command itself, as another process beside the running server.
    const run = (...args: string[]) => spawnSync("pnpm", ["--silent", "takedown", ...args], { cwd: fileURLToPath(new URL("..", import.meta.url)), env: process.env, encoding: "utf8" });
    const unknown = run("nothing-here");
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain('Nothing here is called "nothing-here"');
    const done = run(m.id, "a test");
    expect(done.stderr).toBe("");
    expect(done.stdout).toContain("2 file(s) deleted, 1 post(s) gone: To be taken down.");

    expect((await fetch(base + url)).status).toBe(404);
    expect((await fetch(base + m.poster)).status).toBe(404);
    expect((await get("/api/moments")).json.moments.map((x: any) => x.id)).not.toContain(m.id);
    const again = await up();
    expect(again.status).toBe(403);
    expect(((await again.json()) as any).error).toBe("This clip was taken down here.");
  }, 40_000);
});

describe("the event list", () => {
  it("comes packed, and says when nothing is new", async () => {
    const first = await fetch(`${base}/api/market`);
    expect(first.headers.get("content-encoding")).toBe("gzip");
    expect(((await first.json()) as any).events.length).toBeGreaterThan(0);
    const again = await fetch(`${base}/api/market`, { headers: { "if-none-match": first.headers.get("etag")! } });
    expect([200, 304]).toContain(again.status);
    if (again.status === 200) expect(again.headers.get("etag")).not.toBe(first.headers.get("etag"));
  });
});

describe("the house: sample bidders for one person's opening", () => {
  it("names every account of ours, the startup's too, and never shows a key", async () => {
    const { status, json } = await get("/api/house");
    expect(status).toBe(200);
    expect(json.accounts.map((a: any) => a.name)).toEqual(["Cat", "Fox", "Bunny", "Duck", "Owl", "Founder", "Founder", "Founder", "Bunny", "Duck", "Bunny", "Duck", "Bunny", "Duck"]);
    expect(new Set(json.accounts.map((a: any) => a.address)).size).toBe(14);
    for (const a of json.accounts) expect(a.address).toMatch(/^G[A-Z2-7]{55}$/);
    expect(JSON.stringify(json)).not.toMatch(/\bS[A-Z2-7]{55}\b/);
    expect(json.windowSecs).toBeGreaterThanOrEqual(60);
  });

  it("opens only a stored moment, and bids only on a coin from Zinuk's factory", async () => {
    const post = (path: string, body: object) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post("/api/house/open", { moment: "nothing-here" })).status).toBe(404);
    expect((await post("/api/house/bid", { coin: TESTNET.gifts })).status).toBe(400);
    expect((await post("/api/house/bid", { coin: "nonsense" })).status).toBe(400);
  });

  it("won't bid on an opening that is already over", async () => {
    const r = await fetch(`${base}/api/house/bid`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coin: COIN }) });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect((await get(`/api/house/run/${COIN}`)).json.run).toBeNull();
  });
});

describe("hosting the built web app", () => {
  it("serves files and routes from the build, never from outside it, and leaves the API alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "juno-web-"));
    const dist = join(dir, "dist");
    mkdirSync(dist);
    writeFileSync(join(dist, "index.html"), "<title>app</title>");
    writeFileSync(join(dir, "secret.txt"), "outside");
    process.env.ZINUK_WEB_DIST = dist;
    try {
      expect(await (await fetch(`${base}/app/trade`)).text()).toContain("app");
      for (const path of ["/..%2fsecret.txt", "/%2e%2e/secret.txt", "/missing.js"]) {
        const r = await fetch(base + path);
        expect(r.status, path).toBe(404);
        expect(await r.text()).not.toContain("outside");
      }
      expect((await get("/api/nothing")).status).toBe(404);
    } finally {
      delete process.env.ZINUK_WEB_DIST;
    }
  });
});

it("finds a real Bluesky account, and answers a mistyped handle in plain words", async () => {
  const real = await fetch(`${base}/api/kol/profile?handle=bsky.app`);
  expect(real.status).toBe(200);
  expect(((await real.json()) as { did: string }).did).toBe("did:plc:z72i7hdynmk6r22z27h6tvur");
  const typo = await fetch(`${base}/api/kol/profile?handle=nobody-here-98127.bsky.social`);
  expect(typo.status).toBe(404);
  expect(((await typo.json()) as { error: string }).error).toBe("Bluesky can't find @nobody-here-98127.bsky.social. Check the spelling, including the part after the dot.");
});
