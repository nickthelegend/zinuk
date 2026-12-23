/** The pond's shaders. Colours are used as written, so what a designer picks is what shows. */
import { DoubleSide, FrontSide, ShaderMaterial, Vector2, Vector3, Vector4 } from "three";
import type { Theme } from "../lib/theme";
import { lookOf } from "./colors";

const rgb = (hex: string) => new Vector3(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));

/** Values every material shares, so one write per frame reaches all of them. */
export const shared = {
  time: { value: 0 }, level: { value: 0 }, calm: { value: 0 }, lit: { value: 0 }, pixel: { value: 60 },
  key: { value: new Vector3() }, amb: { value: new Vector3() }, rim: { value: new Vector3() }, deep: { value: new Vector3() },
  near: { value: new Vector3() }, far: { value: new Vector3() }, glassTop: { value: new Vector3() }, glassDeep: { value: new Vector3() },
  edge: { value: new Vector3() }, glint: { value: new Vector3() }, amber: { value: rgb("#ffc043") }, alpha: { value: new Vector2(0.3, 0.9) },
  rings: { value: Array.from({ length: 5 }, () => new Vector4(0, 0, -1, 0)) }, star: { value: 1 }, moon: { value: 4 },
};
export function dress(t: Theme) {
  const l = lookOf(t);
  shared.key.value.set(...(l.key as unknown as [number, number, number]));
  shared.amb.value.set(...(l.amb as unknown as [number, number, number]));
  for (const k of ["rim", "deep", "near", "far", "glassTop", "glassDeep", "edge", "glint"] as const) shared[k].value.copy(rgb(l[k]));
  shared.alpha.value.set(l.glassAlpha[0], l.glassAlpha[1]);
  shared.star.value = l.star;
}
export { rgb };

const WAVE = /* glsl */ `
  uniform float time; uniform float calm; uniform vec4 rings[5];
  float wave(vec2 p) {
    return (1.0 - calm) * (0.035 * sin(p.x * 1.3 + time * 1.1) + 0.028 * sin(p.x * 0.7 - p.y * 1.7 + time * 0.8) + 0.018 * sin(p.y * 2.9 + time * 1.7));
  }
  float ringAt(vec2 p) {
    float s = 0.0;
    for (int i = 0; i < 5; i++) {
      vec4 r = rings[i];
      if (r.z < 0.0) continue;
      float d = length((p - r.xy) * vec2(1.0, 1.35)) - r.z * 1.7;
      s += r.w * exp(-d * d * 26.0) * max(0.0, 1.0 - r.z / 2.6);
    }
    return s;
  }`;

