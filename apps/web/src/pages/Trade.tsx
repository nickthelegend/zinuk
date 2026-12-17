import { useState } from "react";
import { Link } from "react-router-dom";
import { phaseLine, useNow, Avatar } from "../components/feed";
import { Art, ErrorBox, Skeleton, State } from "../components/ui";
import { loadFeed, useAsync, type FeedItem } from "../lib/data";
import { mediaUrl } from "../lib/api";
import { price, short, usd } from "../lib/format";

function Row({ it }: { it: FeedItem }) {
  const now = useNow();
  const c = it.coin!;
  const ph = phaseLine(c, now);
  return (
    <Link to={`/app/coin/${c.id}`} className="card coinrow">
      <div className="coinrow-top">
        {it.moment ? (
          <video className="coinrow-thumb" src={`${mediaUrl(it.moment)}#t=0.5`} poster={it.moment.poster} muted playsInline preload="metadata" aria-hidden="true" />
        ) : (
          <span className="coinrow-thumb" style={{ display: "grid", placeItems: "center", background: "var(--lilac-soft)" }}><Avatar address={c.state.creator} size={34} /></span>
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <b className="ellipsis" style={{ display: "block", fontSize: 20, letterSpacing: "-0.02em" }}>{c.meta.title}</b>
          <span className="muted" style={{ fontWeight: 600, fontSize: 14 }}>by {short(c.state.creator, 4)}</span>
        </div>
        <span className={`chip chip-${ph.tone}`}>{ph.chip}</span>
      </div>
      <div className="stat-row">
        <div><b>{c.state.settled ? price(c.spot) : c.state.bids}</b><span>{c.state.settled ? "price · USDC" : "sealed bids"}</span></div>
        <div><b className="pos">{c.state.settled ? price(c.floor) : c.config.auction_units}</b><span>{c.state.settled ? "floor · USDC" : "coins on offer"}</span></div>
        <div><b>{c.state.settled ? usd(c.state.volume) : price(c.config.base_price)}</b><span>{c.state.settled ? "volume · USDC" : "min bid · USDC"}</span></div>
      </div>
      <p className="muted" style={{ margin: 0, fontWeight: 700, fontSize: 14 }}><span style={{ color: "var(--ink)" }}>${c.meta.slug}</span> · {ph.line}</p>
    </Link>
  );
}

export default function Trade() {
  const feed = useAsync(loadFeed, [], 20_000);
  const [tab, setTab] = useState<"open" | "trading">("open");
  const coins = (feed.data ?? []).filter((x) => x.coin);
  const list = coins.filter((x) => (tab === "trading" ? x.coin!.state.settled : !x.coin!.state.settled));
  return (
    <main className="page">
      <div className="page-head"><h1>Trade</h1></div>
      <div className="seg" role="group" aria-label="Filter">
        <button aria-pressed={tab === "open"} onClick={() => setTab("open")}>Openings</button>
        <button aria-pressed={tab === "trading"} onClick={() => setTab("trading")}>Trading</button>
      </div>
      <section className="ink-panel" style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <div style={{ flex: 1 }}>
          <span className="chip chip-ink" style={{ background: "rgba(255,255,255,0.08)" }}><span className="dot" /> Stellar testnet</span>
          <h2 style={{ margin: "10px 0 6px", fontSize: 26, lineHeight: 1.05, letterSpacing: "-0.03em", fontWeight: 900 }}>Every moment is a coin.</h2>
          <p style={{ margin: 0, opacity: 0.78 }}>Sealed bids first, one price for all, then a curve in USDC with a floor every holder can redeem.</p>
        </div>
        <Art name="safe-ticket" size={86} />
      </section>
      <Link to="/app/launch" className="card" style={{ display: "flex", alignItems: "center", gap: 12, textDecoration: "none" }}>
        <Art name="launch-rocket" size={56} float={false} />
        <div style={{ flex: 1 }}><b style={{ fontSize: 18 }}>Launchpad</b><p className="muted" style={{ margin: 0, fontSize: 14 }}>Pre-sales with a drand lottery and a holder veto</p></div>
        <span className="chip">Open</span>
      </Link>
      <ErrorBox error={feed.error} />
      {feed.loading && !feed.data ? (
        <><Skeleton h={190} /><Skeleton h={190} /></>
      ) : list.length === 0 ? (
        <div className="card"><State art="safe-ticket" title={tab === "open" ? "No openings right now" : "Nothing trading yet"} body={tab === "open" ? "A moment's coin shows here while its sealed bids are open." : "Coins show here once their opening has settled."}><Link to="/app/post" className="btn btn-lime">Post a moment</Link></State></div>
      ) : (
        list.map((it) => <Row key={it.coin!.id} it={it} />)
      )}
    </main>
  );
}
