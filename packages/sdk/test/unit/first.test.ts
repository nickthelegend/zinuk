import { describe, expect, it } from "vitest";
import { buyEach, curve, fromYou, sellEach, type CoinView } from "../../src/index.js";

/** The coins of the live factory: 0.001 USDC at the bottom, 800 coins on the curve. */
const C = { base_price: 10_000n, curve_units: 800 } as CoinView["config"];
const x = (times: number) => BigInt(Math.round(10_000 * times));

describe("the bot that is first", () => {
  it("makes what the curve says: buys at the bottom, sells right behind you", () => {
    const { bot, you, gain } = fromYou(C, { amount: 20, maxPrice: x(50) }, { amount: 60, maxPrice: x(50) });
    expect([bot, you]).toEqual([20, 60]);
    const paid = curve.rangeCost(10_000n, 800n, 0n, 20n, true)!, got = curve.rangeCost(10_000n, 800n, 60n, 20n, false)!;
    expect(gain).toBe(got - got / 100n - paid - paid / 100n);
    expect(gain).toBeGreaterThan(0n);
  });
  it("says which part of your money that is: the gain over what you pay along the curve, with the fee", () => {
    const { gain, share } = fromYou(C, { amount: 20, maxPrice: x(50) }, { amount: 60, maxPrice: x(50) });
    const yours = curve.rangeCost(10_000n, 800n, 20n, 60n, true)!;
    expect(share).toBeCloseTo(Number(gain) / Number(yours + yours / 100n), 12);
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(1);
    expect(fromYou(C, { amount: 80, maxPrice: x(6) }, { amount: 60, maxPrice: x(1) }).share).toBe(0);
  });
  it("never lets anybody pay more than they wrote on their bid", () => {
    const top = x(3);
    const { bot, you } = fromYou(C, { amount: 90, maxPrice: x(2) }, { amount: 90, maxPrice: top });
    const at = (sold: number) => curve.rangeCost(10_000n, 800n, BigInt(sold), 1n, true)!;
    expect(at(bot - 1)).toBeLessThanOrEqual(x(2));
    expect(at(bot)).toBeGreaterThan(x(2));
    expect(at(bot + you - 1)).toBeLessThanOrEqual(top);
    expect(at(bot + you)).toBeGreaterThan(top);
  });
  it("makes nothing from somebody whose price it has already passed, and more from a larger order", () => {
    expect(fromYou(C, { amount: 80, maxPrice: x(6) }, { amount: 60, maxPrice: x(1) })).toMatchObject({ you: 0, gain: 0n });
    const bot = { amount: 40, maxPrice: x(3) };
    expect(fromYou(C, bot, { amount: 60, maxPrice: x(6) }).gain).toBeGreaterThan(fromYou(C, bot, { amount: 20, maxPrice: x(6) }).gain);
  });
});

describe("the price you really pay", () => {
  // A practice coin as testnet had it on Dec 24: 182 coins out, 2 of them from the curve.
  const c = { config: C, state: { curve_base: 35_000n, curve_sold: 2, floor_vault: 3_237_251n, supply: 182n } } as unknown as CoinView;
  it("has the curve, the floor's part and the fee in it", () => {
    const q = curve.buyTotal(35_000n, 800n, 2n, 5n, 3_237_251n, 182n)!;
    expect(buyEach(c, 5) * 5n - q.total).toBeLessThan(5n);
    expect(buyEach(c)).toBeGreaterThan(curve.spot(35_000n, 800n, 2n));
  });
  it("is more than the same coin brings back, which is never under the floor less 1%", () => {
    expect(sellEach(c)).toBeLessThan(buyEach(c));
    expect(sellEach(c, 100)).toBe(curve.redeemPayout(3_237_251n, 182n, 100n) / 100n);
  });
});
