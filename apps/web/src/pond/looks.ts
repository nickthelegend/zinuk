/** The pond's shaders. Colours are used as written, so what a designer picks is what shows. */
import { DoubleSide, FrontSide, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from "three";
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
  /** Dark places on the water: the two pads and the frog above it. Where (x, z), how dark, how wide. */
  shade: { value: Array.from({ length: 3 }, () => new Vector4(0, 0, 0, 1)) },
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

/** Everything solid: petals, stems, leaves, coins. Soft light from the moon, a rim, and the water's colour below the surface. */
export function soft({ foot, tip, gloss = 0, veins = 0, double = false, kind }: { foot: string; tip: string; gloss?: number; veins?: number; double?: boolean; /** Glass with lit edges: a petal or a lily pad. */ kind?: "petal" | "leaf" }) {
  return new ShaderMaterial({
    side: double ? DoubleSide : FrontSide,
    defines: kind ? { [kind.toUpperCase()]: "" } : {},
    uniforms: { ...shared, foot: { value: rgb(foot) }, tip: { value: rgb(tip) }, gloss: { value: gloss }, veins: { value: veins } },
    vertexShader: /* glsl */ `
      attribute vec3 tone;
      #ifdef PETAL
        /** How far it is open, how much of a winner it is, and which ring it belongs to: 0 outside, 1 innermost. */
        attribute vec3 open; attribute vec3 full, fullN; varying vec2 vOpen; varying float vRing;
      #endif
      varying vec3 vTone; varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec3 vL;
      void main() {
        vL = position;
        vec4 p = vec4(position, 1.0); vec3 n = normal;
        vC = vec3(1.0);
        #ifdef PETAL
          float k = smoothstep(0.0, 1.0, open.x);
          p.xyz = mix(position, full, k);
          n = normalize(mix(normal, fullN, k));
          vOpen = open.xy; vRing = open.z;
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
      #ifdef PETAL
        varying vec2 vOpen; varying float vRing;
      #endif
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
        #ifdef PETAL
          // Satin shines broadly and softly; only a closed bud has a polish.
          float shut = 1.0 - smoothstep(0.0, 0.4, vOpen.x);
          c += vec3(0.86, 0.74, 1.0) * pow(max(dot(n, h), 0.0), 9.0) * 0.2;
          c += gloss * vec3(0.96, 0.9, 1.0) * window(n, v) * 0.55 * shut;
        #else
          c += gloss * vec3(1.0) * pow(max(dot(n, h), 0.0), 46.0);
          c += gloss * vec3(0.96, 0.9, 1.0) * window(n, v) * 0.55;
        #endif
        float under = clamp((level - vP.y) * 0.5, 0.0, 0.55);
        // Satin petals: a soft pale edge, and a dark heart between them.
        #ifdef PETAL
          float s = 1.0 - abs(vTone.z);
          float up = smoothstep(0.02, 0.4, vTone.x);
          c = mix(c, vec3(0.84, 0.72, 1.0) * vC, (0.34 * exp(-s * 13.0) + 0.16 * smoothstep(0.8, 1.0, vTone.x)) * up);
          // The inside of the petal is in the shade of the others, and warm where the light of a winner falls on it.
          c *= mix(gl_FrontFacing ? 0.72 : 0.6, 1.0, smoothstep(0.0, gl_FrontFacing ? 0.46 : 0.85, vTone.x));
          c = mix(c, vec3(1.0, 0.7, 0.36), vOpen.y * (gl_FrontFacing ? 0.18 : 0.85) * exp(-vTone.x * mix(5.0, 2.1, vRing)) * mix(0.55, 1.0, vRing));
        #endif
        #ifdef LEAF
          float ra = length(vL.xz), an = atan(vL.x, vL.z);
          c = mix(c, vec3(0.82, 0.71, 1.0), clamp(hair(sin(an * 4.5) * ra, 1.2) * 0.4 * (1.0 - ra) + hair(ra - 0.93, 1.4) * 0.45, 0.0, 1.0) * (1.0 - under));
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
      uniform vec3 near, far, glint, amber, deep; uniform float moon, lit; uniform vec4 shade[3]; varying vec3 vP;
      /** 1 where a wave is wide enough to draw, 0 where it would be finer than a pixel and flicker. */
      float clear(float phase) { return 1.0 - smoothstep(0.35, 1.25, fwidth(phase)); }
      void main() {
        float d = clamp((0.6 - vP.z) / 17.0, 0.0, 1.0);
        float k = sqrt(d);
        vec3 c = mix(near, far, k * 0.85);
        vec2 q = vec2(vP.x, vP.z * 2.6);
        float ripple = sin(q.y * 2.1 + sin(q.x * 0.9 + time * 0.5) * 1.6 + time * 0.9) * 0.5 + 0.5;
        ripple *= sin(q.x * 1.7 + q.y * 0.6 - time * 0.6) * 0.5 + 0.5;
        c += (ripple - 0.25) * 0.07 * clear(q.y * 2.1);
        float path = exp(-pow((vP.x - moon) / (0.9 + 3.4 * d), 2.0));
        float dash = mix(0.34, smoothstep(0.42, 0.95, sin(q.y * 4.6 + sin(q.x * 2.3 + time) * 1.2 + time * 1.3) * 0.5 + 0.5), clear(q.y * 4.6));
        c = mix(c, glint, path * (0.12 + 0.55 * dash) * (0.35 + 0.65 * k));
        for (int i = 0; i < 3; i++) { vec2 e = (vP.xz - shade[i].xy) / (shade[i].w * vec2(1.0, 0.62)); c = mix(c, deep, shade[i].z * exp(-dot(e, e) * 1.6)); }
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

/**
 * A painted picture that stands in the pond and faces the camera. As a MIRROR it
 * lies upside down under the surface: broken by the ripples, fading with depth,
 * and gone where the water ends at the front.
 */
export const painted = (map: Texture, kind?: "MIRROR") =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true, side: DoubleSide, defines: kind ? { [kind]: "" } : {},
    uniforms: { ...shared, map: { value: map }, place: { value: new Vector3() }, at: { value: new Vector2() }, shape: { value: new Vector3(1, 1, 0) }, alpha: { value: 1 }, dark: { value: 0 }, moonlit: { value: 0 }, front: { value: 0.58 } },
    vertexShader: /* glsl */ `
      uniform vec3 place, shape; uniform vec2 at; uniform float level; varying vec2 vUv; varying vec3 vP;
      void main() {
        vUv = uv;
        vec2 q = uv - at;
        float s = sin(shape.z), c = cos(shape.z);
        q = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * shape.xy;
        vP = place + vec3(q, 0.0);
        #ifdef MIRROR
          vP.y = 2.0 * level - vP.y;
        #endif
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform float alpha, dark, level, time, moonlit, front, star; uniform vec3 deep, shape; varying vec2 vUv; varying vec3 vP;
      void main() {
        vec2 p = vUv; float a = alpha;
        #ifdef MIRROR
          vec3 hit = mix(cameraPosition, vP, (level - cameraPosition.y) / (vP.y - cameraPosition.y));
          if (hit.z > front || vP.y > level) discard;
          p.x += sin(hit.z * 9.0 + time * 1.7) * 0.012;
          a *= exp(-(level - vP.y) * 0.75);
        #endif
        vec4 c = texture2D(map, p) * a;
        #ifndef MIRROR
          vec2 e = (vUv - vec2(0.5, 0.53)) * vec2(3.4, 5.6);
          c.rgb = mix(c.rgb, deep * c.a, dark * exp(-dot(e, e)));
          // At night the moon stands to its right: a soft bright edge on that side, whichever way it is turned.
          float s = sin(shape.z), k = cos(shape.z);
          vec2 to = vec2(0.86, 0.5); to = vec2(to.x * k + to.y * s, to.y * k - to.x * s);
          float past = texture2D(map, p + to * 0.02, 2.5).a * a;
          c.rgb = c.rgb * (1.0 + 0.14 * moonlit * star) + vec3(0.83, 0.76, 1.0) * c.a * clamp(c.a - past, 0.0, 1.0) * 0.75 * moonlit * star;
        #endif
        gl_FragColor = c;
      }`,
  });

/** The light a leap leaves behind: bright where the frog is, thin and gone where it was. */
export const trail = () =>
  new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...shared },
    vertexShader: `attribute vec2 place; varying vec2 vQ; void main() { vQ = place; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vQ; uniform float star, time;
      void main() {
        float s = abs(vQ.y * 2.0 - 1.0), core = exp(-s * s * 12.0);
        vec3 veil = mix(vec3(0.5, 0.27, 0.95), vec3(0.64, 0.42, 1.0), star), heart = mix(vec3(0.72, 0.5, 1.0), vec3(0.95, 0.88, 1.0), star);
        // small amber lights ride along, as on the frog's back
        vec2 at = vec2(vQ.x * 15.0, 0.0); float lamp = exp(-(pow((fract(at.x) - 0.5) * 1.7, 2.0) + pow((vQ.y - 0.5 - 0.17 * sin(floor(at.x) * 2.4)) * 4.6, 2.0)) * 26.0);
        gl_FragColor = vec4(mix(mix(veil, heart, core), vec3(1.0, 0.76, 0.3), lamp), min(1.0, (1.0 - s * s) * (0.5 + 0.35 * core) + lamp * 0.9) * pow(1.0 - vQ.x, 0.65) * smoothstep(0.0, 0.1, vQ.x));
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
