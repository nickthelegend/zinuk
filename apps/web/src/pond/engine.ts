/**
 * What the pond shows right now. It takes the opening as the chain has it plus
 * the bid being drawn, moves everything there a frame at a time, and leaves the
 * result in one plain object. The 3D scene and the drawn still both read that
 * object, so they show the same pond, and React is not asked to run at 60 Hz.
 */
import type { Ladder } from "@zinuk/sdk";
import {
  BEAT, beatAt, catchAt, clamp, coinAt, damp, FINISHED, headingAt, heightOf, hold, ladderPlaces, leapAt, OPEN_HOLD, over, PLOT, poseAt, scaleFor, sealedPlaces, smooth, standAt, waterAt, widthOf,
  type Arc, type Beat, type Hold, type Place, type Pose, type Scale,
} from "./rules";
import { FROG } from "./poses";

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
export interface Size { w: number; h: number; /** Pixels covered by the top bar and by the controls. */ top: number; bottom: number; /** Where room is missing the controls may cover water. */ sinks?: boolean }

/* ---------- the camera, in one place so the tags land where the 3D does ---------- */
export const FOV = 26;
const PITCH = 0.15;
const TAN = Math.tan((FOV * Math.PI) / 360);
/** The glass front of the pond. Prices are read here. */
export const FRONT = 0.6;
/** How far behind the bids the pads float. */
export const BACK = -3.4;
const FLOOR = -0.35;
const SKY = 1.5;
/** How far the camera sees, and how large the water is: across, into the distance and down. */
export const FAR = 110;
export const WATER = { across: 128, away: 17.6, down: 60 };
/**
 * The least of the picture's height that prices get, whatever the controls take: a quarter, on a window lower than 800 pixels a little less, and never
 * under 18 pixels a unit. It keeps the camera within 81 units of the bids: flowers and frog stay at a good size, and no edge of the water comes into the
 * picture. The room that is missing comes from the sky under the top bar, or on a pond that `sinks` from the empty water first, which the controls then
 * cover up to `BANK` pixels under the surface.
 */
