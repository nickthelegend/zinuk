/** Geometry for the pond, built once from a few numbers. No model files. */
import { BufferAttribute, BufferGeometry, SphereGeometry } from "three";

function grid(cols: number, rows: number, at: (u: number, v: number) => { p: [number, number, number]; c: [number, number, number] }) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const { p, c } = at(i / cols, j / rows);
    pos.push(...p);
    col.push(...c);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, d = a + cols + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("tone", new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * One petal, foot at 0, one unit long, in two shapes the shader moves between:
 * `position` is cupped, so that a ring of them closes into a bud; `full` is the
 * same petal in bloom, broad, rounded and lifting its tip. `tone`: 0 foot to
 * 1 tip, vein, -1 to 1 from edge to edge.
 */
export const petal = () => {
  const bud = grid(12, 18, (u, v) => {
    const side = u * 2 - 1;
    const out = 0.37 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.74)), 0.82) + 0.03 * (1 - v);
    const a = side * (0.66 + 0.5 * v * v);
    // One edge lies over the next petal and the other under it, so neighbours never cut through each other.
    const r = out * (1 + side * 0.075);
    return { p: [Math.sin(a) * (r + 0.045 * (1 - v)), v * (1 - 0.07 * side * side * v), Math.cos(a) * r], c: [v, Math.abs(side) < 0.15 ? 1 : 0, side] };
  });
  const full = grid(12, 18, (u, v) => {
    const side = u * 2 - 1;
    // widest above the middle, and a tip that is round with only a hint of a point
    const wide = 0.375 * Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, v * 0.985), 0.92)), 0.66) * (1 - 0.1 * v) + 0.045 * (1 - v);
    const belly = 0.2 * Math.sin(Math.PI * Math.min(1, v * 0.86)) - 0.12 * v * v * v;
    return { p: [side * wide * (1 - 0.1 * side * side), v - 0.03 * side * side, belly - 0.42 * side * side * wide + 0.02 * side], c: [0, 0, 0] };
  });
  bud.setAttribute("full", full.getAttribute("position"));
  bud.setAttribute("fullN", full.getAttribute("normal"));
  return bud;
};

/** A lily pad with its notch, one unit across the radius. `rim` turns its edge up. */
export const pad = (rim: number) =>
  grid(44, 7, (u, v) => {
    const notch = 0.2;
    const a = notch + u * (Math.PI * 2 - notch * 2);
    const edge = Math.min(1, Math.min(u, 1 - u) * 26);
    const r = v * (0.9 + 0.1 * edge) * (1 + 0.018 * Math.sin(a * 5));
    const up = v > 0.82 ? rim * ((v - 0.82) / 0.18) : 0.03 * Math.sin(v * 3);
    const vein = Math.abs(Math.sin(a * 5.5)) < 0.12 ? 1 : 0;
    return { p: [Math.sin(a) * r, up, Math.cos(a) * r], c: [v, vein * (1 - v * 0.6), v > 0.84 ? 1 : 0] };
  });

/** A smooth ball whose tone runs from its back (0) to its belly (1). */
export function ball(sx: number, sy: number, sz: number, belly = 0, seg = 28) {
  const g = new SphereGeometry(1, seg, Math.round(seg * 0.7));
  const p = g.getAttribute("position");
  const tone = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    const k = belly * Math.max(0, Math.min(1, (z * 0.95 - y * 0.75 - 0.42) * 2.6));
    tone[i * 3] = k * k * (3 - 2 * k);
  }
  g.setAttribute("tone", new BufferAttribute(tone, 3));
  g.scale(sx, sy, sz);
  g.computeVertexNormals();
  return g;
}
/** Gives any three geometry the tone attribute the material reads. */
export function plain<T extends BufferGeometry>(g: T): T {
  g.setAttribute("tone", new BufferAttribute(new Float32Array(g.getAttribute("position").count * 3), 3));
  return g;
}
