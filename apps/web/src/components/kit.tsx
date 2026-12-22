/**
 * Juno's signature components, taken from the UI redo references
 * (design-references/picks/juno-stellar.md): Zora's coin list and coin page,
 * a time strip with the live cell inverted, a segmented progress bar, a framed
 * money card with an amount well, a slider, rows that open in place, a
 * reaction tray, a profile header and a sticky CTA dock.
 * Every number they show is passed in from chain reads; nothing here invents data.
 */
import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { curve, sampleAccount } from "@juno/sdk";
import { NavLink } from "react-router-dom";
import { ErrorBox, I, Icon, Spinner } from "./ui";
import { AnimatePresence, CountUp, EASE_OUT, m, Pill } from "./motion";
import { short } from "../lib/format";
import { useWallet } from "../lib/wallet";

/* ---------- art ---------- */
export type UiArt = "coin-face" | "sealed-envelope" | "coin-stack" | "randomness-orb" | "veto-shield" | "empty-stage" | "empty-wallet" | "split-ticket"
  | "lost-compass" | "setup-plug" | "rain-cloud" | "hourglass" | "milestone-flag" | "milestone-unlock" | "refund-coin" | "alarm-clock"
  | "tip-jar" | "passkey" | "anchor-bank" | "open-envelope" | "balance-scale" | "pencil-sparkle" | "rocket-rest" | "flame-vault"
  | "gift-check" | "key-ring" | "swap-coins";
const UI_ALT: Record<UiArt, string> = {
  "coin-face": "A lilac coin with a lime rim and a small smiling face",
  "sealed-envelope": "A lilac envelope sealed with a lime padlock seal",
  "coin-stack": "A short stack of lime coins",
  "randomness-orb": "A lilac orb with a lime die floating inside",
  "veto-shield": "A lilac shield with a raised lime hand",
  "empty-stage": "An empty little stage under a lime spotlight",
  "empty-wallet": "An open, empty lilac wallet",
  "split-ticket": "A ticket torn in two, both halves high-fiving",
  "lost-compass": "A puzzled lilac compass with a spinning lime needle",
  "setup-plug": "A lilac plug waiting beside a lime socket",
  "rain-cloud": "A worried lilac cloud with a small lime lightning bolt",
  hourglass: "A lilac hourglass with lime sand running",
  "milestone-flag": "A lime flag planted on a little lilac hill",
  "milestone-unlock": "An open lilac padlock with lime coins popping out",
  "refund-coin": "A lime coin riding a return arrow back",
  "alarm-clock": "A sleepy lilac alarm clock",
  "tip-jar": "A jar of lime coins with a butterfly on the lid",
  passkey: "A lilac key whose bow is a fingerprint",
  "anchor-bank": "A little lilac bank with a coin flying out of the door",
  "open-envelope": "An opened lilac envelope with a card rising out",
  "balance-scale": "A lilac balance scale with both pans level",
  "pencil-sparkle": "A lilac pencil writing a lime squiggle",
  "rocket-rest": "A sleeping lilac rocket on its launch stand",
  "flame-vault": "A lilac vault with a lime flame melting a coin",
  "gift-check": "A lilac gift box with a lime check badge",
  "key-ring": "A key ring holding a lilac phone fob and a lime fob",
  "swap-coins": "A lilac coin and a lime coin swapping places",
};
/** One of the redo's generated pieces (Codex image tool, see README art credits). */
export function UiArtImg({ name, size = 96, float = true, delay = 0 }: { name: UiArt; size?: number; float?: boolean; delay?: 0 | 1 | 2 | 3 }) {
  return (
    <img
      src={`/art/ui/${name}.webp`}
      width={size}
      height={size}
      alt={UI_ALT[name]}
      loading="lazy"
      decoding="async"
      className={float ? `float-s d${delay}` : ""}
      style={{ width: size, height: size, objectFit: "contain", flex: "none" }}
    />
  );
}

