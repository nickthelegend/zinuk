/**
 * The pond in 3D. It loads after the first paint and draws whatever the engine's
 * frame says; it decides nothing. Shapes are made here from numbers, no files.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot, extend, useFrame, useThree, type ReconcilerRoot } from "@react-three/fiber";
import {
  BufferAttribute, BufferGeometry, CapsuleGeometry, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Object3D, PerspectiveCamera, PlaneGeometry, Points, SphereGeometry, TorusGeometry, Vector3,
  type ShaderMaterial,
  type WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Theme } from "../lib/theme";
import { FOV, FRONT, headOf, type PondEngine } from "./engine";
import { lookOf } from "./colors";
import { bubble, dress, glass, halo, points, rgb, shared, soft, surface } from "./looks";
import { ball, launchPad, pad, petal, plain } from "./shapes";

const MAX = 64;
/** Three rings of petals: how many, how far they lean out when open, and how long they are. */
const RINGS = [
  { n: 8, lean: 1.3, size: 1, turn: 0 },
  { n: 6, lean: 0.86, size: 0.94, turn: 0.4 },
  { n: 5, lean: 0.42, size: 0.76, turn: 0.1 },
];
const PETALS = RINGS.reduce((s, r) => s + r.n, 0);
const FLIES = 7;
/** Lifts a flower a hair, so that one standing at the price line stands on it. */
const LIFT = 0.1;

/** Moves the engine, then the camera, then every shared value, before anything draws. */
function Driver({ engine, drive, theme, onSlow }: { engine: PondEngine; drive: (dt: number) => void; theme: Theme; onSlow: () => void }) {
  const { camera, gl, size, setDpr } = useThree();
  useEffect(() => dress(theme), [theme]);
  const pace = useRef({ n: 0, sum: 0, low: false });
  useFrame((_, raw) => {
    // A tab that slept hands over one huge step.
    const dt = Math.min(raw, 0.05);
    drive(dt);
    const f = engine.frame, c = engine.camera;
    const cam = camera as PerspectiveCamera;
    cam.position.set(0, c.y, c.z);
    cam.rotation.set(-c.pitch, 0, 0);
    if (cam.fov !== FOV || cam.aspect !== size.width / size.height) {
      cam.fov = FOV;
      cam.aspect = size.width / size.height;
      cam.updateProjectionMatrix();
    }
    shared.time.value += dt;
    shared.level.value = f.level;
    shared.moon.value = f.frog.x;
    shared.calm.value = f.calm;
    shared.lit.value += ((f.line ? 1 : 0) - shared.lit.value) * (1 - Math.exp(-9 * dt));
    shared.pixel.value = c.u * gl.getPixelRatio();
    shared.rings.value.forEach((v, i) => {
      const r = f.rings[i];
      if (r) v.set(r.x, r.z, r.age, r.size);
      else v.set(0, 0, -1, 0);
    });
    // Sharpness first, then the drawn pond: a slow machine keeps every move and number.
    const p = pace.current;
    if (raw < 0.25) {
      p.n++;
      p.sum += raw;
    }
    if (p.n === 90) {
      const mean = p.sum / p.n;
      if (mean > 0.026 && !p.low) {
        p.low = true;
        setDpr(1);
      } else if (mean > 0.042) onSlow();
      p.n = p.sum = 0;
    }
  }, -1);
  return null;
}

