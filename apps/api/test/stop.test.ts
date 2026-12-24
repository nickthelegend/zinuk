/**
 * A startup you can stop, from start to end on testnet, as somebody who has
 * just made a wallet: 2 USDC in, the founder claims a step that isn't done, one
 * vote stops it, and the 2 USDC are back. The founder and the other two
 * investors are the server's own accounts and act by themselves.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { balances, buyUsdc, checkRaise, commitPrivate, friendbot, getRaise, investors, keypairSigner, position, refundVetoed, revealPrivate, sealTicket, toUnits, veto } from "@zinuk/sdk";

process.env.ZINUK_DATA = mkdtempSync(join(tmpdir(), "zinuk-stop-test-"));
process.env.ZINUK_HOUSE_SECRET = randomBytes(32).toString("hex");
const { EXCUSE, openStop, startStop, stopAccounts, stopInfo, stopRun } = await import("../src/stop.ts");
const me = Keypair.random(), signer = keypairSigner(me), two = toUnits("2");
const usdc = async () => toUnits((await balances(me.publicKey())).usdc ?? "0");

beforeAll(async () => {
  startStop();
  await friendbot(me.publicKey());
  await buyUsdc(me, "5");
  await vi.waitFor(() => expect(stopInfo()).toMatchObject({ state: "ready", tokens: 3 }), { timeout: 150_000, interval: 1000 });
}, 200_000);

it("2 USDC in, a step claimed that isn't done, stopped by one vote, 2 USDC back", async () => {
  const had = await usdc(), start = Date.now(), secs = () => ((Date.now() - start) / 1000).toFixed(1), times: string[] = [];
  const { id } = await openStop(me.publicKey());
  times.push(`open ${secs()}`);
  const raise = async () => (await getRaise(id))!;
  const first = await raise();
  // It says whose it is, and passes the check every raise has to pass before the page lets anybody pay in.
  expect(first.params.name).toMatch(/\(Zinuk sample\)$/);
  expect(first.params.demo).toBe(true);
  expect(stopAccounts().map((a) => a.address)).toContain(first.founder);
  expect((await checkRaise(first)).problems).toEqual([]);
  const bid = sealTicket(me.publicKey(), two);
  await commitPrivate(signer, id, bid.commitment, two);
  times.push(`in ${secs()}`);
  expect(had - (await usdc())).toBe(two);
  await vi.waitFor(() => expect(Date.now() / 1000).toBeGreaterThan(Number(first.params.private_end) + 5), { timeout: 60_000, interval: 500 });
  await revealPrivate(signer, id, me.publicKey(), two, bid.salt);
  times.push(`opened ${secs()}`);

  // From here on the server's accounts do it all: two small investors, the draw, and a founder who asks for the first half.
  await vi.waitFor(async () => expect((await raise()).milestones[0]!.claimed_at).toBeGreaterThan(0n), { timeout: 120_000, interval: 1500 });
  times.push(`claimed ${secs()}`);
  const asked = await raise();
  expect(asked.status).toBe(1);
  expect(asked.milestones[0]!.evidence).toBe(EXCUSE);
  expect(await investors(id)).toHaveLength(3);
  const mine = await position(id, me.publicKey());
  expect(mine.saft * 10n).toBeGreaterThan(asked.saft_total * 8n);
  expect(mine.saft).toBeLessThan(asked.saft_total);

  expect((await veto(signer, id, 0)).result).toBe(true);
  times.push(`stopped ${secs()}`);
  await refundVetoed(signer, id);
  times.push(`back ${secs()}`);
  expect(await usdc()).toBe(had);
  expect(Date.now() - start).toBeLessThan(180_000);

  // Nothing went to the founder, and our investors have taken theirs.
  expect((await raise()).released).toBe(0n);
  await vi.waitFor(() => expect(stopRun(id)!.steps.filter((s) => s.kind === "refund")).toHaveLength(2), { timeout: 60_000, interval: 1000 });
  expect(stopRun(id)!.steps.map((s) => s.kind)).toEqual(["open", "invest", "invest", "draw", "claim", "stopped", "refund", "refund"]);
  expect(JSON.parse(readFileSync(join(process.env.ZINUK_DATA!, "stop.json"), "utf8")).runs[0]).toMatchObject({ id, done: true });
  console.log(times.join(", "));
}, 260_000);
