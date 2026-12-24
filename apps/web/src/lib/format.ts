import { TESTNET } from "@zinuk/sdk";

export const short = (a?: string | null, n = 4) => (a ? `${a.slice(0, n)}…${a.slice(-n)}` : "");
export const txUrl = (h: string) => `https://stellar.expert/explorer/testnet/tx/${h}`;
export const acctUrl = (a: string) => (a.startsWith("C") ? `https://stellar.expert/explorer/testnet/contract/${a}` : `https://stellar.expert/explorer/testnet/account/${a}`);

/** A coin's ticker as people read it. The factory adds a dash and three characters when a name is taken; only the proof shows those. */
export const ticker = (slug: string) => `$${slug.replace(/-[A-Z0-9]{3}$/, "")}`;

/** 7-decimal stroop-style units -> "1.25". */
export function usd(units: bigint | number | string, max = 2): string {
  const n = Number(BigInt(units)) / 1e7;
  if (n !== 0 && Math.abs(n) < 0.01) return n.toLocaleString("en-US", { maximumSignificantDigits: 2 });
  return n.toLocaleString("en-US", { minimumFractionDigits: Math.min(2, max), maximumFractionDigits: max });
}
/** Per-coin price (quote units per coin). */
export function price(units: bigint | number | string, digits = 4): string {
  const n = Number(BigInt(units)) / 1e7;
  if (n === 0) return "0";
  if (n < 0.0001) return n.toExponential(digits - 2);
  return n.toLocaleString("en-US", { maximumSignificantDigits: digits });
}
/** For prices that stand side by side: more digits as soon as two different ones would look the same. */
export function pricesApart(all: bigint[]): (units: bigint) => string {
  const kinds = [...new Set(all)];
  let digits = 4;
  while (digits < 12 && new Set(kinds.map((v) => price(v, digits))).size < kinds.length) digits++;
  return (v) => price(v, digits);
}
export const ago = (iso: string | number) => {
  const t = typeof iso === "number" ? iso * 1000 : Date.parse(iso);
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
};
export const countdown = (secs: number) => {
  if (secs <= 0) return "0s";
  const m = Math.floor(secs / 60), s = secs % 60, h = Math.floor(m / 60);
  if (h >= 48) return `${Math.floor(h / 24)} days`;
  return h ? `${h}h ${m % 60}m` : m ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
};
/** A moment on your own clock: "19:45", or "Dec 25, 19:45" when it isn't today. */
export const clock = (secs: number, from = Date.now()) => {
  const d = new Date(secs * 1000), today = d.toDateString() === new Date(from).toDateString();
  return d.toLocaleString("en-US", { ...(today ? {} : { month: "short", day: "numeric" }), hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
};
export const NET = TESTNET;
