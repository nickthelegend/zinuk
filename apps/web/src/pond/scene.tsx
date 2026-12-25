/**
 * The pond in 3D. It loads after the first paint and draws whatever the engine's
 * frame says; it decides nothing. Shapes are made here from numbers, no files.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot, extend, useFrame, useThree, type ReconcilerRoot } from "@react-three/fiber";
import {
  BufferAttribute, BufferGeometry, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, LinearMipmapLinearFilter, Matrix4, Mesh, Object3D, PerspectiveCamera, PlaneGeometry, Points, Texture, TorusGeometry, Vector3,
  type ShaderMaterial,
  type WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Theme } from "../lib/theme";
import { BACK, FAR, FOV, FRONT, headOf, TAIL, WATER, type PondEngine } from "./engine";
import { lookOf } from "./colors";
import { dress, glass, halo, painted, points, rgb, shared, soft, surface, trail } from "./looks";
import { loadFrog, PAD, PAD_AT, PAD_FLAT, PAD_LIT, PAD_WIDE, placeFrog, POSES, type Pictures } from "./poses";
import { ball, pad, petal, plain } from "./shapes";

const MAX = 64;
/** Three rings of petals: how many, how far they lean out when open, and how long they are. */
const RINGS = [
  { n: 8, lean: 1.36, size: 1, turn: 0 },
  { n: 6, lean: 0.92, size: 0.92, turn: 0.4 },
  { n: 5, lean: 0.52, size: 0.72, turn: 0.1 },
];
const PETALS = RINGS.reduce((s, r) => s + r.n, 0);
const FLIES = 7;
/** Lifts a flower a hair, so that one standing at the price line stands on it. */
const LIFT = 0.1;

/** Moves the engine, then the camera, then every shared value, before anything draws. */
function Driver({ engine, drive, theme, onSlow }: { engine: PondEngine; drive: (dt: number) => void; theme: Theme; onSlow: () => void }) {
  const { camera, gl, size, setDpr } = useThree();
  useEffect(() => dress(theme), [theme]);
  const pace = useRef({ n: -90, sum: 0, slow: 0, low: false });
  useFrame((_, raw) => {
    // A tab that slept hands over one huge step.
    const dt = Math.min(raw, 0.05);
    drive(dt);
    const f = engine.frame, c = engine.camera;
    const cam = camera as PerspectiveCamera;
    cam.position.set(c.x, c.y, c.z);
    cam.rotation.set(-c.pitch, 0, 0);
    if (cam.fov !== FOV || cam.aspect !== size.width / size.height) {
      cam.fov = FOV;
      cam.aspect = size.width / size.height;
      cam.updateProjectionMatrix();
    }
    shared.time.value += dt;
    shared.level.value = f.level;
    shared.moon.value = engine.camera.home;
    shared.calm.value = f.calm;
    shared.lit.value += ((f.line ? 1 : 0) - shared.lit.value) * (1 - Math.exp(-9 * dt));
    shared.pixel.value = c.u * gl.getPixelRatio();
    shared.rings.value.forEach((v, i) => {
      const r = f.rings[i];
      if (r) v.set(r.x, r.z, r.age, r.size);
      else v.set(0, 0, -1, 0);
    });
    // Sharpness first, then the drawn pond: a slow machine keeps every move and number. The first frames share the
    // machine with the page that is still loading, so they don't count, and one slow second is not a slow machine.
    const p = pace.current;
    if (raw < 0.25) {
      p.n++;
      if (p.n > 0) p.sum += raw;
    }
    if (p.n === 90) {
      const mean = p.sum / p.n;
      p.slow = mean > 0.026 ? p.slow + 1 : 0;
      if (p.slow >= 2 && !p.low) {
        p.low = true;
        p.slow = 0;
        setDpr(1);
      } else if (p.slow >= 2 && mean > 0.042) onSlow();
      p.n = p.sum = 0;
    }
  }, -1);
  return null;
}

