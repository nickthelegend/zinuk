import { describe, expect, it } from "vitest";
import { ladder, type Bid } from "@zinuk/sdk";
import { cameraFor, FAR, FRONT, heightAt, headOf, inSight, PondEngine, project, WATER, type BudView, type Camera, type PondView, type PondEvent } from "./engine";
import { FROG, HELMET, placeFrog, POSES } from "./poses";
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

describe("the painted frog", () => {
  it("has the same head in every pose", () => {
    const g = new PondEngine(view("draft"), DRAFT()).frame.frog;
    const heads = Object.entries(POSES).map(([pose, d]) => placeFrog({ ...g, pose: pose as keyof typeof POSES, mix: 1 })[0]!.side * d.helmet);
    for (const h of heads) expect(h).toBeCloseTo(heads[0]!, 6);
  });
  it("is never half see-through while one pose gives way to the next", () => {
    const g = { ...new PondEngine(view("draft"), DRAFT()).frame.frog, was: "sit" as const, pose: "air" as const };
    for (let mix = 0; mix <= 1; mix += 0.05) expect(Math.max(...placeFrog({ ...g, mix }).map((p) => p.alpha))).toBe(1);
  });
});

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

describe("the camera, whatever the controls take", () => {
  // Every pond the pages have: the launch, the strip on Launches, the stage beside the trade, on phones and on very wide screens.
  const PONDS: [number, number][] = [];
  for (let h = 360; h <= 1600; h += 40) for (const w of [320, 390, 740, 844, 1024, 1304, 1720, 2328, 3208]) if (w / h <= 5) PONDS.push([w, h]);
  const TOPS = [36, 74, 150], CONTROLS = [0, 0.2, 0.4, 0.62, 0.8, 1];
  /** No edge of the water in the picture, and nothing of it beyond what the camera sees. */
  const whole = (c: Camera, level: number) => {
    for (const z of [FRONT, FRONT - WATER.away]) {
      expect(project(c, -WATER.across / 2, level, z)[0]).toBeLessThan(0);
      expect(project(c, WATER.across / 2, level, z)[0]).toBeGreaterThan(c.w);
    }
    expect(project(c, 0, level - WATER.down, FRONT)[1]).toBeGreaterThan(c.h);
    expect((c.y - level) * Math.sin(c.pitch) + (c.z - FRONT + WATER.away) * Math.cos(c.pitch)).toBeLessThan(FAR);
  };
  it("never goes so far back that the pond gets small, ends in the picture or leaves its sight", () => {
    expect(PONDS.length).toBeGreaterThan(200);
    for (const [w, h] of PONDS) for (const top of TOPS) for (const part of CONTROLS) {
      for (const sinks of [false, true]) for (const level of [0, 0.8, PLOT]) {
        const c = cameraFor({ w, h, top, bottom: Math.round(part * h) + 28, sinks }, level);
        expect(project(c, 0, 0)[1] - project(c, 0, PLOT)[1]).toBeGreaterThan(0.17 * h);
        whole(c, level);
      }
    }
  });
  it("keeps every flower that has a number in the picture while a list as tall as the panel may be opens over the result", () => {
    for (const [w, h] of [[1304, 800], [1208, 900], [1048, 720], [792, 768], [390, 844], [375, 667], [844, 560]] as const) {
      const e = new PondEngine(view("settled"), DRAFT());
      e.resize({ w, h, top: 150, bottom: 0.45 * h, sinks: true });
      run(e, 0.2);
      e.resize({ w, h, top: 150, bottom: Math.round(0.62 * h) + 28, sinks: true });
      for (let i = 0; i < 180; i++) {
        e.step(1 / 60);
        whole(e.camera, e.frame.level);
        for (const b of e.frame.buds.filter((o) => o.asleep < 0.5)) expect(inSight(e.camera, b.x, b.y + headOf(b.w), 0)).toBe(true);
      }
      // The panel stands on the water: the price line keeps clear of it, and the flowers keep clear of the bar above.
      expect(project(e.camera, 0, e.frame.level)[1]).toBeLessThan(h - 0.62 * h - 28 - 25);
      for (const b of e.frame.buds.filter((o) => o.asleep < 0.5)) expect(project(e.camera, b.x, b.y + headOf(b.w), 0)[1]).toBeGreaterThan(84);
    }
  });
  it("knows when a flower isn't in the picture", () => {
    const c = cameraFor({ w: 390, h: 844, top: 150, bottom: 280 });
    expect(inSight(c, 0, 2, 0)).toBe(true);
    for (const [x, y, z] of [[0, 40, 0], [40, 2, 0], [0, 2, -80]] as const) expect(inSight(c, x, y, z)).toBe(false);
  });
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

describe("the camera", () => {
  it("glides when the controls over the picture change, and never jumps, even where the frog changes its place", () => {
    const e = new PondEngine(view("sealed"), DRAFT());
    e.resize({ w: 1048, h: 720, top: 150, bottom: 310 });
    run(e, 0.5);
    expect(e.camera.tight).toBe(false);
    e.resize({ w: 1048, h: 720, top: 150, bottom: 158 });
    let [x, y] = project(e.camera, e.frame.frog.x, e.frame.frog.y, e.frame.frog.z), step = 0;
    for (let t = 0; t < 3; t += 1 / 60) {
      e.step(1 / 60);
      const [nx, ny] = project(e.camera, e.frame.frog.x, e.frame.frog.y, e.frame.frog.z);
      step = Math.max(step, Math.hypot(nx - x, ny - y));
      [x, y] = [nx, ny];
    }
    expect(step).toBeLessThan(20);
    expect(e.camera).toMatchObject(cameraFor({ w: 1048, h: 720, top: 150, bottom: 158 }));
  });
  it("is there at once when the window itself changes", () => {
    const e = new PondEngine(view("sealed"), DRAFT());
    e.resize({ w: 1048, h: 720, top: 150, bottom: 310 });
    e.resize({ w: 390, h: 844, top: 150, bottom: 158 });
    expect(e.camera).toEqual(cameraFor({ w: 390, h: 844, top: 150, bottom: 158 }));
  });
});

describe("the pond when it settles", () => {
  it("plays once, in order, and ends where the contract ended", () => {
    const e = new PondEngine(view("sealed"), DRAFT());
    e.resize({ w: 1280, h: 720, top: 150, bottom: 230 });
    const said: PondEvent[] = [];
    e.on = (x) => said.push(x);
    run(e, 0.5);
    e.show(view("settled"));
    run(e, 10);
    e.show(view("settled"));
    run(e, 2);
    expect(said).toEqual(["open", "rise", "stop", "leap", "win", "catch", "land", "over"]);
    expect(e.frame.level).toBeCloseTo(heightOf(45_000n, e.frame.scale));
    expect(e.frame.line).toBe(true);
    // It has crossed the pond and sits on the other pad.
    expect(e.frame.frog.x).toBeCloseTo(-e.camera.home);
    expect(e.frame.frog.y).toBeCloseTo(e.frame.level);
    expect(e.frame.coins).toEqual([]);
    const slept = e.frame.buds.filter((b) => b.asleep > 0.9).map((b) => b.id);
    expect(slept).toEqual(["d", "e"]);
    for (const b of e.frame.buds) if (b.asleep > 0.9) expect(b.y + headOf(b.w)).toBeLessThan(e.frame.level);
  });
  for (const [name, s] of [["phone", { w: 390, h: 844, top: 150, bottom: 280 }], ["desktop", { w: 1280, h: 720, top: 150, bottom: 230 }], ["the strip on Launches", { w: 1208, h: 576, top: 74, bottom: 132 }]] as const) {
    it(`leaps over the winners and stays in the picture (${name})`, () => {
      const e = new PondEngine(view("sealed"), DRAFT());
      e.resize({ ...s });
      run(e, 0.3);
      e.show(view("settled"));
      let top = Infinity, wide = 0, large = 0, coins = 0;
      const mine: number[] = [];
      let clock = 0, caught = 0;
      e.on = (x) => { if (x === "win") caught = clock; };
      for (; clock < 8.6; clock += 1 / 60) {
        e.step(1 / 60);
        const g = e.frame.frog;
        if (g.near > 0) {
          const [x, y] = project(e.camera, g.x, g.y + FROG * 0.88 * g.size, g.z);
          top = Math.min(top, y);
          wide = Math.max(wide, Math.abs(x - s.w / 2));
          large = Math.max(large, g.size);
        }
        coins = Math.max(coins, e.frame.coins.length);
        const me = e.frame.buds.find((b) => b.me)!;
        if (me.gulp > 0.2) mine.push(clock);
      }
      expect(top).toBeGreaterThan(0);
      expect(wide).toBeLessThan(s.w / 2);
      expect(large).toBeGreaterThan(1);
      expect(coins).toBeGreaterThan(5);
      // It stays where it landed.
      expect(e.frame.frog.x).toBeCloseTo(-e.camera.side);
      // the words come while the coins land
      expect(Math.abs(caught - mine[0]!)).toBeLessThan(0.25);
    });
  }
  for (const bottom of [280, 158, 400]) {
    it(`on a phone no flower stands in front of the frog's helmet, before the leap or after it (controls ${bottom} px tall)`, () => {
      const e = new PondEngine(view("sealed"), DRAFT());
      e.resize({ w: 390, h: 844, top: 150, bottom });
      run(e, 0.3);
      e.show(view("settled"));
      let near = Infinity, seen = 0;
      for (let clock = 0; clock < 9; clock += 1 / 60) {
        e.step(1 / 60);
        const g = e.frame.frog;
        if (clock < 0.72 || g.near > 0) continue;
        seen++;
        const [x] = project(e.camera, g.x, g.y, g.z);
        const half = (HELMET / 2) * Math.abs(project(e.camera, g.x + 1, g.y, g.z)[0] - x);
        expect(x - half).toBeGreaterThanOrEqual(0);
        expect(x + half).toBeLessThanOrEqual(390);
        for (const b of e.frame.buds.filter((o) => o.asleep < 0.5)) {
          const [bx] = project(e.camera, b.x, b.y, 0);
          near = Math.min(near, Math.abs(bx - x) - half - (b.w / 2) * e.camera.u * 0.8);
        }
      }
      expect(seen).toBeGreaterThan(300);
      expect(near).toBeGreaterThan(-6);
    });
  }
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
    run(e, 8.4);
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
    expect(e.frame.frog.x).toBeCloseTo(e.camera.home);
    expect(e.frame.shore.up).toBe(0);
  });
});
