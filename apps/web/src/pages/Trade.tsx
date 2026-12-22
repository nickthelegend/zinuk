/**
 * Trade, on Zora's explore layout: Trending / Top / New tabs over one ranked
 * list. Each row shows the clip, the coin, where it sits on its own bonding
 * curve (or how many sealed bids its opening holds), price and volume, all
 * read from the coin contracts on testnet.
 */
import { useState } from "react";
import { phaseAt, sampleAccount, type CoinKind } from "@juno/sdk";
import { Link } from "react-router-dom";
import { phaseLine, useNow } from "../components/feed";
import { KitAvatar, MiniCurve, UiArtImg } from "../components/kit";
import { nameOf } from "../components/opening";
import { StartOpening } from "../components/start";
import { ErrorBox, I, Icon, Skeleton, State } from "../components/ui";
import { loadFeed, useAsync, type FeedItem } from "../lib/data";
import { isPhoto, mediaUrl } from "../lib/api";
import { price, usd } from "../lib/format";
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
          <span><span className="ellipsis"><span className="mono">${c.meta.slug}</span> · {nameOf(c.state.creator)}</span>{sampleAccount(c.state.creator) && <em className="sample">sample</em>}</span>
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
  const [also, setAlso] = useState<CoinKind[]>([]);
  const all = (feed.data ?? []).filter((x) => x.coin);
  const count = (k: CoinKind) => all.filter((x) => x.kind === k).length;
  // Something to bid on first, then one whose envelopes are opening.
  const live = all.filter((x) => !x.coin!.state.settled && x.coin!.state.bids > 0 && x.kind !== "test").concat(all.filter((x) => phaseAt(x.coin!) === "bidding" && x.coin!.state.bids === 0 && x.kind !== "test")).sort((a, b) => Number(phaseAt(b.coin!) === "bidding") - Number(phaseAt(a.coin!) === "bidding"));
  const bidding = !!live[0] && phaseAt(live[0].coin!) === "bidding";
  const coins = all.filter((x) => x.kind === "moment" || also.includes(x.kind)).sort(SORT[tab]);
  const vol = coins.reduce((s, x) => s + x.coin!.state.volume, 0n);
  const open = live.length;
  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Trade</h1>
        <Link to="/app/launch" className="btn btn-ink btn-sm"><Icon d={I.rocket} size={16} /> <span className="lime">Launchpad</span></Link>
      </div>
      <section className="trade-sum">
        <div><span className="label">Coins</span><b>{feed.data ? <CountUp value={coins.length} format={(n) => String(Math.round(n))} /> : "…"}</b></div>
        <div><span className="label">Openings</span><b>{feed.data ? <CountUp value={open} format={(n) => String(Math.round(n))} /> : "…"}</b></div>
        <div><span className="label">USDC traded</span><b>{feed.data ? <CountUp value={Number(vol)} format={(n) => usd(Math.round(n))} /> : "…"}</b></div>
      </section>
      <section className="ink-panel trade-open">
        <div>
          <h2>{live[0] ? `$${live[0].coin!.meta.slug} ${bidding ? "is open for sealed bids" : "is opening its envelopes"}` : "Open a coin with sealed bids"}</h2>
          <p>{live[0] ? (bidding ? "Bid before the envelopes open. Every winner pays one price." : "Watch the bids settle at one price.") : "Four sample bidders join you. Every winner pays one price, about 90 seconds from now."}</p>
        </div>
        {live[0] ? <Link to={`/app/coin/${live[0].coin!.id}`} className="btn btn-lime btn-huge">Go to the opening</Link> : <div><StartOpening /></div>}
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
      {feed.data && (
        <div className="also" role="group" aria-label="Also show">
          <span>Also show</span>
          {([["practice", "practice openings"], ["copy", "posts of our sample clips"], ["test", "test coins"]] as const).filter(([k]) => k !== "copy" || count(k) > 0).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={also.includes(k)} onClick={() => setAlso(also.includes(k) ? also.filter((x) => x !== k) : [...also, k])}>{count(k)} {l}</button>
          ))}
        </div>
      )}
      <p className="muted" style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>
        Test coins came from our end-to-end runs and stay on chain. The small curve is each coin's own bonding curve and the dot is where it is now, not a price history. Openings show their sealed-bid count instead.
      </p>
    </main>
  );
}
