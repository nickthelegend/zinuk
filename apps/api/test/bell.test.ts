/**
 * Bids that open by themselves, against testnet and drand's real network. The
 * server runs as a process of its own, so it can be killed in the middle and
 * its log can be read. Nobody is there at the bell but the server.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { bidBook, bidOf, buyUsdc, coinNow, commitBid, drand, escrowFor, friendbot, keypairSigner, launchMoment, revealBid, sealBid, TESTNET, timelock, windows, writeMessage } from "@zinuk/sdk";

const DATA = mkdtempSync(join(tmpdir(), "zinuk-bell-test-")), FILE = join(DATA, "locked.json");
/** While this file is there, the server has no line to testnet (test/cut.mjs). */
const CUT = join(DATA, "cut");
const PORT = 8000 + Math.floor(Math.random() * 800), base = `http://127.0.0.1:${PORT}`;
const SECRET = randomBytes(32).toString("hex");
let server: ChildProcess, log = "";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function start() {
  server = spawn(process.execPath, ["--conditions=source", "--import", "tsx", "--import", "./test/cut.mjs", "src/server.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ZINUK_API_PORT: String(PORT), ZINUK_DATA: DATA, ZINUK_HOUSE_SECRET: SECRET, ZINUK_CASTS: "1", ZINUK_STOP: "off", ZINUK_ANTHROPIC_ENV: "/nonexistent", CUT_WHILE: CUT },
  });
  for (const s of [server.stdout!, server.stderr!]) s.on("data", (d) => (log += String(d)));
  await vi.waitFor(async () => expect((await get("/api/bids")).ready).toBe(true), { timeout: 90_000, interval: 700 });
}
const get = async (path: string) => (await fetch(base + path)).json() as Promise<any>;

const people = Array.from({ length: 6 }, () => Keypair.random());
const [host, ann, ben, cat, dan, eve] = people as [Keypair, Keypair, Keypair, Keypair, Keypair, Keypair];
/** The eight accounts that open, worked out like the server does it. */
const openers = Array.from({ length: 8 }, (_, i) => Keypair.fromRawEd25519Seed(createHash("sha256").update(createHash("sha256").update(SECRET).digest()).update(`zinuk-opener-${i}`).digest()).publicKey());
const horizon = new Horizon.Server(TESTNET.horizonUrl);
/** Contract calls an account paid for: how many went through, and how many were refused on chain and paid for nothing. */
async function calls(address: string) {
  const all = (await horizon.transactions().forAccount(address).includeFailed(true).limit(50).order("desc").call()).records.filter((t) => t.source_account === address);
  return { good: all.filter((t) => t.successful).length, refused: all.filter((t) => !t.successful).length };
}

async function keep(kp: Keypair, coin: string, text: string) {
  const path = `/api/bids/${coin}`, body = JSON.stringify({ text }), ts = String(Date.now());
  const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", "x-juno-wallet": kp.publicKey(), "x-juno-ts": ts, "x-juno-sig": Buffer.from(kp.sign(Buffer.from(writeMessage("POST", path, ts, body)))).toString("base64") }, body });
  return { status: r.status, json: (await r.json()) as { kept?: string; error?: string } };
}
const mayOpen = async (kp: Keypair, coin: string) => ((await (await fetch(`${base}/api/bids/${coin}/${kp.publicKey()}/open`, { method: "POST" })).json()) as { yours: boolean }).yours;
async function seal(kp: Keypair, coin: string, amount: number, maxPrice: bigint) {
  const lot = (await coinNow(coin)).config.escrow_lot;
  const s = sealBid(kp.publicKey(), amount, maxPrice);
  await commitBid(keypairSigner(kp), coin, s.commitment, escrowFor(amount, maxPrice, lot));
  return s;
}
/** Every way a sealed number or secret could be written into a file or a line. */
const traces = (b: { salt: Uint8Array; amount: number; maxPrice: bigint }) => [Buffer.from(b.salt).toString("hex"), Buffer.from(b.salt).toString("base64"), `"amount":`, `"maxPrice":`, String(b.maxPrice)];

beforeAll(async () => {
  await Promise.all(people.map((k) => friendbot(k.publicKey())));
  await Promise.all([ann, ben, cat, dan].map((k) => buyUsdc(k, "10")));
  await start();
}, 180_000);
afterAll(() => void server?.kill("SIGKILL"));

