/**
 * The same pond, drawn on a plain 2D canvas from the same frame. It is what you
 * see first, what a phone without WebGL keeps, and what stands still for people
 * who asked for no motion.
 */
import type { Theme } from "../lib/theme";
import { FRONT, headOf, project, type PondEngine } from "./engine";
import { lookOf } from "./colors";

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
  // glass catches light along its edge
  x.strokeStyle = "rgba(238,222,255,0.6)";
  x.lineWidth = Math.max(0.8, len * 0.014);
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
const ART = { sit: "frog-sit-dim", pad: "launch-pad", closed: "bud-closed", half: "bud-half", bloom: "bud-bloom" } as const;
export type Art = Partial<Record<keyof typeof ART, HTMLImageElement>>;
/** Where the flower sits in its square picture, without the little stem below it: left, top, right, bottom. */
const HEAD = { closed: [0.2, 0.06, 0.8, 0.745], half: [0.13, 0.075, 0.87, 0.72], bloom: [0.015, 0.065, 0.99, 0.72] } as const;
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

export function drawFlat(canvas: HTMLCanvasElement, engine: PondEngine, theme: Theme, art: Art = {}) {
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

  // the pad and the frog
  const g = f.frog;
  const [px, py] = project(c, g.x, f.level, -3.4);
  const u = project(c, g.x + 1, f.level, -3.4)[0] - px;
  const sits = art.sit && !g.gone && g.y <= f.level + 0.05;
  if (sits) {
    const s = u * 5.1;
    x.drawImage(art.sit!, px - s * 0.5, py - s * 0.81, s, s);
  } else if (art.pad && g.gone) {
    const s = u * 4.15;
    x.drawImage(art.pad, px - s * 0.5, py - s * 0.33, s, s * 0.56);
  } else {
  lily(x, px, py - u * 0.1, u * 1.95, 0.2, u * 0.16, "#5a2bc8", "#8a55f0", "rgba(222,196,255,0.7)");
  oval(x, px, py - u * 0.14, u * 0.82, u * 0.16, "#9a62ff");
  for (let i = 0; i < 17; i++) {
    const a = 0.46 + (i / 16) * (Math.PI * 2 - 0.92);
    oval(x, px + Math.sin(a) * u * 1.84, py - u * 0.12 + Math.cos(a) * u * 0.37, u * 0.035, u * 0.03, f.line ? "#ffd27a" : "#cdb8ff");
  }
  }
  if (!g.gone && !sits) {
    const [fx, fy] = project(c, g.x, g.y, g.z);
    const s = (project(c, g.x + 1, g.y, g.z)[0] - fx) * 1.16;
    x.save();
    x.translate(fx, fy - s * 0.1);
    x.scale((1 + g.crouch * 0.16) / Math.sqrt(g.stretch), (1 - g.crouch * 0.3) * g.stretch);
    for (const k of [-1, 1]) {
      oval(x, k * s * 0.62, -s * 0.2, s * 0.26, s * 0.2, "#6c3fe0");
      for (const j of [-1, 0, 1]) oval(x, k * s * 0.84 + j * s * 0.13, -s * 0.03, s * 0.09, s * 0.06, "#ff8a3d");
    }
    oval(x, 0, -s * 0.46, s * 0.58, s * 0.44, "#7d4bf0");
    oval(x, 0, -s * 0.4, s * 0.36, s * 0.32, "#dccbff");
    oval(x, 0, -s * 0.94, s * 0.68, s * 0.48, "#8a58f7");
    for (const k of [-1, 1]) {
      oval(x, k * s * 0.4, -s * 1.32, s * 0.24, s * 0.24, "#8a58f7");
      oval(x, k * s * 0.4, -s * 1.34, s * 0.17, s * 0.17, "#ffb52e");
      oval(x, k * s * 0.4 + g.lookX * s * 0.05, -s * (1.34 + g.lookY * 0.045), s * 0.09, s * 0.07, "#170a33");
    }
    x.beginPath();
    x.arc(0, -s * 0.98, s * 0.26, Math.PI * 0.18, Math.PI * 0.82);
    x.lineWidth = Math.max(1.4, s * 0.035);
    x.strokeStyle = "#170a33";
    x.lineCap = "round";
    x.stroke();
    x.beginPath();
    x.ellipse(0, -s * 1.06, s * 0.9, s * 0.82, 0, 0, Math.PI * 2);
    x.strokeStyle = "rgba(255,255,255,0.6)";
    x.lineWidth = Math.max(1, s * 0.03);
    x.stroke();
    x.fillStyle = "rgba(220,205,255,0.1)";
    x.fill();
    x.restore();
  }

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