function Water() {
  const parts = useMemo(() => {
    const top = new PlaneGeometry(WATER.across, WATER.away, 260, 34);
    top.rotateX(-Math.PI / 2);
    top.translate(0, 0, FRONT - WATER.away / 2);
    // Deep enough for a tall panel over its foot, which draws the pond small.
    const side = new PlaneGeometry(WATER.across, WATER.down, 400, 1);
    side.translate(0, -WATER.down / 2, FRONT);
    const light = new PlaneGeometry(WATER.across, 1.1);
    light.translate(0, 0.55, FRONT + 0.02);
    return { top, side, light, surface: surface(), glass: glass(), halo: halo() };
  }, []);
  const ref = useRef<Group>(null);
  useFrame(() => ref.current!.position.setY(shared.level.value));
  return (
    <group ref={ref}>
      <mesh geometry={parts.top} material={parts.surface} renderOrder={1} frustumCulled={false} />
      <mesh geometry={parts.side} material={parts.glass} renderOrder={6} frustumCulled={false} />
      <mesh geometry={parts.light} material={parts.halo} renderOrder={7} frustumCulled={false} />
    </group>
  );
}

const o = new Object3D();
const spin = new Matrix4(), lean = new Matrix4(), place = new Matrix4(), grow = new Matrix4();

function Buds({ engine, theme }: { engine: PondEngine; theme: Theme }) {
  const look = lookOf(theme);
  const parts = useMemo(() => {
    const tinted = (g: BufferGeometry, m: ShaderMaterial, n: number) => {
      const mesh = new InstancedMesh(g, m, n);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      mesh.frustumCulled = false;
      mesh.count = 0;
      return mesh;
    };
    const petals = tinted(petal(), soft({ foot: look.foot, tip: look.tip, gloss: 0.42, veins: 0.18, double: true, kind: "petal" }), MAX * PETALS);
    petals.geometry.setAttribute("open", new InstancedBufferAttribute(new Float32Array(MAX * PETALS * 3), 3));
    const stems = tinted(plain(new CylinderGeometry(0.035, 0.05, 1, 8).translate(0, -0.5, 0)), soft({ foot: look.stem, tip: look.stem, gloss: 0.1 }), MAX);
    const leaves = tinted(pad(0.02), soft({ foot: look.pad, tip: look.padRim, gloss: 0.2, double: true, kind: "leaf" }), MAX);
    const hearts = tinted(ball(1, 0.92, 1, 0, 22), soft({ foot: "#ffc043", tip: "#ffc043", gloss: 0.6 }), MAX);
    // The clasp of a sealed bud: a band around it and a pressed seal in front, both one unit to the bud's length.
    const bands = tinted(plain(new TorusGeometry(0.376, 0.017, 8, 40).rotateX(Math.PI / 2)), soft({ foot: "#5a2bd6", tip: "#5a2bd6", gloss: 0.7 }), MAX);
    const seals = tinted(ball(0.088, 0.088, 0.03, 0, 18), soft({ foot: "#dcc2ff", tip: "#dcc2ff", gloss: 0.5 }), MAX);
    return { petals, stems, leaves, hearts, bands, seals };
  }, [look]);
  useEffect(() => () => void Object.values(parts).forEach((m) => { m.geometry.dispose(); (m.material as ShaderMaterial).dispose(); m.dispose(); }), [parts]);
  const tint = useMemo(() => ({ mine: rgb(look.mine), other: rgb(look.other), asleep: rgb(look.asleep), c: new Vector3() }), [look]);
  const turns = useMemo(() => Array.from({ length: MAX }, (_, i) => i * 2.399), []);

  useFrame(() => {
    const { petals, stems, leaves, hearts, bands, seals } = parts;
    const t = shared.time.value;
    const buds = engine.frame.buds.slice(0, MAX);
    const opened = petals.geometry.getAttribute("open") as InstancedBufferAttribute;
    let k = 0, h = 0, sealed = 0;
    buds.forEach((b, i) => {
      const sway = Math.sin(t * 0.9 + i * 1.7) * 0.035 * (1 - engine.frame.calm * 0.6);
      const tall = headOf(b.w);
      // Closing squeezes the bud, so a hold is felt and not only seen.
      const squeeze = b.me && engine.holding.p > 0 && !engine.holding.done ? Math.sin(engine.holding.p * 26) * 0.02 : 0;
      const c = tint.c.copy(b.me ? tint.mine : b.won > 0.5 ? tint.mine : tint.other).lerp(tint.asleep, b.asleep);
      // A sleeper is thinner front to back, so that it stays behind the glass however big the bid was.
      // An open flower leans towards you, so you look into it.
      place.makeRotationX(0.36 * b.open).scale(o.scale.set(1, 1, 1 - 0.55 * b.asleep)).setPosition(b.x + sway, b.y + LIFT, 0);
      let ring = 0;
      for (const r of RINGS) {
        for (let j = 0; j < r.n; j++) {
          spin.makeRotationY((j / r.n) * Math.PI * 2 + r.turn + turns[i]! * 0.2);
          lean.makeRotationX(r.lean * b.open + 0.02 * ring);
          const s = tall * r.size * (1 - 0.05 * ring) * (1 + 0.06 * b.gulp);
          grow.makeScale(s * (0.92 + 0.12 * b.open + squeeze), s * (1 - squeeze), s * (0.92 + squeeze));
          o.matrix.copy(place).multiply(spin).multiply(lean).multiply(grow);
          petals.setMatrixAt(k, o.matrix);
          petals.instanceColor!.setXYZ(k, c.x, c.y, c.z);
          opened.setXYZ(k, b.open, b.won, ring / (RINGS.length - 1));
          k++;
        }
        ring++;
      }
      o.position.set(b.x + sway, b.y + LIFT + tall * 0.06, 0);
      o.rotation.set(0, 0, 0);
      o.scale.set(1 + b.w * 0.35, b.y + 9, 1 + b.w * 0.35);
      o.updateMatrix();
      stems.setMatrixAt(i, o.matrix);
      const lw = 0.26 + b.w * 0.24;
      o.position.set(b.x + 0.18 * b.w, engine.frame.level + 0.02 + Math.sin(t * 1.1 + i) * 0.012, -0.35);
      o.rotation.set(0.05, turns[i]!, 0.03);
      o.scale.set(lw, lw, lw);
      o.updateMatrix();
      leaves.setMatrixAt(i, o.matrix);
      if (!engine.frame.beat && b.open < 0.12 && (!b.me || engine.holding.done)) {
        o.rotation.set(0, 0, 0);
        o.scale.setScalar(tall);
        o.position.set(b.x + sway, b.y + LIFT + tall * 0.4, 0);
        o.updateMatrix();
        bands.setMatrixAt(sealed, o.matrix);
        o.position.z = tall * 0.385;
        o.updateMatrix();
        seals.setMatrixAt(sealed++, o.matrix);
      }
      if (b.won > 0.01) {
        const s = tall * 0.13 * b.won * (1 + 0.4 * b.gulp);
        o.position.set(b.x + sway, b.y + LIFT + tall * 0.33, tall * 0.12);
        o.rotation.set(0, 0, 0);
        o.scale.set(s, s, s);
        o.updateMatrix();
        hearts.setMatrixAt(h++, o.matrix);
      }
    });
    petals.count = k;
    stems.count = leaves.count = buds.length;
    hearts.count = h;
    bands.count = seals.count = sealed;
    for (const m of [petals, stems, leaves, hearts, bands, seals]) m.instanceMatrix.needsUpdate = true;
    petals.instanceColor!.needsUpdate = opened.needsUpdate = true;
  });
  return (
    <>
      <primitive object={parts.stems} renderOrder={2} />
      <primitive object={parts.leaves} renderOrder={3} />
      <primitive object={parts.petals} renderOrder={4} />
      <primitive object={parts.hearts} renderOrder={4} />
      <primitive object={parts.bands} renderOrder={4} />
      <primitive object={parts.seals} renderOrder={4} />
    </>
  );
}

