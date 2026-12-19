/**
 * Trade, on Zora's explore layout: Trending / Top / New tabs over one ranked
 * list. Each row shows the clip, the coin, where it sits on its own bonding
 * curve (or how many sealed bids its opening holds), price and volume, all
 * read from the coin contracts on testnet.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { phaseLine, useNow } from "../components/feed";
import { KitAvatar, MiniCurve, UiArtImg } from "../components/kit";
import { ErrorBox, I, Icon, Skeleton, State } from "../components/ui";
import { loadFeed, useAsync, type FeedItem } from "../lib/data";
import { isPhoto, mediaUrl } from "../lib/api";
import { price, short, usd } from "../lib/format";
import { CountUp, m, Pill, reveal, tap } from "../components/motion";
import { useReducedMotion } from "motion/react";

type Tab = "trending" | "top" | "new";
const SORT: Record<Tab, (a: FeedItem, b: FeedItem) => number> = {
  trending: (a, b) => b.coin!.state.trades - a.coin!.state.trades || Number(b.coin!.state.opened_at - a.coin!.state.opened_at),
  top: (a, b) => Number(b.coin!.state.volume - a.coin!.state.volume) || b.coin!.state.bids - a.coin!.state.bids,
  new: (a, b) => Number(b.coin!.state.opened_at - a.coin!.state.opened_at),
};

function Row({ it, rank, index }: { it: FeedItem; rank: number; index: number }) {
  const now = useNow();
  const still = useReducedMotion();
  const c = it.coin!;
  const ph = phaseLine(c, now);
  return (
    <m.li layout={still ? false : "position"} {...reveal(index)} {...tap}>
      <Link to={`/app/coin/${c.id}`} className="crow">
        <span className="crow-rank mono">{rank}</span>
        {it.moment ? (
          isPhoto(it.moment) ? (
            <img className="crow-thumb" src={mediaUrl(it.moment)} alt="" aria-hidden="true" />
          ) : (
            <video className="crow-thumb" src={`${mediaUrl(it.moment)}#t=0.5`} poster={it.moment.poster} muted playsInline preload="metadata" aria-hidden="true" />
          )
        ) : (
          <span className="crow-thumb crow-nothumb"><KitAvatar address={c.state.creator} size={34} /></span>
        )}
        <span className="crow-name">
          <b className="ellipsis">{c.meta.title}</b>
          <span className="ellipsis"><span className="mono">${c.meta.slug}</span> · {short(c.state.creator, 4)}</span>
        </span>
        <span className="crow-curve">
          {c.state.settled ? (
            <MiniCurve base={Number(c.state.curve_base)} supply={c.config.curve_units} sold={c.state.curve_sold} />
          ) : (
            <span className="crow-env"><Icon d={I.lock} size={14} stroke={2.6} /> {c.state.bids} sealed</span>
          )}
        </span>
        <span className="crow-num">
          <b className="mono">{c.state.settled ? price(c.spot) : price(c.config.base_price)}</b>
          <span>{c.state.settled ? "USDC" : "min bid"}</span>
        </span>
        <span className="crow-num crow-vol">
          <b className="mono">{usd(c.state.volume)}</b>
          <span>volume</span>
        </span>
        <span className={`chip chip-${ph.tone} crow-chip`}>{ph.chip}</span>
      </Link>
    </m.li>
  );
}

export default function Trade() {
  const feed = useAsync(loadFeed, [], 20_000);
  const [tab, setTab] = useState<Tab>("trending");
  const coins = (feed.data ?? []).filter((x) => x.coin).sort(SORT[tab]);
  const vol = coins.reduce((s, x) => s + x.coin!.state.volume, 0n);
  const open = coins.filter((x) => !x.coin!.state.settled).length;
  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Trade</h1>
        <Link to="/app/launch" className="btn btn-ink btn-sm"><Icon d={I.rocket} size={16} /> <span className="lime">Launchpad</span></Link>
      </div>
      <section className="trade-sum">
        <div><span className="label">Coins</span><b>{feed.data ? <CountUp value={coins.length} format={(n) => String(Math.round(n))} /> : "…"}</b></div>
        <div><span className="label">Openings</span><b>{feed.data ? <CountUp value={open} format={(n) => String(Math.round(n))} /> : "…"}</b></div>
        <div><span className="label">USDC vol.</span><b>{feed.data ? <CountUp value={Number(vol)} format={(n) => usd(Math.round(n))} /> : "…"}</b></div>
      </section>
      <div className="seg has-pill" role="tablist" aria-label="Sort coins">
        {(["trending", "top", "new"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)}>{tab === t && <Pill id="trade-seg" />}{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>
      <ErrorBox error={feed.error} />
      {feed.loading && !feed.data ? (
        <><Skeleton h={76} /><Skeleton h={76} /><Skeleton h={76} /></>
      ) : coins.length === 0 ? (
        <div className="card"><State media={<UiArtImg name="coin-face" size={120} />} title="No coins yet" body="Every moment posted on Juno opens as a coin with sealed bids. Post the first one."><Link to="/app/post" className="btn btn-lime">Post a moment</Link></State></div>
      ) : (
        <ol className="crows card" aria-label={`Coins, ${tab}`}>
          {coins.map((it, i) => <Row key={it.coin!.id} it={it} rank={i + 1} index={i} />)}
        </ol>
      )}
      <p className="muted" style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>
        The small curve is each coin's own bonding curve and the dot is where it is now, not a price history. Openings show their sealed-bid count instead.
      </p>
    </main>
  );
}