/** Everything solid: petals, stems, pads, the frog. Soft light from the moon, a rim, and the water's colour below the surface. */
export function soft({ foot, tip, gloss = 0, veins = 0, double = false, kind }: { foot: string; tip: string; gloss?: number; veins?: number; double?: boolean; /** Glass with lit edges: a petal, a lily pad, or the launch pad with its panes. */ kind?: "petal" | "leaf" | "launch" }) {
  return new ShaderMaterial({
    side: double ? DoubleSide : FrontSide,
    defines: kind ? { [kind.toUpperCase()]: "" } : {},
    uniforms: { ...shared, foot: { value: rgb(foot) }, tip: { value: rgb(tip) }, gloss: { value: gloss }, veins: { value: veins } },
    vertexShader: /* glsl */ `
      attribute vec3 tone;
      #ifdef PETAL
        attribute float open;
      #endif
      varying vec3 vTone; varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec3 vL;
      void main() {
        vL = position;
        vec4 p = vec4(position, 1.0); vec3 n = normal;
        vC = vec3(1.0);
        #ifdef PETAL
          float v = tone.x;
          float body = smoothstep(0.1, 0.62, v) * (1.0 - pow(v, 7.0));
          p.x += open * tone.z * 0.2 * body;
          p.z += open * (0.16 * v * v * v - 0.12 * body * tone.z * tone.z);
          n = normalize(n + vec3(-tone.z * 0.35, 0.0, 0.0) * open * body);
        #endif
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vC = instanceColor;
        #endif
        p = modelMatrix * p;
        vN = normalize(mat3(modelMatrix) * n); vP = p.xyz; vTone = tone;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 key, amb, rim, deep, foot, tip; uniform float gloss, veins, level;
      varying vec3 vTone; varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec3 vL;
      /** A window's reflection: four small panes, the way the moon lights enamel. */
      float window(vec3 n, vec3 v) {
        vec3 r = reflect(-v, n);
        vec3 d = normalize(vec3(-0.5, 0.62, 0.62)), a = normalize(cross(vec3(0.0, 1.0, 0.0), d)), b = cross(d, a);
        vec2 q = vec2(dot(r, a), dot(r, b)) / max(dot(r, d), 0.05);
        float in1 = (1.0 - smoothstep(0.2, 0.24, abs(q.x))) * (1.0 - smoothstep(0.26, 0.3, abs(q.y))) * step(0.0, dot(r, d));
        return in1 * smoothstep(0.012, 0.035, abs(q.x)) * smoothstep(0.012, 0.035, abs(q.y));
      }
      float hair(float d, float px) { float w = fwidth(d) * px; return 1.0 - smoothstep(w * 0.5, w * 1.5, abs(d)); }
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(cameraPosition - vP);
        vec3 l = normalize(vec3(-0.45, 0.8, 0.55));
        float wrap = clamp((dot(n, l) + 0.45) / 1.45, 0.0, 1.0);
        float through = pow(clamp(dot(v, -reflect(l, n)) * 0.5 + 0.5, 0.0, 1.0), 3.0) * 0.12;
        vec3 base = mix(foot, tip, vTone.x) + veins * vTone.y * 0.1;
        base *= vC;
        vec3 c = base * (amb + key * (wrap * 0.78 + through));
        float edge = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.6);
        c += rim * edge * 0.42;
        vec3 h = normalize(l + v);
        c += gloss * vec3(1.0) * pow(max(dot(n, h), 0.0), 46.0);
        c += gloss * vec3(0.96, 0.9, 1.0) * window(n, v) * 0.8;
        float under = clamp((level - vP.y) * 0.5, 0.0, 0.55);
        // Glass catches light along its edges.
        #ifdef PETAL
          float s = 1.0 - abs(vTone.z);
          c += vec3(0.9, 0.78, 1.0) * vC * (hair(s, 1.7) * 0.75 + 0.3 * exp(-s * 9.0)) * smoothstep(0.02, 0.3, vTone.x);
        #endif
        #ifdef LEAF
          float ra = length(vL.xz), an = atan(vL.x, vL.z);
          c = mix(c, vec3(0.82, 0.71, 1.0), clamp(hair(sin(an * 4.5) * ra, 1.2) * 0.4 * (1.0 - ra) + hair(ra - 0.93, 1.4) * 0.45, 0.0, 1.0) * (1.0 - under));
        #endif
        #ifdef LAUNCH
          float ra = length(vL.xz), an = atan(vL.x, vL.z);
          float top = step(0.03, vL.y) * step(0.3, n.y);
          float panes = hair(cos(an * 4.5) * ra, 1.8) * step(0.45, ra) * step(ra, 0.85);
          c = mix(c, vec3(0.87, 0.77, 1.0), clamp(top * (panes * 0.5 + hair(ra - 0.43, 1.8) * 0.8 + hair(ra - 0.86, 1.4) * 0.5 + 0.16 * exp(-abs(ra - 0.43) * 22.0)), 0.0, 1.0));
        #endif
        c = mix(c, deep, under);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

export const surface = () =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...shared },
    vertexShader: WAVE + /* glsl */ `
      varying vec3 vP;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        p.y += wave(p.xz) + ringAt(p.xz) * 0.05;
        vP = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: WAVE + /* glsl */ `
      uniform vec3 near, far, glint, amber; uniform float moon, lit; varying vec3 vP;
      void main() {
        float d = clamp((0.6 - vP.z) / 17.0, 0.0, 1.0);
        float k = sqrt(d);
        vec3 c = mix(near, far, k * 0.85);
        vec2 q = vec2(vP.x, vP.z * 2.6);
        float ripple = sin(q.y * 2.1 + sin(q.x * 0.9 + time * 0.5) * 1.6 + time * 0.9) * 0.5 + 0.5;
        ripple *= sin(q.x * 1.7 + q.y * 0.6 - time * 0.6) * 0.5 + 0.5;
        c += (ripple - 0.25) * 0.07;
        float path = exp(-pow((vP.x - moon) / (0.9 + 3.4 * d), 2.0));
        float dash = smoothstep(0.42, 0.95, sin(q.y * 4.6 + sin(q.x * 2.3 + time) * 1.2 + time * 1.3) * 0.5 + 0.5);
        c = mix(c, glint, path * (0.12 + 0.55 * dash) * (0.35 + 0.65 * k));
        c = mix(c, glint, clamp(ringAt(vP.xz) * 0.6, 0.0, 0.8));
        c = mix(c, amber, lit * exp(-(0.6 - vP.z) * 2.4) * 0.5);
        gl_FragColor = vec4(c, mix(0.94, 0.0, smoothstep(0.62, 1.0, d)));
      }`,
  });

/** The cut side of the pond. Its top edge is the price line. */
export const glass = () =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...shared },
    vertexShader: WAVE + /* glsl */ `
      varying vec3 vP; varying float vTop;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vTop = wave(p.xz) + ringAt(p.xz) * 0.05;
        p.y += position.y > -0.01 ? vTop : 0.0;
        vP = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 glassTop, glassDeep, edge, amber; uniform vec2 alpha; uniform float level, time, lit, pixel;
      varying vec3 vP; varying float vTop;
      void main() {
        float depth = max(0.0, level + vTop - vP.y);
        float k = 1.0 - exp(-depth * 0.4);
        vec3 c = mix(glassTop, glassDeep, k);
        float shaft = pow(sin(vP.x * 0.8 + vP.y * 0.42 + sin(time * 0.13) * 1.5) * 0.5 + 0.5, 5.0) + 0.6 * pow(sin(vP.x * 1.9 + vP.y * 0.8 - time * 0.11) * 0.5 + 0.5, 7.0);
        c += edge * shaft * 0.16 * exp(-depth * 0.42);
        float a = mix(alpha.x, alpha.y, k);
        float w = 1.6 / pixel;
        float line = 1.0 - smoothstep(w, w * 2.0, depth);
        vec3 lineC = mix(edge, amber, lit);
        c = mix(c, lineC, line * (0.75 + 0.25 * lit));
        a = max(a, line * (0.75 + 0.25 * lit));
        float glow = lit * exp(-depth * 5.0) * 0.6;
        c = mix(c, amber, glow); a = max(a, glow);
        gl_FragColor = vec4(c, a);
      }`,
  });

