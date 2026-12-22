/**
 * Home: the opening first (one tap runs one with the sample bidders), then the
 * feed, with a real settled opening, top coins and the latest transactions beside it.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { bidBook } from "@juno/sdk";
import { FeedCard, TipSheet } from "../components/feed";
import { nameOf, OpeningStage } from "../components/opening";
import { StartOpening } from "../components/start";
import { Art, ErrorBox, Skeleton, State } from "../components/ui";
import { MiniCurve, UiArtImg } from "../components/kit";
import { ago, price, txUrl, usd } from "../lib/format";
import { isPost, loadFeed, loadHouse, useAsync, type FeedItem } from "../lib/data";
import { api, type MarketEvent, type Moment } from "../lib/api";
import { m, reveal, tap } from "../components/motion";

export default function Home() {
  const feed = useAsync(loadFeed, [], 20_000);
  const [tipFor, setTipFor] = useState<Moment | null>(null);
  const posts = useMemo(() => feed.data?.filter(isPost), [feed.data]);
  const top = (posts ?? []).filter((x) => x.coin).sort((a, b) => Number(b.coin!.state.volume - a.coin!.state.volume)).slice(0, 5);
  return (
    <main className="page wide home">
      <div className="page-head home-head">
        <Link to="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }} aria-label="Juno landing page">
          <img src="/art/juno-mark.webp" width={34} height={34} alt="" />
          <span style={{ fontWeight: 900, fontSize: 30, letterSpacing: "-0.05em" }}>juno</span>
        </Link>
        <span className="chip chip-ink"><span className="dot" /> Stellar testnet</span>
      </div>
      <section className="hero-opening">
        <img src="/art/scenes/opening-hero.webp" alt="" aria-hidden="true" />
        <div>
          <h1>Sealed bids in.<br />One price out.</h1>
          <p>Bid on a practice coin next to Juno's four sample bidders. In about 90 seconds every envelope opens and all winners pay the same price.</p>
          <StartOpening />
        </div>
      </section>
      <div className="home-feed">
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
      ) : posts && posts.length === 0 ? (
        <div className="card">
          <State media={<UiArtImg name="empty-stage" size={130} />} title="No moments yet" body="Every moment posted on Juno shows up here, straight from Stellar testnet. Be the first.">
            <Link to="/app/post" className="btn btn-lime">Post a moment</Link>
          </State>
        </div>
      ) : (
        posts?.map((it, i) => <FeedCard key={it.moment?.id ?? it.coin?.id} item={it} onTip={setTipFor} index={i} />)
      )}
      </div>
      <aside className="home-side" aria-label="Openings, coins and activity">
        <LastOpening items={posts} />
        <section className="card" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="sec-h">Top coins</h2>
            <Link to="/app/trade" className="btn btn-ghost btn-sm">All</Link>
          </div>
          {top.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>{feed.data ? "No coins yet." : "Reading testnet…"}</p>
          ) : (
            top.map((x, i) => (
              <m.div key={x.coin!.id} {...reveal(i)} {...tap}>
              <Link to={`/app/coin/${x.coin!.id}`} className="toprow">
                <span className="mono faint">{i + 1}</span>
                <span style={{ minWidth: 0 }}><b className="ellipsis" style={{ display: "block" }}>${x.coin!.meta.slug}</b><span className="muted ellipsis" style={{ display: "block", fontSize: 14 }}>{usd(x.coin!.state.volume)} USDC volume</span></span>
                {x.coin!.state.settled ? <MiniCurve base={Number(x.coin!.state.curve_base)} supply={x.coin!.config.curve_units} sold={x.coin!.state.curve_sold} w={64} h={28} /> : <span className="chip chip-ink">sealed</span>}
                <b className="mono" style={{ fontSize: 15 }}>{x.coin!.state.settled ? price(x.coin!.spot) : price(x.coin!.config.base_price)}</b>
              </Link>
              </m.div>
            ))
          )}
        </section>
        <Activity items={feed.data} />
      </aside>
      <TipSheet moment={tipFor} onClose={() => setTipFor(null)} />
    </main>
  );
}

/** The newest settled moment opening, replayed from its bid book. */
function LastOpening({ items }: { items?: FeedItem[] }) {
  const it = items?.find((x) => x.coin?.state.settled && x.coin.state.revealed >= 3);
  const c = it?.coin;
  const bids = useAsync(async () => (c ? bidBook(c) : null), [c?.id]);
  if (!c || !bids.data) return null;
  return (
    <section className="ink-panel last-opening">
      <h2 className="sec-h">${c.meta.slug} opened at one price</h2>
      <OpeningStage view={c} bids={bids.data} compact />
      <Link to={`/app/coin/${c.id}`} className="btn panel-ghost btn-block">See who paid what</Link>
    </section>
  );
}

const SAID: Partial<Record<MarketEvent["kind"], (e: MarketEvent) => string>> = {
  launch: () => "launched",
  commit: () => "sealed a bid on",
  reveal: () => "opened a bid on",
  buy: (e) => `bought ${e.quantity}`,
  sell: (e) => `sold ${e.quantity}`,
  redeem: (e) => `redeemed ${e.quantity}`,
  auction: (e) => `won ${e.quantity}`,
};
/** The last transactions on Juno's coins, from the API's event index. */
function Activity({ items }: { items?: FeedItem[] | null }) {
  const log = useAsync(async () => (await Promise.all([api.market(), loadHouse()]))[0], [], 20_000);
  const known = new Map((items ?? []).filter((x) => x.kind !== "test" && x.coin).map((x) => [x.coin!.id, x.coin!.meta.slug]));
  const rows = [...(log.data?.events ?? [])].reverse().filter((e) => SAID[e.kind] && known.has(e.coin)).slice(0, 7);
  if (rows.length === 0) return null;
  return (
    <section className="card activity">
      <h2 className="sec-h">Latest on Stellar</h2>
      <ol>
        {rows.map((e) => (
          <li key={e.id}>
            <span><b>{nameOf(e.who ?? "")}</b> {SAID[e.kind]!(e)} <Link to={`/app/coin/${e.coin}`}>${known.get(e.coin)}</Link></span>
            <a href={txUrl(e.txHash)} target="_blank" rel="noreferrer" aria-label={`Transaction on stellar.expert, ${ago(e.at)} ago`}>{ago(e.at)}</a>
          </li>
        ))}
      </ol>
      <p className="muted">Animal names are Juno's sample accounts, not users.</p>
    </section>
  );
}
