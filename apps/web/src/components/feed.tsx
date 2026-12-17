import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { tip, toUnits, windows, type CoinView } from "@juno/sdk";
import { mediaUrl, type Moment } from "../lib/api";
import type { FeedItem } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { ago, countdown, price, short, usd } from "../lib/format";
import { ErrorBox, I, Icon, Sheet, Tx } from "./ui";

/** A deterministic two-tone avatar from an address (no profile photos exist on chain). */
export function Avatar({ address, size = 40 }: { address: string; size?: number }) {
  let h = 0;
  for (const ch of address) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const a = h % 360, b = (a + 70) % 360;
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, borderRadius: 999, flex: "none", display: "inline-block", background: `radial-gradient(circle at 30% 30%, hsl(${a} 85% 72%), hsl(${b} 70% 45%))`, boxShadow: "inset 0 0 0 2px rgba(255,255,255,0.6)" }}
    />
  );
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Plain-words status for a coin's phase. */
export function phaseLine(c: CoinView, now: number) {
  const w = windows(c, now);
  if (c.state.settled) return { chip: "Trading", tone: "pos" as const, line: `${price(c.spot)} USDC · floor ${price(c.floor)}` };
  if (w.commitLeft > 0) return { chip: "Sealed bids", tone: "ink" as const, line: `${c.state.bids} sealed bid${c.state.bids === 1 ? "" : "s"} · closes in ${countdown(w.commitLeft)}` };
  if (w.revealLeft > 0) return { chip: "Revealing", tone: "lilac" as const, line: `${c.state.revealed}/${c.state.bids} opened · ${countdown(w.revealLeft)} left` };
  return { chip: "Ready to settle", tone: "lime" as const, line: `${c.state.revealed} bid${c.state.revealed === 1 ? "" : "s"} opened · anyone can settle` };
}

export function InlineVideo({ m, className = "", controls = false }: { m: Moment; className?: string; controls?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !reduce) void v.play().catch(() => undefined);
      else v.pause();
    }, { threshold: 0.6 });
    io.observe(v);
    return () => io.disconnect();
  }, []);
  return (
    <video
      ref={ref}
      className={className}
      src={mediaUrl(m)}
      poster={m.poster}
      muted
      loop
      playsInline
      controls={controls}
      preload="metadata"
      aria-label={m.summary || m.title}
    />
  );
}

export function FeedCard({ item, onTip }: { item: FeedItem; onTip: (m: Moment) => void }) {
  const now = useNow();
  const { moment: m, coin: c } = item;
  const author = m?.author ?? c?.state.creator ?? "";
  const title = m?.title ?? c?.meta.title ?? "";
  const ph = c ? phaseLine(c, now) : null;
  const href = c ? `/app/coin/${c.id}` : undefined;
  return (
    <article className="fc">
      <header className="fc-head">
        <Avatar address={author} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <b className="ellipsis" style={{ display: "block" }}>{short(author, 5)}</b>
          <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
            {m ? ago(m.createdAt) : c ? ago(Number(c.state.opened_at)) : ""} · {m?.dual ? "both cameras" : m ? "moment" : "coin only"}
          </span>
        </div>
        {ph && <span className={`chip chip-${ph.tone}`}>{ph.chip}</span>}
      </header>
      {m ? (
        <Link to={href ?? "/app/reels"} className="fc-media" aria-label={`Open ${title}`}>
          <InlineVideo m={m} />
        </Link>
      ) : (
        <Link to={href!} className="fc-media fc-nomedia">
          <span className="label">No clip stored for this coin</span>
          <b>{c?.meta.title}</b>
        </Link>
      )}
      <div className="fc-actions">
        <div style={{ minWidth: 0 }}>
          <b style={{ fontSize: 20, letterSpacing: "-0.02em" }}>{c ? (c.state.settled ? `${price(c.spot)}` : `${c.config.auction_units}`) : "—"}</b>
          <span className="muted" style={{ display: "block", fontSize: 12, fontWeight: 700 }}>{c ? (c.state.settled ? "USDC per coin" : "coins in the opening") : "no coin yet"}</span>
        </div>
        {m && (
          <button className="icon-btn" style={{ background: "transparent" }} onClick={() => onTip(m)} aria-label="Tip this moment">
            <Icon d={I.heart} />
          </button>
        )}
        {m && (
          <Link className="icon-btn" style={{ background: "transparent" }} to={`/app/send?moment=${m.id}`} aria-label="Send money home with this moment">
            <Icon d={I.gift} />
          </Link>
        )}
        {href && (
          <Link to={href} className="btn btn-ink btn-sm" style={{ marginLeft: "auto" }}>
            {c?.state.settled ? <>Trade</> : <span className="lime">Place a sealed bid</span>}
          </Link>
        )}
      </div>
      <div className="fc-body">
        {ph && <p className="muted" style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>{ph.line}</p>}
        <p style={{ margin: "6px 0 0", fontWeight: 800, fontSize: 18 }}>
          {title} <span style={{ color: "var(--pos)" }}>${c?.meta.slug ?? m?.ticker}</span>
        </p>
        {m && <p style={{ margin: "2px 0 0" }}>{m.caption}</p>}
      </div>
    </article>
  );
}

export function TipSheet({ moment, onClose }: { moment: Moment | null; onClose: () => void }) {
  const w = useWallet();
  const [amt, setAmt] = useState("1");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  useEffect(() => {
    setTx(null);
    setErr(null);
  }, [moment]);
  async function go() {
    if (!w.signer || !moment) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await tip(w.signer, moment.author, toUnits(amt), moment.tipKey);
      setTx(r.txHash);
      void w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={!!moment} onClose={onClose} title="Tip this moment">
      {!w.address ? (
        <div style={{ display: "grid", gap: 10 }}>
          <p className="muted" style={{ margin: 0 }}>Tips are USDC on Stellar testnet. Make a Juno wallet first.</p>
          <Link to="/app/me" className="btn btn-lime">Make a wallet</Link>
        </div>
      ) : tx ? (
        <div style={{ display: "grid", gap: 10 }}>
          <div className="ok-box">Sent {amt} USDC to {short(moment?.author, 5)}. It's counted on this moment.</div>
          <Tx hash={tx} />
          <button className="btn btn-ghost" onClick={onClose}>Done</button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {["0.5", "1", "5", "10"].map((a) => (
              <button key={a} className={`btn btn-sm ${amt === a ? "btn-lime" : "btn-ghost"}`} aria-pressed={amt === a} onClick={() => setAmt(a)}>
                {a} USDC
              </button>
            ))}
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Goes straight to the creator. You have {w.balances?.usdc ? usd(toUnits(w.balances.usdc)) : "…"} USDC.
          </p>
          <ErrorBox error={err} />
          <button className="btn btn-lime btn-block" disabled={busy} onClick={go}>
            {busy ? "Sending…" : `Tip ${amt} USDC`}
          </button>
        </div>
      )}
    </Sheet>
  );
}
