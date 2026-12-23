import { describe, expect, it } from "vitest";
import { curve } from "@zinuk/sdk";
import type { MarketEvent } from "./api";
import { dayMove, priceSteps, timeline } from "./history";

const c = { config: { curve_units: 800 }, state: { curve_base: 20_000n } } as unknown as Parameters<typeof priceSteps>[0];
const ev = (n: number, kind: MarketEvent["kind"], quantity?: string): MarketEvent => ({ id: String(n).padStart(4, "0"), coin: "C", kind, quantity, at: new Date(1_800_000_000_000 + n * 1000).toISOString(), txHash: "" });

describe("the price over time", () => {
  it("follows the coin's own curve through every buy and sale, in order", () => {
    const s = priceSteps(c, [ev(4, "sell", "5"), ev(1, "settle"), ev(2, "buy", "20"), ev(3, "redeem", "10"), ev(5, "commit")]);
    expect(s.map((x) => x.kind)).toEqual(["open", "buy", "sell"]);
    expect(s.map((x) => x.price)).toEqual([0n, 20n, 15n].map((n) => Number(curve.spot(20_000n, 800n, n))));
    expect(s[1]!.price).toBeGreaterThan(s[2]!.price);
  });
  it("keeps the order and the spacing of trades, and cuts only the long pauses", () => {
    const s = 1000, day = 86_400_000;
    const t = timeline([0, 20 * s, 30 * s, 40 * s, day, day + 10 * s], 6 * day);
    expect(t.cuts).toEqual([3, 5]);
    expect([...t.at].sort((a, b) => a - b)).toEqual(t.at);
    expect(t.at[0]).toBe(0);
    expect(t.at[1]! - t.at[0]!).toBeCloseTo(2 * (t.at[2]! - t.at[1]!));
    expect(t.at.at(-1)).toBeLessThan(0.8);
  });
  it("says nothing rather than something wrong when an event is missing", () => {
    expect(priceSteps(c, [ev(1, "settle"), ev(2, "sell", "5")])).toEqual([]);
  });
  it("tells the last day's move from its trades, and nothing without one", () => {
    const h = 3_600_000, now = 100 * h, at = (hours: number, price: number, kind: "open" | "buy" = "buy") => ({ at: hours * h, price, kind, quantity: 1 });
    expect(dayMove([at(10, 100, "open"), at(20, 200), at(90, 300)], now)).toBeCloseTo(0.5);
    expect(dayMove([at(80, 100, "open"), at(90, 110)], now)).toBeCloseTo(0.1);
    expect(dayMove([at(10, 100, "open"), at(20, 200)], now)).toBeNull();
    expect(dayMove([at(99, 100, "open")], now)).toBeNull();
    expect(dayMove([], now)).toBeNull();
  });
});
