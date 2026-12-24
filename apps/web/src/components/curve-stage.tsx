/**
 * The price of the next coin, large. It zooms on where the coin stands now:
 * what is sold, the floor, and what your order would do to the price. Every
 * point comes from the coin contract's own curve.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { curve, type CoinView } from "@zinuk/sdk";
import { price } from "../lib/format";

const R = 66, L = 14, T = 18, B = 34;

export function CurveStage({ c, order = 0 }: { c: Pick<CoinView, "config" | "state" | "floor" | "spot">; /** Coins you are about to buy (above 0) or sell (below 0). */ order?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const supply = c.config.curve_units, sold = c.state.curve_sold;
  const pts = useMemo(() => curve.curvePoints(Number(c.state.curve_base) || 1, Math.max(1, supply)), [c.state.curve_base, supply]);
  const at = (x: number) => {
    for (let i = 1; i < pts.length; i++) if (x <= pts[i]![0]) {
      const [x0, y0] = pts[i - 1]!, [x1, y1] = pts[i]!;
      return y0 + ((y1 - y0) * (x - x0)) / Math.max(1, x1 - x0);
    }
    return pts.at(-1)![1];
  };
  const goal = Math.min(supply, Math.max(0, sold + order));
  // Enough room to see an order's effect, without squeezing the part that matters.
  const maxX = Math.min(supply, Math.max(60, Math.ceil((Math.max(sold, goal) * 1.5) / 20) * 20 + 40));
  const maxY = at(maxX) * 1.06;
  const sx = (x: number) => L + (x / maxX) * (w - L - R);
  const sy = (y: number) => T + (1 - y / maxY) * (h - T - B);
  const line = (a: number, b: number) => {
    const xs = [a, ...pts.map((p) => p[0]).filter((x) => x > a && x < b), b];
    return xs.map((x, i) => `${i ? "L" : "M"}${sx(x).toFixed(1)},${sy(at(x)).toFixed(1)}`).join("");
  };
  const step = (() => {
    const rough = maxY / 4, mag = 10 ** Math.floor(Math.log10(rough));
    return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= rough) ?? rough;
  })();
  const ticks: number[] = [];
  for (let y = step; y < maxY * 0.98; y += step) ticks.push(y);
  const floor = Number(c.floor);
  const [lo, hi] = goal >= sold ? [sold, goal] : [goal, sold];
  return (
    <div className="curve-stage" ref={box}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} role="img" aria-label={`The curve is at ${price(c.spot)} USDC. ${sold} of ${supply} sold. Floor ${price(c.floor)}.`}>
          <defs><linearGradient id="cs" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity="0.5" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0.02" /></linearGradient></defs>
          {ticks.map((y) => (
            <g key={y}>
              <line x1={L} x2={w - R} y1={sy(y)} y2={sy(y)} stroke="var(--line)" strokeDasharray="2 6" />
              <text x={w - R + 10} y={sy(y) + 4.5} className="mono">{price(BigInt(Math.round(y)))}</text>
            </g>
          ))}
          <path d={`${line(0, maxX)}L${sx(maxX)},${sy(0)}L${sx(0)},${sy(0)}Z`} fill="url(#cs)" opacity="0.24" />
          <path d={`${line(sold, maxX)}`} fill="none" stroke="var(--line-strong)" strokeWidth="3" strokeDasharray="1 8" strokeLinecap="round" />
          {sold > 0 && <path d={`${line(0, sold)}L${sx(sold)},${sy(0)}L${sx(0)},${sy(0)}Z`} fill="url(#cs)" />}
          {sold > 0 && <path d={line(0, sold)} fill="none" stroke="var(--accent-line)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />}
          {hi > lo && (
            <>
              <path d={`${line(lo, hi)}L${sx(hi)},${sy(0)}L${sx(lo)},${sy(0)}Z`} fill={order > 0 ? "var(--pos)" : "var(--neg)"} fillOpacity="0.2" />
              <path d={line(lo, hi)} fill="none" stroke={order > 0 ? "var(--pos)" : "var(--neg)"} strokeWidth="4" strokeLinecap="round" />
              <circle cx={sx(goal)} cy={sy(at(goal))} r="5" fill={order > 0 ? "var(--pos)" : "var(--neg)"} />
            </>
          )}
          {floor > 0 && floor < maxY && (
            <g>
              <line x1={L} x2={w - R} y1={sy(floor)} y2={sy(floor)} stroke="var(--pos)" strokeWidth="2" />
              {/* The price only climbs to the right, so there it is furthest from the floor. */}
              <text x={w - R - 4} y={sy(floor) - 8} textAnchor="end" style={{ fill: "var(--pos-ink)" }}>Floor {price(c.floor)}</text>
            </g>
          )}
          <circle cx={sx(sold)} cy={sy(at(sold))} r="9" fill="var(--ink)" />
          <circle cx={sx(sold)} cy={sy(at(sold))} r="5" fill="var(--accent)" />
          <text x={L} y={h - 9}>{sold} sold</text>
          <text x={w - R} y={h - 9} textAnchor="end">{maxX}</text>
        </svg>
      )}
    </div>
  );
}
