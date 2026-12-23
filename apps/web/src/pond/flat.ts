/**
 * The same pond, drawn on a plain 2D canvas from the same frame. It is what you
 * see first, what a phone without WebGL keeps, and what stands still for people
 * who asked for no motion.
 */
import type { Theme } from "../lib/theme";
import { BACK, FRONT, headOf, padAt, project, type Camera, type PondEngine } from "./engine";
import { lookOf } from "./colors";
import { PAD, PAD_AT, PAD_FLAT, PAD_LIT, PAD_WIDE, placeFrog, type Pictures, type Placed } from "./poses";

const rgba = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;

const blend = (a: string, b: string, k: number, alpha: number) => `rgba(${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k)).join(",")},${alpha})`;

function petal(x: CanvasRenderingContext2D, len: number, wide: number, turn: number, fill: CanvasGradient) {
  x.save();
  x.rotate(turn);
  x.beginPath();
  x.moveTo(0, 0);
  x.bezierCurveTo(-wide, -len * 0.3, -wide * 0.8, -len * 0.78, 0, -len);
  x.bezierCurveTo(wide * 0.8, -len * 0.78, wide, -len * 0.3, 0, 0);
  x.fillStyle = fill;
  x.fill();
  // a soft pale edge
  x.strokeStyle = "rgba(214,184,255,0.4)";
  x.lineWidth = Math.max(0.8, len * 0.02);
  x.stroke();
  x.restore();
}
/** A lily pad seen low from the front, with its notch towards you: radius, squash, thickness. */
function lily(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, squash: number, thick: number, foot: string, top: string, line: string) {
  const outline = (dy: number, k = 1) => {
    x.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = 0.24 + (i / 48) * (Math.PI * 2 - 0.48);
      x.lineTo(cx + Math.sin(a) * r * k, cy + dy + Math.cos(a) * r * squash * k);
    }
    x.lineTo(cx, cy + dy + r * squash * 0.4 * k);
    x.closePath();
  };
  outline(thick);
  x.fillStyle = foot;
  x.fill();
  outline(0);
  x.fillStyle = top;
  x.fill();
  outline(0, 0.88);
  x.strokeStyle = line;
  x.lineWidth = Math.max(0.8, r * 0.012);
  x.stroke();
  x.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = 0.7 + (i / 6) * (Math.PI * 2 - 1.4);
    x.moveTo(cx + Math.sin(a) * r * 0.42, cy + Math.cos(a) * r * squash * 0.42);
    x.lineTo(cx + Math.sin(a) * r * 0.86, cy + Math.cos(a) * r * squash * 0.86);
  }
  x.stroke();
}
const oval = (x: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, fill: string) => {
  x.beginPath();
  x.ellipse(cx, cy, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
  x.fillStyle = fill;
  x.fill();
};

/* ---------- the drawn pictures, for a pond that stays drawn ---------- */
const ART = { closed: "bud-closed", half: "bud-half", bloom: "bud-bloom-front" } as const;
export type Art = Partial<Record<keyof typeof ART, HTMLImageElement>>;
/** Where the flower sits in its square picture, without the little stem below it: left, top, right, bottom. */
const HEAD = { closed: [0.2, 0.06, 0.8, 0.745], half: [0.13, 0.075, 0.87, 0.72], bloom: [0.014, 0.204, 0.986, 0.805] } as const;
let pictures: Art | null = null;
/** Loads the pictures once. Only called when the 3D scene isn't coming. */
export function loadArt(done: () => void): Art {
  if (pictures) return pictures;
  const art: Art = (pictures = {});
  for (const [k, name] of Object.entries(ART) as [keyof typeof ART, string][]) {
    const img = new Image();
    img.onload = () => ((art[k] = img), done());
    img.src = `/pond/${name}.webp`;
  }
  return art;
}
function flower(x: CanvasRenderingContext2D, img: HTMLImageElement, kind: keyof typeof HEAD, bx: number, foot: number, high: number) {
  const [l, t, r, b] = HEAD[kind], s = img.naturalWidth;
  const w = (high * (r - l)) / (b - t);
  x.drawImage(img, l * s, t * s, (r - l) * s, (b - t) * s, bx - w / 2, foot - high, w, high);
}

/** One painted picture, placed as the 3D pond places it. */
function painted(x: CanvasRenderingContext2D, c: Camera, img: HTMLImageElement | undefined, p: Pick<Placed, "x" | "y" | "z" | "side" | "at"> & Partial<Placed>) {
  if (!img || (p.alpha ?? 1) <= 0.004) return;
  const [px, py] = project(c, p.x, p.y, p.z);
  const s = (project(c, p.x + 1, p.y, p.z)[0] - px) * p.side;
  x.save();
  x.globalAlpha *= p.alpha ?? 1;
  x.translate(px, py);
  x.scale(p.wide ?? 1, p.tall ?? 1);
  x.rotate(-(p.turn ?? 0));
  x.drawImage(img, -p.at[0] * s, -p.at[1] * s, s, s);
  x.restore();
}

export function drawFlat(canvas: HTMLCanvasElement, engine: PondEngine, theme: Theme, art: Art = {}, frog: Pictures = {}) {
  const { camera: c, frame: f } = engine;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(c.w * dpr), h = Math.round(c.h * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const x = canvas.getContext("2d")!;
  const look = lookOf(theme);
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, c.w, c.h);

  const edge = project(c, 0, f.level, FRONT)[1];
  const far = project(c, 0, f.level, -17)[1];
  const top = x.createLinearGradient(0, far, 0, edge);
  top.addColorStop(0, rgba(look.far, 0));
  top.addColorStop(0.35, rgba(look.far, 0.75));
  top.addColorStop(1, rgba(look.near, 0.95));
  x.fillStyle = top;
  x.fillRect(0, far, c.w, edge - far);

  // the pads and the frog
  const g = f.frog;
  const start = padAt(c);
  for (const p of [{ x: start, up: 1, lit: f.line }, { ...f.shore, lit: (f.beat?.landed ?? 0) > 0 }]) {
    const look = { x: p.x, y: f.level + 0.05 - 0.7 * (1 - p.up), z: BACK, side: PAD_WIDE * c.pad, at: PAD_AT, tall: PAD_FLAT, alpha: p.up };
    painted(x, c, frog[PAD], look);
    if (p.lit) painted(x, c, frog[PAD_LIT], look);
  }
  const jumper = () => placeFrog(g).forEach((p) => painted(x, c, frog[p.file], { ...p, y: p.y + (g.near === 0 ? 0.09 : 0) }));
  if (g.near <= 0.35) jumper();

  for (const b of f.buds) {
    const [bx, by] = project(c, b.x, b.y, 0);
    const unit = c.u;
    const len = headOf(b.w) * unit;
    x.strokeStyle = look.stem;
    x.lineWidth = Math.max(2, 0.08 * unit);
    x.beginPath();
    x.moveTo(bx, by - len * 0.1);
    x.lineTo(bx, c.h + 10);
    x.stroke();
    const [lx, ly] = project(c, b.x + 0.18 * b.w, f.level, -0.35);
    lily(x, lx, ly, (0.26 + b.w * 0.24) * unit, 0.2, 0.02 * unit, look.pad, look.padRim, "rgba(209,181,255,0.45)");
    const kind = b.open < 0.12 ? "closed" : b.won > 0.3 ? "bloom" : "half";
    if (art[kind]) {
      x.globalAlpha = 1 - 0.35 * b.asleep;
      flower(x, art[kind], kind, bx, by, len * (kind === "bloom" ? 0.72 : kind === "half" ? 0.84 : 0.98));
      x.globalAlpha = 1;
      continue;
    }
    x.save();
    x.translate(bx, by);
    x.scale(1, 1 - 0.34 * b.open);
    const fill = x.createLinearGradient(0, 0, 0, -len);
    fill.addColorStop(0, look.foot);
    fill.addColorStop(1, b.asleep > 0.5 ? look.padRim : look.tip);
    const spread = 0.2 + 1.02 * b.open;
    for (const k of [3, -3, 2, -2, 1, -1, 0]) petal(x, len * (1 - 0.07 * Math.abs(k)), len * (0.34 - 0.05 * b.open), (k / 3) * spread, fill);
    if (!f.beat && b.open < 0.12 && (!b.me || engine.holding.done)) {
      // sealed: a band and its clasp
      x.beginPath();
      x.ellipse(0, -len * 0.42, len * 0.3, len * 0.05, 0, 0, Math.PI);
      x.strokeStyle = "#5a2bd6";
      x.lineWidth = Math.max(1.2, len * 0.035);
      x.stroke();
      oval(x, 0, -len * 0.37, len * 0.085, len * 0.085, "#dcc2ff");
    }
    if (b.won > 0.02) oval(x, 0, -len * 0.24, len * 0.16 * b.won, len * 0.12 * b.won, "#ffc043");
    x.restore();
  }

  if (g.near > 0.35) jumper();
  for (const k of f.coins) {
    const [cx, cy] = project(c, k.x, k.y, k.z);
    oval(x, cx, cy, 0.17 * c.u * (0.35 + 0.65 * Math.abs(Math.cos(k.turn))), 0.17 * c.u, "#ffbd3a");
  }

  // the cut side of the water, over the feet
  const side = x.createLinearGradient(0, edge, 0, c.h);
  // the same fall into the deep as the 3D glass
  for (let i = 0; i <= 6; i++) {
    const k = 1 - Math.exp((-0.4 * (i / 6) * (c.h - edge)) / c.u);
    side.addColorStop(i / 6, blend(look.glassTop, look.glassDeep, k, look.glassAlpha[0] + (look.glassAlpha[1] - look.glassAlpha[0]) * k));
  }
  x.fillStyle = side;
  x.fillRect(0, edge, c.w, c.h - edge);
  if (f.line) {
    const glow = x.createLinearGradient(0, edge - 26, 0, edge + 16);
    glow.addColorStop(0, "rgba(255,192,67,0)");
    glow.addColorStop(0.62, "rgba(255,192,67,0.42)");
    glow.addColorStop(1, "rgba(255,192,67,0)");
    x.fillStyle = glow;
    x.fillRect(0, edge - 26, c.w, 42);
  }
  x.fillStyle = f.line ? "#ffc043" : rgba(look.edge, 0.8);
  x.fillRect(0, edge - 1.5, c.w, 3);
}
