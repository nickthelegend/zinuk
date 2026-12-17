import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Avatar, phaseLine, TipSheet, useNow } from "../components/feed";
import { I, Icon, Spinner } from "../components/ui";
import { loadFeed, useAsync, type FeedItem } from "../lib/data";
import { mediaUrl, type Moment } from "../lib/api";
import { price, short } from "../lib/format";

function Reel({ it, muted, setMuted, onTip }: { it: FeedItem; muted: boolean; setMuted: (m: boolean) => void; onTip: (m: Moment) => void }) {
  const m = it.moment!;
  const c = it.coin;
  const now = useNow();
  const ref = useRef<HTMLVideoElement>(null);
  const [copied, setCopied] = useState(false);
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
      <video ref={ref} src={mediaUrl(m)} poster={m.poster} muted={muted} loop playsInline preload="metadata" aria-label={m.summary || m.title} />
      <div className="reel-info">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Avatar address={m.author} size={36} />
          <b>{short(m.author, 5)}</b>
          {m.dual && <span className="chip reel-chip">both cameras</span>}
        </div>
        <p style={{ fontWeight: 800, fontSize: 17 }}>{m.title}</p>
        <p style={{ fontSize: 15, opacity: 0.92 }}>{m.caption}</p>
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
      <div className="reel-bar">
        <div style={{ minWidth: 0, flex: 1 }}>
          <b style={{ fontSize: 18 }}>{c ? (c.state.settled ? `${price(c.spot)} USDC` : ph?.chip) : "No coin yet"}</b>
          <span style={{ display: "block", fontSize: 12, opacity: 0.7, fontWeight: 600 }}>{c ? (c.state.settled ? `floor ${price(c.floor)} · ${c.state.trades} trades` : `${c.config.auction_units} coins in the opening`) : "The creator hasn't launched it"}</span>
        </div>
        {c && (
          <Link to={`/app/coin/${c.id}`} className="btn btn-lime btn-sm">
            {c.state.settled ? "Buy" : "Bid"}
          </Link>
        )}
      </div>
    </section>
  );
}

export default function Reels() {
  const feed = useAsync(loadFeed, [], 30_000);
  const [muted, setMuted] = useState(true);
  const [tipFor, setTipFor] = useState<Moment | null>(null);
  const reels = (feed.data ?? []).filter((x) => x.moment);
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
          <img src="/art/new/dual-cam.png" width={140} height={140} alt="A camera next to a mirror showing its other side" className="float" />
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
