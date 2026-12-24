/**
 * The pond, as plain functions: nothing here draws, reads a clock or touches the chain.
 *
 * One vertical axis carries every price. The pond's floor is 0, a bud stands at
 * the top price its bidder wrote, and the water rests at the lowest allowed bid
 * until the opening settles, when it rises to the one price. A bud's width is
 * its amount. `ladder()` in the SDK decides who wins; these functions only say
 * where things stand and when they move, so a picture can never disagree with it.
 *
 * World units: x runs across the pond with 0 in the middle, y goes up.
 */
import type { Ladder } from "@zinuk/sdk";

/** World units from the floor to the highest price that fits. */
export const PLOT = 6.4;
/** Seconds the bud must be held to close. The length changes nothing about the bid. */
export const HOLD_SECS = 0.7;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Moves `from` towards `to`. The same after one second at 30 or at 144 frames. */
export const damp = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);
/** 0 before `a`, 1 after `b`, smooth between. */
export const smooth = (a: number, b: number, t: number) => {
  const p = clamp((t - a) / (b - a), 0, 1);
  return p * p * (3 - 2 * p);
};
const easeOut = (p: number) => 1 - (1 - clamp(p, 0, 1)) ** 3;

/* ---------- price and height ---------- */
export interface Scale {
  /** The lowest bid the coin takes: the still water. */
  base: number;
  /** The price at the top of the plot. */
  top: number;
}
/** Eight times the lowest bid, or more when a price needs the room. Prices are contract units (7 decimals). */
export function scaleFor(base: bigint, prices: bigint[]): Scale {
  const b = Number(base);
  const high = prices.reduce((m, p) => Math.max(m, Number(p)), 0);
  return { base: b, top: Math.max(b * 8, high * 1.12) };
}
export const heightOf = (price: bigint | number, s: Scale) => (Number(price) / s.top) * PLOT;
/** One notch of the control: a tenth of the lowest bid. */
export const stepOf = (base: bigint) => (base / 10n > 0n ? base / 10n : 1n);
const snap = (price: number, base: bigint): bigint => {
  const step = stepOf(base);
  const n = BigInt(Math.round(Math.max(0, price) / Number(step))) * step;
  return n < base ? base : n;
};
/** The price at a height, on the nearest notch and never under the lowest bid. */
export const priceAt = (height: number, s: Scale, base: bigint) => snap((clamp(height, 0, PLOT) / PLOT) * s.top, base);
/** `notches` up or down from a price. */
export const nudge = (price: bigint, notches: number, base: bigint) => snap(Number(price) + notches * Number(stepOf(base)), base);

/** Round prices to print beside the pond, three to five of them, under the top. */
export function ticksFor(s: Scale): number[] {
  const rough = s.top / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= rough * 0.75) ?? rough;
  const out: number[] = [];
  for (let v = step; v < s.top * 0.99; v += step) out.push(Math.round(v));
  return out;
}

/* ---------- the hold ---------- */
export interface Hold {
  /** 0 open, 1 closed. */
  p: number;
  /** Set once the bud has closed, so one hold can only ever send one bid. */
  done: boolean;
}
export const OPEN_HOLD: Hold = { p: 0, done: false };
/** One frame of holding, or of letting go. */
export function hold(h: Hold, pressed: boolean, dt: number): Hold {
  if (h.done) return h;
  if (!pressed) return { p: h.p < 0.004 ? 0 : h.p * Math.exp(-9 * dt), done: false };
  const p = Math.min(1, h.p + dt / HOLD_SECS);
  return { p, done: p >= 1 };
}

/* ---------- where the buds stand ---------- */
export interface Place {
  x: number;
  /** Full width of the bloom. */
  w: number;
}
/**
 * While bids are sealed nobody knows an amount but you, so every other bud has
 * the same width. Yours stands in the middle and takes the room its amount needs.
 */
