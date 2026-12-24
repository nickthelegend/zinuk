/**
 * Two people who ask for something at the same moment, on testnet: two practice
 * launches and two startups to stop, each started by the server's own accounts.
 * Both take the next number of a contract, so one of two transactions in the
 * same ledger fails and is sent again. Neither person notices more than a few
 * seconds.
 */
import { randomBytes } from "node:crypto";
import { cpSync, mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { coinNow, getRaise, TESTNET, windows } from "@zinuk/sdk";

process.env.ZINUK_DATA = mkdtempSync(join(tmpdir(), "zinuk-at-once-test-"));
cpSync(fileURLToPath(new URL("../../../fixtures/api-seed", import.meta.url)), process.env.ZINUK_DATA, { recursive: true });
process.env.ZINUK_HOUSE_SECRET = randomBytes(32).toString("hex");
process.env.ZINUK_CASTS = "2";
const { houseInfo, prepareHouse } = await import("../src/house.ts");
const { startStop, stopInfo } = await import("../src/stop.ts");
const horizon = new Horizon.Server(TESTNET.horizonUrl);
let base = "", server: Server;

const post = async (path: string, body: object) => {
  const from = Date.now(), r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as { coin?: string; id?: number; txHash: string; error?: string }, secs: (Date.now() - from) / 1000 };
};
/** The transactions of whoever sent this one, from the first try to the one that landed: [ledger, in or not]. */
async function tries(hash: string): Promise<[number, boolean][]> {
  const t = await horizon.transactions().transaction(hash).call();
  const all = (await horizon.transactions().forAccount(t.source_account).includeFailed(true).order("desc").limit(50).call()).records.filter((x) => x.source_account === t.source_account);
  const own = all.slice(all.findIndex((x) => x.hash === hash)), before = own.findIndex((x, i) => i > 0 && x.successful);
  return own.slice(0, before < 0 ? undefined : before).reverse().map((x) => [x.ledger_attr, x.successful]);
}
async function bothGetTheirs(both: Awaited<ReturnType<typeof post>>[]) {
  expect(both.map((r) => r.json.error)).toEqual([undefined, undefined]);
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  const t = await Promise.all(both.map((r) => tries(r.json.txHash)));
  console.log(both.map((r, i) => `${r.json.coin ?? r.json.id} after ${r.secs.toFixed(1)} s, ${t[i]!.map(([l, ok]) => `${l} ${ok ? "in" : "too late"}`).join(", ")}, ${r.json.txHash}`).join("\n"));
  // They met: the same ledger saw a try of each, and one was too late.
  expect(t[0]!.some(([l]) => t[1]!.some(([m]) => l === m))).toBe(true);
  expect(t.map((x) => x.filter(([, ok]) => !ok).length).sort()).toEqual([0, 1]);
}

beforeAll(async () => {
  ({ server } = await import("../src/server.ts"));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await prepareHouse();
  startStop();
  // Both casts have their money and their label, and the founders their tokens.
  const second = houseInfo().accounts.slice(5, 10).map((a) => a.address);
  await vi.waitFor(async () => {
    for (const a of second) { const acc = await horizon.loadAccount(a); expect(acc.balances.length).toBeGreaterThan(1); expect(Object.keys(acc.data_attr).length).toBeGreaterThan(0); }
    expect(stopInfo()).toMatchObject({ state: "ready", tokens: 3 });
  }, { timeout: 200_000, interval: 2000 });
  await new Promise((r) => setTimeout(r, 6000));
}, 240_000);
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

it("two practice launches at once: both people get one, with the whole minute", async () => {
  const { moments } = (await (await fetch(`${base}/api/moments`)).json()) as { moments: { id: string; waiting?: boolean }[] };
  const free = moments.filter((m) => !m.waiting);
  const both = await Promise.all([0, 1].map((i) => post("/api/house/open", { moment: free[i]!.id })));
  await bothGetTheirs(both);
  for (const r of both) {
    const v = await coinNow(r.json.coin!), sent = Date.parse((await horizon.transactions().transaction(r.json.txHash).call()).created_at) / 1000;
    expect(windows(v).commitEnds - sent).toBeGreaterThanOrEqual(60);
  }
}, 120_000);

it("two startups to stop at once: both people get one, and the later one isn't shorter", async () => {
  const both = await Promise.all([0, 1].map(() => post("/api/stop", { wallet: Keypair.random().publicKey() })));
  await bothGetTheirs(both);
  for (const r of both) {
    const raise = (await getRaise(r.json.id!))!, sent = Date.parse((await horizon.transactions().transaction(r.json.txHash).call()).created_at) / 1000;
    expect(Number(raise.params.private_end) - sent).toBeGreaterThanOrEqual(22);
  }
}, 120_000);
