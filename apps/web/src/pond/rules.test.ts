import { describe, expect, it } from "vitest";
import { ladder, type Bid } from "@zinuk/sdk";
import {
  BEAT, beatAt, catchAt, coinAt, damp, FINISHED, headingAt, heightOf, hold, HOLD_SECS, ladderPlaces, leapAt, nudge, OPEN_HOLD, PLOT, priceAt, scaleFor, sealedPlaces, standAt, standClear, ticksFor, waterAt, waveAt, widthOf, type Hold,
} from "./rules";
import { tooLate } from "./view";

const BASE = 10_000n;
const bid = (bidder: string, amount: number, times: number): Bid => ({
  bidder, commitment: Buffer.alloc(32), escrow: 10_000_000n, amount, max_price: BigInt(Math.round(times * 10_000)), revealed: true, allocated: 0, refund: 0n, claimed: false,
});
// Three openings that settled on testnet: PAPERBOA-ZEH, E2EYJVTSH and BUSWINDO-3UD.
const REAL: [string, Bid[], bigint][] = [
  ["PAPERBOA-ZEH", [bid("a", 85, 6.2), bid("b", 60, 6), bid("c", 85, 4.5), bid("d", 85, 3.4), bid("e", 45, 2.1)], 45_000n],
  ["E2EYJVTSH", [bid("a", 90, 6.1), bid("b", 90, 4), bid("c", 65, 3.3), bid("d", 85, 2.5)], 33_000n],
  ["BUSWINDO-3UD", [bid("a", 90, 6.2), bid("b", 60, 6), bid("c", 80, 4.8), bid("d", 95, 4.7), bid("e", 70, 4)], 48_000n],
];

describe("price and height", () => {
  const s = scaleFor(BASE, []);
  it("puts the lowest bid at the still water and 0 on the floor", () => {
    expect(heightOf(0n, s)).toBe(0);
    expect(heightOf(BASE, s)).toBeCloseTo(PLOT / 8);
  });
  it("reads back the price it was given, on every notch", () => {
    for (let p = BASE; p <= 80_000n; p += 1_000n) expect(priceAt(heightOf(p, s), s, BASE)).toBe(p);
  });
  it("never goes under the lowest bid", () => {
    expect(priceAt(-4, s, BASE)).toBe(BASE);
    expect(nudge(BASE, -3, BASE)).toBe(BASE);
    expect(nudge(BASE, 5, BASE)).toBe(15_000n);
  });
  it("makes room for a higher price without moving 0", () => {
    const wide = scaleFor(BASE, [200_000n]);
    expect(wide.top).toBeGreaterThan(200_000);
    expect(heightOf(200_000n, wide)).toBeLessThan(PLOT);
  });
});

it("prints a few round prices beside the pond", () => {
  expect(ticksFor(scaleFor(BASE, []))).toEqual([20_000, 40_000, 60_000]);
  for (const top of [62_000n, 90_000n, 143_000n, 300_000n, 4_000_000n]) {
    const s = scaleFor(BASE, [top]);
    const t = ticksFor(s);
    expect(t.length).toBeGreaterThanOrEqual(3);
    expect(t.length).toBeLessThanOrEqual(5);
    expect(t.at(-1)!).toBeLessThan(s.top);
  }
});

describe("holding to seal", () => {
  const run = (hz: number, secs: number, from: Hold = OPEN_HOLD, pressed = true) => {
    let h = from;
    let fired = 0;
    for (let i = 0; i < Math.round(hz * secs); i++) {
      const next = hold(h, pressed, 1 / hz);
      if (next.done && !h.done) fired++;
      h = next;
    }
    return { h, fired };
  };
  it("closes after the same time at 30, 60 and 144 frames", () => {
    for (const hz of [30, 60, 144]) {
      expect(run(hz, HOLD_SECS - 0.05).h.done).toBe(false);
      expect(run(hz, HOLD_SECS + 0.04).h.done).toBe(true);
    }
  });
  it("sends once, however long it is held", () => expect(run(60, 6).fired).toBe(1));
  it("opens again when let go early, and sends nothing", () => {
    const half = run(60, HOLD_SECS / 2).h;
    const { h, fired } = run(60, 1.5, half, false);
    expect(h.p).toBe(0);
    expect(fired).toBe(0);
  });
});

