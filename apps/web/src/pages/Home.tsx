import { useState } from "react";
import { Link } from "react-router-dom";
import { FeedCard, TipSheet } from "../components/feed";
import { Art, ErrorBox, Skeleton, State } from "../components/ui";
import { loadFeed, useAsync } from "../lib/data";
import type { Moment } from "../lib/api";

export default function Home() {
  const feed = useAsync(loadFeed, [], 20_000);
  const [tipFor, setTipFor] = useState<Moment | null>(null);
  return (
    <main className="page">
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
      <ErrorBox error={feed.error} />
      {feed.loading && !feed.data ? (
        <>
          <Skeleton h={420} />
          <Skeleton h={420} />
        </>
      ) : feed.data && feed.data.length === 0 ? (
        <div className="card">
          <State art="dual-cam" title="No moments yet" body="Every moment posted on Juno shows up here, straight from Stellar testnet. Be the first.">
            <Link to="/app/post" className="btn btn-lime">Post a moment</Link>
          </State>
        </div>
      ) : (
        feed.data?.map((it) => <FeedCard key={it.moment?.id ?? it.coin?.id} item={it} onTip={setTipFor} />)
      )}
      <TipSheet moment={tipFor} onClose={() => setTipFor(null)} />
    </main>
  );
}
