import { describe, expect, it } from "vitest";
import { ladder, type Bid } from "@juno/sdk";
import { cameraFor, FRONT, heightAt, headOf, PondEngine, project, type BudView, type PondView, type PondEvent } from "./engine";
import { heightOf, HOLD_SECS, PLOT } from "./rules";

const BASE = 10_000n;
const bid = (bidder: string, amount: number, price: bigint, revealed: boolean): Bid => ({ bidder, commitment: Buffer.alloc(32), escrow: 10_000_000n, amount: revealed ? amount : 0, max_price: revealed ? price : 0n, revealed, allocated: 0, refund: 0n, claimed: false });
// PAPERBOA-ZEH on testnet; "b" is the person at the screen.
const ASKED: [string, number, bigint][] = [["a", 85, 62_000n], ["b", 60, 60_000n], ["c", 85, 45_000n], ["d", 85, 34_000n], ["e", 45, 21_000n]];
function view(stage: "draft" | "sealed" | "settled", n = 5): PondView {
  const settled = stage === "settled";
  const bids = ASKED.slice(0, n).filter(([id]) => stage !== "draft" || id !== "b").map(([id, amount, price]) => bid(id, amount, price, settled));
  const buds: BudView[] = ASKED.slice(0, n).map(([id, amount, price]) => ({
    id, name: id, me: id === "b", state: id === "b" && stage === "draft" ? "draft" : settled ? "opened" : "sealed",
    price: settled || id === "b" ? price : null, amount: settled || id === "b" ? amount : null,
  }));
  return { base: BASE, units: 200, settled, buds, ladder: ladder(bids, 200) };
}
const DRAFT = () => ({ price: 30_000n, amount: 60 });
const run = (e: PondEngine, secs: number, hz = 60) => { for (let i = 0; i < Math.round(secs * hz); i++) e.step(1 / hz); };

describe("the camera", () => {
  for (const [name, s] of [["phone", { w: 390, h: 760, top: 64, bottom: 230 }], ["desktop", { w: 1200, h: 900, top: 80, bottom: 150 }]] as const) {
    const c = cameraFor(s);
    it(`${name}: every price fits between the bar and the controls`, () => {
      const floor = project(c, 0, 0)[1], top = project(c, 0, PLOT)[1];
      expect(floor).toBeLessThan(s.h - s.bottom);
      expect(floor).toBeGreaterThan(s.h - s.bottom - 60);
      expect(top).toBeGreaterThan(s.top + 20);
    });
    it(`${name}: a pixel row reads back the height it was drawn at`, () => {
      for (const y of [0, 1.3, 3.6, PLOT]) expect(heightAt(c, project(c, 0, y)[1])).toBeCloseTo(y, 6);
    });
    it(`${name}: the row of buds stays inside the picture`, () => {
      expect(project(c, -c.span / 2, 3, FRONT)[0]).toBeGreaterThanOrEqual(0);
      expect(project(c, c.span / 2, 3, FRONT)[0]).toBeLessThanOrEqual(s.w);
    });
  }
});

describe("the pond while bids are sealed", () => {
  it("shows nothing about a stranger's bid but that it is there", () => {
    const e = new PondEngine(view("draft"), DRAFT());
    run(e, 1);
    const others = e.frame.buds.filter((b) => !b.me);
    expect(new Set(others.map((b) => b.w.toFixed(6))).size).toBe(1);
    for (const b of others) expect(b.y).toBeCloseTo(e.frame.level, 3);
  });
  it("stands your bud at your price, and follows it", () => {
    const e = new PondEngine(view("draft"), DRAFT());
    e.draft.price = 55_000n;
    run(e, 1);
    const me = e.frame.buds.find((b) => b.me)!;
    expect(me.y).toBeCloseTo(heightOf(55_000n, e.frame.scale), 2);
  });
  it("closes once when held, says so once, and springs back after a refusal", () => {
    const e = new PondEngine(view("draft"), DRAFT());
    const said: PondEvent[] = [];
    e.on = (x) => said.push(x);
    e.pressed = true;
    run(e, HOLD_SECS + 2);
    expect(said).toEqual(["closed"]);
    expect(e.frame.buds.find((b) => b.me)!.open).toBeLessThan(0.01);
    e.release();
    run(e, 1);
    expect(e.frame.buds.find((b) => b.me)!.open).toBeGreaterThan(0.6);
  });
});

describe("the pond when it settles", () => {
  it("plays once, in order, and ends where the contract ended", () => {
    const e = new PondEngine(view("sealed"), DRAFT());
    const said: PondEvent[] = [];
    e.on = (x) => said.push(x);
    run(e, 0.5);
    e.show(view("settled"));
    run(e, 9);
    e.show(view("settled"));
    run(e, 2);
    expect(said).toEqual(["open", "rise", "stop", "win", "leap", "over"]);
    expect(e.frame.level).toBeCloseTo(heightOf(45_000n, e.frame.scale));
    expect(e.frame.line).toBe(true);
    expect(e.frame.frog.gone).toBe(true);
    const slept = e.frame.buds.filter((b) => b.asleep > 0.9).map((b) => b.id);
    expect(slept).toEqual(["d", "e"]);
    for (const b of e.frame.buds) if (b.asleep > 0.9) expect(b.y + headOf(b.w)).toBeLessThan(e.frame.level);
  });
  it("shows an old one finished, without a word, and plays it when asked", () => {
    const e = new PondEngine(view("settled"), DRAFT());
    const said: PondEvent[] = [];
    e.on = (x) => said.push(x);
    run(e, 1);
    expect(said).toEqual([]);
    expect(e.frame.line).toBe(true);
    e.play();
    run(e, 0.2);
    expect(e.frame.line).toBe(false);
    run(e, 8);
    expect(said.at(-1)).toBe("over");
  });
  it("goes straight to the end when motion is off", () => {
    const e = new PondEngine(view("sealed"), DRAFT());
    e.still = true;
    e.show(view("settled"));
    e.step(1 / 60);
    expect(e.frame.level).toBeCloseTo(heightOf(45_000n, e.frame.scale));
    expect(e.frame.line).toBe(true);
  });
  it("lights no line and launches no frog when nobody bid", () => {
    const e = new PondEngine({ base: BASE, units: 200, settled: false, buds: [], ladder: ladder([], 200) }, DRAFT());
    e.show({ base: BASE, units: 200, settled: true, buds: [], ladder: ladder([], 200) });
    run(e, 8);
    expect(e.frame.line).toBe(false);
    expect(e.frame.frog.gone).toBe(false);
  });
});
