/**
 * The sealed-bid opening, as one picture that follows the chain.
 *
 * While bids are sealed each bidder is an envelope. As bids are opened the
 * envelopes open. Once the coin settles, the bids line up from the highest
 * price to the lowest, one price line drops onto them, and everyone it clears
 * pays that price. Every figure comes from the coin contract's own bid book;
 * `ladder()` in the SDK repeats the contract's rule and is tested against it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { bidBook, coinNow, ladder, sampleAccount, type Bid, type CoinView, type LadderRow } from "@juno/sdk";
import { price, short, usd } from "../lib/format";
import { useAsync } from "../lib/data";
import { KitAvatar } from "./kit";
import { I, Icon } from "./ui";
import { EASE_OUT, m } from "./motion";
import "./opening.css";

/** A coin and its whole bid book, read together: every 3 s during the opening, every 12 s after. */
export function useOpening(id: string) {
  const [settled, setSettled] = useState(false);
  const r = useAsync(async () => {
    const view = await coinNow(id);
    const bids = await bidBook(view);
    setSettled(view.state.settled);
    return { view, bids };
  }, [id], settled ? 12_000 : 3_000);
  return r;
}

export const nameOf = (address: string, me?: string | null) => (address === me ? "You" : (sampleAccount(address)?.name ?? short(address, 4)));

