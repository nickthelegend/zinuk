/**
 * What the pond shows right now. It takes the opening as the chain has it plus
 * the bid being drawn, moves everything there a frame at a time, and leaves the
 * result in one plain object. The 3D scene and the drawn still both read that
 * object, so they show the same pond, and React is not asked to run at 60 Hz.
 */
import type { Ladder } from "@juno/sdk";
import {
  beatAt, damp, FINISHED, heightOf, hold, ladderPlaces, leapAt, OPEN_HOLD, PLOT, scaleFor, sealedPlaces, standAt, waterAt, widthOf, type Beat, type Hold, type Place, type Scale,
} from "./rules";

export interface BudView {
  id: string;
  name: string;
  me: boolean;
  /** draft: yours, not sent. sending: sent, not in a ledger yet. sealed: in a ledger. opened: its price is on chain. */
  state: "draft" | "sending" | "sealed" | "opened";
  /** Null while only its bidder knows. */
  price: bigint | null;
  amount: number | null;
}
export interface PondView {
  base: bigint;
  units: number;
  settled: boolean;
  buds: BudView[];
  ladder: Ladder;
}
export interface Size { w: number; h: number; /** Pixels covered by the top bar and by the controls. */ top: number; bottom: number }

/* ---------- the camera, in one place so the tags land where the 3D does ---------- */
export const FOV = 26;
const PITCH = 0.15;
const TAN = Math.tan((FOV * Math.PI) / 360);
/** The glass front of the pond. Prices are read here. */
export const FRONT = 0.6;
const FLOOR = -0.35;
const SKY = 1.5;
export interface Camera { y: number; z: number; pitch: number; /** Pixels per unit at the front. */ u: number; /** Width of the row of buds. */ span: number; /** Height of the picture's top edge. */ sky: number; w: number; h: number }
export function cameraFor(s: Size): Camera {
  const u = Math.max(18, (s.h - s.top - s.bottom) / (PLOT - FLOOR + SKY));
  const dist = s.h / u / 2 / TAN;
  const foot = 1 - (2 * (s.h - s.bottom)) / s.h;
  const look = FLOOR - (foot * dist * TAN) / Math.cos(PITCH);
  return { y: look + dist * Math.sin(PITCH), z: FRONT + dist * Math.cos(PITCH), pitch: PITCH, u, span: Math.min(12.4, s.w / u - 0.7), sky: look + s.h / u / 2, w: s.w, h: s.h };
}
/** Where the launch pad floats: beside the bids when the pond is wide enough, else behind the ones on the right. */
export const padAt = (c: Camera) => (c.w / c.u / 2 - c.span / 2 > 5.4 ? c.span / 2 + 2.2 : c.span * 0.33);
/** World point to pixels in the picture. */
export function project(c: Camera, x: number, y: number, z = FRONT): [number, number] {
  const dy = y - c.y, dz = z - c.z;
  const depth = -dy * Math.sin(c.pitch) - dz * Math.cos(c.pitch);
  const up = dy * Math.cos(c.pitch) - dz * Math.sin(c.pitch);
  const half = c.h / 2 / (depth * TAN);
  return [c.w / 2 + x * half, c.h / 2 - up * half];
}
/** The height at a pixel row, on the glass front. */
export function heightAt(c: Camera, py: number): number {
  const a = (1 - (2 * py) / c.h) * TAN;
  const cos = Math.cos(c.pitch), sin = Math.sin(c.pitch), dz = FRONT - c.z;
  // up = a * depth, both linear in dy
  return c.y + (dz * sin - a * dz * cos) / (cos + a * sin);
}

/* ---------- one frame ---------- */
export interface Bud extends Place {
  id: string;
  me: boolean;
  y: number;
  open: number;
  asleep: number;
  /** 0 to 1: how much of a winner it is (the amber heart). */
  won: number;
  view: BudView;
  /** False until its first frame has placed it. */
  placed: boolean;
}
export interface Frame {
  buds: Bud[];
  level: number;
  /** 1 when the surface lies flat for the price line. */
  calm: number;
  line: boolean;
  scale: Scale;
  frog: { x: number; y: number; z: number; crouch: number; stretch: number; turn: number; gone: boolean; lookX: number; lookY: number };
  beat: Beat | null;
  /** Rings on the water: where, and how many seconds old. */
  rings: { x: number; z: number; age: number; size: number }[];
}
export type PondEvent = "closed" | "arrive" | "open" | "rise" | "stop" | "win" | "leap" | "over";

