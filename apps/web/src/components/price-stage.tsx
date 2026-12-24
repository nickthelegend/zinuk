/**
 * The price over time, large: a step for every trade, the floor under it, and
 * what your order would do. It ends at now, so it moves when somebody trades.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { curve, type CoinView } from "@zinuk/sdk";
import { price } from "../lib/format";
import { timeline, type Step } from "../lib/history";

const R = 82, L = 14, T = 22, B = 34;
const clock = (t: number) => {
  const d = new Date(t);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return Date.now() - t < 20 * 3600_000 ? time : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${time}`;
};

export function PriceStage({ c, steps, order = 0 }: { c: Pick<CoinView, "config" | "state" | "floor" | "spot">; steps: Step[]; /** Coins you are about to buy (above 0) or sell (below 0). */ order?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const now = Number(c.spot), floor = Number(c.floor);
  const goal = Math.min(c.config.curve_units, Math.max(0, c.state.curve_sold + order));
  const next = order ? Number(curve.spot(BigInt(c.state.curve_base), BigInt(c.config.curve_units), BigInt(goal))) : now;

  const time = useMemo(() => timeline(steps.map((s) => s.at), Date.now()), [steps]);
  const all = [...steps.map((s) => s.price), now, next];
  const high = Math.max(...all), low = Math.min(...all);
  const air = Math.max((high - low) * 0.22, high * 0.04);
  const top = high + air;
  const bottom = Math.max(0, Math.min(low - air, floor > 0 && floor > low - (high - low) * 1.4 ? floor - air * 0.6 : Infinity));
  const right = w - R;
  const sx = (at: number) => L + at * (right - L - (order ? 46 : 0));
  const sy = (p: number) => T + (1 - (p - bottom) / Math.max(1e-9, top - bottom)) * (h - T - B);
  const step = (() => {
    const rough = (top - bottom) / 4, mag = 10 ** Math.floor(Math.log10(rough));
    return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= rough) ?? rough;
  })();
  const ticks: number[] = [];
  for (let y = Math.ceil(bottom / step) * step; y < top; y += step) if (Math.abs(sy(y) - sy(now)) > 20) ticks.push(y);
  const lineOf = () => {
    let d = `M${sx(0).toFixed(1)},${sy(steps[0]!.price).toFixed(1)}`;
    steps.slice(1).forEach((s, i) => (d += `H${sx(time.at[i + 1]!).toFixed(1)}V${sy(s.price).toFixed(1)}`));
    return `${d}H${sx(1).toFixed(1)}`;
  };
  const x1 = sx(1), up = next >= now;
  return (
    <div className="curve-stage" ref={box}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} role="img" aria-label={`The price after each of ${steps.length - 1} trades. It started at ${price(Math.round(steps[0]!.price))} USDC and is ${price(c.spot)} now. Floor ${price(c.floor)}.`}>
          <defs><linearGradient id="ps" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity="0.42" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
          {ticks.map((y) => (
            <g key={y}>
              <line x1={L} x2={right} y1={sy(y)} y2={sy(y)} stroke="var(--line)" strokeDasharray="2 6" />
              <text x={right + 8} y={sy(y) + 4.5} className="mono">{price(Math.round(y))}</text>
            </g>
          ))}
          <path d={`${lineOf()}V${h - B}H${L}Z`} fill="url(#ps)" />
          <path d={lineOf()} fill="none" stroke="var(--accent-line)" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
          {time.cuts.map((i) => {
            const x = (sx(time.at[i]!) + sx(time.at[i + 1] ?? 1)) / 2, y = sy(steps[i]!.price);
            return <path key={i} d={`M${x + 1},${y - 9}l-6,18M${x + 8},${y - 9}l-6,18`} stroke="var(--surface)" strokeWidth="4" />;
          })}
          {steps.slice(1).map((s, i) => <circle key={i} cx={sx(time.at[i + 1]!)} cy={sy(s.price)} r="5" fill={s.kind === "buy" ? "var(--pos)" : "var(--neg)"} stroke="var(--surface)" strokeWidth="2" />)}
          {floor > bottom && (
            <g>
              <line x1={L} x2={right} y1={sy(floor)} y2={sy(floor)} stroke="var(--pos)" strokeWidth="2" />
              {/* On the side where the price is further away from it. */}
              <text x={now >= steps[0]!.price ? right - 4 : L + 4} y={sy(floor) - 8} textAnchor={now >= steps[0]!.price ? "end" : "start"} style={{ fill: "var(--pos-ink)" }}>Floor {price(c.floor)}</text>
            </g>
          )}
          {order !== 0 && next !== now && (
            <>
              <path d={`M${x1},${sy(now)}C${x1 + 22},${sy(now)} ${x1 + 22},${sy(next)} ${x1 + 44},${sy(next)}`} fill="none" stroke={up ? "var(--pos)" : "var(--neg)"} strokeWidth="3.5" strokeDasharray="1 7" strokeLinecap="round" />
              <circle cx={x1 + 44} cy={sy(next)} r="5" fill={up ? "var(--pos)" : "var(--neg)"} />
            </>
          )}
          <line x1={x1} x2={right} y1={sy(now)} y2={sy(now)} stroke="var(--accent-line)" strokeWidth="1.5" strokeDasharray="3 5" />
          <circle className="now-ring" cx={x1} cy={sy(now)} r="9" fill="var(--ink)" />
          <circle cx={x1} cy={sy(now)} r="5" fill="var(--accent)" />
          <g transform={`translate(${right + 3},${sy(now) - 13})`}><rect width={R - 5} height="26" rx="9" fill="var(--accent)" /><text x="7" y="18" className="mono" style={{ fill: "var(--on-accent)", fontWeight: 600 }}>{price(c.spot)}</text></g>
          <text x={L} y={h - 9}>{clock(steps[0]!.at)}</text>
          <text x={x1} y={h - 9} textAnchor="end">now</text>
        </svg>
      )}
    </div>
  );
}