function Water() {
  const parts = useMemo(() => {
    const top = new PlaneGeometry(64, 17.6, 130, 34);
    top.rotateX(-Math.PI / 2);
    top.translate(0, 0, FRONT - 8.8);
    const side = new PlaneGeometry(64, 16, 200, 1);
    side.translate(0, -8, FRONT);
    const light = new PlaneGeometry(64, 1.1);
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
    const petals = tinted(petal(), soft({ foot: look.foot, tip: look.tip, gloss: 0.42, veins: 0.3, double: true, kind: "petal" }), MAX * PETALS);
    petals.geometry.setAttribute("open", new InstancedBufferAttribute(new Float32Array(MAX * PETALS), 1));
    const stems = tinted(plain(new CylinderGeometry(0.035, 0.05, 1, 8).translate(0, -0.5, 0)), soft({ foot: look.stem, tip: look.stem, gloss: 0.1 }), MAX);
    const leaves = tinted(pad(0.02), soft({ foot: look.pad, tip: look.padRim, gloss: 0.2, double: true, kind: "leaf" }), MAX);
    const hearts = tinted(ball(1, 0.92, 1, 0, 22), soft({ foot: "#ffc043", tip: "#ffc043", gloss: 0.6 }), MAX);
    // The clasp of a sealed bud: a band around it and a pressed seal in front, both one unit to the bud's length.
    const bands = tinted(plain(new TorusGeometry(0.385, 0.017, 8, 40).rotateX(Math.PI / 2)), soft({ foot: "#5a2bd6", tip: "#5a2bd6", gloss: 0.7 }), MAX);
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
          const s = tall * r.size * (1 - 0.05 * ring);
          grow.makeScale(s * (0.92 + 0.3 * b.open + squeeze), s * (1 - squeeze), s * (0.92 + squeeze));
          o.matrix.copy(place).multiply(spin).multiply(lean).multiply(grow);
          petals.setMatrixAt(k, o.matrix);
          petals.instanceColor!.setXYZ(k, c.x, c.y, c.z);
          opened.setX(k, b.open);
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
        const s = tall * 0.24 * b.won;
        o.position.set(b.x + sway, b.y + LIFT + tall * 0.27, tall * 0.1);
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

const at = (g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
};

/** The mascot, after its model sheet: small, round, violet; big amber eyes, orange toe pads, a clear bubble for a helmet. */
function Frog({ engine }: { engine: PondEngine }) {
  const parts = useMemo(() => {
    const skin = mergeGeometries([
      at(ball(0.54, 0.5, 0.48, 1.15), 0, 0.5, 0),
      at(ball(0.72, 0.5, 0.56, 1), 0, 1.02, 0.08),
      ...[-1, 1].map((s) => at(ball(0.31, 0.31, 0.27, 0, 24), s * 0.43, 1.3, 0.16)),
    ]);
    const both = (f: (s: number) => BufferGeometry[]) => mergeGeometries([-1, 1].flatMap(f));
    const toe = (r: number) => ball(r, r * 0.86, r, 0, 16);
    // Arms turn about the shoulder, legs about the hip, each with its own toes.
    const arm = at(plain(new CapsuleGeometry(0.1, 0.38, 6, 14)), 0, -0.26, 0.12, -0.42);
    const hand = mergeGeometries([-0.5, 0, 0.5].map((k) => at(toe(0.095), k * 0.29, -0.52, 0.42 - Math.abs(k) * 0.1)));
    const legs = both((s) => [
      at(ball(0.34, 0.31, 0.42, 0, 24), s * 0.56, 0.32, -0.02, 0, s * 0.45),
      at(plain(new CapsuleGeometry(0.09, 0.34, 6, 12)), s * 0.74, 0.1, 0.28, Math.PI / 2, s * 0.35),
    ]).translate(0, -0.34, 0.05);
    const toes = both((s) => [-0.5, 0, 0.5].map((k) => at(toe(0.105), s * 0.84 + k * 0.34, 0.08, 0.58 - Math.abs(k) * 0.12))).translate(0, -0.34, 0.05);
    const smile = plain(new TorusGeometry(0.22, 0.017, 6, 26, Math.PI * 0.66));
    smile.rotateZ(Math.PI + Math.PI * 0.17).scale(1, 0.5, 1).translate(0, 0.95, 0.64);
    const lamps = mergeGeometries(Array.from({ length: 17 }, (_, i) => {
      const a = 0.46 + (i / 16) * (Math.PI * 2 - 0.92);
      return at(ball(0.024, 0.024, 0.024, 0, 8), Math.sin(a) * 0.93, 0.15, Math.cos(a) * 0.93);
    }));
    return {
      skin, arm, hand, legs, toes, smile, lamps,
      rim: ball(0.235, 0.245, 0.14, 0, 26), iris: ball(0.2, 0.21, 0.14, 0, 26), pupil: ball(0.125, 0.145, 0.07, 0, 22), spark: ball(0.045, 0.045, 0.02, 0, 12), sparkle: ball(0.02, 0.02, 0.014, 0, 8),
      helmet: new SphereGeometry(1, 44, 30), collar: plain(new TorusGeometry(0.57, 0.065, 12, 48).rotateX(Math.PI / 2)),
      violet: soft({ foot: "#6a34d8", tip: "#dcb4ff", gloss: 0.5 }), orange: soft({ foot: "#ff9420", tip: "#ff9420", gloss: 0.55 }), ring: soft({ foot: "#ff8a14", tip: "#ff8a14", gloss: 0.4 }), amber: soft({ foot: "#ffc02e", tip: "#ffc02e", gloss: 0.3 }),
      dark: soft({ foot: "#2a0b4a", tip: "#2a0b4a", gloss: 0.5 }), white: soft({ foot: "#ffffff", tip: "#ffffff" }), band: soft({ foot: "#5a2fc4", tip: "#5a2fc4", gloss: 0.8 }), glass: bubble(),
      padBig: launchPad(), padLook: soft({ foot: "#9a62ff", tip: "#5a2bc8", gloss: 0.4, double: true, kind: "launch" }),
      lampOff: soft({ foot: "#cdb8ff", tip: "#cdb8ff" }), lampOn: soft({ foot: "#ffd27a", tip: "#ffd27a", gloss: 0.8 }),
    };
  }, []);
  const root = useRef<Group>(null), body = useRef<Group>(null), legs = useRef<Group>(null), arms = useRef<Group>(null), eyes = useRef<Group>(null), pupils = useRef<Group>(null), raft = useRef<Group>(null), lamps = useRef<Mesh>(null);
  useFrame(() => {
    const g = engine.frame.frog;
    const t = shared.time.value;
    const bob = Math.sin(t * 1.1) * 0.03 * (1 - engine.frame.calm * 0.5);
    raft.current!.position.set(g.x, engine.frame.level + 0.05 + bob - g.crouch * 0.09, -3.4);
    raft.current!.rotation.set(0.02, 0.12, Math.sin(t * 0.8) * 0.02);
    lamps.current!.material = shared.lit.value > 0.5 ? parts.lampOn : parts.lampOff;
    root.current!.visible = !g.gone;
    const breathe = Math.sin(t * 2.1) * 0.012;
    root.current!.position.set(g.x, g.y + 0.29 + bob * (g.y > engine.frame.level + 0.01 ? 0 : 1) - g.crouch * 0.09, g.z);
    root.current!.rotation.set(-g.turn * 0.35, -0.2 + g.lookX * 0.4, 0);
    body.current!.scale.set((1 + g.crouch * 0.16 - breathe) / Math.sqrt(g.stretch), (1 - g.crouch * 0.3 + breathe) * g.stretch, (1 + g.crouch * 0.12) / Math.sqrt(g.stretch));
    // In the air it lets its legs hang and reaches for the moon.
    const air = Math.min(1, Math.max(0, (g.y - engine.frame.level) / 0.7));
    legs.current!.rotation.x = 1.05 * air;
    legs.current!.scale.set(1 - 0.28 * air, 1, 1 + 0.45 * air);
    arms.current!.children.forEach((arm, i) => {
      const s = i ? 1 : -1;
      arm.rotation.set(0.5 * air, 0, s * (0.1 + 1.9 * air));
      arm.position.x = s * (0.31 + 0.2 * air);
      arm.scale.y = 1 + 0.3 * air;
    });
    const blink = Math.max(0, 1 - Math.abs(((t + 1.3) % 4.1) - 0.09) * 14);
    eyes.current!.scale.y = 1 - 0.9 * blink;
    pupils.current!.position.set(g.lookX * 0.055, g.lookY * 0.05, 0);
  });
  return (
    <>
      <group ref={raft} scale={[1.95, 1.5, 1.75]}>
        <mesh geometry={parts.padBig} material={parts.padLook} renderOrder={2} />
        <mesh ref={lamps} geometry={parts.lamps} material={parts.lampOff} renderOrder={2} />
      </group>
      <group ref={root} scale={1.2}>
        <group ref={body}>
          <mesh geometry={parts.skin} material={parts.violet} renderOrder={3} />
          <group ref={arms}>
            {[-1, 1].map((s) => (
              <group key={s} position={[s * 0.31, 0.6, 0.3]}>
                <mesh geometry={parts.arm} material={parts.violet} renderOrder={3} />
                <mesh geometry={parts.hand} material={parts.orange} renderOrder={3} />
              </group>
            ))}
          </group>
          <group ref={legs} position={[0, 0.34, -0.05]}>
            <mesh geometry={parts.legs} material={parts.violet} renderOrder={3} />
            <mesh geometry={parts.toes} material={parts.orange} renderOrder={3} />
          </group>
          <mesh geometry={parts.smile} material={parts.dark} renderOrder={3} />
          <group ref={eyes} position={[0, 1.31, 0.33]}>
            {[-1, 1].map((s) => (
              <group key={s} position={[s * 0.44, 0, 0]} rotation={[0, s * 0.2, 0]}>
                <mesh geometry={parts.rim} material={parts.ring} renderOrder={3} />
                <mesh geometry={parts.iris} material={parts.amber} position={[0, 0, 0.022]} renderOrder={3} />
              </group>
            ))}
            <group ref={pupils}>
              {[-1, 1].map((s) => (
                <group key={s} position={[s * 0.46, 0, 0.112]}>
                  <mesh geometry={parts.pupil} material={parts.dark} renderOrder={3} />
                  <mesh geometry={parts.spark} material={parts.white} position={[0.035, 0.06, 0.055]} renderOrder={3} />
                  <mesh geometry={parts.sparkle} material={parts.white} position={[-0.04, -0.05, 0.06]} renderOrder={3} />
                </group>
              ))}
            </group>
          </group>
          <mesh geometry={parts.collar} material={parts.band} position={[0, 0.62, 0.05]} renderOrder={3} />
          <mesh geometry={parts.helmet} material={parts.glass} position={[0, 1.15, 0.08]} scale={[0.94, 0.86, 0.86]} renderOrder={5} />
        </group>
      </group>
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
      trail: cloud(34, 5, () => [0, -99, 0], (r) => 0.12 + r() * 0.26), trailLook: points(theme === "dark" ? "#d9caff" : "#8a55f5"),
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
    // what the frog leaves behind on its way up
    const g = engine.frame.frog, tail = parts.trail.getAttribute("position") as BufferAttribute;
    const flying = g.y > engine.frame.level + 0.05 && !g.gone;
    for (let i = 0; i < tail.count; i++) {
      const down = (i / tail.count) ** 1.3 * Math.min(5.5, g.y - engine.frame.level);
      tail.setXYZ(i, flying ? g.x + Math.sin(i * 2.4 + t * 5) * (0.12 + down * 0.1) : 0, flying ? g.y - down : -99, g.z - 0.3);
    }
    tail.needsUpdate = true;
  });
  return (
    <>
      <points geometry={parts.stars} material={parts.starLook} frustumCulled={false} renderOrder={0} />
      <group ref={motes}><points geometry={parts.motes} material={parts.moteLook} frustumCulled={false} renderOrder={5} /></group>
      <points geometry={parts.trail} material={parts.trailLook} frustumCulled={false} renderOrder={2} />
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
      camera: { fov: FOV, near: 1, far: 90 },
    }).then(async () => {
      if (!on) return;
      const store = r.render(
        <>
          <Driver engine={engine} drive={drive} theme={theme} onSlow={onLost} />
          <Water />
          <Buds engine={engine} theme={theme} />
          <Frog engine={engine} />
          <Sparks engine={engine} theme={theme} />
        </>,
      );
      if (warm.current) return;
      // The graphics card compiles the materials while the drawn pond goes on. Left to the first frame, that froze the page for most of a second.
      for (let i = 0; i < 60 && on && !store.getState().scene.children.length; i++) await nextFrame();
      if (!on) return;
      // One compile for the scene, however often new bids or a new size bring us back here. A card that takes longer than this draws anyway.
      const { gl, scene, camera } = store.getState();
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
