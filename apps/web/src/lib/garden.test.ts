import { describe, expect, it } from "vitest";
import { plantOf, speciesOf } from "./garden";

const base = { id: "CABC", settled: true, held: 0n, spot: 50_000n, bid: true, revealing: false };
describe("the garden", () => {
  it("shows a sealed bid as a closed bud, and asks once it can be opened", () => {
    expect(plantOf({ ...base, settled: false })).toMatchObject({ kind: "bud", art: "bud-closed", says: "Sealed" });
    expect(plantOf({ ...base, settled: false, revealing: true })).toMatchObject({ kind: "ask", says: "Open it" });
  });
  it("shows nothing for a launch you didn't join", () => {
    expect(plantOf({ ...base, settled: false, bid: false })).toBeNull();
    expect(plantOf(base)).toBeNull();
  });
  it("puts what waits for you first: coins to collect, then money to take back", () => {
    const won = plantOf({ ...base, end: { allocated: 60, refund: 5n, claimed: false } })!;
    const sunk = plantOf({ ...base, end: { allocated: 0, refund: 5n, claimed: false } })!;
    expect([won.kind, won.says, sunk.kind]).toEqual(["won", "Collect 60", "sunk"]);
    expect(won.rank).toBeLessThan(sunk.rank);
  });
  it("grows a coin you hold into the same plant every time, worth its price", () => {
    const p = plantOf({ ...base, held: 60n, end: { allocated: 60, refund: 5n, claimed: true } })!;
    expect(p).toMatchObject({ kind: "grown", worth: 3_000_000n, says: "0.30 USDC" });
    expect(p.art).toBe(speciesOf("CABC"));
  });
});
