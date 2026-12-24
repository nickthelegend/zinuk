import { describe, expect, it } from "vitest";
import { buyTotal, curvePoints, floorOf, rangeCost, spot } from "../../src/curve.js";
import { ladder, unopenedBack } from "../../src/opening.js";
import { coinKind, isTestRaise, practiceSlug } from "../../src/labels.js";
import { phaseAt } from "../../src/views.js";
import { whenOpen, type Bid, type CoinConfig, type CoinState } from "../../src/coin.js";
import { ZinukError } from "../../src/errors.js";

const LOT = 1_000_000n;
const bid = (bidder: string, amount: number, max_price: bigint, escrow: bigint, revealed = true): Bid => ({
  bidder, commitment: Buffer.alloc(32), escrow, amount, max_price, revealed, allocated: 0, refund: 0n, claimed: false,
});

describe("curve maths", () => {
  // The numbers in contracts/coin/src/curve.rs::matches_the_near_edition_exactly.
  it("gives the same prices as the Rust contract", () => {
    const base = 100_000_000_000_000_000_000n;
    expect(rangeCost(base, 800n, 0n, 1n, true)).toBe(101852896845351800139n);
    expect(rangeCost(base, 800n, 100n, 25n, true)).toBe(18539463988387537570164n);
    expect(rangeCost(base, 800n, 799n, 1n, true)).toBe(9991663140311081779785n);
    expect(rangeCost(10_000n, 800n, 790n, 11n, true)).toBeNull();
  });
  it("puts as much of a buy into the floor as the new coins could take out, and never less than 20%", () => {
    const [base, sold, n] = [10_000n, 100n, 25n];
    const gross = rangeCost(base, 800n, sold, n, true)!;
    // A thin floor: the 20% rule. No coins out yet: the same.
    expect(buyTotal(base, 800n, sold, n, 0n, 200n)).toEqual({ gross, floor: gross / 5n, fee: gross / 100n, total: gross + gross / 5n + gross / 100n });
    expect(buyTotal(base, 800n, sold, n, 0n, 0n)!.floor).toBe(gross / 5n);
    // A rich one: 25 new coins beside 200 bring 25/200 of the vault, rounded up, so nobody's share shrinks.
    const vault = 40_000_001n, circulating = 200n;
    const b = buyTotal(base, 800n, sold, n, vault, circulating)!;
    expect(b.floor).toBe(5_000_001n);
    expect(floorOf(vault + b.floor, circulating + n)).toBeGreaterThanOrEqual(floorOf(vault, circulating));
    expect(buyTotal(base, 800n, 790n, 11n, vault, circulating)).toBeNull();
  });
  it("draws 17 rising corner points that end at the last coin", () => {
    const pts = curvePoints(10_000n, 800);
    expect(pts).toHaveLength(17);
    expect(pts[16]![0]).toBe(800);
    expect(pts.every(([, y], i) => i === 0 || y >= pts[i - 1]![1])).toBe(true);
    // What spot_price returns on testnet for a coin with base 10,000 and nothing sold (e.g. CLIP1M0F5).
    expect(spot(10_000n, 800n, 0n)).toBe(10_186n);
    expect(floorOf(0n, 0n)).toBe(0n);
  });
});

describe("the opening", () => {
  // The book in contracts/coin/src/test.rs::uniform_clearing_price_and_refunds, plus one bid that misses out.
  it("clears at one price, fills the last winner in part and refunds the rest", () => {
    const l = ladder([bid("a", 120, 500_000n, 10n * LOT), bid("b", 60, 400_000n, 3n * LOT), bid("c", 50, 300_000n, 2n * LOT), bid("d", 50, 200_000n, LOT)], 200);
    expect(l.price).toBe(300_000n);
    expect(l.sold).toBe(200);
    expect(l.rows.map((r) => [r.bidder, r.won, r.result])).toEqual([["a", 120, "won"], ["b", 60, "won"], ["c", 20, "part"], ["d", 0, "outbid"]]);
    expect(l.rows[0]!.back).toBe(10n * LOT - 120n * 300_000n);
    expect(l.rows[3]!.back).toBe(LOT);
    expect(l.rows.map((r) => [r.from, r.to])).toEqual([[0, 120], [120, 180], [180, 230], [230, 280]]);
  });
  it("breaks ties by commit order and leaves sealed bids out", () => {
    const l = ladder([bid("late", 0, 0n, LOT, false), bid("x", 150, 100_000n, 2n * LOT), bid("y", 150, 100_000n, 2n * LOT)], 200);
    expect(l.sealed).toBe(1);
    expect(l.rows.map((r) => [r.bidder, r.won])).toEqual([["x", 150], ["y", 50]]);
    expect(ladder([], 200).price).toBe(0n);
  });
  const view = (over: Partial<CoinState>) => ({ state: { opened_at: 1000n, bids: 2, revealed: 0, settled: false, ...over } as CoinState, config: { commit_secs: 60n, reveal_secs: 60n } as CoinConfig });
  it("follows the contract's phases", () => {
    expect(phaseAt(view({}), 1059)).toBe("bidding");
    expect(phaseAt(view({ revealed: 1 }), 1061)).toBe("revealing");
    expect(phaseAt(view({ revealed: 2 }), 1061)).toBe("settling");
    expect(phaseAt(view({}), 1120)).toBe("settling");
    expect(phaseAt(view({ settled: true }), 1061)).toBe("trading");
  });
  it("waits for the ledger to reach the window, and gives up on any other refusal", async () => {
    let n = 0;
    await expect(whenOpen(["RevealWindow"], async () => (n++ ? "ok" : Promise.reject(new ZinukError("RevealWindow", "early"))), 5000)).resolves.toBe("ok");
    await expect(whenOpen(["RevealWindow"], async () => Promise.reject(new ZinukError("HashMismatch", "wrong")), 5000)).rejects.toThrow("wrong");
  });
});

describe("a bid that never opened", () => {
  it("gets back all but 1% of what it locked, rounded like the coin does it", () => {
    expect(unopenedBack(3_000_000n)).toBe(2_970_000n);
    expect(unopenedBack(199n)).toBe(198n);
    expect(unopenedBack(99n)).toBe(99n);
  });
});

describe("labels", () => {
  it("tells test coins, practice openings and moments apart", () => {
    expect(coinKind({ slug: "E2EHCTOH" })).toBe("test");
    expect(coinKind({ slug: "CLIP1LWDJ", media_hash: "2d1534e70f85cbe73509f203df37a1353ed7cf8d35bd7b3ce59bde35e072b11c" })).toBe("test");
    expect(coinKind({ slug: "FULLMRB78", title: "E2E full house" })).toBe("test");
    expect(coinKind({ slug: "TOASTCAT", title: "The cat stole my toast" })).toBe("moment");
    expect(coinKind({ slug: practiceSlug("PAPERBOATS") })).toBe("practice");
    expect(practiceSlug("PAPERBOATS").length).toBeLessThanOrEqual(12);
    expect(isTestRaise("Juno e2e raise 3")).toBe(true);
    expect(isTestRaise("Noodle cart, second stall")).toBe(false);
  });
});
