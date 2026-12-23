import { useSyncExternalStore } from "react";
import { Appearance, Platform, StyleSheet } from "react-native";

import "styled-components/native";

/**
 * Zinuk's two themes: the pond at night and the pond at dawn, the same colours
 * as the web app.
 *
 * On the web each colour is a CSS variable, so the switch repaints the page
 * that is open. A native build reads the phone's own setting when it starts.
 *
 * Amber means the price line or a win, and nothing else.
 */
export type Scheme = "dark" | "light";
const NIGHT = {
  bg: "#0e0720",
  /** Cards, sheets. */
  surface: "#1a1035",
  /** Wells and chips on a card. */
  surfaceAlt: "#251849",
  /** A deep block with light text on it, in both themes: the tab bar, the wallet card. */
  ink: "#2a1a5a",
  inkSoft: "#3a2478",
  text: "#f4efff",
  muted: "#b7a8dd",
  faint: "#a596cf",
  onInk: "#f4efff",
  /** Quieter text on a deep block. */
  onInkMuted: "#c3b5e6",
  line: "#33225f",
  lineStrong: "#4a3585",
  /** What you press, and what is chosen. */
  accent: "#7a45f5",
  accentPress: "#6a35e0",
  accentSoft: "#2b1b5c",
  /** The accent as text on a deep block. */
  accentText: "#cbb8ff",
  onAccent: "#ffffff",
  amber: "#ffc043",
  onAmber: "#2a1600",
  /** Direction, always beside a word or an arrow. */
  pos: "#3ddc97",
  neg: "#ff8f86",
  posSoft: "rgba(61,220,151,0.14)",
  negSoft: "rgba(255,122,112,0.15)",
  buy: "#1fbf7c",
  onBuy: "#03130c",
  sell: "#ff6b61",
  onSell: "#1c0503",
  lilacSoft: "#2c1d5a",
  off: "#3a2d63",
  /** A like, and nothing else. */
  heart: "#ff4d8d",
  /** Coins redeemed at the floor: a drop back into the pond. */
  burnInk: "#cbb8ff",
  ember: "#b79bff",
  burnSoft: "rgba(167,125,255,0.18)",
  focus: "#d9caff",
  canvas: "#08040f",
  shade: "rgba(4,1,14,0.5)",
};
const DAWN: typeof NIGHT = {
  bg: "#f1ebff",
  surface: "#ffffff",
  surfaceAlt: "#f3eeff",
  ink: "#2a1566",
  inkSoft: "#5a35c4",
  text: "#1a0d3d",
  muted: "#5f4f8c",
  faint: "#6a5a97",
  onInk: "#f7f3ff",
  onInkMuted: "#cdbff0",
  line: "#dccffb",
  lineStrong: "#bda8ee",
  accent: "#6a35e0",
  accentPress: "#5726c4",
  accentSoft: "#e6dbff",
  accentText: "#cdb9ff",
  onAccent: "#ffffff",
  amber: "#ffc043",
  onAmber: "#2a1600",
  pos: "#0a6b4b",
  neg: "#b3261c",
  posSoft: "rgba(14,159,110,0.13)",
  negSoft: "rgba(217,45,32,0.10)",
  buy: "#0a7a51",
  onBuy: "#ffffff",
  sell: "#c62a1f",
  onSell: "#ffffff",
  lilacSoft: "#e6dbff",
  off: "#d9cff2",
  heart: "#e0266a",
  burnInk: "#4b2fa8",
  ember: "#b79bff",
  burnSoft: "rgba(106,53,224,0.12)",
  focus: "#4418c9",
  canvas: "#e3d8fb",
  shade: "rgba(26,13,61,0.42)",
};
/** The same in both: a video wants a dark room. */
const ROOM = {
  night: "#08040f",
  nightRaised: "rgba(20,10,46,0.82)",
  nightLine: "rgba(244,239,255,0.16)",
  onNight: "#ffffff",
  onNightMuted: "rgba(255,255,255,0.72)",
  /** Chart series, in fixed order. */
  series: ["#a77dff", "#2fbf86", "#5fa8ff", "#ff8fc0"],
};

const KEY = "zinuk.theme";
const web = Platform.OS === "web" && typeof document !== "undefined";
const systemLight = () => (web ? window.matchMedia("(prefers-color-scheme: light)").matches : Appearance.getColorScheme() === "light");
/** What somebody chose here or in the web app, which keeps it under the same name; else what the system says. */
function saved(): Scheme | null {
  try {
    const v = web ? localStorage.getItem(KEY) : null;
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}
let current: Scheme = saved() ?? (systemLight() ? "light" : "dark");
const listeners = new Set<() => void>();
const sheet = (c: typeof NIGHT) => Object.entries(c).map(([k, v]) => `--z-${k}:${v}`).join(";");
if (web) {
  const tag = document.createElement("style");
  tag.textContent = `:root{${sheet(NIGHT)};color-scheme:dark}:root[data-theme="light"]{${sheet(DAWN)};color-scheme:light}html,body{background:var(--z-bg)}`;
  document.head.appendChild(tag);
  document.documentElement.dataset.theme = current;
}
export function setScheme(next: Scheme) {
  current = next;
  if (web) {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* a private window: it holds until the page closes */
    }
  }
  listeners.forEach((f) => f());
}
export const useScheme = (): Scheme => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => current, () => current);
/** The switch only works where the colours are live. */
export const canSwitch = web;

const live = web ? (Object.fromEntries(Object.keys(NIGHT).map((k) => [k, `var(--z-${k})`])) as typeof NIGHT) : current === "light" ? DAWN : NIGHT;

export const theme = {
  colors: { ...live, ...ROOM },

  radius: { sm: 10, md: 16, lg: 22, xl: 30, pill: 999 },

  space: (n: number) => n * 4,

  /** One type scale, ratio about 1.15. Every size in the app comes from it. */
  type: {
    micro: { size: 13, height: 16, tracking: 0.2 },
    caption: { size: 14, height: 18, tracking: 0 },
    label: { size: 15, height: 20, tracking: -0.1 },
    body: { size: 16, height: 23, tracking: -0.1 },
    lead: { size: 17, height: 25, tracking: -0.2 },
    title: { size: 21, height: 26, tracking: -0.4 },
    heading: { size: 26, height: 30, tracking: -0.5 },
    screen: { size: 30, height: 34, tracking: -0.8 },
    display: { size: 40, height: 44, tracking: -1.2 },
  },

  hairline: StyleSheet.hairlineWidth,

  shadow: {
    card: {
      shadowColor: "#12063a",
      shadowOpacity: 0.07,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 5 },
      elevation: 3,
    },
    raised: {
      shadowColor: "#12063a",
      shadowOpacity: 0.14,
      shadowRadius: 22,
      shadowOffset: { width: 0, height: 10 },
      elevation: 10,
    },
  },
} as const;

export type Theme = typeof theme;

declare module "styled-components/native" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  export interface DefaultTheme extends Theme {}
}
