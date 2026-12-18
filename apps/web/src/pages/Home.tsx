import { useState } from "react";
import { Link } from "react-router-dom";
import { FeedCard, TipSheet } from "../components/feed";
import { Art, ErrorBox, Skeleton, State } from "../components/ui";
import { MiniCurve, UiArtImg } from "../components/kit";
import { price, usd } from "../lib/format";
import { loadFeed, useAsync } from "../lib/data";
import type { Moment } from "../lib/api";
import { m, reveal, tap } from "../components/motion";

export default function Home() {
  const feed = useAsync(loadFeed, [], 20_000);
  const [tipFor, setTipFor] = useState<Moment | null>(null);
  const top = (feed.data ?? []).filter((x) => x.coin).sort((a, b) => Number(b.coin!.state.volume - a.coin!.state.volume)).slice(0, 5);
  return (
    <main className="page wide home">
      <div className="home-feed">
      <div className="page-head">
        <Link to="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }} aria-label="Juno landing page">
          <img src="/art/juno-mark.webp" width={34} height={34} alt="" />
          <span style={{ fontWeight: 900, fontSize: 30, letterSpacing: "-0.05em" }}>juno</span>
        </Link>
        <span className="chip chip-ink"><span className="dot" /> Stellar testnet</span>
      </div>
      <nav className="home-actions" aria-label="Money">
        <Link to="/app/send"><Art name="money-home" size={54} float={false} /><b>Send money home</b></Link>
        <Link to="/app/kol"><Art name="bluesky-tip" size={54} float={false} /><b>Tip on Bluesky</b></Link>
        <Link to="/app/launch"><Art name="launch-rocket" size={54} float={false} /><b>Launchpad</b></Link>
      </nav>
      {feed.error && !feed.data && !feed.loading ? (
        <div className="card"><State media={<UiArtImg name="rain-cloud" size={130} />} title="Could not read Stellar testnet" body={feed.error} /></div>
      ) : <ErrorBox error={feed.error} />}
      {feed.loading && !feed.data ? (
        <>
          <Skeleton h={420} />
          <Skeleton h={420} />
        </>
      ) : feed.data && feed.data.length === 0 ? (
        <div className="card">
          <State media={<UiArtImg name="empty-stage" size={130} />} title="No moments yet" body="Every moment posted on Juno shows up here, straight from Stellar testnet. Be the first.">
            <Link to="/app/post" className="btn btn-lime">Post a moment</Link>
          </State>
        </div>
      ) : (
        feed.data?.map((it, i) => <FeedCard key={it.moment?.id ?? it.coin?.id} item={it} onTip={setTipFor} index={i} />)
      )}
      </div>
      <aside className="home-side" aria-label="Top coins">
        <section className="card" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="sec-h">Top coins</h2>
            <Link to="/app/trade" className="btn btn-ghost btn-sm">All</Link>
          </div>
          {top.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>{feed.data ? "No coins yet." : "Reading testnet…"}</p>
          ) : (
            top.map((x, i) => (
              <m.div key={x.coin!.id} {...reveal(i)} {...tap}>
              <Link to={`/app/coin/${x.coin!.id}`} className="toprow">
                <span className="mono faint">{i + 1}</span>
                <span style={{ minWidth: 0 }}><b className="ellipsis" style={{ display: "block" }}>${x.coin!.meta.slug}</b><span className="muted ellipsis" style={{ display: "block", fontSize: 12 }}>{usd(x.coin!.state.volume)} USDC volume</span></span>
                {x.coin!.state.settled ? <MiniCurve base={Number(x.coin!.state.curve_base)} supply={x.coin!.config.curve_units} sold={x.coin!.state.curve_sold} w={64} h={28} /> : <span className="chip chip-ink">sealed</span>}
                <b className="mono" style={{ fontSize: 13 }}>{x.coin!.state.settled ? price(x.coin!.spot) : price(x.coin!.config.base_price)}</b>
              </Link>
              </m.div>
            ))
          )}
        </section>
      </aside>
      <TipSheet moment={tipFor} onClose={() => setTipFor(null)} />
    </main>
  );
}