/** 0 sealed, 1 opened, 2 lined up, 3 the price drops, 4 done. */
type Beat = 0 | 1 | 2 | 3 | 4;
const BEATS = [350, 1250, 2000, 2850];

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function OpeningStage({ view, bids, me, compact = false }: { view: Pick<CoinView, "state" | "config" | "phase">; bids: Bid[]; me?: string | null; compact?: boolean }) {
  const still = !!useReducedMotion();
  const settled = view.state.settled;
  const [beat, setBeat] = useState<Beat>(0);
  const [ref, W] = useWidth();
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const units = view.config.auction_units;
  const l = useMemo(() => ladder(bids, units), [bids, units]);

  const play = () => {
    timers.current.forEach(clearTimeout);
    if (still) return setBeat(4);
    setBeat(0);
    timers.current = BEATS.map((ms, i) => setTimeout(() => setBeat((i + 1) as Beat), ms));
  };
  // Plays once when a settled opening comes on screen, or the moment a live one settles.
  const played = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!settled || played.current || !el) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting || played.current) return;
      played.current = true;
      play();
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, still]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const H = compact ? 232 : 288;
  const TOP = 34;
  const FOOT = 62;
  const plot = H - TOP - FOOT;
  const n = bids.length;
  const span = Math.max(l.wanted, units, 1);
  const px = W / span;
  const top = l.rows[0] ? Number(l.rows[0].maxPrice) * 1.06 : 1;
  const yOf = (p: number) => (p / top) * plot;
  const slot = (i: number) => (W / Math.max(1, n)) * (i + 0.5);
  const env = Math.max(34, Math.min(compact ? 84 : 128, W / Math.max(1, n) - 8));
  const lined = settled && beat >= 2;
  const rowOf = (index: number) => l.rows.find((r) => r.index === index);
  // The tag on the line stands at the end where it covers fewer of the prices people wrote (right when it's a draw).
  const TAG = 158;
  const covers = (from: number, to: number) => l.rows.filter((r) => {
    const over = yOf(Number(r.maxPrice)) - yOf(Number(l.price));
    const mid = ((r.from + r.to) / 2) * px;
    return over >= 28 && over < 68 && (r.to - r.from) * px > 50 && mid + 24 > from && mid - 24 < to;
  }).length;
  const tagLeft = covers(0, TAG) < covers(W - TAG, W);
  const lineY = H - FOOT - yOf(Number(beat >= 3 ? l.price : BigInt(Math.round(top))));

  return (
    <div className={`ostage${compact ? " compact" : ""}`}>
      <div className="ostage-plot" ref={ref} style={{ height: H }} role="img" aria-label={describe(view, l.rows, l.price, me)}>
        {W > 0 && n === 0 && <p className="ostage-empty">{settled ? "Nobody bid on this opening." : "No bids yet. Envelopes land here as they are sealed."}</p>}

        {/* the bids, lined up from the highest price */}
        {W > 0 && settled && l.rows.map((r, i) => {
          const w = Math.max(3, (r.to - r.from) * px - 4);
          const on = beat >= 4;
          // The price a bidder wrote sits above the line when there is room for it, and under the line otherwise.
          const over = yOf(Number(r.maxPrice)) - yOf(Number(l.price));
          const tuck = r.won > 0 && over < 28;
          const filled = r.won / r.amount;
          const inLime = tuck && w * filled > 50;
          // Under the line, a price stays on the paid part or on the unpaid part, never across the edge between them.
          const inRest = tuck && !inLime && w * (1 - filled) > 50;
          const fits = tuck ? inLime || inRest : w > 46;
          return (
            <m.div
              key={r.bidder}
              className={`obar ${r.result}${r.bidder === me ? " me" : ""}`}
              style={{ left: r.from * px + 2, width: w, height: yOf(Number(r.maxPrice)), bottom: FOOT, transformOrigin: "50% 100%" }}
              initial={false}
              animate={{ scaleY: lined ? 1 : 0, opacity: lined ? 1 : 0 }}
              transition={{ duration: still ? 0 : 0.34, ease: EASE_OUT, delay: lined && !still ? i * 0.05 : 0 }}
            >
              <m.i
                className="obar-paid"
                style={{ width: `${(r.won / r.amount) * 100}%`, height: `${Math.min(100, (Number(l.price) / Number(r.maxPrice)) * 100)}%` }}
                initial={false}
                animate={{ opacity: on ? 1 : 0 }}
                transition={{ duration: still ? 0 : 0.24, delay: on && !still ? i * 0.06 : 0 }}
              />
              {fits && <span className={`mono${inLime && on ? " on-lime" : ""}`} style={{ ...(tuck ? { top: over + 9 } : {}), ...(inLime ? { right: `${100 - filled * 100}%` } : inRest ? { left: `${filled * 100}%` } : {}) }}>{price(r.maxPrice)}</span>}
            </m.div>
          );
        })}

        {/* where the coins run out */}
        {W > 0 && settled && n > 0 && (
          <m.div className={`ocap${units * px > W - 90 ? " end" : ""}`} style={{ left: Math.min(W - 2, units * px), top: 6, bottom: FOOT }} initial={false} animate={{ opacity: lined ? 1 : 0 }} transition={{ duration: 0.24, delay: lined && !still ? 0.25 : 0 }}>
            <span>{units} coins</span>
          </m.div>
        )}

        {/* the one price */}
        {W > 0 && settled && l.sold > 0 && (
          <m.div className="oline" initial={false} animate={{ y: lineY, opacity: beat >= 3 ? 1 : 0 }} transition={{ y: { duration: still || beat < 3 ? 0 : 0.7, ease: [0.2, 0.9, 0.25, 1] }, opacity: { duration: 0.12 } }}>
            <m.span className={tagLeft ? "left" : undefined} initial={false} animate={{ opacity: beat >= 4 ? 1 : 0, scale: beat >= 4 || still ? 1 : 0.92 }} transition={{ duration: 0.22, ease: EASE_OUT }}>
              one price <b className="mono">{price(l.price)}</b>
            </m.span>
          </m.div>
        )}

        {/* the bidders: an envelope each, then an avatar under its bar */}
        {W > 0 && bids.map((b, i) => {
          const r = rowOf(i);
          const x = lined && r ? ((r.from + r.to) / 2) * px : slot(i);
          const open = settled ? beat >= 1 && b.revealed : b.revealed;
          const wide = lined && r ? (r.to - r.from) * px : W / n;
          return (
            <m.div
              key={b.bidder}
              className={`obidder${b.bidder === me ? " me" : ""}`}
              initial={still ? { x, opacity: 1 } : { x, opacity: 0, y: -14 }}
              animate={{ x, opacity: 1, y: 0 }}
              transition={{ duration: still ? 0 : 0.34, ease: EASE_OUT, delay: lined && !still ? i * 0.03 : 0 }}
            >
              <m.div className="oenv" style={{ width: env, height: env, bottom: FOOT + (compact ? 14 : 30) }} initial={false} animate={{ opacity: lined ? 0 : 1, scale: lined ? 0.7 : 1 }} transition={{ duration: 0.2 }}>
                <m.img src="/art/ui/sealed-envelope.webp" alt="" initial={false} animate={{ opacity: open ? 0 : 1, rotateX: open && !still ? 70 : 0 }} transition={{ duration: 0.24, delay: settled && !still ? i * 0.07 : 0 }} />
                <m.img src="/art/ui/open-envelope.webp" alt="" initial={false} animate={{ opacity: open ? 1 : 0, scale: open || still ? 1 : 0.86 }} transition={{ duration: 0.26, ease: EASE_OUT, delay: settled && !still ? i * 0.07 : 0 }} />
                {b.revealed && (
                  <m.span className="ocard mono" initial={false} animate={{ opacity: open ? 1 : 0, y: open || still ? 0 : 12 }} transition={{ duration: 0.26, ease: EASE_OUT, delay: settled && !still ? 0.1 + i * 0.07 : 0.08 }}>
                    {b.amount} <em>at</em> {price(b.max_price)}
                  </m.span>
                )}
              </m.div>
              <span className="owho">
                <KitAvatar address={b.bidder} size={30} />
                {(wide > 50 || b.bidder === me) && <b style={{ maxWidth: Math.max(36, Math.min(96, wide - 4)) }}>{nameOf(b.bidder, me)}</b>}
              </span>
            </m.div>
          );
        })}
      </div>
      {settled && n > 0 && (
        <button type="button" className="btn btn-sm oreplay" onClick={play}><Icon d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" size={16} stroke={2.6} /> Replay</button>
      )}
    </div>
  );
}