describe("where the buds stand", () => {
  it("gives every sealed bud but yours the same width, with yours in the middle", () => {
    const p = sealedPlaces(5, 3, 10, 1.7, 1.2);
    expect(p[3]!.x).toBeCloseTo(0);
    expect(p[3]!.w).toBeCloseTo(1.7);
    expect(new Set(p.filter((_, i) => i !== 3).map((q) => q.w)).size).toBe(1);
    const xs = p.map((q) => q.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(2);
  });
  it("moves the others aside for a big bid, and keeps them all in the pond", () => {
    for (const n of [1, 2, 3, 4, 5, 9, 64]) for (let mine = -1; mine < n; mine++) {
      const p = sealedPlaces(n, mine, 10, 4, 1.2);
      expect(p.filter(Boolean)).toHaveLength(n);
      const row = [...p].sort((a, b) => a.x - b.x);
      for (let i = 1; i < n; i++) expect(row[i]!.x - row[i]!.w / 2).toBeGreaterThanOrEqual(row[i - 1]!.x + row[i - 1]!.w / 2 - 1e-9);
      expect(row[0]!.x - row[0]!.w / 2).toBeGreaterThanOrEqual(-5 - 1e-9);
      expect(row[n - 1]!.x + row[n - 1]!.w / 2).toBeLessThanOrEqual(5 + 1e-9);
      if (mine >= 0) expect(p[mine]!.w).toBeCloseTo(4);
    }
  });
  it.each(REAL)("%s: widths follow the amounts and nothing overlaps or leaves the pond", (_, bids) => {
    const l = ladder(bids, 200);
    const p = ladderPlaces(l, 10);
    l.rows.forEach((r, i) => expect(p[i]!.w / r.amount).toBeCloseTo(p[0]!.w / l.rows[0]!.amount));
    for (let i = 1; i < p.length; i++) expect(p[i]!.x - p[i]!.w / 2).toBeGreaterThanOrEqual(p[i - 1]!.x + p[i - 1]!.w / 2 - 1e-9);
    expect(p[0]!.x - p[0]!.w / 2).toBeGreaterThanOrEqual(-5 - 1e-9);
    expect(p.at(-1)!.x + p.at(-1)!.w / 2).toBeLessThanOrEqual(5 + 1e-9);
  });
  it("grows with the amount", () => expect(widthOf(100, 200, 10)).toBeCloseTo(2 * widthOf(50, 200, 10)));
});

describe("the opening", () => {
  it("moves forward only, and the water never passes the one price", () => {
    let last = beatAt(0);
    for (let t = 0; t <= BEAT.end + 1 / 60; t += 1 / 60) {
      const b = beatAt(t);
      for (const k of ["open", "stand", "water", "bloom", "leap"] as const) {
        expect(b[k]).toBeGreaterThanOrEqual(last[k]);
        expect(b[k]).toBeLessThanOrEqual(1);
      }
      last = b;
    }
    expect({ ...last, landed: 0 }).toEqual({ ...FINISHED, landed: 0 });
    expect(beatAt(BEAT.stop).water).toBe(1);
  });
  it.each(REAL)("%s: the water stops at the price the contract settled on", (_, bids, onePrice) => {
    const l = ladder(bids, 200);
    expect(l.price).toBe(onePrice);
    const s = scaleFor(BASE, bids.map((b) => b.max_price));
    expect(waterAt(beatAt(0), s, l.price)).toBeCloseTo(heightOf(BASE, s));
    expect(waterAt(FINISHED, s, l.price)).toBeCloseTo(heightOf(onePrice, s));
  });
  it.each(REAL)("%s: winners bloom at or above the water, the rest sleep under it", (_, bids) => {
    const l = ladder(bids, 200);
    const s = scaleFor(BASE, bids.map((b) => b.max_price));
    const level = waterAt(FINISHED, s, l.price);
    for (const r of l.rows) {
      const st = standAt(FINISHED, r, s, level, 0.8);
      if (r.won > 0) {
        expect(st.y).toBeGreaterThanOrEqual(level - 1e-9);
        expect(st.open).toBe(1);
      } else {
        expect(st.y + 0.8).toBeLessThan(level);
        expect(st.asleep).toBe(true);
      }
    }
  });
  it("sinks a bid at the one price that came too late to get coins", () => {
    const l = ladder([bid("a", 200, 3), bid("b", 50, 3)], 200);
    const s = scaleFor(BASE, [30_000n]);
    const level = waterAt(FINISHED, s, l.price);
    expect(l.rows[1]!.won).toBe(0);
    expect(standAt(FINISHED, l.rows[1]!, s, level, 0.8).asleep).toBe(true);
  });
  it("keeps the still water when nobody won", () => {
    const s = scaleFor(BASE, []);
    expect(waterAt(FINISHED, s, 0n)).toBeCloseTo(heightOf(BASE, s));
  });
  it("opens nobody before the water has passed them", () => {
    const l = ladder(REAL[0]![1], 200);
    const s = scaleFor(BASE, REAL[0]![1].map((b) => b.max_price));
    const b = beatAt(BEAT.rise);
    for (const r of l.rows) expect(standAt(b, r, s, waterAt(b, s, l.price), 0.8).asleep).toBe(false);
  });
});

describe("motion", () => {
  it("eases the same distance in a second at any frame rate", () => {
    const run = (hz: number) => Array.from({ length: hz }).reduce<number>((v) => damp(v, 10, 4, 1 / hz), 0);
    expect(run(30)).toBeCloseTo(run(144), 6);
  });
  it("takes the frog from one pad to the other, highest in the middle", () => {
    const arc = { from: 8, to: -8, high: 5, grow: 1.6 };
    expect(leapAt(0, arc)).toMatchObject({ x: 8, y: 0, size: 1 });
    expect(leapAt(0.5, arc).y).toBeCloseTo(5);
    expect(leapAt(0.5, arc).size).toBeCloseTo(1.6);
    expect(leapAt(1, arc).x).toBeCloseTo(-8);
    expect(leapAt(1, arc).y).toBeCloseTo(0);
    expect(headingAt(0.02, arc)).toBeGreaterThan(0.5);
    expect(headingAt(0.98, arc)).toBeLessThan(-0.5);
  });
  it("drops each coin from the frog into the flower", () => {
    const arc = { from: 8, to: -8, high: 5, grow: 1.6 };
    const lands = catchAt(-3, arc);
    expect(lands).toBeGreaterThan(BEAT.leap);
    expect(lands).toBeLessThan(BEAT.land);
    expect(coinAt(BEAT.leap, 0, -3, 1, arc)).toBeNull();
    const last = coinAt(lands - 0.005, 0, -3, 1, arc)!;
    expect(last.x).toBeCloseTo(-3, 0);
    expect(last.y).toBeCloseTo(1, 0);
    expect(coinAt(BEAT.end, 13, -3, 1, arc)).toBeNull();
  });
  it("flattens the water for the price line", () => expect(waveAt(3, 1, 7, 1)).toBeCloseTo(0));
});

describe("your price stands clear of the others", () => {
  const me = { x: 100, y: 200, w: 70, h: 30 };
  it("stays where it is when nothing is near", () => {
    expect(standClear(me, [], -1)).toBe(200);
    expect(standClear(me, [{ x: 200, y: 200, w: 40, h: 17 }, { x: 110, y: 260, w: 40, h: 17 }], -1)).toBe(200);
  });
  it("moves up above a neighbour, and above the next one it would meet there", () => {
    expect(standClear(me, [{ x: 160, y: 205, w: 40, h: 17 }], -1)).toBe(170);
    expect(standClear(me, [{ x: 160, y: 205, w: 40, h: 17 }, { x: 60, y: 172, w: 50, h: 17 }], -1)).toBe(137);
  });
  it("moves down when it hangs under the water", () => {
    expect(standClear(me, [{ x: 160, y: 205, w: 40, h: 33 }], 1)).toBe(243);
  });
});

describe("two bids at the same price", () => {
  it("the later one of them, when it won nothing, is told apart in words", () => {
    // A real launch of Dec 24: 200 coins, and two bids at 0.0055.
    const l = ladder([bid("a", 60, 1.9), bid("b", 95, 5.5), bid("c", 60, 6), bid("d", 50, 5.7), bid("e", 55, 5.5)], 200);
    expect(l.price).toBe(55_000n);
    expect(l.rows.filter((r) => tooLate(r, l)).map((r) => r.bidder)).toEqual(["e"]);
  });
});
