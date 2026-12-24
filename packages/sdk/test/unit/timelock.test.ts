import { describe, expect, it } from "vitest";
import { drand, timelock } from "../../src/index.js";

/** Two rounds drand published long ago, as its network gives them out. */
const R1000 = { round: 1000, randomness: "fe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd", signature: "b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39" };
const R1001 = { round: 1001, randomness: "b0a591ad1b9002cfc372ac6e30abd3da8d3088d4caae026961743474fb94235f", signature: "b33bf3667cbd5a82de3a24b4e0e9fe5513cc1a0e840368c6e31f5fcfa79bea03f73896b25883abf2853d10337fb8fa41" };
const bid = (amount: number, maxPrice: bigint, fill = 9) => ({ amount, maxPrice, salt: new Uint8Array(32).fill(fill) });

describe("a bid locked to a drand round", () => {
  it("opens to the same amount, price and secret with that round's signature", async () => {
    expect(drand.verifyRound(R1000)).toBe(true);
    const b = bid(60, (1n << 70n) + 40_000n);
    const text = await timelock.lockBid(b, 1000);
    expect(timelock.lockedTo(text)).toBe(1000);
    expect(await timelock.openLocked(text, R1000)).toEqual(b);
  });
  it("opens with no other round's signature, and not once it was changed", async () => {
    const text = await timelock.lockBid(bid(60, 40_000n), 1000);
    await expect(timelock.openLocked(text, R1001)).rejects.toThrow("another round");
    await expect(timelock.openLocked(text, { ...R1001, round: 1000 })).rejects.toThrow();
    const lines = text.split("\n"), at = lines.length - 3;
    lines[at] = (lines[at]![0] === "A" ? "B" : "A") + lines[at]!.slice(1);
    await expect(timelock.openLocked(lines.join("\n"), R1000)).rejects.toThrow();
  });
  it("looks the same whatever was bid: the same length, and never the same text twice", async () => {
    const [a, b, c] = await Promise.all([timelock.lockBid(bid(1, 1n), 1000), timelock.lockBid(bid(200, 9_999_999_999n), 1000), timelock.lockBid(bid(1, 1n), 1000)]);
    expect([b.length, c.length]).toEqual([a.length, a.length]);
    expect(c).not.toBe(a);
  });
  it("takes nothing for a locked bid that isn't one", async () => {
    const text = await timelock.lockBid(bid(1, 1n), 1000);
    for (const x of ["", "60 coins at 0.004", text.slice(0, -40), `x${text}`]) expect(timelock.lockedTo(x)).toBeNull();
  });
});

describe("the bell", () => {
  it("rings 3 to 6 seconds after bidding ends, never earlier", () => {
    for (let end = 1_798_124_700; end < 1_798_124_712; end++) {
      const after = timelock.bellTime(end) - end;
      expect(after).toBeGreaterThan(3);
      expect(after).toBeLessThanOrEqual(6);
    }
  });
});
