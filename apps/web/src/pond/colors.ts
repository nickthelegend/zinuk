/** The pond's two sets of colours: night, and dawn. Kept apart from the shaders, so the drawn pond never loads Three.js. */
import type { Theme } from "../lib/theme";

const LOOK = {
  dark: {
    near: "#2b1767", far: "#6b48d8", glassTop: "#6b42ea", glassDeep: "#0b0519", edge: "#cbb5ff", glint: "#e6dbff",
    key: [1.02, 0.98, 1.14], amb: [0.5, 0.42, 0.72], rim: "#a988ff", deep: "#1a0d45",
    foot: "#5426cf", tip: "#b184ff", mine: "#ffffff", other: "#d8ccf5", asleep: "#7d6ab0",
    pad: "#4a28b0", padRim: "#7f4cf0", stem: "#6d3fdc", star: 1, glassAlpha: [0.34, 0.95],
  },
  light: {
    near: "#b79cff", far: "#f0e7ff", glassTop: "#b89dff", glassDeep: "#7452e0", edge: "#ffffff", glint: "#ffffff",
    key: [0.5, 0.48, 0.42], amb: [0.68, 0.6, 0.84], rim: "#ffffff", deep: "#8a6be6",
    foot: "#6c39e6", tip: "#c39cff", mine: "#ffffff", other: "#eadfff", asleep: "#b7a3e6",
    pad: "#6a42d8", padRim: "#a57cff", stem: "#7a4ce8", star: 0, glassAlpha: [0.3, 0.9],
  },
} as const;
export type Look = (typeof LOOK)[Theme];
export const lookOf = (t: Theme): Look => LOOK[t];