const least = (h: number) => Math.max(18, Math.min(0.26 * h, 0.4466 * (h - 334)) / (PLOT - FLOOR + SKY));
const BANK = 34;
export interface Camera { x: number; y: number; z: number; pitch: number; /** Pixels per unit at the front. */ u: number; /** Width of the row of buds. */ span: number; /** Height of the picture's top edge. */ sky: number; w: number; h: number; /** How large the frog is, and its pads: a wide pond is drawn small, and the frog must not be. */ frog: number; pad: number; /** Too narrow for pads beside the bids: while the bids are sealed the pad lies behind them. */ tight: boolean; /** Where the launch pad floats, from the middle. */ home: number; /** Where the frog jumps off, and as far on the left where it lands. */ side: number; /** What the row of flowers gives up so the frog stands clear of it. */ gutter: number }
export function cameraFor(s: Size, /** The height of the water. */ level = 0): Camera {
  // A very low and wide picture sees the most water at the far bank, so there its width is the limit.
  const small = Math.max(least(s.h), s.w / Math.max(60, WATER.across - 4 - (2 * TAN * WATER.away * s.w) / s.h));
  const room = s.h - s.top - s.bottom, u = Math.max(room / (PLOT - FLOOR + SKY), small);
  const missing = u * (PLOT - FLOOR + SKY) - room, under = s.sinks ? clamp((level - FLOOR) * u - BANK, 0, missing) : 0;
  const dist = s.h / u / 2 / TAN;
  const foot = 1 - (2 * (s.h - s.bottom + under)) / s.h;
  const look = FLOOR - (foot * dist * TAN) / Math.cos(PITCH);
  const span = Math.min(12.4, s.w / u - 0.7);
  const wide = s.w / u / 2 - span / 2 > 5.4;
  const frog = wide ? clamp((0.25 * s.h) / u / FROG, 1.15, 1.9) : 1;
  const pad = wide ? 1 + (frog - 1) * 0.55 : 1;
  // Beside the bids when the pond is wide enough, else behind the ones on the right.
  const home = wide ? span / 2 + 1 + 1.15 * pad : span * 0.33;
  // On a phone the frog stands at the edge of the picture, and the flowers keep clear of its helmet.
  const far = dist / (dist + FRONT - BACK);
  const side = wide ? home : s.w / 2 / u / far - 1.12;
  const gutter = wide ? 0 : Math.max(0, span / 2 - (side - 0.8) * far);
  return { tight: !wide, frog, pad, home, side, gutter, x: 0, y: look + dist * Math.sin(PITCH), z: FRONT + dist * Math.cos(PITCH), pitch: PITCH, u, span, sky: look + s.h / u / 2, w: s.w, h: s.h };
}
/** World point to pixels in the picture. */
export function project(c: Camera, x: number, y: number, z = FRONT): [number, number] {
  const dy = y - c.y, dz = z - c.z;
  const depth = -dy * Math.sin(c.pitch) - dz * Math.cos(c.pitch);
  const up = dy * Math.cos(c.pitch) - dz * Math.sin(c.pitch);
  const half = c.h / 2 / (depth * TAN);
  return [c.w / 2 + (x - c.x) * half, c.h / 2 - up * half];
}
/** Whether a point is in the picture: inside its edges, and not beyond what the camera sees. */
export function inSight(c: Camera, x: number, y: number, z = FRONT): boolean {
  const [px, py] = project(c, x, y, z), depth = (c.y - y) * Math.sin(c.pitch) + (c.z - z) * Math.cos(c.pitch);
  return px >= 0 && px <= c.w && py >= 0 && py <= c.h && depth > 1 && depth < FAR;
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
  /** Where it stands when the frog flies over. */
  goal: number;
  open: number;
  asleep: number;
  /** 0 to 1: how much of a winner it is (the amber heart). */
  won: number;
  /** Swells while coins land in it. */
  gulp: number;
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
  frog: Frog;
  /** Where the launch pad floats. */
  start: number;
  /** The pad it lands on: where, and how far it has come up. */
  shore: { x: number; up: number };
  /** Coins between the frog and the flowers that won. */
  coins: { x: number; y: number; z: number; turn: number }[];
  beat: Beat | null;
  /** Rings on the water: where, and how many seconds old. */
  rings: { x: number; z: number; age: number; size: number }[];
}
export type PondEvent = "closed" | "arrive" | "open" | "rise" | "stop" | "leap" | "win" | "catch" | "land" | "over";
export interface Frog {
  x: number;
  y: number;
  z: number;
  /** 1 on the pad, more while it flies towards you. */
  size: number;
  /** 0 on the pad, 1 at the top of the leap. */
  near: number;
  /** The angle of its flight. */
  heading: number;
  /** Below 1 pressed together, above 1 stretched. */
  squash: number;
  pose: Pose;
  /** The pose before, and how far it has given way to the new one. */
  was: Pose;
  mix: number;
}

