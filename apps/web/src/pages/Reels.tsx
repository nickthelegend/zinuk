import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { tip, toUnits } from "@juno/sdk";
import { phaseLine, TipSheet, useNow } from "../components/feed";
import { KitAvatar, ReactionTray } from "../components/kit";
import { nameOf } from "../components/opening";
import { I, Icon, Spinner } from "../components/ui";
import { useWallet } from "../lib/wallet";
import { isPost, loadFeed, useAsync, type FeedItem } from "../lib/data";
import { isPhoto, mediaUrl, type Moment } from "../lib/api";
import { price, short, txUrl } from "../lib/format";

function Reel({ it, muted, setMuted, onTip }: { it: FeedItem; muted: boolean; setMuted: (m: boolean) => void; onTip: (m: Moment) => void }) {
  const m = it.moment!;
  const c = it.coin;
  const now = useNow();
  const ref = useRef<HTMLVideoElement>(null);
  const [copied, setCopied] = useState(false);
  const w = useWallet();
  const [react, setReact] = useState<{ busy?: string; ok?: { label: string; usdc: string; tx: string }; err?: string }>({});
  async function onReact(usdc: string, label: string) {
    if (!w.signer) return onTip(m);
    setReact({ busy: label });
    try {
      const r = await tip(w.signer, m.author, toUnits(usdc), m.tipKey);
      setReact({ ok: { label, usdc, tx: r.txHash } });
      void w.refresh();
    } catch (e) {
      setReact({ err: (e as Error).message });
    }
  }
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? void v.play().catch(() => undefined) : v.pause()), { threshold: 0.7 });
    io.observe(v);
    return () => io.disconnect();
  }, []);
  const ph = c ? phaseLine(c, now) : null;
  return (
    <section className="reel" aria-label={m.title}>
      <img className="reel-back" src={m.poster ?? (isPhoto(m) ? mediaUrl(m) : undefined)} alt="" aria-hidden="true" />
      <div className="reel-stage">
      {isPhoto(m) ? (
        <img src={mediaUrl(m)} alt={m.summary || m.title} />
      ) : (
        <video ref={ref} src={mediaUrl(m)} poster={m.poster} muted={muted} loop playsInline preload="metadata" aria-label={m.summary || m.title} />
      )}
      <div className="reel-info">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <KitAvatar address={m.author} size={36} />
          <b>{nameOf(m.author)}</b>
          {it.sample && <span className="chip reel-chip">Juno sample</span>}
          {m.dual && <span className="chip reel-chip">both cameras</span>}
        </div>
        <p style={{ fontWeight: 800, fontSize: 22, letterSpacing: "-0.02em" }}>{m.title}</p>
        <p style={{ fontSize: 16, opacity: 0.94 }}>{m.caption}</p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <span className="chip reel-chip lime">${c?.meta.slug ?? m.ticker}</span>
          {ph && <span className="chip reel-chip">{ph.line}</span>}
        </div>
      </div>
      <div className="reel-rail">
        <button onClick={() => onTip(m)} aria-label="Tip">
          <Icon d={I.heart} size={30} />
          Tip
        </button>
        <Link to={`/app/send?moment=${m.id}`} aria-label="Send money home with this moment">
          <Icon d={I.gift} size={30} />
          Send
        </Link>
        <button
          onClick={async () => {
            await navigator.clipboard?.writeText(`${location.origin}${c ? `/app/coin/${c.id}` : "/app/reels"}`).catch(() => undefined);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          aria-label="Copy link"
        >
          <Icon d={copied ? I.check : I.send} size={28} />
          {copied ? "Copied" : "Share"}
        </button>
        <button onClick={() => setMuted(!muted)} aria-label={muted ? "Sound on" : "Sound off"}>
          <Icon d={muted ? I.mute : I.sound} size={28} />
        </button>
      </div>
      <div className="reel-react">
        {react.ok ? (
          <a className="chip reel-chip lime" href={txUrl(react.ok.tx)} target="_blank" rel="noreferrer">{react.ok.label}: tipped {react.ok.usdc} USDC · {react.ok.tx.slice(0, 8)}</a>
        ) : react.err ? (
          <span className="chip reel-chip" role="alert" style={{ background: "rgba(217,45,32,0.85)" }}>{react.err.slice(0, 80)}</span>
        ) : react.busy ? (
          <span className="chip reel-chip"><Spinner label={`Tipping (${react.busy})…`} /></span>
        ) : null}
        <ReactionTray dark busy={react.busy} onReact={onReact} />
      </div>
      <div className="reel-bar">
        <div style={{ minWidth: 0, flex: 1 }}>
          <b style={{ fontSize: 18 }}>{c ? (c.state.settled ? `${price(c.spot)} USDC` : ph?.chip) : "No coin yet"}</b>
          <span style={{ display: "block", fontSize: 14, opacity: 0.8, fontWeight: 600 }}>{c ? (c.state.settled ? `floor ${price(c.floor)} · ${c.state.trades} trades` : `${c.config.auction_units} coins in the opening`) : "The creator hasn't launched it"}</span>
        </div>
        {c && (
          <Link to={`/app/coin/${c.id}`} className="btn btn-lime btn-sm">
            {c.state.settled ? "Buy" : "Bid"}
          </Link>
        )}
      </div>
      </div>
    </section>
  );
}

export default function Reels() {
  const feed = useAsync(loadFeed, [], 30_000);
  const [muted, setMuted] = useState(true);
  const [tipFor, setTipFor] = useState<Moment | null>(null);
  const reels = (feed.data ?? []).filter((x) => x.moment && isPost(x));
  return (
    <main className="reels">
      <div className="reel-top" style={{ position: "fixed" }}>
        <h1>Reels</h1>
        <span className="chip reel-chip"><span className="dot" /> every moment is a coin</span>
      </div>
      {feed.loading && !feed.data ? (
        <div style={{ height: "100%", display: "grid", placeItems: "center" }}><Spinner label="Loading moments…" /></div>
      ) : feed.error ? (
        <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}><p>{feed.error}</p></div>
      ) : reels.length === 0 ? (
        <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 24, textAlign: "center", gap: 12, alignContent: "center" }}>
          <img src="/art/ui/empty-stage.webp" width={140} height={140} alt="An empty little stage under a lime spotlight" className="float-s" />
          <p style={{ fontWeight: 800, fontSize: 20, margin: 0 }}>No moments yet</p>
          <Link to="/app/post" className="btn btn-lime">Record the first one</Link>
        </div>
      ) : (
        reels.map((it) => <Reel key={it.moment!.id} it={it} muted={muted} setMuted={setMuted} onTip={setTipFor} />)
      )}
      <TipSheet moment={tipFor} onClose={() => setTipFor(null)} />
    </main>
  );
}