export function sealedPlaces(count: number, mine: number, width: number, myWidth: number, neutral: number): Place[] {
  const n = Math.max(1, count);
  const has = mine >= 0 && mine < n;
  const my = has ? (n === 1 ? width : clamp(myWidth, width / n, width * 0.55)) : 0;
  const other = has ? (width - my) / Math.max(1, n - 1) : width / n;
  const middle = Math.floor((n - 1) / 2);
  const out: Place[] = new Array<Place>(n);
  let at = -width / 2;
  let next = 0;
  for (let slot = 0; slot < n; slot++) {
    if (has && slot === middle) {
      out[mine] = { x: at + my / 2, w: Math.min(myWidth, my) };
      at += my;
      continue;
    }
    if (next === mine) next++;
    out[next++] = { x: at + other / 2, w: Math.min(neutral, other * 0.98) };
    at += other;
  }
  return out;
}
/** After the opening: highest price first, each as wide as its amount, side by side. */
export function ladderPlaces(l: Ladder, width: number): Place[] {
  const span = Math.max(l.wanted, l.units, 1);
  // A little water between them, so flowers and numbers stand clear of each other.
  const gap = Math.min(0.5, width * 0.045), room = width - gap * Math.max(0, l.rows.length - 1);
  return l.rows.map((r, i) => ({ x: ((r.from + r.to) / 2 / span) * room + i * gap - width / 2, w: ((r.to - r.from) / span) * room }));
}
/** How wide a bud of `amount` coins is, on the same measure for the draft and the result. */
export const widthOf = (amount: number, units: number, width: number) => (amount / Math.max(1, units * 1.35)) * width;

/** A label on the picture, in pixels, from its top left corner. */
export interface Box { x: number; y: number; w: number; h: number }
/** Where the top of a label belongs so that it touches none of the others: as it is, or further up (-1) or down (1). */
export function standClear(me: Box, others: Box[], way: -1 | 1, gap = 5): number {
  let y = me.y;
  for (const o of [...others].sort((a, b) => (b.y - a.y) * -way)) {
    if (Math.abs(me.x + me.w / 2 - o.x - o.w / 2) >= (me.w + o.w) / 2 + gap || y >= o.y + o.h + gap || y + me.h + gap <= o.y) continue;
    y = way < 0 ? o.y - gap - me.h : o.y + o.h + gap;
  }
  return y;
}

/* ---------- the opening, second by second ---------- */
export const BEAT = { open: 0, rise: 1.5, stop: 3.3, bloom: 4.0, crouch: 3.75, leap: 4.2, land: 5.85, cheer: 6.05, sit: 7.25, end: 8.2 } as const;
export interface Beat {
  /** Buds from sealed (0) to half open (1), all in the same second. */
  open: number;
  /** Buds from the still water (0) to their own price (1), sliding to their places. */
  stand: number;
  /** The water from the still level (0) to the one price (1). It never goes past. */
  water: number;
  /** The price line is lit. */
  line: boolean;
  /** Winners from half open (0) to full bloom (1). */
  bloom: number;
  /** The frog: 0 to 1 while it crouches, 0 to 1 through the leap, then how long ago it landed, in seconds. */
  crouch: number;
  leap: number;
  landed: number;
  /** On a phone everybody shares one row. First the frog's pad floats to the right edge and the buds take their order beside it: 0 to 1. */
  aside: number;
  /** While the frog is in the air the row moves over, so the pad on the left lies free when it lands: 0 to 1. */
  shift: number;
  over: boolean;
}
export function beatAt(t: number): Beat {
  return {
    open: smooth(BEAT.open, 0.7, t),
    stand: smooth(0.15, 1.3, t),
    water: t >= BEAT.stop ? 1 : t <= BEAT.rise ? 0 : easeOut(smooth(BEAT.rise, BEAT.stop, t)),
    line: t >= BEAT.stop,
    bloom: smooth(BEAT.stop, BEAT.bloom, t),
    crouch: smooth(BEAT.crouch, BEAT.leap, t) * (1 - smooth(BEAT.leap, BEAT.leap + 0.12, t)),
    leap: clamp((t - BEAT.leap) / (BEAT.land - BEAT.leap), 0, 1),
    landed: Math.max(0, t - BEAT.land),
    aside: smooth(BEAT.open, 0.7, t),
    shift: smooth(BEAT.leap, BEAT.leap + 0.3 * (BEAT.land - BEAT.leap), t),
    over: t >= BEAT.end,
  };
}
export const FINISHED = beatAt(BEAT.end);

/** The water's height at a beat. */
export const waterAt = (beat: Pick<Beat, "water">, s: Scale, onePrice: bigint) =>
  heightOf(s.base, s) + (heightOf(onePrice > 0n ? onePrice : BigInt(s.base), s) - heightOf(s.base, s)) * beat.water;

export interface Stand {
  /** Height of the flower's foot. */
  y: number;
  /** 0 a closed bud, 1 a flower in full bloom. */
  open: number;
  asleep: boolean;
}
/**
 * One bud at a beat. A bid that missed goes to sleep the moment the water passes
 * its price, and sinks until its whole head (`head` units tall) is under water.
 */