/** Light above the lit price line. */
export const halo = () =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...shared },
    vertexShader: `varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 amber; uniform float lit; varying float vY; void main() { gl_FragColor = vec4(amber, lit * exp(-vY * 5.5) * 0.42); }`,
  });

export const bubble = () =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...shared, strong: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vP; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN; varying vec3 vP;
      void main() {
        vec3 v = normalize(cameraPosition - vP); vec3 n = normalize(vN);
        float f = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.4);
        // Two window panes high on the left and a small one on the right, clear of the eyes.
        float turn = atan(n.x, n.y), out1 = length(n.xy);
        float shell = smoothstep(0.79, 0.81, out1) * (1.0 - smoothstep(0.9, 0.92, out1)) * step(0.0, n.z);
        float left = smoothstep(-1.12, -1.09, turn) * (1.0 - smoothstep(-0.55, -0.52, turn)) * smoothstep(0.012, 0.03, abs(turn + 0.94));
        float right = smoothstep(0.62, 0.65, turn) * (1.0 - smoothstep(0.86, 0.89, turn));
        float shine = shell * (left * 0.8 + right * 0.6);
        gl_FragColor = vec4(mix(vec3(0.82, 0.74, 1.0), vec3(1.0), shine), clamp(0.05 + f * 0.62 + shine, 0.0, 0.95));
      }`,
  });

/** Round soft points: stars, motes, and the amber fireflies over a bud that won. */
export const points = (color: string, stars = false) =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...shared, color: { value: rgb(color) }, show: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float size; attribute float seed; uniform float time, pixel; varying float vA;
      void main() {
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_PointSize = size * pixel;
        vA = ${stars ? "0.45 + 0.55 * sin(time * (0.5 + seed) + seed * 40.0)" : "0.7 + 0.3 * sin(time * 2.0 + seed * 30.0)"};
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color; uniform float show${stars ? ", star" : ""}; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-d * d * 7.0) * 0.8 + (1.0 - smoothstep(0.12, 0.3, d));
        gl_FragColor = vec4(color, clamp(a, 0.0, 1.0) * vA * show${stars ? " * star" : ""});
      }`,
  });
