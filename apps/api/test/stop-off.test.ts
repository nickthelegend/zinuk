/** The switch for the sample startups, without testnet: off opens nothing, and forgets nothing. */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";

const DATA = mkdtempSync(join(tmpdir(), "zinuk-stop-off-test-")), FILE = join(DATA, "stop.json");
Object.assign(process.env, { ZINUK_DATA: DATA, ZINUK_HOUSE_SECRET: "7".repeat(64), ZINUK_STOP: "off" });

it("ZINUK_STOP=off refuses new ones in a sentence and keeps the tokens and the ones there were", async () => {
  const visitor = Keypair.random().publicKey();
  const kept = JSON.stringify({ tokens: [{ sac: "C", code: "FERRY", founder: 0 }], runs: [{ id: 7, visitor, founder: 0, pair: 0, startedAt: 1, steps: [], done: true }] });
  writeFileSync(FILE, kept);
  const { openStop, startStop, stopInfo, stopRun } = await import("../src/stop.ts");
  startStop();
  await expect(openStop(visitor)).rejects.toMatchObject({ status: 503, message: "Our founders are taking a break. Try again later." });
  expect(stopInfo()).toEqual({ state: "off", tokens: 1, live: 0 });
  expect(stopRun(7)).toMatchObject({ visitor });
  expect(readFileSync(FILE, "utf8")).toBe(kept);
});