it("opens at the bell what was locked, nothing before, also after a crash and with testnet out of reach, and pays for nothing twice", async () => {
  const { result: coin } = await launchMoment(keypairSigner(host), { slug: `BELL${Date.now().toString(36).slice(-6).toUpperCase()}`, title: "Bell (test)", media: "/media/none", media_hash: Buffer.alloc(32, 7), kind: 0 }, 80, 60);
  const { commitEnds } = windows(await coinNow(coin));
  const round = timelock.bellRound(commitEnds), bell = timelock.bellTime(commitEnds) * 1000;
  const [a, b, c, d] = await Promise.all([seal(ann, coin, 25, 40_123n), seal(ben, coin, 15, 20_321n), seal(cat, coin, 10, 30_777n), seal(dan, coin, 5, 10_999n)]);
  const [ta, tb, tc, td] = await Promise.all([a, b, c, d].map((x) => timelock.lockBid(x, round))) as [string, string, string, string];

  // It takes a bidder's own locked bid and says which text it holds.
  for (const [kp, t] of [[ann, ta], [cat, tc], [dan, td]] as const) expect(await keep(kp, coin, t)).toMatchObject({ status: 200, json: { kept: timelock.textHash(t), ready: true } });
  // Nonsense, a text that is far too long, a bid locked to another moment, and somebody who has no bid are refused.
  expect((await keep(ben, coin, "amount 15, up to 0.002")).status).toBe(400);
  expect((await keep(ben, coin, tb + "A".repeat(2000))).status).toBe(400);
  expect((await keep(ben, coin, "A".repeat(9000))).status).toBe(413);
  expect((await keep(ben, coin, await timelock.lockBid(b, round - 1))).status).toBe(400);
  expect((await keep(eve, coin, ta)).status).toBe(409);
  // Ben first sends somebody else's text, which would never open his bid. His own second one takes its place.
  expect((await keep(ben, coin, ta)).status).toBe(200);
  expect((await keep(ben, coin, tb)).json.kept).toBe(timelock.textHash(tb));

  // What lies on the disk names coin, wallet, times and the locked text, and nothing about the bid.
  const lying = readFileSync(FILE, "utf8");
  for (const h of JSON.parse(lying) as object[]) expect(Object.keys(h).sort()).toEqual(["at", "bidder", "coin", "round", "text", "until"]);
  expect(JSON.parse(lying)).toHaveLength(4);
  for (const t of [a, b, c, d].flatMap(traces)) expect(lying).not.toContain(t);

  // The server is killed, not stopped, and comes up again with the bids still on its disk.
  server.kill("SIGKILL");
  await wait(1500);
  await start();
  expect(await get(`/api/bids/${coin}/${ann.publicKey()}`)).toEqual({ kept: timelock.textHash(ta), ready: true });

  // Four seconds before the bell drand has no signature for that round, and the newest one opens nothing.
  expect(Date.now()).toBeLessThan(bell - 5000);
  await wait(bell - 4000 - Date.now());
  const [newest, bids] = await Promise.all([drand.fetchRound("latest"), bidBook(await coinNow(coin))]);
  expect(newest.round).toBeLessThan(round);
  await expect(timelock.openLocked(ta, { ...newest, round })).rejects.toThrow();
  await expect(timelock.openLocked(ta, newest)).rejects.toThrow("another round");
  expect(bids.map((x) => x.revealed)).toEqual([false, false, false, false]);

  // Right at the bell the server loses its line to testnet, for 10 seconds.
  expect(Date.now(), "testnet took too long to say that nothing is open yet").toBeLessThan(bell - 500);
  await wait(bell - 500 - Date.now());
  writeFileSync(CUT, "");
  setTimeout(() => rmSync(CUT), 11_000);

  // Cat's tab is open. It asks, gets the turn and opens. The server leaves her bid alone.
  expect(await mayOpen(cat, coin)).toBe(true);
  const own = revealBid(keypairSigner(cat), coin, cat.publicKey(), c.amount, c.maxPrice, c.salt, 25_000);
  // Dan's tab wakes up when the server is at it already. It is told so, and has nothing to do.
  await own;
  await vi.waitFor(() => expect(log).toContain(`bell: ${coin} rang: 4 held, 1 open already, 0 unreadable`), { timeout: 30_000, interval: 50 });
  expect(await mayOpen(dan, coin)).toBe(false);

  // All four are open, with the very numbers that were sealed.
  const open = async (kp: Keypair) => bidOf(coin, kp.publicKey());
  await vi.waitFor(async () => expect((await Promise.all([ann, ben, cat, dan].map(open))).every((x) => x?.revealed)).toBe(true), { timeout: 45_000, interval: 1500 });
  console.info(`all open ${((Date.now() - bell) / 1000).toFixed(1)} s after the bell`);
  expect(await Promise.all([ann, ben, cat, dan].map(open))).toMatchObject([a, b, c, d].map((x) => ({ amount: x.amount, max_price: x.maxPrice })));

  // Nothing is left on the disk, and the log has no number of any bid.
  await vi.waitFor(() => expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual([]), { timeout: 20_000 });
  expect(log).toContain("the line to testnet is cut");
  for (const t of [a, b, c, d].flatMap(traces)) expect(log).not.toContain(t);
  expect(log).not.toContain("beacon received");

  // Two roads, and nobody paid for a call that was refused: three bids by the server's accounts, one by Cat herself.
  await wait(4000);
  const server8 = await Promise.all(openers.map(calls));
  expect([server8.reduce((n, x) => n + x.good, 0), server8.reduce((n, x) => n + x.refused, 0)]).toEqual([3, 0]);
  expect((await calls(cat.publicKey())).refused).toBe(0);
}, 240_000);