/** The painted pictures as textures. Colours stay as painted, and edges as clean as in the picture. */
function texturesOf(pictures: Pictures) {
  return new Map(Object.entries(pictures).map(([name, img]) => {
    const t = new Texture(img);
    t.premultiplyAlpha = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return [name, t];
  }));
}
/** One painted picture standing in the pond, facing the camera. Mirrored in the water it is drawn a second time, under it. */
function card(map: Texture, kind?: "MIRROR") {
  const m = new Mesh(SQUARE, painted(map, kind));
  m.frustumCulled = false;
  m.visible = false;
  return m;
}
const SQUARE = new PlaneGeometry(1, 1);
type Look = { x: number; y: number; z: number; at: [number, number]; side: number; wide?: number; tall?: number; turn?: number; alpha: number };
function show(m: Mesh, p: Look, over = false) {
  const u = (m.material as ShaderMaterial).uniforms;
  u.place!.value.set(p.x, p.y, p.z);
  u.at!.value.set(p.at[0], 1 - p.at[1]);
  u.shape!.value.set(p.side * (p.wide ?? 1), p.side * (p.tall ?? 1), p.turn ?? 0);
  u.alpha!.value = p.alpha;
  m.visible = p.alpha > 0.004;
  (m.material as ShaderMaterial).depthTest = !over;
}

