/**
 * The painted frog: one picture for each pose, and where the frog stands in it.
 * Both ponds, the 3D one and the drawn one, place it from these numbers, so it is
 * the same animal everywhere.
 */
import type { Frog } from "./engine";
import type { Pose } from "./rules";

export interface Drawn {
  file: string;
  /** Width of the helmet as a share of the picture. It sets the scale, so every pose is the same frog. */
  helmet: number;
  /** What stands on the frog's place: its soles when it sits, its middle when it flies. Shares of the picture, from the top left. */
  at: [number, number];
  flies: boolean;
  /** The angle its body has in the picture, in radians. */
  angle?: number;
}
// One strip, painted in one light and one scale: all nine face left, soles on one line. It is never mirrored, or the light would change sides.
const stands = (name: string, helmet: number, x = 0.5): Drawn => ({ file: `leap-${name}`, helmet, at: [x, 0.918], flies: false });
const flies = (name: string, helmet: number, angle: number, y = 0.5): Drawn => ({ file: `leap-${name}`, helmet, at: [0.5, y], flies: true, angle });
export const POSES: Record<Pose, Drawn> = {
  sit: stands("sit", 0.484), blink: stands("blink", 0.484), lookup: stands("lookup", 0.485), crouch: stands("crouch", 0.476),
  push: flies("push", 0.469, 1.05, 0.58), air: flies("air", 0.465, 0.56), peak: flies("peak", 0.447, -0.28),
  land: stands("land", 0.495), cheer: stands("cheer", 0.469, 0.486),
};
export const PAD = "launch-pad-dim", PAD_LIT = "launch-pad";
/** Heights in the pond's units: the sitting frog, and its helmet's width. */
export const FROG = 2.9, HELMET = 1.58;
/** The pad's picture: its width in the pond, how far it is pressed flat for our low view, and where its middle lies in the picture. */
export const PAD_WIDE = 4.1, PAD_FLAT = 0.42, PAD_AT: [number, number] = [0.5, 0.49];

export type Pictures = Partial<Record<string, HTMLImageElement>>;
const pictures: Pictures = {};
/** Loads a picture once and decodes it before anybody draws it, so no frame waits for it. */
async function picture(name: string) {
  const img = new Image();
  img.src = `/pond/${name}.webp`;
  await img.decode();
  pictures[name] = img;
}
const files = [...new Set(Object.values(POSES).map((p) => p.file))];
let first: Promise<unknown> | null = null, all: Promise<Pictures> | null = null;
/** The frog as it sits, and its pad: there as early as the water. */
export const loadFirst = () => (first ??= Promise.all([picture(POSES.sit.file), picture(PAD)]).catch(() => undefined)).then(() => pictures);
/** Every pose. Fails when one is missing, so nobody sees half a leap. */
export const loadFrog = () => (all ??= loadFirst().then(() => Promise.all([PAD_LIT, ...files].filter((f) => !pictures[f]).map(picture))).then(() => pictures));

/** One picture of the frog, ready to be drawn: a square of `side` units whose point `at` lies on x, y, z. */
export interface Placed {
  file: string;
  side: number;
  at: [number, number];
  x: number;
  y: number;
  z: number;
  /** Turn inside the picture, in radians, counter-clockwise. */
  turn: number;
  wide: number;
  tall: number;
  alpha: number;
}
const bound = (v: number, by: number) => Math.min(by, Math.max(-by, v));
/** The frog as one picture, or two while one pose gives way to the next. `breath` runs -1 to 1. */
export function placeFrog(g: Frog, breath = 0): Placed[] {
  const one = (pose: Pose, alpha: number): Placed => {
    const d = POSES[pose];
    const tall = g.squash * (d.flies ? 1 : 1 + 0.012 * breath);
    return {
      file: d.file, side: (HELMET / d.helmet) * g.size, at: d.at, x: g.x, y: g.y + (d.flies ? FROG * 0.42 * g.size : 0), z: g.z,
      turn: d.flies ? -bound((g.heading - (d.angle ?? 0)) * 0.7, 0.8) : 0, tall, wide: 1 / Math.sqrt(tall), alpha,
    };
  };
  const now = one(g.pose, Math.min(1, g.mix * 2));
  if (g.mix >= 1 || POSES[g.was].file === now.file) return [{ ...now, alpha: 1 }];
  return [one(g.was, Math.min(1, 2 - g.mix * 2)), now];
}