/** What the picture says, in words, for a screen reader. */
function describe(view: Pick<CoinView, "state" | "config">, rows: LadderRow[], clearing: bigint, me?: string | null) {
  const s = view.state;
  if (!s.settled) return `${s.bids} sealed bids, ${s.revealed} opened`;
  if (!rows.length) return "The opening settled without an opened bid";
  return `Settled at one price, ${price(clearing)} USDC. ` + rows.map((r) => `${nameOf(r.bidder, me)} asked for ${r.amount} at up to ${price(r.maxPrice)} and ${r.won ? `won ${r.won}` : "was outbid"}`).join("; ");
}

/** Who asked for what, who won, what comes back. */
export function OpeningResult({ view, bids, me }: { view: Pick<CoinView, "state" | "config">; bids: Bid[]; me?: string | null }) {
  const l = useMemo(() => ladder(bids, view.config.auction_units), [bids, view.config.auction_units]);
  if (!l.rows.length) return null;
  const unopened = bids.filter((b) => !b.revealed);
  return (
    <div className="oresult">
      <p>
        {l.rows.length} {l.rows.length === 1 ? "bid" : "bids"} asked for <b>{l.wanted}</b> coins and {l.units} were on offer.{" "}
        {l.wanted > l.units ? <>The last bid that fit sets the price, so every winner pays <b>{price(l.price)} USDC</b>.</> : <>Everyone fits, so all of them pay the lowest bid, <b>{price(l.price)} USDC</b>.</>}
      </p>
      <ol>
        {l.rows.map((r) => (
          <li key={r.bidder} className={`${r.result}${r.bidder === me ? " me" : ""}`}>
            <KitAvatar address={r.bidder} size={36} />
            <span className="oresult-who">
              <b>{nameOf(r.bidder, me)}{sampleAccount(r.bidder) && <em className="sample">sample</em>}</b>
              <span>{r.amount} coins, up to {price(r.maxPrice)}</span>
            </span>
            <span className="oresult-num"><b>{r.won ? `${r.won} coins` : "Outbid"}</b><span>{r.won ? `for ${usd(r.pays, 4)} USDC` : "pays nothing"}</span></span>
            <span className="oresult-num back"><b>{usd(r.back, 4)}</b><span>USDC back</span></span>
          </li>
        ))}
        {unopened.map((b) => (
          <li key={b.bidder} className="outbid">
            <KitAvatar address={b.bidder} size={36} />
            <span className="oresult-who"><b>{nameOf(b.bidder, me)}</b><span>never opened, so nobody knows the bid</span></span>
            <span className="oresult-num"><b>No coins</b><span>1% of escrow lost</span></span>
            <span className="oresult-num back"><b>{usd(b.refund, 4)}</b><span>USDC back</span></span>
          </li>
        ))}
      </ol>
      {me && !bids.some((b) => b.bidder === me) && <p className="muted-on-ink"><Icon d={I.lock} size={14} /> You didn't bid on this one.</p>}
    </div>
  );
}
