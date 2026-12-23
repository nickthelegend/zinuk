/**
 * The pond's sounds, made in the browser: no files. Nothing plays before the
 * first press on the page, and the switch stays as somebody set it.
 */
import { useSyncExternalStore } from "react";
import { I, Icon } from "../components/ui";

const KEY = "zinuk.sound";
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let wet: DelayNode | null = null;
const listeners = new Set<() => void>();
let on = (() => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
})();

function start() {
  if (!on) return;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return; // no audio device
    }
    const squeeze = ctx.createDynamicsCompressor();
    out = ctx.createGain();
    out.gain.value = 0.34;
    out.connect(squeeze).connect(ctx.destination);
    // A short echo over water.
    wet = ctx.createDelay(1);
    wet.delayTime.value = 0.19;
    const back = ctx.createGain();
    back.gain.value = 0.26;
    const dull = ctx.createBiquadFilter();
    dull.type = "lowpass";
    dull.frequency.value = 1700;
    wet.connect(dull).connect(back).connect(wet);
    dull.connect(out);
  }
  if (ctx.state === "suspended") void ctx.resume();
}
if (typeof window !== "undefined") for (const e of ["pointerdown", "keydown"]) window.addEventListener(e, start, { passive: true });

function tone(freq: number, { at = 0, len = 0.2, vol = 0.3, type = "sine" as OscillatorType, to = freq, echo = 0.4 } = {}) {
  if (!ctx || !out || !on) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out);
  if (echo && wet) {
    const e = ctx.createGain();
    e.gain.value = echo;
    g.connect(e).connect(wet);
  }
  o.start(t);
  o.stop(t + len + 0.03);
}
function water(len: number, from: number, to: number, vol: number, at = 0) {
  if (!ctx || !out || !on) return;
  const t = ctx.currentTime + at;
  const n = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
  const d = n.getChannelData(0);
  for (let i = 0, last = 0; i < d.length; i++) d[i] = last = last * 0.94 + (Math.random() * 2 - 1) * 0.24;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = n;
  f.type = "bandpass";
  f.Q.value = 0.9;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + len * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(out);
  s.start(t);
}
const drop = (f: number, vol = 0.22, at = 0) => tone(f, { at, len: 0.13, vol, to: f * 2.1 });
/** A pentatonic scale, so any two notes sit well together. */
const NOTES = [196, 220, 261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3, 784, 880];

let lastNotch = 0;
export const sound = {
  /** The price moved a notch: higher price, higher note. `p` runs 0..1. */
  notch(p: number) {
    const now = performance.now();
    if (now - lastNotch < 34) return;
    lastNotch = now;
    tone(NOTES[Math.round(Math.min(1, Math.max(0, p)) * (NOTES.length - 1))]!, { len: 0.07, vol: 0.09, type: "triangle", echo: 0.12 });
  },
  press: () => tone(330, { len: 0.06, vol: 0.12, type: "triangle", echo: 0 }),
  /** While the bud closes. */
  closing: () => tone(170, { len: 0.72, vol: 0.13, to: 370, type: "triangle", echo: 0.1 }),
  letGo: () => tone(300, { len: 0.16, vol: 0.1, to: 170, type: "triangle", echo: 0 }),
  closed() {
    tone(110, { len: 0.22, vol: 0.4, to: 62, echo: 0.2 });
    drop(420, 0.2, 0.05);
  },
  sealed() {
    drop(560, 0.2);
    drop(840, 0.14, 0.09);
  },
  refused() {
    tone(220, { len: 0.22, vol: 0.18, to: 150, type: "sawtooth", echo: 0 });
  },
  arrive: () => drop(300 + Math.random() * 180, 0.15),
  tick: (last: boolean) => tone(last ? 660 : 440, { len: 0.09, vol: 0.13, type: "triangle" }),
  open() {
    [0, 1, 2, 3, 4].forEach((i) => drop(260 + i * 74, 0.16, i * 0.018));
    water(0.6, 500, 1400, 0.2);
  },
  rise: () => {
    water(1.9, 180, 760, 0.5);
    tone(98, { len: 1.8, vol: 0.16, to: 196, echo: 0.1 });
  },
  stop() {
    [196, 293.7, 392].forEach((f) => tone(f, { len: 1.5, vol: 0.14, echo: 0.5 }));
  },
  /** Coins into your flower, and the chord they make. */
  win() {
    [392, 523.3, 659.3, 784].forEach((f, i) => tone(f, { at: i * 0.085, len: 0.6, vol: 0.15, type: "triangle", echo: 0.6 }));
    for (let i = 0; i < 12; i++) tone(NOTES[(i * 5) % 7 + 5]! * 2, { at: i * 0.055, len: 0.09, vol: 0.06, type: "triangle", echo: 0.2 });
  },
  leap() {
    tone(180, { len: 0.7, vol: 0.2, to: 1150, type: "triangle" });
    water(0.8, 300, 2600, 0.24);
  },
  /** Back on a pad: a soft thud and a splash. */
  land() {
    tone(150, { len: 0.2, vol: 0.32, to: 74, echo: 0.2 });
    water(0.5, 900, 300, 0.22);
    drop(480, 0.14, 0.06);
  },
  collect: () => [523.3, 784].forEach((f, i) => tone(f, { at: i * 0.07, len: 0.3, vol: 0.16, type: "triangle" })),
};

/** A short buzz on phones that have one. It follows the same switch as the sound. */
export const buzz = (pattern: number | number[]) => {
  if (on) navigator.vibrate?.(pattern);
};

export function setSound(next: boolean) {
  on = next;
  try {
    localStorage.setItem(KEY, next ? "on" : "off");
  } catch {
    /* a private window */
  }
  if (next) start();
  else void ctx?.suspend();
  listeners.forEach((f) => f());
}
export function SoundSwitch({ className = "icon-btn" }: { className?: string }) {
  const is = useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => on);
  return (
    <button type="button" className={className} aria-label={is ? "Sound off" : "Sound on"} aria-pressed={!is} onClick={() => setSound(!is)}>
      <Icon d={is ? I.sound : I.mute} size={20} />
    </button>
  );
}
