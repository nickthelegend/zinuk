import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { buyEach, phaseAt, sampleAccount, tip, toUnits, windows, type CoinView } from "@zinuk/sdk";
import { isPhoto, mediaUrl, type Moment } from "../lib/api";
import type { FeedItem } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { ago, countdown, price, usd } from "../lib/format";
import { ErrorBox, I, Icon, Sheet, Tx } from "./ui";
import { KitAvatar } from "./kit";
import { nameOf } from "./opening";
import { Landed, m as mm, reveal } from "./motion";

/** Default animal avatar picked from the address (no profile photos exist on chain). */
export function Avatar({ address, size = 40 }: { address: string; size?: number }) {
  return <KitAvatar address={address} size={size} />;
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
  const phase = phaseAt(c, now);
  if (phase === "trading") return { chip: "Trading", tone: "pos" as const, line: `${price(buyEach(c))} USDC · floor ${price(c.floor)}` };
  if (phase === "bidding") return { chip: "Sealed bids", tone: "ink" as const, line: `${c.state.bids} sealed bid${c.state.bids === 1 ? "" : "s"} · closes in ${countdown(w.commitLeft)}` };
  if (phase === "revealing") return { chip: "Revealing", tone: "lilac" as const, line: `${c.state.revealed}/${c.state.bids} opened · ${countdown(w.revealLeft)} left` };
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
  if (isPhoto(m)) return <img className={className} src={mediaUrl(m)} alt={m.summary || m.title} />;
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
          <p className="muted" style={{ margin: 0 }}>You need a testnet wallet first.</p>
          <Link to="/app/me" className="btn btn-lime">Make a wallet</Link>
        </div>
      ) : tx ? (
        <div style={{ display: "grid", gap: 10 }}>
          <Landed className="ok-box">Sent {amt} USDC to {nameOf(moment?.author ?? "")}.</Landed>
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
          <p className="muted" style={{ margin: 0 }}>You have {w.balances?.usdc ? usd(toUnits(w.balances.usdc)) : "…"} USDC.</p>
          <ErrorBox error={err} />
          <button className="btn btn-lime btn-block" disabled={busy} onClick={go}>
            {busy ? "Sending…" : `Tip ${amt} USDC`}
          </button>
        </div>
      )}
    </Sheet>
  );
}