/* ---------- avatars (kit defaults; nobody has a profile photo on chain) ---------- */
const ANIMALS = ["bunny", "cat", "frog", "bear", "fox", "duck", "owl", "alien"] as const;
/** The five sample accounts are the cat, fox, bunny, duck and owl. Everyone else gets one of the others, so nobody looks like a sample. */
const OTHERS = ANIMALS.filter((a) => !["cat", "fox", "bunny", "duck", "owl"].includes(a));
export function hashOf(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}
/** A default animal avatar picked from the address, with Juno's ring. */
export function KitAvatar({ address, size = 40, ring = false }: { address: string; size?: number; ring?: boolean }) {
  const a = sampleAccount(address)?.animal ?? OTHERS[hashOf(address || "juno") % OTHERS.length];
  return (
    <img
      src={`/art/kit/avatar-${a}.png`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={ring ? "kav ring" : "kav"}
      style={{ width: size, height: size }}
    />
  );
}

/* ---------- number ticker ---------- */
/** Counts up to a value once when it scrolls into view; static under reduced motion. */
export function Ticker({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  return <CountUp value={value} format={(n) => `${n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`} />;
}

/* ---------- time strip (m77) ---------- */
export interface StripCell { label: string; sub?: string }
/** Cells for each phase; past ones lime, the live one inverted ink, the rest quiet. */
export function PhaseStrip({ cells, now, label }: { cells: StripCell[]; now: number; label: string }) {
  return (
    <ol className="strip" aria-label={label} style={{ "--n": cells.length } as CSSProperties}>
      {cells.map((c, i) => (
        <li key={c.label} className={i < now ? "past" : i === now ? "now" : ""} aria-current={i === now ? "step" : undefined}>
          <i aria-hidden="true">{i < now ? <Icon d={I.check} size={14} stroke={3} /> : i + 1}</i>
          <b>{c.label}</b>
          {c.sub && <span>{c.sub}</span>}
        </li>
      ))}
    </ol>
  );
}

/* ---------- the way on when the wallet is short ---------- */
/** Takes the place of the pay button while the wallet holds less than the amount: a dead button would leave no next step. */
export function GetUsdc({ tone = "ink" }: { tone?: "ink" | "lime" }) {
  const w = useWallet();
  return (
    <>
      <ErrorBox error={w.error} />
      <button type="button" className={`btn btn-${tone} btn-huge btn-block`} disabled={!!w.creating} onClick={() => void w.topUp()}>
        {w.creating ? <Spinner label={w.creating} /> : <span className={tone === "ink" ? "lime" : undefined}>Get test USDC</span>}
      </button>
    </>
  );
}

/* ---------- segmented progress (w137) ---------- */
export interface Seg { value: number; tone: "ink" | "lilac" | "lime" | "pos" | "neg"; label: string }
/** Many thin segments; each part of the total gets its share, the rest stays empty. Marks (like a minimum) sit on top. */
export function SegmentBar({ parts, total, marks = [], count = 48 }: { parts: Seg[]; total: number; marks?: { at: number; label: string }[]; count?: number }) {
  const cells: (Seg["tone"] | null)[] = [];
  let acc = 0;
  const bounds = parts.map((p) => (acc += p.value));
  for (let i = 0; i < count; i++) {
    const mid = ((i + 0.5) / count) * total;
    const k = bounds.findIndex((b) => mid <= b);
    cells.push(k >= 0 ? parts[k].tone : null);
  }
  return (
    <div className="segbar">
      <div className="segbar-cells" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ") + ` of ${total}`}>
        {cells.map((t, i) => <span key={i} className={t ? `t-${t}` : ""} />)}
        {marks.map((m) => (
          <em key={m.label} style={{ left: `${Math.min(100, (m.at / total) * 100)}%` }}><span>{m.label}</span></em>
        ))}
      </div>
      <div className="segbar-legend">
        {parts.map((p) => <span key={p.label}><i className={`t-${p.tone}`} />{p.label}</span>)}
      </div>
    </div>
  );
}

/* ---------- framed money card (w96) ---------- */
export function MoneyFrame({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="mframe">
      <div className="mframe-in">
        <div className="mframe-head">
          <h2>{title}</h2>
          {right}
        </div>
        {children}
      </div>
    </section>
  );
}
export function AmountWell({ value, onChange, unit, sub, right, label }: { value: string; onChange?: (v: string) => void; unit: string; sub?: ReactNode; right?: ReactNode; label: string }) {
  return (
    <div className="awell">
      <div className="awell-row">
        {onChange ? (
          <input className="awell-in" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} aria-label={label} />
        ) : (
          <output className="awell-in" aria-label={label}>{value}</output>
        )}
        <span className="awell-unit">{unit}</span>
      </div>
      {(sub || right) && <div className="awell-sub"><span>{sub}</span><span>{right}</span></div>}
    </div>
  );
}
export function RouteRow({ from, to }: { from: { label: string; value: ReactNode; art?: ReactNode }; to: { label: string; value: ReactNode; art?: ReactNode } }) {
  return (
    <div className="route">
      <div className="route-side">{from.art}<div><span>{from.label}</span><b>{from.value}</b></div></div>
      <span className="route-arrow" aria-hidden="true"><Icon d="M5 12h14M13 6l6 6-6 6" size={18} stroke={2.6} /></span>
      <div className="route-side end"><div><span>{to.label}</span><b>{to.value}</b></div>{to.art}</div>
    </div>
  );
}

/* ---------- chips that set an amount (Zora's +$2 +$20) ---------- */
export function QuickChips<T extends string | number>({ options, value, onPick, fmt }: { options: T[]; value: T; onPick: (v: T) => void; fmt: (v: T) => string }) {
  return (
    <div className="qchips" role="group">
      {options.map((o) => (
        <button key={String(o)} type="button" aria-pressed={o === value} onClick={() => onPick(o)}>{fmt(o)}</button>
      ))}
    </div>
  );
}

/* ---------- the slider ---------- */
/** A native range input with Juno's look, so arrow keys, Home and End work as they do everywhere. */
export function Slider({ value, onChange, min = 1, max, label }: { value: number; onChange: (n: number) => void; min?: number; max: number; label: string }) {
  const at = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  return (
    <input
      type="range"
      className="slider"
      min={min}
      max={max}
      value={value}
      disabled={max <= min}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-label={label}
      style={{ "--at": at } as CSSProperties}
    />
  );
}

/* ---------- a row that opens its detail in place ---------- */
/** Closed by default. The detail is only on the page while it is open. */
export function More({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const still = useReducedMotion();
  return (
    <div className="more">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span>{label}</span>
        <i aria-hidden="true"><Icon d={open ? "M5 12h14" : I.plus} size={18} stroke={2.6} /></i>
      </button>
      <div id={id}>
        <AnimatePresence initial={false}>
          {open && (
            <m.div
              className="more-in"
              initial={{ height: still ? "auto" : 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: still ? "auto" : 0, opacity: 0 }}
              transition={{ duration: still ? 0 : 0.26, ease: EASE_OUT }}
            >
              <div>{children}</div>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ---------- reaction tray: each reaction is a real USDC tip ---------- */
export const REACTIONS = [
  { k: "love", usdc: "0.5", label: "Love" },
  { k: "fire", usdc: "1", label: "Fire" },
  { k: "clap", usdc: "2", label: "Clap" },
  { k: "money", usdc: "5", label: "Money eyes" },
] as const;
export function ReactionTray({ onReact, busy, dark = false }: { onReact: (usdc: string, label: string) => void; busy?: string | null; dark?: boolean }) {
  return (
    <div className={`rtray ${dark ? "dark" : ""}`} role="group" aria-label="React with a tip">
      {REACTIONS.map((r) => (
        <button key={r.k} type="button" disabled={!!busy} onClick={() => onReact(r.usdc, r.label)} aria-label={`${r.label}: tip ${r.usdc} USDC`}>
          <img src={`/art/kit/react-${r.k}.png`} width={40} height={40} alt="" />
          <span className="mono">{r.usdc}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- profile header (m62) ---------- */
export function ProfileHeader({ address, stats, actions, onAddress }: { address: string; stats: { v: ReactNode; l: string }[]; actions?: ReactNode; onAddress: () => void }) {
  return (
    <header className="phead">
      <KitAvatar address={address} size={88} ring />
      <button type="button" className="mono phead-addr" onClick={onAddress} aria-label="Show my address">{short(address, 4)} <Icon d={I.copy} size={16} /></button>
      <div className="phead-stats">
        {stats.map((s) => <div key={s.l}><b>{s.v}</b><span>{s.l}</span></div>)}
      </div>
      {actions && <div className="phead-actions">{actions}</div>}
    </header>
  );
}

/* ---------- sticky CTA dock (m77) ---------- */
export function StickyDock({ children }: { children: ReactNode }) {
  return <div className="dock">{children}</div>;
}

/* ---------- desktop rail (Zora) ---------- */
export function Rail() {
  const items: [string, string, string][] = [
    ["/app", I.home, "Home"],
    ["/app/trade", I.chart, "Trade"],
    ["/app/reels", I.play, "Reels"],
    ["/app/send", I.gift, "Send home"],
    ["/app/kol", I.bsky, "Bluesky tips"],
    ["/app/launch", I.rocket, "Launchpad"],
    ["/app/me", I.user, "Me"],
  ];
  return (
    <nav className="rail has-pill" aria-label="Juno">
      <NavLink to="/" className="rail-logo" aria-label="Juno home page"><img src="/art/juno-mark.webp" width={48} height={48} alt="" /></NavLink>
      <NavLink to="/app/post" className="rail-plus" aria-label="Post a moment"><Icon d={I.plus} size={24} stroke={2.8} /></NavLink>
      {items.map(([to, d, label]) => (
        <NavLink key={to} to={to} end={to === "/app"} className="rail-item">
          {({ isActive }) => (
            <>
              {isActive && <Pill id="rail-pill" />}
              <Icon d={d} size={22} />
              <span>{label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

/* ---------- bonding curve chart (Zora's chart card, drawn from the coin's own curve) ---------- */
/** Corner points from the SDK's copy of contracts/coin/src/curve.rs. `base` is USDC per coin; the maths runs in 7-decimal units. */
const curvePoints = (base: number, supply: number) => curve.curvePoints(Math.max(1, Math.round(base * 1e7)), supply).map(([x, y]) => [x, y / 1e7] as [number, number]);
export function CurveChart({ base, supply, sold, fmt }: { base: number; supply: number; sold: number; fmt: (n: number) => string }) {
  const W = 640, H = 260, P = 18;
  const pts = curvePoints(base, supply);
  const maxY = pts[pts.length - 1][1];
  const sx = (x: number) => P + (x / supply) * (W - 2 * P);
  const sy = (y: number) => H - P - (Math.sqrt(y / maxY)) * (H - 2 * P);
  const at = (x: number) => {
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (x - x0)) / Math.max(1, x1 - x0); }
    return maxY;
  };
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join("");
  const soldPts = pts.filter(([x]) => x <= sold);
  const area = `M${sx(0)},${H - P}` + soldPts.map(([x, y]) => `L${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join("") + `L${sx(sold).toFixed(1)},${sy(at(sold)).toFixed(1)}L${sx(sold).toFixed(1)},${H - P}Z`;
  const cx = sx(sold), cy = sy(at(sold));
  return (
    <figure className="curve">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Bonding curve: ${sold} of ${supply} curve coins sold, next coin ${fmt(at(sold))} USDC`}>
        <defs>
          <linearGradient id="cv" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#d6ff3d" stopOpacity="0.55" /><stop offset="1" stopColor="#d6ff3d" stopOpacity="0" /></linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={P} x2={W - P} y1={P + f * (H - 2 * P)} y2={P + f * (H - 2 * P)} stroke="#e2eadc" strokeDasharray="3 5" />)}
        <path d={area} fill="url(#cv)" />
        <path d={line} fill="none" stroke="#12150e" strokeWidth="2.5" strokeLinejoin="round" />
        <line x1={cx} x2={cx} y1={P} y2={H - P} stroke="#12150e" strokeOpacity="0.25" strokeDasharray="2 4" />
        <circle cx={cx} cy={cy} r="7" fill="#d6ff3d" stroke="#12150e" strokeWidth="3" />
      </svg>
      <figcaption>
        <span className="mono">{fmt(base)}</span>
        <span>{sold} / {supply} curve coins sold</span>
        <span className="mono">{fmt(maxY)}</span>
      </figcaption>
    </figure>
  );
}

/** A tiny curve for list rows: where this coin sits on its own bonding curve (not a price history). */
export function MiniCurve({ base, supply, sold, w = 84, h = 34 }: { base: number; supply: number; sold: number; w?: number; h?: number }) {
  const pts = curve.curvePoints(base || 1, Math.max(1, supply));
  const maxY = pts[pts.length - 1][1];
  const sx = (x: number) => 2 + (x / Math.max(1, supply)) * (w - 4);
  const sy = (y: number) => h - 3 - Math.sqrt(y / maxY) * (h - 6);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join("");
  let y = pts[0][1];
  for (let i = 1; i < pts.length; i++) if (sold <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; y = y0 + ((y1 - y0) * (sold - x0)) / Math.max(1, x1 - x0); break; }
  return (
    <svg className="minicurve" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.4" strokeDasharray={`${(sold / Math.max(1, supply)) * 200} 400`} pathLength={200} />
      <circle cx={sx(sold)} cy={sy(y)} r="3.6" fill="var(--lime)" stroke="var(--ink)" strokeWidth="2" />
    </svg>
  );
}
