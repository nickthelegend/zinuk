/**
 * Launches: the pond with the launch that takes bids now, or the last one that
 * settled, and under it everything ever launched, coins and startups in one
 * list. `/app/launch` opens the same page on the startups.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ladder, phaseAt, sampleAccount, windows } from "@zinuk/sdk";
import { CoinCard } from "../components/coin-card";
import { useNow } from "../components/feed";
import { Brand } from "../components/mark";
import { Pill } from "../components/motion";
import { nameOf, useOpening } from "../components/opening";
import { StartOpening } from "../components/start";
import { StartRaise, Startups } from "../components/startups";
import { StopButton } from "../components/stop";
import { ErrorBox, I, Icon, Skeleton, State } from "../components/ui";
import { useWide } from "../components/wide";
import { api, type MarketEvent } from "../lib/api";
import { isPost, loadFeed, loadHouse, onePerClip, useAsync, type FeedItem } from "../lib/data";
import { ago, countdown, price, ticker, txUrl } from "../lib/format";
import { useWaiting } from "../lib/quiet";
import { ThemeSwitch } from "../lib/theme";
import { useWallet } from "../lib/wallet";
import { Pond, type PondHandle } from "../pond/pond";
import { SoundSwitch } from "../pond/sound";
import { pondView } from "../pond/view";
import "../components/scene.css";
import "./launches.css";

export default function Launches({ startups = false }: { startups?: boolean }) {
  const { address: me } = useWallet();
  const feed = useAsync(loadFeed, [], 20_000);
  const [full, setFull] = useState(false);
  const all = useMemo(() => (feed.data ?? []).filter((x) => x.coin), [feed.data]);
  const coins = useMemo(() => {
    const cards = onePerClip(all.filter(isPost), me);
    const at = (x: FeedItem) => Number(phaseAt(x.coin!) === "bidding") * 1e12 + Number(x.coin!.state.opened_at);
    return cards.sort((a, b) => at(b) - at(a));
  }, [all, me]);
  // Something to bid on right now comes first. Else the newest sample that settled with a full pond.
  const live = all.find((x) => x.kind !== "test" && windows(x.coin!).commitLeft > 20);
  const done = coins.filter((x) => x.coin!.state.settled && x.coin!.state.revealed >= 3);
  const next = live ?? done.find((x) => x.sample) ?? done[0];
  // While your own launch starts, the stage stays as it is: somebody else's would take the button away under your finger.
  const [starting, setStarting] = useState(false);
  const quiet = useWaiting();
  const kept = useRef(next);
  if (!starting) kept.current = next;
  const star = kept.current;
  const shown = full ? coins : coins.slice(0, 10);
  const samples = shown.length > 0 && shown.every((x) => sampleAccount(x.coin!.state.creator));
  return (
    <main className="launches">
      <section className="lx-hero">
        <header className="lx-top">
          <Link to="/" aria-label="Zinuk home page"><Brand size={40} /></Link>
          <span><SoundSwitch /><ThemeSwitch /></span>
        </header>
        {startups ? <div className="room room-pads-rising lx-pads"><div className="lx-stop"><h1>Startups you can veto.</h1><p>Our founder will ask for money too soon. Stop it.</p><StopButton /></div></div>
          : star ? <Hero key={star.coin!.id} id={star.coin!.id} slug={star.coin!.meta.slug} sample={!!star.sample} onBusy={setStarting} />
          : feed.error ? <div className="lx-wait"><ErrorBox error={feed.error} /></div>
          : <EmptyPond>{quiet && <img src="/pond/frog-sleep.webp" alt="" />}</EmptyPond>}
      </section>

      <div className="page wide lx-body">
        <nav className="lx-also" aria-label="Money">
          <Link to="/app/send" className="btn btn-ghost"><Icon d={I.gift} size={19} /> Send</Link>
          <Link to="/app/kol" className="btn btn-ghost"><Icon d={I.bsky} size={19} /> Tips</Link>
        </nav>
        <div className="list-head">
          <nav className="seg has-pill" aria-label="Show">
            {([["/app", "Coins", !startups], ["/app/launch", "Startups", startups]] as const).map(([to, l, on]) => (
              <Link key={to} to={to} aria-current={on ? "page" : undefined}>{on && <Pill id="lx-seg" />}{l}</Link>
            ))}
          </nav>
          {!startups && samples && <span className="chip chip-lilac">Samples</span>}
          {startups && <span className="lx-start"><StartRaise /></span>}
        </div>
        {startups ? <Startups /> : (
          <>
            <ErrorBox error={feed.error} />
            {feed.loading && !feed.data ? (
              <div className="cc-grid">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={280} />)}</div>
            ) : coins.length === 0 ? (
              feed.data && <div className="card"><State media={<img src="/pond/frog-sleep.webp" alt="" />} title="No launches yet"><Link to="/app/post" className="btn btn-lime">Launch the first</Link></State></div>
            ) : (
              <div className="cc-grid">{shown.map((it, i) => <CoinCard key={it.coin!.id} it={it} index={i} label={!samples} />)}</div>
            )}
            {coins.length > shown.length && <button type="button" className="btn btn-ghost lx-all" onClick={() => setFull(true)}>All {coins.length}</button>}
            <Activity items={feed.data} />
          </>
        )}
      </div>
    </main>
  );
}

/** The sky and the moon are there at once; the rest comes when testnet has answered. */
const EmptyPond = ({ children }: { children?: ReactNode }) => (
  <div className="pond" aria-busy="true">
    <div className="pond-sky" aria-hidden="true"><i className="pond-moon" /></div>
    <span className="sr-only">Reading testnet</span>
    <div className="lx-wait">{children}</div>
  </div>
);

