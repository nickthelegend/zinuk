/**
 * Trade, on Zora's explore layout: Trending / Top / New tabs over one ranked
 * list. Each row shows the clip, the coin, its price after each of its own
 * trades (or which step its opening is in), price and volume, all read from the
 * coin contracts on testnet. A coin nobody traded has no line.
 */
import { useMemo, useState } from "react";
import { buyEach, sampleAccount, type CoinKind } from "@zinuk/sdk";
import { Link } from "react-router-dom";
import { phaseLine, useNow } from "../components/feed";
import { KitAvatar, PriceLine } from "../components/kit";
import { nameOf } from "../components/opening";
import { Art, ErrorBox, I, Icon, Skeleton, State } from "../components/ui";
import { loadFeed, onePerClip, useAsync, type FeedItem } from "../lib/data";
import { api, isPhoto, mediaUrl, type MarketEvent } from "../lib/api";
import { price, usd } from "../lib/format";
import { dayMove, priceSteps } from "../lib/history";
import { useWallet } from "../lib/wallet";
import { m, Pill, reveal, tap } from "../components/motion";
import { useReducedMotion } from "motion/react";

type Tab = "trending" | "top" | "new";
const SORT: Record<Tab, (a: FeedItem, b: FeedItem) => number> = {
  trending: (a, b) => b.coin!.state.trades - a.coin!.state.trades || Number(b.coin!.state.opened_at - a.coin!.state.opened_at),
  top: (a, b) => Number(b.coin!.state.volume - a.coin!.state.volume) || b.coin!.state.bids - a.coin!.state.bids,
  new: (a, b) => Number(b.coin!.state.opened_at - a.coin!.state.opened_at),
};

function Row({ it, index, events }: { it: FeedItem; index: number; events: MarketEvent[] | undefined }) {
  const now = useNow();
  const still = useReducedMotion();
  const c = it.coin!;
  const ph = phaseLine(c, now);
  const steps = useMemo(() => (events && c.state.settled ? priceSteps(c, events) : []), [events, c]);
  // Our own samples were traded by us, so how far they rose says nothing.
  const move = sampleAccount(c.state.creator) ? null : dayMove(steps, now * 1000), moved = move === null ? 0 : Math.round(move * 1000) / 10;
  const line = steps.length > 1 && <PriceLine steps={steps} now={now * 1000} />;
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
          {!sampleAccount(c.state.creator) && <span><span className="ellipsis">{nameOf(c.state.creator)}</span></span>}
        </span>
        <span className="crow-curve">
          {c.state.settled ? line : (
            <span className="crow-env"><Icon d={I.lock} size={14} stroke={2.6} /> {ph.chip}</span>
          )}
        </span>
        <span className="crow-num">
          <b>{c.state.settled ? price(buyEach(c)) : price(c.config.base_price)}</b>
          {(line || move !== null) && <span className="crow-move">{line}{move !== null && <em className={moved > 0 ? "pos" : moved < 0 ? "neg" : ""}>{moved > 0 ? "+" : ""}{moved}%</em>}</span>}
        </span>
        <span className="crow-num crow-vol"><b>{usd(c.state.volume)}</b></span>
      </Link>
    </m.li>
  );
}

export default function Trade() {
  const { address: me } = useWallet();
  const feed = useAsync(loadFeed, [], 20_000);
  const prices = useAsync(api.prices, [], 60_000);
  const byCoin = useMemo(() => {
    const m = new Map<string, MarketEvent[]>();
    for (const e of prices.data ?? []) m.set(e.coin, [...(m.get(e.coin) ?? []), e]);
    return m;
  }, [prices.data]);
  const [tab, setTab] = useState<Tab>("trending");
  const [also, setAlso] = useState<CoinKind[]>([]);
  const [full, setFull] = useState(false);
  const all = (feed.data ?? []).filter((x) => x.coin);
  // One clip is one row. The same clip launched again by somebody else counts as a copy.
  const once = new Set(onePerClip(all.filter((x) => x.kind === "moment"), me));
  const kindOf = (x: FeedItem): CoinKind => (x.kind === "moment" && !once.has(x) ? "copy" : x.kind);
  const count = (k: CoinKind) => all.filter((x) => kindOf(x) === k).length;
  const coins = all.filter((x) => kindOf(x) === "moment" || also.includes(kindOf(x))).sort(SORT[tab]);
  const shown = full ? coins : coins.slice(0, 10);
  // People's launches first. Ours stand under one heading that says what they are.
  const theirs = shown.filter((x) => !sampleAccount(x.coin!.state.creator)), ours = shown.filter((x) => sampleAccount(x.coin!.state.creator));
  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Trade</h1>
      </div>
      <div className="list-head">
        <div className="seg has-pill on-sage" role="tablist" aria-label="Sort coins">
          {(["trending", "top", "new"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)}>{tab === t && <Pill id="trade-seg" />}{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
        {ours.length > 0 && theirs.length === 0 && <span className="chip chip-lilac">Samples</span>}
      </div>
      <ErrorBox error={feed.error} />
      {feed.loading && !feed.data ? (
        <><Skeleton h={76} /><Skeleton h={76} /><Skeleton h={76} /></>
      ) : coins.length === 0 ? (
        <div className="card"><State media={<Art name="coin-face" size={120} />} title="No coins yet"><Link to="/app/post" className="btn btn-lime">Launch the first</Link></State></div>
      ) : (
        <section className="card crows-card">
          <div className="crow crow-head" aria-hidden="true"><span>Coin</span><span /><span>Price <small>USDC</small></span><span className="crow-vol">Volume <small>USDC</small></span></div>
          <ol className="crows" aria-label={`Coins, ${tab}. Price and volume in USDC.`}>
            {theirs.map((it, i) => <Row key={it.coin!.id} it={it} index={i} events={byCoin.get(it.coin!.id)} />)}
            {theirs.length > 0 && ours.length > 0 && <li className="crows-split"><span className="chip chip-lilac">Samples</span></li>}
            {ours.map((it, i) => <Row key={it.coin!.id} it={it} index={theirs.length + i} events={byCoin.get(it.coin!.id)} />)}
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