it("goes on where it was when testnet has no room for twenty seconds: our bidders and a bid whose owner is away open, and it is worked out", async () => {
  await vi.waitFor(async () => expect((await get("/api/house")).state).toBe("ready"), { timeout: 90_000, interval: 1000 });
  const { result: coin } = await launchMoment(keypairSigner(host), { slug: `BUSY${Date.now().toString(36).slice(-6).toUpperCase()}`, title: "Busy (test)", media: "/media/none", media_hash: Buffer.alloc(32, 8), kind: 0 }, 60, 60);
  const invited = await fetch(`${base}/api/house/bid`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coin }) });
  expect(invited.status).toBe(200);
  const { commitEnds } = windows(await coinNow(coin)), bell = timelock.bellTime(commitEnds) * 1000;
  const a = await seal(ann, coin, 25, 40_123n);
  expect((await keep(ann, coin, await timelock.lockBid(a, timelock.bellRound(commitEnds)))).json).toMatchObject({ ready: true });

  await wait(bell - 1000 - Date.now());
  writeFileSync(CUT, "busy");
  setTimeout(() => rmSync(CUT), 21_000);
  await vi.waitFor(async () => expect((await coinNow(coin)).state.settled).toBe(true), { timeout: 100_000, interval: 1500 });
  console.info(`worked out ${((Date.now() - bell) / 1000).toFixed(1)} s after the bell`);
  expect(log).toContain("testnet is busy, 1 questions turned away");

  await vi.waitFor(async () => expect((await get(`/api/house/run/${coin}`)).run.done).toBe(true), { timeout: 60_000, interval: 1500 });
  const { steps } = (await get(`/api/house/run/${coin}`)).run as { steps: { kind: string; text: string }[] };
  expect(steps.filter((s) => s.kind === "error")).toEqual([]);
  expect(steps.filter((s) => s.kind === "bid")).toHaveLength(4);
  expect(steps.filter((s) => s.kind === "reveal")).toHaveLength(4);
  expect((await bidBook(await coinNow(coin))).map((b) => b.revealed)).toEqual([true, true, true, true, true]);
}, 300_000);

describe("how many bids it promises to open", () => {
  it("is what eight accounts can do before the time is over", async () => {
    const { fits } = await import("../src/bell.ts");
    const launch = (n: number, secs: number) => Array.from({ length: n }, () => ({ at: 1000, until: 1000 + secs }));
    expect(fits(launch(64, 120), 8)).toBe(true);
    expect(fits(launch(64, 25), 8)).toBe(false);
    expect(fits(launch(1, 60), 0)).toBe(false);
    // Another launch at the same moment takes from the same time.
    expect(fits([...launch(64, 120), ...launch(64, 120)], 8)).toBe(false);
    expect(fits([...launch(64, 120), ...launch(64, 120).map((h) => ({ at: h.at + 600, until: h.until + 600 }))], 8)).toBe(true);
  });
});