function Hero({ id, slug, sample, onBusy }: { id: string; slug: string; sample: boolean; onBusy: (busy: boolean) => void }) {
  const { address: me } = useWallet();
  const now = useNow();
  const data = useOpening(id).data;
  const pond = useRef<PondHandle>(null);
  const [loud, setLoud] = useState(false);
  const wide = useWide();
  const view = useMemo(() => data && pondView(data.view, data.bids, me, (x) => nameOf(x, me), null), [data, me]);
  // It runs once by itself, a moment after it is there. Nobody asked for the sound, so there is none.
  const ran = useRef(false);
  const settled = !!view?.settled;
  useEffect(() => {
    if (!settled || ran.current) return;
    ran.current = true;
    const t = setTimeout(() => pond.current?.play(), 1500);
    return () => clearTimeout(t);
  }, [settled]);
  if (!data || !view) return <EmptyPond />;
  const c = data.view;
  const l = ladder(data.bids, c.config.auction_units);
  const ph = phaseAt(c, now);
  const winners = l.rows.filter((r) => r.won > 0).length;
  const left = Math.max(0, windows(c, now).commitLeft);
  return (
    <Pond view={view} handle={pond} loud={loud} top={wide ? 74 : 86} bottom={wide ? 132 : 206}
      label={settled ? `The last launch, ${ticker(slug)}: ${l.rows.length} sealed bids opened together. ${winners} won and paid one price, ${price(l.price)} USDC a coin.` : `${ticker(slug)} takes sealed bids: ${c.state.bids} so far.`}>
      <div className="lx-dock">
        <div>
          <Link to={`/app/coin/${id}`} className="lx-star"><span className="mono">{ticker(slug)}</span>{sample && <span className="chip">Sample</span>}</Link>
          <h1>{settled ? <>{l.rows.length} bids.<br />One price.</> : ph === "bidding" ? <><span className="mono">{countdown(left)}</span><br />to bid</> : "Opening now."}</h1>
        </div>
        <div className="lx-acts">
          {settled && <button className="icon-btn lx-replay" aria-label="Play it again" onClick={() => { setLoud(true); setTimeout(() => pond.current?.play(), 30); }}><Icon d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" size={22} stroke={2.6} /></button>}
          {settled || ph !== "bidding" ? <StartOpening label="Bid in a practice launch" onBusy={onBusy} /> : <Link to={`/app/coin/${id}`} className="btn btn-lime btn-huge">Place your bid</Link>}
        </div>
      </div>
    </Pond>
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
/** The last transactions on these coins, from the API's event index. */
function Activity({ items }: { items?: FeedItem[] | null }) {
  const log = useAsync(async () => (await Promise.all([api.market(), loadHouse()]))[0], [], 20_000);
  const known = new Map((items ?? []).filter((x) => x.kind !== "test" && x.coin).map((x) => [x.coin!.id, x.coin!.meta.slug]));
  const rows = [...(log.data?.events ?? [])].reverse().filter((e) => SAID[e.kind] && known.has(e.coin)).slice(0, 6);
  if (rows.length === 0) return null;
  return (
    <section className="card activity">
      <h2 className="sec-h">Latest</h2>
      <ol>
        {rows.map((e) => (
          <li key={e.id}>
            <span><b>{nameOf(e.who ?? "")}</b> {SAID[e.kind]!(e)} <Link to={`/app/coin/${e.coin}`}>{ticker(known.get(e.coin)!)}</Link></span>
            <a href={txUrl(e.txHash)} target="_blank" rel="noreferrer" aria-label={`Transaction on stellar.expert, ${ago(e.at)} ago`}>{ago(e.at)}</a>
          </li>
        ))}
      </ol>
    </section>
  );
}
