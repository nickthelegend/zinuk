/** Bids that open by themselves, against testnet and drand's real network: nobody is there at the bell but the server. */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { bidBook, bidOf, buyUsdc, coinNow, commitBid, drand, escrowFor, friendbot, keypairSigner, launchMoment, sealBid, timelock, windows, writeMessage } from "@zinuk/sdk";

process.env.ZINUK_DATA = mkdtempSync(join(tmpdir(), "zinuk-bell-test-"));
const FILE = join(process.env.ZINUK_DATA, "locked.json");
const load = async () => {
  vi.resetModules();
  const [{ server }, bell] = await Promise.all([import("../src/server.ts"), import("../src/bell.ts")]);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { server, bell, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
};
let api: Awaited<ReturnType<typeof load>>;
const [host, ann, ben, eve] = Array.from({ length: 4 }, () => Keypair.random()) as [Keypair, Keypair, Keypair, Keypair];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function keep(kp: Keypair, coin: string, text: string) {
  const path = `/api/bids/${coin}`, body = JSON.stringify({ text }), ts = String(Date.now());
  const r = await fetch(api.base + path, { method: "POST", headers: { "content-type": "application/json", "x-juno-wallet": kp.publicKey(), "x-juno-ts": ts, "x-juno-sig": Buffer.from(kp.sign(Buffer.from(writeMessage("POST", path, ts, body)))).toString("base64") }, body });
  return { status: r.status, json: (await r.json()) as { kept?: string; error?: string } };
}
const seal = async (kp: Keypair, coin: string, amount: number, maxPrice: bigint) => {
  const lot = (await coinNow(coin)).config.escrow_lot;
  const s = sealBid(kp.publicKey(), amount, maxPrice);
  await commitBid(keypairSigner(kp), coin, s.commitment, escrowFor(amount, maxPrice, lot));
  return s;
};

beforeAll(async () => {
  await Promise.all([host, ann, ben, eve].map((k) => friendbot(k.publicKey())));
  await Promise.all([ann, ben].map((k) => buyUsdc(k, "10")));
  api = await load();
  await api.bell.fillOpeners();
}, 120_000);
afterAll(() => new Promise<void>((ok) => api.server.close(() => ok())));

it("opens at the bell what was locked, nothing before, and also after a restart", async () => {
  const { result: coin } = await launchMoment(keypairSigner(host), { slug: `BELL${Date.now().toString(36).slice(-6).toUpperCase()}`, title: "Bell (test)", media: "/media/none", media_hash: Buffer.alloc(32, 7), kind: 0 }, 75, 60);
  const { commitEnds } = windows(await coinNow(coin));
  const round = timelock.bellRound(commitEnds);
  const [a, b] = await Promise.all([seal(ann, coin, 25, 40_000n), seal(ben, coin, 15, 20_000n)]);
  const [ta, tb] = await Promise.all([timelock.lockBid(a, round), timelock.lockBid(b, round)]);

  // It takes a bidder's own locked bid and says which text it holds.
  expect(await keep(ann, coin, ta)).toMatchObject({ status: 200, json: { kept: timelock.textHash(ta) } });
  // Nonsense, a bid locked to another moment, and somebody who has no bid are refused.
  expect((await keep(ben, coin, "amount 15, up to 0.002")).status).toBe(400);
  expect((await keep(ben, coin, await timelock.lockBid(b, round - 1))).status).toBe(400);
  expect((await keep(eve, coin, ta)).status).toBe(409);
  // Ben first sends somebody else's text, which would never open his bid. His own second one takes its place.
  expect((await keep(ben, coin, ta)).status).toBe(200);
  expect((await keep(ben, coin, tb)).json.kept).toBe(timelock.textHash(tb));
  expect(await (await fetch(`${api.base}/api/bids/${coin}/${ben.publicKey()}`)).json()).toEqual({ kept: timelock.textHash(tb) });

  // What lies on the disk names coin, wallet, times and the locked text, and nothing about the bid.
  const lying = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, unknown>[];
  expect(lying.map((h) => Object.keys(h).sort())).toEqual([["at", "bidder", "coin", "round", "text", "until"], ["at", "bidder", "coin", "round", "text", "until"]]);
  expect(readFileSync(FILE, "utf8")).not.toContain(Buffer.from(a.salt).toString("hex"));

  // The server goes down and comes up again with the bids still on its disk.
  await new Promise<void>((ok) => api.server.close(() => ok()));
  api = await load();
  api.bell.startBell();
  expect(await (await fetch(`${api.base}/api/bids/${coin}/${ann.publicKey()}`)).json()).toEqual({ kept: timelock.textHash(ta) });

  // One second before the bell drand has no signature for that round, and the newest one opens nothing.
  await wait(timelock.bellTime(commitEnds) * 1000 - 1000 - Date.now());
  const newest = await drand.fetchRound("latest");
  expect(newest.round).toBeLessThan(round);
  await expect(timelock.openLocked(ta, { ...newest, round })).rejects.toThrow();
  await expect(drand.fetchRound(round)).rejects.toThrow();
  expect((await bidBook(await coinNow(coin))).every((x) => !x.revealed)).toBe(true);

  // Then both are open, with the very numbers that were sealed, and nobody but the server was there.
  await vi.waitFor(async () => expect((await bidOf(coin, ann.publicKey()))?.revealed && (await bidOf(coin, ben.publicKey()))?.revealed).toBe(true), { timeout: 45_000, interval: 1500 });
  expect(await bidOf(coin, ann.publicKey())).toMatchObject({ amount: 25, max_price: 40_000n });
  expect(await bidOf(coin, ben.publicKey())).toMatchObject({ amount: 15, max_price: 20_000n });
  await vi.waitFor(() => expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual([]), { timeout: 10_000 });
}, 200_000);
