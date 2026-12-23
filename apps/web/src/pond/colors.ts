/** The pond's two sets of colours: night, and dawn. Kept apart from the shaders, so the drawn pond never loads Three.js. */
import type { Theme } from "../lib/theme";

const LOOK = {
  dark: {
    near: "#2b1767", far: "#6b48d8", glassTop: "#6b42ea", glassDeep: "#0b0519", edge: "#cbb5ff", glint: "#e6dbff",
    key: [1.02, 0.98, 1.14], amb: [0.5, 0.42, 0.72], rim: "#a988ff", deep: "#1a0d45",
    foot: "#6a38df", tip: "#e8dbff", mine: "#ffffff", other: "#a68bef", asleep: "#5c4a93",
    pad: "#3f2b96", padRim: "#8f6bff", stem: "#5a3fc0", star: 1, glassAlpha: [0.34, 0.95],
  },
  light: {
    near: "#b79cff", far: "#f0e7ff", glassTop: "#ab8dfb", glassDeep: "#6d4bdc", edge: "#ffffff", glint: "#ffffff",
    key: [0.5, 0.48, 0.42], amb: [0.68, 0.6, 0.84], rim: "#ffffff", deep: "#8a6be6",
    foot: "#8a55f5", tip: "#faf2ff", mine: "#ffffff", other: "#dccdff", asleep: "#9c86d8",
    pad: "#8468e4", padRim: "#c6b1ff", stem: "#7d5fe0", star: 0, glassAlpha: [0.3, 0.9],
  },
} as const;
export type Look = (typeof LOOK)[Theme];
export const lookOf = (t: Theme): Look => LOOK[t];