/** A flower's head, foot to tip, for a width. */
export const headOf = (w: number) => 0.62 * w;

export class PondEngine {
  frame: Frame;
  camera: Camera = cameraFor({ w: 800, h: 700, top: 60, bottom: 140 });
  draft: { price: bigint; amount: number };
  holding: Hold = OPEN_HOLD;
  pressed = false;
  /** Seconds since the settled bids started to open; null before that. */
  clock: number | null = null;
  still = false;
  on: (e: PondEvent, bud?: Bud) => void = () => undefined;
  private view: PondView;
  private buds = new Map<string, Bud>();

  constructor(view: PondView, draft: { price: bigint; amount: number }) {
    this.view = view;
    this.draft = draft;
    // One that settled before you came is shown finished; play() runs it.
    if (view.settled) this.clock = Infinity;
    this.frame = { buds: [], level: 0, calm: view.settled ? 1 : 0, line: view.settled, scale: scaleFor(view.base, []), beat: null, rings: [], frog: { x: 0, y: 0, z: -3.4, crouch: 0, stretch: 1, turn: 0, gone: false, lookX: 0, lookY: 0 } };
    this.step(0);
  }

  show(view: PondView) {
    const before = this.view;
    this.view = view;
    if (view.settled && !before.settled) this.play();
    if (!view.settled) for (const b of view.buds) if (b.state === "sealed" && !b.me && !before.buds.some((o) => o.id === b.id)) this.arrived.add(b.id);
  }
  private arrived = new Set<string>();

  play() {
    this.clock = this.still ? Infinity : 0;
    this.frame.rings = [];
    if (this.still) this.on("over");
  }
  resize(s: Size) {
    this.camera = cameraFor(s);
  }
  /** Lets go of the bud and opens it again, after a refusal or for a new bid. */
  release() {
    this.holding = OPEN_HOLD;
    this.pressed = false;
  }
  private ring(x: number, z: number, size: number) {
    this.frame.rings = [...this.frame.rings.slice(-4), { x, z, age: 0, size }];
  }