/** The frog, its pads, their mirror images, the ribbon behind it and the coins it drops. All of it follows the engine's frame. */
function Frog({ engine, art }: { engine: PondEngine; art: Map<string, Texture> }) {
  const parts = useMemo(() => {
    const sit = art.get(POSES.sit.file)!, pad = art.get(PAD)!, lit = art.get(PAD_LIT)!;
    const pads = [0, 1].map(() => ({ up: card(pad), lit: card(lit), under: card(pad, "MIRROR") }));
    const frogs = [0, 1].map(() => ({ up: card(sit), under: card(sit, "MIRROR") }));
    for (const p of pads) [p.under, p.up, p.lit].forEach((m, i) => (m.renderOrder = 2 + i * 0.01));
    for (const f of frogs) (f.under.renderOrder = 1.5, f.up.renderOrder = 5);
    const tail = new BufferGeometry();
    tail.setAttribute("position", new BufferAttribute(new Float32Array(TAIL * 6), 3));
    tail.setAttribute("place", new BufferAttribute(new Float32Array(Array.from({ length: TAIL * 2 }, (_, i) => [Math.floor(i / 2) / (TAIL - 1), i % 2]).flat()), 2));
    tail.setIndex(Array.from({ length: TAIL - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]).flat());
    const ribbon = new Mesh(tail, trail());
    ribbon.frustumCulled = false;
    ribbon.renderOrder = 4.8;
    const coins = new InstancedMesh(
      mergeGeometries([plain(new CylinderGeometry(0.16, 0.16, 0.034, 26)), plain(new TorusGeometry(0.16, 0.024, 8, 30).rotateX(Math.PI / 2))].map((g) => g.toNonIndexed())),
      soft({ foot: "#ffbd3a", tip: "#ffbd3a", gloss: 0.22 }), 96);
    coins.frustumCulled = false;
    coins.count = 0;
    coins.renderOrder = 5.1;
    return { pads, frogs, ribbon, coins };
  }, [art]);
  useEffect(() => () => {
    for (const m of [...parts.pads.flatMap((p) => [p.up, p.lit, p.under]), ...parts.frogs.flatMap((f) => [f.up, f.under])]) (m.material as ShaderMaterial).dispose();
    parts.ribbon.geometry.dispose();
    (parts.ribbon.material as ShaderMaterial).dispose();
    parts.coins.geometry.dispose();
    (parts.coins.material as ShaderMaterial).dispose();
    parts.coins.dispose();
  }, [parts]);
  useFrame(() => {
    const f = engine.frame, g = f.frog, t = shared.time.value;
    const bob = (x: number) => Math.sin(t * 1.1 + x) * 0.03 * (1 - f.calm * 0.5);
    const start = f.start, big = engine.camera.frog, wide = engine.camera.pad;
    const home = Math.abs(g.x - start) < 0.01, away = Math.abs(g.x - f.shore.x) < 0.01;
    // the two pads
    [{ x: start, up: 1, lit: shared.lit.value, weight: home ? 1 - g.squash : 0, on: home }, { ...f.shore, lit: (f.beat?.landed ?? 0) > 0 ? 1 : 0, weight: away ? 1 - g.squash : 0, on: away && f.shore.up > 0 }].forEach((p, i) => {
      const { up, lit, under } = parts.pads[i]!;
      const look = { x: p.x, y: f.level + 0.05 + bob(p.x) - 0.7 * (1 - p.up) - Math.max(0, p.weight) * 0.3, z: BACK, at: PAD_AT, side: PAD_WIDE * wide, tall: PAD_FLAT, alpha: p.up };
      show(up, look);
      const was = (lit.userData.lit as number | undefined) ?? 0;
      lit.userData.lit = was + (p.lit - was) * 0.12;
      show(lit, { ...look, alpha: p.up * lit.userData.lit });
      show(under, { ...look, alpha: p.up * 0.34 });
      shared.shade.value[i]!.set(p.x, BACK + 0.5, p.up * 0.5, 2.5 * wide);
      // the frog's own shadow on the pad
      for (const m of [up, lit]) (m.material as ShaderMaterial).uniforms.dark!.value = p.on ? 0.55 : 0;
    });
    shared.shade.value[2]!.set(g.x, Math.min(0.2, g.z), g.near * 0.42, (1.5 + g.near) * big);
    // the frog
    const lift = home || away ? 0.09 + bob(g.x) - Math.max(0, 1 - g.squash) * 0.3 : 0;
    const placed = placeFrog(g, Math.sin(t * 2.1));
    parts.frogs.forEach(({ up, under }, i) => {
      const p = placed[i];
      if (!p) return void (up.visible = under.visible = false);
      const map = art.get(p.file)!;
      for (const m of [up, under]) (m.material as ShaderMaterial).uniforms.map!.value = map;
      const look = { ...p, y: p.y + lift };
      show(up, look, g.near > 0.35);
      show(under, { ...look, alpha: p.alpha * (engine.camera.tight ? 0.3 : 0.75) * (1 - g.near) });
      (up.material as ShaderMaterial).uniforms.moonlit!.value = 1;
      // Beside the bids there is open water below the pad, so its picture runs on over the cut side.
      (under.material as ShaderMaterial).uniforms.front!.value = engine.camera.tight ? 0.58 : 99;
    });
    // the ribbon
    const { ribbon, coins } = parts;
    const path = engine.path();
    ribbon.visible = !!path;
    if (path) {
      const pos = ribbon.geometry.getAttribute("position") as BufferAttribute;
      path.forEach((q, i) => {
        const w = (0.06 + 0.42 * (1 - i / (TAIL - 1)) ** 0.75) * q.size;
        pos.setXYZ(i * 2, q.x + q.nx * w, q.y + q.ny * w, q.z);
        pos.setXYZ(i * 2 + 1, q.x - q.nx * w, q.y - q.ny * w, q.z);
      });
      pos.needsUpdate = true;
    }
    // the coins
    coins.count = Math.min(96, f.coins.length);
    for (let i = 0; i < coins.count; i++) {
      const c = f.coins[i]!;
      o.position.set(c.x, c.y, c.z);
      o.rotation.set(1.1 + c.turn, 0.4, c.turn * 0.7);
      o.scale.setScalar(1.35);
      o.updateMatrix();
      coins.setMatrixAt(i, o.matrix);
    }
    coins.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      {parts.pads.flatMap((p, i) => [p.under, p.up, p.lit].map((m, k) => <primitive key={`p${i}${k}`} object={m} />))}
      {parts.frogs.flatMap((f, i) => [f.under, f.up].map((m, k) => <primitive key={`f${i}${k}`} object={m} />))}
      <primitive object={parts.ribbon} />
      <primitive object={parts.coins} />
    </>
  );
}

const spread = (seed: number) => {
  // One fixed scatter, the same on every visit.
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};

function Sparks({ engine, theme }: { engine: PondEngine; theme: Theme }) {
  const parts = useMemo(() => {
    const cloud = (n: number, seed: number, at: (r: () => number) => [number, number, number], size: (r: () => number) => number) => {
      const r = spread(seed);
      const g = new BufferGeometry();
      const pos = new Float32Array(n * 3), sizes = new Float32Array(n), seeds = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        pos.set(at(r), i * 3);
        sizes[i] = size(r);
        seeds[i] = r();
      }
      g.setAttribute("position", new BufferAttribute(pos, 3));
      g.setAttribute("size", new BufferAttribute(sizes, 1));
      g.setAttribute("seed", new BufferAttribute(seeds, 1));
      return g;
    };
    return {
      stars: cloud(150, 7, (r) => [(r() - 0.5) * 62, 3 + r() * 17, -22 - r() * 6], (r) => 0.05 + r() * r() * 0.16), starLook: points("#e4d8ff", true),
      motes: cloud(30, 21, (r) => [(r() - 0.5) * 16, r() * 7, -6 + r() * 5], (r) => 0.05 + r() * 0.09), moteLook: points(theme === "dark" ? "#b79bff" : "#ffffff"),
      flies: cloud(16 * FLIES, 11, () => [0, -99, 0], (r) => 0.1 + r() * 0.13), flyLook: points("#ffc043"),
    };
  }, [theme]);
  const motes = useRef<Group>(null);
  useFrame(() => {
    const t = shared.time.value;
    motes.current!.position.set(Math.sin(t * 0.12) * 0.8, Math.sin(t * 0.2) * 0.3, 0);
    const pos = parts.flies.getAttribute("position") as BufferAttribute;
    const won = engine.frame.buds.filter((b) => b.won > 0.02).slice(0, 16);
    for (let i = 0; i < pos.count; i++) {
      const b = won[Math.floor(i / FLIES)];
      if (!b) {
        if (pos.getY(i) > -90) pos.setXYZ(i, 0, -99, 0);
        continue;
      }
      const a = i * 2.4 + t * (0.5 + (i % 5) * 0.13);
      const up = ((t * (0.16 + (i % 7) * 0.02) + i * 0.37) % 1) * 1.5;
      pos.setXYZ(i, b.x + Math.cos(a) * b.w * 0.4 * (1 - up * 0.35), b.y + 0.15 + up * b.won, Math.sin(a) * b.w * 0.35 + 0.2);
    }
    pos.needsUpdate = true;
    parts.flyLook.uniforms.show!.value = shared.lit.value;
  });
  return (
    <>
      <points geometry={parts.stars} material={parts.starLook} frustumCulled={false} renderOrder={0} />
      <group ref={motes}><points geometry={parts.motes} material={parts.moteLook} frustumCulled={false} renderOrder={5} /></group>
      <points geometry={parts.flies} material={parts.flyLook} frustumCulled={false} renderOrder={8} />
    </>
  );
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

/** React Three Fiber without its `<Canvas>`: that one pulls in all of Three.js, this takes the three kinds of object used here. */
extend({ Group, Mesh, Points });

export default function Scene({ engine, drive, theme, awake, onReady, onLost }: { engine: PondEngine; drive: (dt: number) => void; theme: Theme; awake: boolean; onReady: () => void; onLost: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const root = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const warm = useRef(false);
  const warming = useRef<Promise<unknown> | null>(null);
  const art = useRef<Map<string, Texture> | null>(null);
  const [size, setSize] = useState<{ width: number; height: number; top: number; left: number } | null>(null);
  useEffect(() => {
    const el = box.current!;
    const fit = () => el.clientWidth && el.clientHeight && setSize({ width: el.clientWidth, height: el.clientHeight, top: 0, left: 0 });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // A canvas that has been given back can't be used again, so each mount makes its own.
    const canvas = document.createElement("canvas");
    canvas.className = "pond-3d";
    el.append(canvas);
    canvas.addEventListener("webglcontextlost", (e) => (e.preventDefault(), onLost()), { once: true });
    root.current = createRoot(canvas);
    return () => {
      ro.disconnect();
      root.current?.unmount();
      root.current = null;
      warm.current = false;
      warming.current = null;
      art.current?.forEach((t) => t.dispose());
      art.current = null;
      canvas.remove();
    };
  }, [onLost]);
  useEffect(() => {
    const r = root.current;
    if (!r || !size) return;
    let on = true;
    dress(theme);
    void r.configure({
      size, frameloop: awake && warm.current ? "always" : "never", dpr: [1, 1.75],
      gl: { antialias: true, alpha: true, powerPreference: "high-performance" },
      camera: { fov: FOV, near: 1, far: FAR },
    }).then(async () => {
      const pictures = await loadFrog();
      if (!on) return;
      art.current ??= texturesOf(pictures);
      const store = r.render(
        <>
          <Driver engine={engine} drive={drive} theme={theme} onSlow={onLost} />
          <Water />
          <Buds engine={engine} theme={theme} />
          <Frog engine={engine} art={art.current} />
          <Sparks engine={engine} theme={theme} />
        </>,
      );
      if (warm.current) return;
      // The graphics card compiles the materials while the drawn pond goes on. Left to the first frame, that froze the page for most of a second.
      for (let i = 0; i < 60 && on && !store.getState().scene.children.length; i++) await nextFrame();
      if (!on) return;
      // One compile for the scene, however often new bids or a new size bring us back here. A card that takes longer than this draws anyway.
      const { gl, scene, camera } = store.getState();
      // The pictures go to the graphics card now, one a frame, and not in the middle of the leap.
      if (!warming.current) for (const t of art.current.values()) {
        (gl as WebGLRenderer).initTexture(t);
        await nextFrame();
        if (!on) return;
      }
      warming.current ??= Promise.race([(gl as WebGLRenderer).compileAsync(scene, camera), new Promise((r) => setTimeout(r, 6000))]);
      await warming.current;
      if (!on) return;
      warm.current = true;
      store.getState().setFrameloop(awake ? "always" : "never");
      await nextFrame();
      await nextFrame();
      if (on) onReady();
    }).catch(onLost);
    return () => void (on = false);
  }, [engine, drive, theme, awake, size, onReady, onLost]);
  return <div ref={box} className="pond-gl-in" aria-hidden="true" />;
}
