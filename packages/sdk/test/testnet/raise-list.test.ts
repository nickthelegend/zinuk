/** The list of raises reads many at once. It has to say the same as asking the contract for each one. */
import { expect, it } from "vitest";
import { getRaise, getRaises, listRaises, isTestRaise, raiseCount, TESTNET } from "../../src/index.js";

it("many raises read at once are the same as each one asked for by itself", async () => {
  const n = await raiseCount();
  const all = await getRaises([...Array.from({ length: n }, (_, i) => i + 1), n + 1000]);
  expect(all.map((r) => r.id)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
  // Old ones don't change any more; the newest could be in the middle of something.
  for (const r of all.slice(0, 8)) expect(await getRaise(r.id)).toEqual(r);
  const listed = await listRaises(TESTNET, false);
  expect(listed.length).toBeGreaterThan(0);
  expect(listed.some((r) => isTestRaise(r.params.name, r.id))).toBe(false);
}, 60_000);