export function standAt(beat: Beat, row: { maxPrice: bigint; won: number }, s: Scale, level: number, head: number): Stand {
  const still = heightOf(s.base, s);
  const own = heightOf(row.maxPrice, s);
  const y = still + (own - still) * beat.stand;
  const asleep = row.won === 0 && beat.stand === 1 && level >= own - 1e-9 && beat.water > 0;
  if (!asleep) return { y, open: 0.5 * beat.open + (row.won > 0 ? 0.5 * beat.bloom : 0), asleep };
  return { y: Math.min(y, level - head - 0.12), open: 0, asleep };
}

/* ---------- the leap ---------- */
export interface Arc {
  /** Where it jumps off and where it lands. */
  from: number;
  to: number;
  /** Height of the highest point above the water. */
  high: number;
  /** How much larger it is there than on its pad. */
  grow: number;
}
/** How the height runs through a leap: fast up, wide over the top, fast down. */
const bow = (p: number) => 1 - Math.abs(2 * p - 1) ** 2.4;
/** The frog's place at 0..1 of the leap: across in even steps, over the top in a bow, towards you and away again, and larger while it is near. */
export function leapAt(p: number, arc: Arc) {
  const q = clamp(p, 0, 1);
  const near = Math.sin(Math.PI * q);
  return { x: arc.from + (arc.to - arc.from) * q, y: arc.high * bow(q), near, size: 1 + (arc.grow - 1) * near ** 0.8 };
}
/** Which way it flies: the angle of its path, up being positive. */
export function headingAt(p: number, arc: Arc) {
  const a = leapAt(p - 0.012, arc), b = leapAt(p + 0.012, arc);
  return Math.atan2(b.y - a.y, Math.abs(b.x - a.x) || 1e-6);
}
/** When the frog is right over a place, as 0..1 of the leap. */
export const over = (x: number, arc: Arc) => clamp((x - arc.from) / (arc.to - arc.from || 1), 0.12, 0.88);

/** Seconds a coin needs from the frog to a flower. */
const FALL = 0.62;
/** Seconds between two coins. */
const GAP = 0.055;
/** The moment (seconds of the opening) the first coin lands in a flower standing at `x`. */
export const catchAt = (x: number, arc: Arc) => BEAT.leap + over(x, arc) * (BEAT.land - BEAT.leap) + FALL * 0.55;
/**
 * Coin number `i` on its way from the frog into a flower whose heart is at
 * (x, y) above the water; null before it drops and after it is in.
 */
export function coinAt(t: number, i: number, x: number, y: number, arc: Arc) {
  const drop = catchAt(x, arc) - FALL + i * GAP;
  const k = (t - drop) / FALL;
  if (k <= 0 || k >= 1) return null;
  const p = clamp((drop - BEAT.leap) / (BEAT.land - BEAT.leap), 0, 1);
  const a = leapAt(p, arc);
  const side = Math.sin(i * 2.4) * 0.5 * Math.sin(Math.PI * k);
  return { x: a.x + (x - a.x) * k + side, y: a.y + 0.7 + 0.9 * k * (1 - k) * 2 + (y - a.y - 0.7) * k * k, near: a.near * (1 - k), turn: t * 9 + i };
}

export type Pose = "sit" | "blink" | "lookup" | "crouch" | "push" | "air" | "peak" | "land" | "cheer";
/** What the frog does at a beat. `up` is how high it has to look, 0 to 1. */
const flight = (p: number): Pose => (p < 0.16 ? "push" : p < 0.56 ? "air" : p < 0.9 ? "peak" : "land");
export function poseAt(beat: Beat | null, sold: boolean, up: number, t: number): Pose {
  if (beat && sold) {
    if (beat.landed > 0 && beat.landed < BEAT.cheer - BEAT.land) return "land";
    if (beat.landed > 0 && beat.landed < BEAT.sit - BEAT.land) return "cheer";
    if (beat.leap > 0 && beat.leap < 1) return flight(beat.leap);
    if (beat.crouch > 0.12) return "crouch";
    if (beat.water > 0 && beat.leap === 0) return "lookup";
  }
  if ((t + 1.3) % 4.1 < 0.13) return "blink";
  return up > 0.45 ? "lookup" : "sit";
}

/* ---------- water ---------- */
/** Surface height at a point. `calm` 1 makes it flat, so the price line is a line. */
export const waveAt = (x: number, z: number, t: number, calm = 0) =>
  (1 - calm) * (0.035 * Math.sin(x * 1.3 + t * 1.1) + 0.028 * Math.sin(x * 0.7 - z * 1.7 + t * 0.8) + 0.018 * Math.sin(z * 2.9 + t * 1.7));
