/**
 * Trade, on Zora's explore layout: Trending / Top / New tabs over one ranked
 * list. Each row shows the clip, the coin, where it sits on its own bonding
 * curve (or which step its opening is in), price and volume, all read from the
 * coin contracts on testnet.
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
import { m, Pill, reveal, tap } from "../components/motion";
import { useReducedMotion } from "motion/react";

type Tab = "trending" | "top" | "new";
const SORT: Record<Tab, (a: FeedItem, b: FeedItem) => number> = {
  trending: (a, b) => b.coin!.state.trades - a.coin!.state.trades || Number(b.coin!.state.opened_at - a.coin!.state.opened_at),
  top: (a, b) => Number(b.coin!.state.volume - a.coin!.state.volume) || b.coin!.state.bids - a.coin!.state.bids,
  new: (a, b) => Number(b.coin!.state.opened_at - a.coin!.state.opened_at),
};

function Row({ it, index, label }: { it: FeedItem; index: number; label: boolean }) {
  const now = useNow();
  const still = useReducedMotion();
  const c = it.coin!;
  const ph = phaseLine(c, now);
  return (
    <m.li layout={still ? false : "position"} {...reveal(index)} {...tap}>
      <Link to={`/app/coin/${c.id}`} className="crow">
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
          <span><span className="ellipsis">{nameOf(c.state.creator)}</span>{label && sampleAccount(c.state.creator) && <em className="sample">sample</em>}</span>
        </span>
        <span className="crow-curve">
          {c.state.settled ? (
            <MiniCurve base={Number(c.state.curve_base)} supply={c.config.curve_units} sold={c.state.curve_sold} />
          ) : (
            <span className="crow-env"><Icon d={I.lock} size={14} stroke={2.6} /> {ph.chip}</span>
          )}
        </span>
        <span className="crow-num"><b>{c.state.settled ? price(c.spot) : price(c.config.base_price)}</b></span>
        <span className="crow-num crow-vol"><b>{usd(c.state.volume)}</b></span>
      </Link>
    </m.li>
  );
}

export default function Trade() {
  const feed = useAsync(loadFeed, [], 20_000);
  const [tab, setTab] = useState<Tab>("trending");
  const [also, setAlso] = useState<CoinKind[]>([]);
  const [full, setFull] = useState(false);
  const all = (feed.data ?? []).filter((x) => x.coin);
  const count = (k: CoinKind) => all.filter((x) => x.kind === k).length;
  // Something to bid on first, then one whose envelopes are opening.
  const live = all.filter((x) => !x.coin!.state.settled && x.coin!.state.bids > 0 && x.kind !== "test").concat(all.filter((x) => phaseAt(x.coin!) === "bidding" && x.coin!.state.bids === 0 && x.kind !== "test")).sort((a, b) => Number(phaseAt(b.coin!) === "bidding") - Number(phaseAt(a.coin!) === "bidding"));
  const bidding = !!live[0] && phaseAt(live[0].coin!) === "bidding";
  const coins = all.filter((x) => x.kind === "moment" || also.includes(x.kind)).sort(SORT[tab]);
  const shown = full ? coins : coins.slice(0, 6);
  const allSamples = shown.length > 0 && shown.every((x) => sampleAccount(x.coin!.state.creator));
  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Trade</h1>
        <Link to="/app/launch" className="btn btn-ink btn-sm"><Icon d={I.rocket} size={16} /> <span className="lime">Launchpad</span></Link>
      </div>
      <section className="scene scene-ink slim trade-open">
        <UiArtImg name={live[0] && !bidding ? "open-envelope" : "sealed-envelope"} size={360} float={false} />
        <div>
          <h2>{live[0] ? `$${live[0].coin!.meta.slug} ${bidding ? "takes sealed bids" : "is opening"}` : <>Bid blind.<br />Pay one price.</>}</h2>
          {live[0] ? <Link to={`/app/coin/${live[0].coin!.id}`} className="btn btn-lime btn-huge">{bidding ? "Place a bid" : "Watch it"}</Link> : <div><StartOpening /></div>}
        </div>
      </section>
      <div className="list-head">
        <div className="seg has-pill on-sage" role="tablist" aria-label="Sort coins">
          {(["trending", "top", "new"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)}>{tab === t && <Pill id="trade-seg" />}{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
        {allSamples && <span className="chip chip-lilac">Juno samples</span>}
      </div>
      <ErrorBox error={feed.error} />
      {feed.loading && !feed.data ? (
        <><Skeleton h={76} /><Skeleton h={76} /><Skeleton h={76} /></>
      ) : coins.length === 0 ? (
        <div className="card"><State media={<UiArtImg name="coin-face" size={120} />} title="No coins yet"><Link to="/app/post" className="btn btn-lime">Post a moment</Link></State></div>
      ) : (
        <section className="card crows-card">
          <div className="crow crow-head" aria-hidden="true"><span>Coin</span><span /><span>Price</span><span className="crow-vol">Volume</span></div>
          <ol className="crows" aria-label={`Coins, ${tab}. Price and volume in USDC.`}>
            {shown.map((it, i) => <Row key={it.coin!.id} it={it} index={i} label={!allSamples} />)}
          </ol>
          {coins.length > shown.length && <button type="button" className="btn btn-ghost crows-all" onClick={() => setFull(true)}>All {coins.length}</button>}
        </section>
      )}
      {feed.data && (
        <div className="also" role="group" aria-label="Also show">
          <span>Also show</span>
          {([["practice", "practice"], ["copy", "copies"], ["test", "tests"]] as const).filter(([k]) => count(k) > 0).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={also.includes(k)} onClick={() => setAlso(also.includes(k) ? also.filter((x) => x !== k) : [...also, k])}>{count(k)} {l}</button>
          ))}
        </div>
      )}
    </main>
  );
}
