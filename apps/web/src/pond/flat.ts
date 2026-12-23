/**
 * The same pond, drawn on a plain 2D canvas from the same frame. It is what you
 * see first, what a phone without WebGL keeps, and what stands still for people
 * who asked for no motion.
 */
import type { Theme } from "../lib/theme";
import { FRONT, headOf, project, type PondEngine } from "./engine";
import { lookOf } from "./colors";

const rgba = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;

function petal(x: CanvasRenderingContext2D, len: number, wide: number, turn: number, fill: CanvasGradient) {
  x.save();
  x.rotate(turn);
  x.beginPath();
  x.moveTo(0, 0);
  x.bezierCurveTo(-wide, -len * 0.3, -wide * 0.8, -len * 0.78, 0, -len);
  x.bezierCurveTo(wide * 0.8, -len * 0.78, wide, -len * 0.3, 0, 0);
  x.fillStyle = fill;
  x.fill();
  x.restore();
}
const oval = (x: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, fill: string) => {
  x.beginPath();
  x.ellipse(cx, cy, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
  x.fillStyle = fill;
  x.fill();
};

export function drawFlat(canvas: HTMLCanvasElement, engine: PondEngine, theme: Theme) {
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
  oval(x, px, py, u * 1.9, u * 0.42, look.pad);
  oval(x, px, py - u * 0.05, u * 1.72, u * 0.35, rgba(look.padRim, 0.55));
  if (!g.gone) {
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
    oval(x, lx, ly, (0.26 + b.w * 0.24) * unit, (0.26 + b.w * 0.24) * unit * 0.2, look.padRim);
    x.save();
    x.translate(bx, by);
    const tip = b.asleep > 0.5 ? look.asleep : b.me ? look.tip : look.other;
    const fill = x.createLinearGradient(0, 0, 0, -len);
    fill.addColorStop(0, b.asleep > 0.5 ? look.stem : look.foot);
    fill.addColorStop(1, tip);
    const spread = 0.2 + 1.02 * b.open;
    for (const k of [3, -3, 2, -2, 1, -1, 0]) petal(x, len * (1 - 0.07 * Math.abs(k)), len * (0.2 + 0.08 * b.open), (k / 3) * spread, fill);
    if (b.won > 0.02) oval(x, 0, -len * 0.24, len * 0.16 * b.won, len * 0.12 * b.won, "#ffc043");
    x.restore();
  }

  // the cut side of the water, over the feet
  const side = x.createLinearGradient(0, edge, 0, c.h);
  side.addColorStop(0, rgba(look.glassTop, look.glassAlpha[0] + 0.14));
  side.addColorStop(0.55, rgba(look.glassDeep, 0.72));
  side.addColorStop(1, rgba(look.glassDeep, look.glassAlpha[1]));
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