/** A flower's head, foot to tip, for a width. */
export const headOf = (w: number) => 0.62 * w;
/** Points of the ribbon behind the leap. */
export const TAIL = 26;
/** Coins that fall into a flower that won: yours gets the most. */
const COINS = { mine: 14, other: 5 };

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
  /** The camera at rest; `camera` breathes with the leap. */
  private rest: Camera = this.camera;
  private arc: Arc = { from: 0, to: 0, high: 3, grow: 1 };
  private up = 0;
  private age = 0;

  constructor(view: PondView, draft: { price: bigint; amount: number }) {
    this.view = view;
    this.draft = draft;
    // One that settled before you came is shown finished; play() runs it.
    if (view.settled) this.clock = Infinity;
    this.frame = { buds: [], level: 0, calm: view.settled ? 1 : 0, line: view.settled, scale: scaleFor(view.base, []), beat: null, rings: [], frog: { x: 0, y: 0, z: BACK, size: 1, near: 0, heading: 0, squash: 1, pose: "sit", was: "sit", mix: 1 }, start: 0, shore: { x: 0, up: 0 }, coins: [] };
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
  private size: Size = { w: 0, h: 0, top: 0, bottom: 0 };
  /** What the picture keeps clear right now, on its way to `size`. */
  private clear = { top: 0, bottom: 0 };
  /** A new size is there at once. When only the controls over the picture grow or shrink, the camera glides. */
  resize(s: Size) {
    const same = this.size.w === s.w && this.size.h === s.h;
    this.size = s;
    if (same && !this.still) return;
    this.clear = { top: s.top, bottom: s.bottom };
    this.camera = this.rest = cameraFor(s, this.frame.level);
  }
  private glide(dt: number) {
    const { size, clear } = this;
    if (!size.w) return;
    const near = (now: number, to: number, by: number) => (Math.abs(to - now) < by ? to : damp(now, to, 3.4, dt));
    clear.top = near(clear.top, size.top, 0.5);
    clear.bottom = near(clear.bottom, size.bottom, 0.5);
    const { frog, pad, home } = this.rest, c = cameraFor({ ...size, ...clear }, this.frame.level);
    this.rest = { ...c, frog: near(frog, c.frog, 0.005), pad: near(pad, c.pad, 0.005), home: near(home, c.home, 0.01) };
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
    if (dt > 0) this.glide(dt);
    const { view, frame: f, rest: c } = this;
    this.age += dt;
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
    const to = settled ? ladderPlaces(view.ladder, c.span - c.gutter) : [];
    const alive = new Set<string>();
    f.buds = view.buds.map((v, i) => {
      let b = this.buds.get(v.id);
      if (!b) {
        b = { id: v.id, me: v.me, x: from[i]!.x, goal: from[i]!.x, y: f.level, w: from[i]!.w, open: 0, asleep: 0, won: 0, gulp: 0, view: v, placed: false };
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
          const sorted = c.tight ? beat!.aside : beat!.stand;
          b.goal = p.x + c.gutter / 2;
          x = place.x + (b.goal - c.gutter * (1 - beat!.shift) - place.x) * sorted;
          w = place.w + (p.w - place.w) * sorted;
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

    // the leap: over everybody who won, as high as the picture has room for
    const jumps = !!beat && view.ladder.sold > 0;
    const pad = c.side;
    f.start = c.home + (pad - c.home) * (beat && to.length ? beat.aside : 0);
    if (jumps) {
      const room = c.sky + 0.5 - f.level;
      const arc: Arc = { from: pad, to: -pad, high: 0, grow: clamp((room - 2.2) / (FROG * c.frog), 1, 1.85) };
      const need = Math.max(2.2, ...f.buds.filter((b) => b.won > 0 || b.open > 0.3).map((b) => (b.y + headOf(b.w) * 0.7 + 0.7 - f.level) / leapAt(over(b.goal, arc), { ...arc, high: 1 }).y));
      arc.high = clamp(need, 2.2, Math.max(2.2, room - FROG * c.frog * arc.grow));
      this.arc = arc;
    }
    const { arc } = this;
    if (settled && t !== Infinity && t0 !== null) this.pass(t0, t!);

    // the frog
    const g = f.frog;
    const p = jumps ? beat!.leap : 0;
    const flies = p > 0 && p < 1;
    const at = leapAt(p, arc);
    g.x = p > 0 ? at.x : f.start;
    g.y = f.level + (flies ? at.y : 0);
    g.near = flies ? at.near : 0;
    g.size = c.frog * (flies ? at.size : 1);
    g.z = BACK + 5.2 * smooth(0, 0.55, g.near);
    g.heading = flies ? headingAt(p, arc) : 0;
    const crouch = jumps ? beat!.crouch : 0;
    const landed = jumps ? beat!.landed : 0;
    const thud = landed > 0 ? Math.exp(-landed * 7) * Math.cos(landed * 17) : 0;
    const hop = landed > BEAT.cheer - BEAT.land && landed < BEAT.sit - BEAT.land ? Math.sin((landed - BEAT.cheer + BEAT.land) * 11) : 0;
    g.squash = 1 - 0.06 * crouch - 0.16 * thud + 0.04 * hop + (flies ? 0.07 * smooth(0.02, 0.1, p) * (1 - smooth(0.2, 0.5, p)) : 0);
    if (hop > 0) g.y += hop * 0.22;
    const eye = f.buds.find((b) => b.me);
    this.up = ease(this.up, eye && !beat ? clamp((eye.y - f.level - 1.4) / 2.6, 0, 1) : 0, 7);
    const pose = t === Infinity && this.still && jumps ? "cheer" : poseAt(beat, jumps, this.up, this.still ? 0 : this.age);
    if (pose !== g.pose) {
      g.was = g.pose;
      g.pose = pose;
      g.mix = instant ? 1 : 0;
    }
    g.mix = Math.min(1, g.mix + dt / 0.05);
    f.shore = { x: -pad, up: jumps ? (t === Infinity ? 1 : smooth(1.7, 3, t!)) : 0 };

    // coins for the flowers that won
    f.coins = [];
    for (const b of f.buds) {
      b.gulp = 0;
      if (!jumps || b.won < 0.5 || t === Infinity) continue;
      const n = b.me ? COINS.mine : COINS.other;
      const heart = b.y + headOf(b.w) * 0.3 - f.level;
      for (let i = 0; i < n; i++) {
        const coin = coinAt(t!, i, b.goal, heart, arc);
        if (coin) f.coins.push({ x: coin.x, y: f.level + coin.y, z: 0.5 + 1.3 * coin.near, turn: coin.turn });
      }
      const since = t! - catchAt(b.goal, arc);
      if (since > 0 && since < n * 0.055 + 0.4) b.gulp = Math.abs(Math.sin(since * 21)) * Math.exp(-Math.max(0, since - n * 0.055) * 9);
    }

    // The camera breathes with it: closer while it gathers, back and up while it flies.
    this.camera = { ...c, x: g.x * 0.05 * g.near, y: c.y + 0.7 * g.near - 0.12 * crouch, z: c.z + 1.6 * g.near - 1.3 * crouch };

    f.rings = f.rings.map((r) => ({ ...r, age: r.age + dt })).filter((r) => r.age < 2.6);
  }

  /** Where the frog has just been, newest first, with the direction across its path. Null while it sits. */
  path() {
    const p = this.frame.beat?.leap ?? 0;
    // It runs after the frog and is gone a moment after the landing.
    const back = Math.min(p, 0.66) - 2.2 * (this.frame.beat?.landed ?? 0);
    if (back <= 0.02 || this.view.ladder.sold === 0) return null;
    return Array.from({ length: TAIL }, (_, i) => {
      const q = p - back * (i / (TAIL - 1));
      const at = leapAt(q, this.arc), h = headingAt(q, this.arc);
      const dir = Math.sign(this.arc.to - this.arc.from) || 1;
      return { x: at.x, y: this.frame.level + at.y + FROG * 0.38 * at.size * this.rest.frog, z: BACK + 5.1 * smooth(0, 0.55, at.near) - 0.1, size: at.size * this.rest.frog, nx: -Math.sin(h) * dir, ny: Math.cos(h) };
    });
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
    if (this.view.ladder.sold > 0) {
      const { arc } = this;
      if (at(2)) this.ring(arc.to, BACK, 1.2);
      if (at(BEAT.leap)) {
        this.ring(arc.from, BACK, 1.9);
        this.on("leap");
      }
      // The coins reach your flower and the words come in the same moment.
      const mine = this.frame.buds.find((x) => x.me && x.won > 0);
      if (at(catchAt(mine?.goal ?? 0, arc))) {
        if (mine) this.on("win");
        this.on("catch");
      }
      if (at(BEAT.land)) {
        this.ring(arc.to, BACK, 2);
        this.on("land");
      }
    } else if (at(BEAT.bloom)) this.on("catch");
    if (at(BEAT.end)) {
      this.clock = Infinity;
      this.on("over");
    }
  }
}