  step(dt: number) {
    const { view, frame: f, camera: c } = this;
    const instant = this.still || dt === 0;
    const ease = (from: number, to: number, rate: number) => (instant ? to : damp(from, to, rate, dt));

    const was = this.holding;
    this.holding = hold(was, this.pressed, dt);
    if (this.holding.done && !was.done) this.on("closed");

    const t0 = this.clock;
    if (this.clock !== null && this.clock !== Infinity) this.clock += dt;
    const t = this.clock;
    const settled = view.settled && t !== null;
    const beat = settled ? (t === Infinity ? FINISHED : beatAt(t!)) : null;
    if (settled && t !== Infinity && t0 !== null) this.pass(t0, t!);

    // the measure
    const mine = view.buds.find((b) => b.me);
    const known = settled ? view.ladder.rows.map((r) => r.maxPrice) : mine ? [mine.state === "draft" ? this.draft.price : (mine.price ?? 0n)] : [];
    const want = scaleFor(view.base, known);
    f.scale = { base: want.base, top: ease(f.scale.top, want.top, 6) };
    const s = f.scale;
    const onePrice = view.ladder.price;
    f.level = settled ? waterAt(beat!, s, onePrice) : heightOf(want.base, s);
    f.line = settled && beat!.line && view.ladder.sold > 0;
    f.calm = ease(f.calm, f.line ? 1 : settled ? 0.4 : 0, 5);
    f.beat = beat;

    // the buds
    const neutral = Math.min(1.7, c.span / 4.6);
    const amount = mine ? (mine.state === "draft" ? this.draft.amount : (mine.amount ?? 60)) : 0;
    const from = sealedPlaces(view.buds.length, view.buds.findIndex((b) => b.me), c.span, Math.max(0.45, widthOf(amount, view.units, c.span)), neutral);
    const to = settled ? ladderPlaces(view.ladder, c.span) : [];
    const alive = new Set<string>();
    f.buds = view.buds.map((v, i) => {
      let b = this.buds.get(v.id);
      if (!b) {
        b = { id: v.id, me: v.me, x: from[i]!.x, y: f.level, w: from[i]!.w, open: 0, asleep: 0, won: 0, view: v, placed: false };
        this.buds.set(v.id, b);
      }
      alive.add(v.id);
      b.view = v;
      const place = from[i]!;
      let x = place.x, w = place.w, y = f.level, open = 0, asleep = 0, won = 0;
      if (settled) {
        const k = view.ladder.rows.findIndex((r) => r.bidder === v.id);
        const row = view.ladder.rows[k];
        if (row) {
          const p = to[k]!;
          x = place.x + (p.x - place.x) * beat!.stand;
          w = place.w + (p.w - place.w) * beat!.stand;
          const st = standAt(beat!, row, s, f.level, headOf(w));
          y = st.y;
          open = st.open;
          asleep = st.asleep ? 1 : 0;
          won = row.won > 0 ? beat!.bloom : 0;
        } else {
          // Never opened by its bidder: it stays shut under the water.
          y = f.level - headOf(w) - 0.2 - 0.4 * beat!.stand;
          asleep = beat!.stand;
        }
      } else if (v.me) {
        y = heightOf(v.state === "draft" ? this.draft.price : (v.price ?? view.base), s);
        open = v.state === "draft" ? 0.72 * (1 - this.holding.p) : v.state === "opened" ? 0.14 : 0;
      } else if (v.state === "opened") open = 0.14;
      const first = !b.placed;
      b.placed = true;
      if (first && this.arrived.delete(v.id)) {
        // A new bid drops in from above.
        b.y = f.level + 2.4;
        this.ring(x, 0, 1);
        this.on("arrive", b);
      } else if (first) b.y = y;
      const follow = v.me && v.state === "draft" ? 26 : 11;
      b.x = settled ? x : ease(first ? x : b.x, x, 9);
      b.w = settled ? w : ease(first ? w : b.w, w, 14);
      b.y = settled ? (asleep ? ease(b.y, y, 4) : y) : ease(b.y, y, follow);
      b.open = ease(b.open, open, settled ? 16 : 30);
      b.asleep = ease(b.asleep, asleep, 6);
      b.won = won;
      return b;
    });
    for (const id of this.buds.keys()) if (!alive.has(id)) this.buds.delete(id);

    // the frog, on its pad
    const g = f.frog;
    g.x = padAt(c);
    const jump = leapAt(beat && view.ladder.sold > 0 ? beat.leap : 0, c.sky + 3 - f.level);
    g.y = f.level + jump.y;
    g.z = -3.4 + jump.z;
    g.turn = jump.turn;
    g.stretch = beat?.leap ? jump.stretch : 1;
    g.crouch = beat && view.ladder.sold > 0 ? beat.crouch : 0;
    g.gone = !!beat && beat.leap >= 1 && view.ladder.sold > 0;
    const eye = f.buds.find((b) => b.me) ?? f.buds[0];
    g.lookX = ease(g.lookX, eye ? Math.max(-1, Math.min(1, (eye.x - g.x) / 5)) : 0, 7);
    g.lookY = ease(g.lookY, eye ? Math.max(-1, Math.min(1, (eye.y - f.level - 1.2) / 3)) : 0, 7);

    f.rings = f.rings.map((r) => ({ ...r, age: r.age + dt })).filter((r) => r.age < 2.6);
  }

  /** Fires what lies between two moments of the opening, each once. */
  private pass(a: number, b: number) {
    const at = (when: number) => a <= when && b > when;
    if (a === 0) this.on("open");
    if (at(1.5)) this.on("rise");
    if (at(3.3)) {
      this.ring(0, -1, 2.4);
      this.on("stop");
    }
    if (at(3.7) && this.view.ladder.rows.some((r) => r.won > 0 && this.view.buds.some((v) => v.me && v.id === r.bidder))) this.on("win");
    if (at(4.7) && this.view.ladder.sold > 0) {
      this.ring(this.frame.frog.x, -3.4, 1.8);
      this.on("leap");
    }
    if (at(6.4)) {
      this.clock = Infinity;
      this.on("over");
    }
  }
}
