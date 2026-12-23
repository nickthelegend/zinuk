/**
 * The price after every trade, rebuilt from the coin's own events: a buy moves
 * it up its curve, a sale moves it back, and the curve says what the next coin
 * costs there. Nothing between two trades is guessed: the price simply stays.
 */
import { curve, type CoinView } from "@zinuk/sdk";
import type { MarketEvent } from "./api";

export interface Step {
  /** Milliseconds. */
  at: number;
  price: number;
  kind: "open" | "buy" | "sell";
  quantity: number;
}
/**
 * Where each moment stands on the time axis, 0 to 1, with now at the end. Trades
 * come in bursts with days between them, so a pause much longer than the usual
 * one is cut short; `cuts` says after which steps, and the chart marks them.
 */
export function timeline(times: number[], now: number): { at: number[]; end: number; cuts: number[] } {
  const all = [...times, Math.max(now, times.at(-1) ?? now)];
  const gaps = all.slice(1).map((t, i) => Math.max(0, t - all[i]!));
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)] ?? 0;
  const cap = Math.max(10_000, usual * 2.5);
  const cuts = gaps.flatMap((g, i) => (g > cap ? [i] : []));
  let x = 0;
  const at = [0, ...gaps.map((g) => (x += Math.max(cap * 0.12, Math.min(g, cap))))];
  return { at: at.slice(0, -1).map((v) => v / x), end: 1, cuts };
}
export function priceSteps(c: Pick<CoinView, "config" | "state">, events: MarketEvent[]): Step[] {
  const base = BigInt(c.state.curve_base), supply = BigInt(c.config.curve_units);
  const mine = events.filter((e) => e.kind === "settle" || e.kind === "buy" || e.kind === "sell").sort((a, b) => (a.id < b.id ? -1 : 1));
  let sold = 0n;
  const out: Step[] = [];
  for (const e of mine) {
    if (e.kind === "settle") {
      out.push({ at: Date.parse(e.at), price: Number(curve.spot(base, supply, 0n)), kind: "open", quantity: 0 });
      continue;
    }
    const n = BigInt(e.quantity ?? "0");
    sold += e.kind === "buy" ? n : -n;
    if (sold < 0n) return [];
    out.push({ at: Date.parse(e.at), price: Number(curve.spot(base, supply, sold)), kind: e.kind as "buy" | "sell", quantity: Number(n) });
  }
  return out;
}

const DAY = 86_400_000;
/** How far the price moved in the last 24 hours, as a fraction. Null when nobody traded in them. */
export function dayMove(steps: Step[], now: number): number | null {
  const today = steps.filter((x) => x.at > now - DAY);
  if (!today.some((x) => x.kind !== "open")) return null;
  const from = steps.filter((x) => x.at <= now - DAY).at(-1) ?? today[0]!;
  return from.price > 0 ? steps.at(-1)!.price / from.price - 1 : null;
}
