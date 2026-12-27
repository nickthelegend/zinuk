/**
 * One launch. Until it settles the pond is the screen: set your bud's height,
 * hold to seal it, watch every bud open and the water rise to the one price.
 * After that it is a trading page, with the price large and the order beside it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Buffer } from "buffer";
import {
  bytesToHex, buy, buyEach, claimRefund, coinBalance, coinKind, commitBid, escrowFor, ladder, momentFor, phaseAt, bestExit, quoteBuy, quoteSell, redeem, sampleAccount, sealBid, sell, sellEach, settle,
  timelock, toUnits, unopenedBack, windows, withdrawEarnings, type Bid, type BuyQuote, type CoinView, type Exit,
} from "@zinuk/sdk";
import { CurveStage } from "../components/curve-stage";
import { PriceStage } from "../components/price-stage";
import { InlineVideo, useNow } from "../components/feed";
import { GetUsdc, KitAvatar, More, QuickChips, Slider } from "../components/kit";
import { FirstBot, nameOf, OpeningResult, useOpening } from "../components/opening";
import { ShareButton } from "../components/share";
import { StartOpening } from "../components/start";
import { Stepper } from "../components/stepper";
import { Art, ErrorBox, I, Icon, Sheet, Skeleton, Spinner, State, Tx } from "../components/ui";
import { useWide } from "../components/wide";
import { api, mediaUrl, isPhoto, type HouseRun, type Moment } from "../lib/api";
import { bidFor, loadHouse, saveBid, useAsync, type SavedBid } from "../lib/data";
import { priceSteps } from "../lib/history";
import { clock, acctUrl, countdown, price, pricesApart, ticker, txUrl, usd } from "../lib/format";
import { bellNow, openBid, useKeeping, type Keeping } from "../lib/bell";
import { ThemeSwitch } from "../lib/theme";
import { useWallet } from "../lib/wallet";
import { HoldButton, Pond, type PondEvent, type PondHandle } from "../pond/pond";
import { nudge } from "../pond/rules";
import { buzz, sound, SoundSwitch } from "../pond/sound";
import { pondView, tooLate, type Mine } from "../pond/view";
import "./coin.css";

function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  async function run(label: string, f: () => Promise<{ txHash: string }>, after?: () => void) {
    setBusy(label);
    setErr(null);
    setTx(null);
    try {
      const r = await f();
      setTx(r.txHash);
      after?.();
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }
  return { busy, err, tx, run };
}

const PHASES = ["Bid", "Open", "One price", "Trade"];
const plain = (units: bigint) => (Number(units) / 1e7).toFixed(7).replace(/\.?0+$/, "");
const units = (text: string) => {
  try {
    return toUnits(text || "0");
  } catch {
    return 0n;
  }
};

export default function Coin() {
  const { id = "" } = useParams();
  // A new address is a new launch, with nothing carried over from the last one.
  return <Launch key={id} id={id} />;
}

function Launch({ id }: { id: string }) {
  const nav = useNavigate();
  const w = useWallet();
  const now = useNow();
  const opening = useOpening(id);
  const c = opening.data?.view;
  const bids = useMemo(() => opening.data?.bids ?? [], [opening.data]);
  const settled = !!c?.state.settled;
  const hash = c ? bytesToHex(c.meta.media_hash) : "";
  const moment = useAsync(async () => (hash ? momentFor(await api.moments().catch(() => [] as Moment[]), id, hash) : null), [id, hash]);
  const bal = useAsync(async () => (w.address && settled ? coinBalance(id, w.address) : 0n), [id, w.address, settled], 12_000);
  const house = useAsync(loadHouse, []);
  const run = useAsync(() => api.houseRun(id).catch(() => null), [id], settled ? 15_000 : 3_000);
  const [about, setAbout] = useState(false);
  // Came while it was open, or came back for a bid that isn't collected yet: the pond stays the whole screen until you go on to trade.
  const [watching, setWatching] = useState<boolean | null>(null);
  const stay = !settled || bids.some((b) => b.bidder === w.address && !b.claimed);
  useEffect(() => {
    if (c && watching === null) setWatching(stay);
  }, [c, stay, watching]);

  if (opening.loading && !c) return <main className="page wide"><Skeleton h={560} /></main>;
  if (!c) return <main className="page"><div className="card"><State media={<Art name="foggy-pond" size={132} />} title="Launch not found" body={opening.error ?? "No coin at this address on testnet."}><Link className="btn btn-lime" to="/app/trade">All coins</Link></State></div></main>;

  const refresh = () => { void opening.reload(); void bal.reload(); void run.reload(); void w.refresh(); };
  const kind = coinKind(c.meta);
  const title = c.meta.title.replace(/ \(practice opening\)$/, "");
  const label = kind === "practice" ? "Practice" : kind === "test" ? "Test coin" : sampleAccount(c.state.creator) ? "Sample" : null;
  const full = watching ?? stay;
  const bar = (
    <header className="launch-bar">
      <button className="icon-btn" onClick={() => (history.length > 1 ? nav(-1) : nav("/app"))} aria-label="Back"><Icon d={I.back} /></button>
      <button className="launch-id" onClick={() => setAbout(true)} aria-label={`About ${title}`}>
        <Thumb m={moment.data} />
        <span><b>{title}</b><span className="mono">{ticker(c.meta.slug)}</span></span>
      </button>
      {label && <span className="chip chip-lilac">{label}</span>}
      <div className="launch-tools">
        <SoundSwitch />
        <ThemeSwitch />
        <Link to={`/share/${c.id}`} className="icon-btn" aria-label="Share"><Icon d={I.send} size={20} /></Link>
      </div>
    </header>
  );
  const facts = <About c={c} bids={bids} me={w.address} moment={moment.data} run={run.data} label={label} />;

  return full ? (
    <main className="launch full">
      <Opening c={c} bids={bids} now={now} run={run.data} house={house.data?.state ?? null} practice={kind === "practice"} bar={bar} onDone={refresh} onTrade={() => { setWatching(false); window.scrollTo(0, 0); }} />
      <Sheet open={about} onClose={() => setAbout(false)} title={title}>{facts}</Sheet>
    </main>
  ) : (
    <main className="launch">
      {bar}
      <Market c={c} bids={bids} bal={bal.data ?? 0n} practice={kind === "practice"} onDone={refresh} />
      <section className="card launch-about">{facts}</section>
      <Sheet open={about} onClose={() => setAbout(false)} title={title}>{moment.data ? <InlineVideo m={moment.data} className="about-clip" controls /> : <p className="muted">This coin has no clip.</p>}<ShareButton id={c.id} /></Sheet>
    </main>
  );
}

/** The coin's clip as its face. */
function Thumb({ m }: { m: Moment | null }) {
  if (!m) return <span className="launch-thumb"><Art name="coin-face" size={34} float={false} /></span>;
  return isPhoto(m) ? <img className="launch-thumb" src={mediaUrl(m)} alt="" /> : <video className="launch-thumb" src={mediaUrl(m)} poster={m.poster} muted playsInline preload="metadata" aria-hidden="true" />;
}

/** On a phone the mark of a practice launch hangs under the bar. A number clears it all but its rounded edge. */
const MARK = [96, 96] as const;

/* ---------- until it settles ---------- */
function Opening({ c, bids, now, run, house, practice, bar, onDone, onTrade }: { c: CoinView; bids: Bid[]; now: number; run: HouseRun | null; house: string | null; practice: boolean; bar: React.ReactNode; onDone: () => void; onTrade: () => void }) {
  const w = useWallet();
  const a = useAction();
  const invite = useAction();
  const pond = useRef<PondHandle>(null);
  const roomy = useWide(521);
  const settled = c.state.settled;
  const base = c.config.base_price, all = c.config.auction_units;
  const win = windows(c, now);
  const step = { bidding: 0, revealing: 1, settling: 2, trading: 3 }[phaseAt(c, now)];
  const bid = w.address ? (bids.find((b) => b.bidder === w.address) ?? null) : null;
  const saved = w.address ? bidFor(c.id, w.address) : null;

  const [amount, setAmount] = useState(Math.min(60, all));
  const [text, setText] = useState(() => plain(base * 4n));
  const [sent, setSent] = useState<"draft" | "sending" | "sealed">("draft");
  const [over, setOver] = useState(settled);
  const top = units(text);
  const setTop = useCallback((p: bigint) => setText(plain(p)), []);
  const escrow = top > 0n && amount > 0 ? escrowFor(amount, top, c.config.escrow_lot) : 0n;
  const funds = w.balances?.usdc ? toUnits(w.balances.usdc) : 0n;

  // A bid that has a place keeps it. When all places are taken, the opening takes no more.
  const places = c.config.max_bids;
  const full = c.state.bids >= places;
  const drawing = step === 0 && !bid && !(full && sent === "draft");
  // Locked until the bell, the server has your bid too, so the tab may close.
  const keeping = useKeeping(w.keypair, saved, step === 0 && (sent === "sealed" || !!bid), win);
  const would = useAsync(async () => (drawing ? bellNow() : null), [drawing], 15_000).data;
  const mine: Mine | null = drawing || (sent !== "draft" && !bid)
    ? { price: top, amount, state: sent }
    : saved ? { price: BigInt(saved.maxPrice), amount: saved.amount, state: "sealed" } : null;
  const view = useMemo(
    () => pondView(c, bids, w.address, (x) => nameOf(x, w.address), mine),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [c, bids, w.address, mine?.price, mine?.amount, mine?.state],
  );
  const draft = useMemo(() => ({ price: top, amount }), [top, amount]);

  const seal = async () => {
    if (sent !== "draft" || !w.signer || !w.address) return;
    setSent("sending");
    void timelock.ready().catch(() => undefined);
    const ok = await a.run("Sealing", async () => {
      const s = sealBid(w.address!, amount, top);
      saveBid({ coin: c.id, bidder: w.address!, amount, maxPrice: top.toString(), salt: Buffer.from(s.salt).toString("hex"), escrow: escrow.toString(), at: Date.now() });
      return commitBid(w.signer!, c.id, s.commitment, escrow);
    }, onDone);
    if (ok) {
      sound.sealed();
      buzz([12, 30, 12]);
      setSent("sealed");
    } else {
      sound.refused();
      pond.current?.reset();
      setSent("draft");
    }
  };
  const onEvent = (e: PondEvent) => {
    if (e === "closed") void seal();
    if (e === "catch") setOver(true);
  };

  // Your bid opens itself once bidding closes, if this browser holds its secret. The button stays for a retry.
  const open = () => a.run("Opening", async () => ({ txHash: (await openBid(w.signer!, saved!)) ?? "" }), onDone);
  const tried = useRef(false);
  const mustOpen = step === 1 && !!bid && !bid.revealed && !!saved && !!w.signer;
  useEffect(() => {
    if (!mustOpen || tried.current) return;
    tried.current = true;
    void open();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mustOpen]);

  const left = step === 0 ? win.commitLeft : step === 1 ? win.revealLeft : 0;
  const beep = useRef(0);
  useEffect(() => {
    if (step > 1 || left > 5 || left < 1 || beep.current === left) return;
    beep.current = left;
    sound.tick(left === 1);
  }, [left, step]);

  // The pond keeps clear of whatever floats over its foot. While the bids open nothing does, so they open as large as they were sealed.
  const dock = useRef<HTMLDivElement>(null);
  const [foot, setFoot] = useState(230);
  useEffect(() => {
    if (!dock.current) return;
    const ro = new ResizeObserver(([e]) => { const h = Math.round(e!.target.getBoundingClientRect().height); if (h > 40) setFoot(h + 28); });
    ro.observe(dock.current);
    return () => ro.disconnect();
  }, []);

  const l = view.ladder;
  const row = l.rows.find((r) => r.bidder === w.address);
  const apart = pricesApart([l.price, ...l.rows.map((r) => r.maxPrice)]);
  const words = settled
    ? l.sold > 0 ? `Every bud opened. One price, ${apart(l.price)} USDC. ${l.rows.map((r) => `${nameOf(r.bidder, w.address)} bid up to ${apart(r.maxPrice)} and ${r.won ? `won ${r.won}` : "went under"}`).join("; ")}.` : "It settled without a winning bid."
    : `A pond with ${view.buds.length} lotus buds, one for each bid. ${c.state.bids} sealed, ${c.state.revealed} opened.${mine ? ` Yours stands at ${price(mine.price)} USDC.` : ""}`;
  const said = settled ? (row ? (row.won ? `Settled at ${price(l.price)}. You won ${row.won} coins.` : `Settled at ${price(l.price)}. Your bid went under; your USDC comes back.`) : `Settled at ${price(l.price)}.`) : step === 1 ? `${c.state.revealed} of ${c.state.bids} opened.` : sent === "sealed" || bid ? "Your bid is sealed." : sent === "sending" ? "Sealing your bid." : "";

  return (
    <Pond view={view} draft={draft} onPrice={drawing && sent === "draft" ? setTop : undefined} onEvent={onEvent} handle={pond} top={150} bar={72} corner={roomy ? undefined : MARK} bottom={settled && !over ? Math.min(foot, 170) : foot} label={words} loud>
      {bar}
      <div className="launch-clock" data-hide={settled}>
        <ol aria-label="Where this launch is">{PHASES.map((p, i) => <li key={p} className={i < step ? "past" : i === step ? "now" : ""} aria-current={i === step ? "step" : undefined}><span className="sr-only">{p}</span></li>)}</ol>
        <b className="mono" data-soon={step < 2 && left <= 10}>{step < 2 ? countdown(Math.max(0, left)) : "…"}</b>
        <span>{step === 0 ? "to bid" : step === 1 ? `${c.state.revealed} of ${c.state.bids} open` : "settling"}</span>
      </div>
      <p className="sr-only" aria-live="polite">{said}</p>

      <div className={`launch-dock${settled && !over ? " away" : ""}`}>
        <div ref={dock} className="launch-dock-in">
          {settled ? (
            <Ending c={c} bids={bids} bid={bid} practice={practice} onDone={onDone} onTrade={onTrade} onReplay={() => { setOver(false); pond.current?.play(); }} />
          ) : drawing || (sent !== "draft" && !bid) ? (
            sent === "draft" ? (
              <>
                <div className="bid-row">
                  <Stepper label="Top price" unit="USDC each" decimal value={text} onType={setText} onStep={(by) => { const next = nudge(top, by, base); setTop(next); sound.notch(Number(next) / Number(base) / 8); }} />
                  <Stepper label="Coins" value={String(amount || "")} onType={(v) => setAmount(Math.min(all, Number(v)))} onStep={(by) => { setAmount((n) => Math.min(all, Math.max(1, n + by * 5 - (by > 0 && n === 1 ? 1 : 0)))); sound.press(); }} />
                </div>
                <div className="bid-row quick">
                  <QuickChips options={[1, 3, 6]} value={Number(top) / Number(base)} onPick={(m) => { setTop(base * BigInt(m)); sound.notch(m / 8); }} fmt={(m) => (m === 1 ? "Lowest" : `${m}×`)} />
                  <QuickChips options={[...new Set([5, 20, 100, all].filter((n) => n <= all))]} value={amount} onPick={(n) => { setAmount(n); sound.press(); }} fmt={(n) => (n === all ? "All" : String(n))} />
                </div>
                <ErrorBox error={a.err ?? w.error} />
                {!w.address && !w.creating ? (
                  <button className="btn btn-lime btn-block btn-huge" onClick={() => void w.create()}>Make a wallet to bid</button>
                ) : !w.creating && w.balances && funds < escrow ? (
                  <TopUp need={escrow} />
                ) : (
                  <HoldButton pond={pond} onDirect={() => void seal()} disabled={!w.signer || !!w.creating || amount < 1 || top < base || funds < escrow}>
                    {w.creating ? <Spinner label="Getting your test USDC" /> : <><Icon d={I.lock} size={20} /> Hold to seal</>}
                  </HoldButton>
                )}
                <p className="bid-note"><b>{c.state.bids} of {places}</b> places taken. {top < base ? `The lowest bid is ${price(base)}` : <>You never pay more than your bid. Locks <b>{usd(escrow, 4)} USDC</b>. {would === "kept" ? "It opens by itself." : would && `${stayFor(win)}, or lose 1%.`}</>}</p>
                {!run && house && win.commitLeft > 30 && (
                  <button className="btn btn-block btn-ghost" disabled={!!invite.busy} onClick={() => invite.run("Sending them in", async () => { await api.inviteBidders(c.id); return { txHash: "" }; }, onDone)}>
                    {invite.busy ? <Spinner label={invite.busy} /> : "Invite sample bidders"}
                  </button>
                )}
                <ErrorBox error={invite.err} />
              </>
            ) : (
              <Sealed saved={saved} bid={null} sending={sent === "sending"} tx={a.tx} win={win} keeping={keeping} />
            )
          ) : bid ? (
            <>
              <Sealed saved={saved} bid={bid} sending={false} tx={a.tx} win={win} keeping={keeping} opening={step === 1 && !bid.revealed && a.busy !== null} />
              {step === 1 && !bid.revealed && !a.busy && (saved ? <button className="btn btn-lime btn-block btn-huge" onClick={() => void open()}>Open my bid</button> : <div className="error-box">Another browser holds this bid's secret.</div>)}
              <ErrorBox error={a.err} />
            </>
          ) : step === 0 && full ? (
            <>
              <p className="bid-note big">All {places} places are taken</p>
              <p className="bid-note">This opening takes no more bids. When it settles, anybody can buy.</p>
            </>
          ) : step === 1 ? (
            <p className="bid-note big">Bidding is over</p>
          ) : null}
          {step === 2 && !settled && !(run && !run.done) && (w.signer ? (
            <button className="btn btn-lime btn-block btn-huge" disabled={!!a.busy} onClick={() => a.run("Settling", () => settle(w.signer!, c.id, 20_000), onDone)}>{a.busy ? <Spinner label={a.busy} /> : "Settle at one price"}</button>
          ) : (
            <button className="btn btn-lime btn-block btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make a wallet to settle it"}</button>
          ))}
        </div>
      </div>
    </Pond>
  );
}

type Win = ReturnType<typeof windows>;
/**
 * When the server can't open a bid, this browser has to, on any page of Zinuk,
 * between the end of bidding and the end of the opening window. Bidding that is
 * over within minutes is worth waiting for; for anything longer the clock says when to be back.
 */
const stayFor = (win: Win) => (win.revealLeft < 600 ? "Stay until it opens" : `Be here between ${clock(win.commitEnds)} and ${clock(win.revealEnds)} so it can open`);

function Sealed({ saved, bid, sending, opening = false, tx, win, keeping }: { saved: SavedBid | null; bid: Bid | null; sending: boolean; opening?: boolean; tx: string | null; win: Win; keeping: Keeping }) {
  return (
    <div className="sealed">
      <span className="sealed-mark" data-busy={sending || opening}>{sending || opening ? <span className="spinner" aria-hidden="true" /> : <Icon d={bid?.revealed ? I.check : I.lock} size={22} />}</span>
      <div>
        <b>{sending ? "Sealing" : opening ? "Opening" : bid?.revealed ? "Opened" : "Sealed"}</b>
        <span>{saved ? <>{saved.amount} coins, up to <span className="mono">{price(saved.maxPrice)}</span></> : "From another browser"}</span>
      </div>
      <Tx hash={tx} />
      {!sending && !opening && saved && !bid?.revealed && win.revealLeft > 0 && (
        <p className="sealed-next" role="status" data-stay={keeping !== "kept" && !(keeping === "asking" && win.commitLeft > 0)}>
          {keeping === "kept" ? <><Icon d={I.check} size={22} stroke={3} /><b><span>You can close this tab.</span> <span>It opens by itself.</span></b></>
            : keeping === "asking" && win.commitLeft > 0 ? <><span className="spinner" aria-hidden="true" /><span>One moment, keep this tab open.</span></>
            : <><Icon d={I.mind} size={22} stroke={3} /><b>{win.commitLeft > 0 && <><span>{keeping === "asleep" ? "Our server is asleep." : "Our server can't open it right now."}</span> </>}<span>{stayFor(win)}, or lose 1%.</span></b></>}
        </p>
      )}
    </div>
  );
}

/** How it ended for you, over the pond. */
function Ending({ c, bids, bid, practice, onDone, onTrade, onReplay }: { c: CoinView; bids: Bid[]; bid: Bid | null; practice: boolean; onDone: () => void; onTrade: () => void; onReplay: () => void }) {
  return (
    <>
      {bid ? <Result c={c} bids={bids} bid={bid} onDone={onDone} /> : <div className="result"><h2>{c.state.auction_sold > 0 ? "All at one price" : "No winning bid"}</h2></div>}
      {practice && bid?.revealed && <FirstBot view={c} bids={bids} me={bid.bidder} />}
      <div className="result-next">
        <button className="btn btn-ghost" onClick={onReplay}><Icon d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" size={18} stroke={2.6} /> Replay</button>
        <button className={`btn ${bid && !bid.claimed ? "btn-ghost" : "btn-lime"}`} onClick={onTrade}>Trade</button>
        {practice && (!bid || bid.claimed) && <StartOpening label="Again" className="btn btn-ghost" />}
      </div>
      <More label="Who paid what" onOpened={(list) => list.querySelector(".me")?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}><OpeningResult view={c} bids={bids} me={bid?.bidder} /></More>
    </>
  );
}

/** Your side of a settled opening: what you won, what it cost, what comes back. */
function Result({ c, bids, bid, onDone }: { c: CoinView; bids: Bid[]; bid: Bid; onDone: () => void }) {
  const w = useWallet();
  const a = useAction();
  const l = ladder(bids, c.config.auction_units), row = l.rows.find((r) => r.bidder === bid.bidder);
  const won = row?.won ?? 0;
  const price = pricesApart([l.price, bid.max_price]);
  const back = row?.back ?? unopenedBack(bid.escrow);
  return (
    <section className="result" data-won={won > 0}>
      <h2>{won ? <>You won <b>{won} coins</b></> : bid.revealed ? "Under water" : "Never opened"}</h2>
      <p>
        {won ? <><span className="mono">{price(c.state.clearing_price)} USDC</span> each, you bid <span className="mono">{price(bid.max_price)}</span></>
          : row && tooLate(row, l) ? <>You bid the price, <span className="mono">{price(bid.max_price)}</span>, but others bid it earlier</>
          : bid.revealed ? <>You bid <span className="mono">{price(bid.max_price)}</span>, the price was <span className="mono">{price(c.state.clearing_price)}</span></>
          : "1% of what it locked went to the holders."}
      </p>
      <ErrorBox error={a.err} />
      {!bid.claimed ? (
        <button className="btn btn-lime btn-block btn-huge" disabled={!!a.busy} onClick={async () => (await a.run("Collecting", () => claimRefund(w.signer!, c.id, w.address!), onDone)) && sound.collect()}>
          {a.busy ? <Spinner label={a.busy} /> : won ? `Collect, ${usd(back, 4)} USDC back` : `Collect ${usd(back, 4)} USDC`}
        </button>
      ) : (
        <div className="ok-box">Collected, {usd(back, 4)} USDC back <Tx hash={a.tx} /></div>
      )}
    </section>
  );
}

/** Shown when the wallet can't cover the escrow, with the one tap that fixes it. */
function TopUp({ need }: { need: bigint }) {
  const w = useWallet();
  return (
    <div className="topup">
      <span>You need {usd(need, 4)} USDC and have {w.balances?.usdc ? usd(toUnits(w.balances.usdc)) : "0.00"}.</span>
      <button className="btn btn-lime" disabled={!!w.creating} onClick={() => void w.topUp()}>Get test USDC</button>
    </div>
  );
}

/* ---------- after the leap ---------- */
function Market({ c, bids, bal, practice, onDone }: { c: CoinView; bids: Bid[]; bal: bigint; practice: boolean; onDone: () => void }) {
  const w = useWallet();
  const [stage, setStage] = useState<"price" | "pond">("price");
  const [curved, setCurved] = useState(false);
  const events = useAsync(() => api.coinEvents(c.id), [c.id, c.state.trades]);
  const steps = useMemo(() => (events.data ? priceSteps(c, events.data) : []), [c, events.data]);
  // Before the first trade there is no price over time, only the curve that will make it.
  const traded = steps.length > 1;
  const [order, setOrder] = useState(0);
  const [deal, setDeal] = useState<{ side: "buy" | "sell"; qty: number }>({ side: "buy", qty: 5 });
  const pond = useRef<PondHandle>(null);
  const bid = w.address ? (bids.find((b) => b.bidder === w.address) ?? null) : null;
  // Whoever collects here sees that it arrived: the result stays until they leave the coin.
  const [owed, setOwed] = useState<string | null>(null);
  useEffect(() => { if (bid && !bid.claimed) setOwed(c.id); }, [bid, c.id]);
  const view = useMemo(() => pondView(c, bids, w.address, (x) => nameOf(x, w.address), null), [c, bids, w.address]);
  return (
    <div className="market">
      <section className="market-stage">
        <div className="market-top">
          <div><b className="bigprice mono">{price(deal.side === "buy" ? buyEach(c, deal.qty) : sellEach(c, deal.qty))}</b><span className="label">{deal.side === "buy" ? "USDC each, all in" : "USDC each, for you"}</span></div>
          <div className="seg" role="group" aria-label="Show">
            <button aria-pressed={stage === "price"} onClick={() => setStage("price")}>Price</button>
            <button aria-pressed={stage === "pond"} onClick={() => setStage("pond")}>Launch</button>
          </div>
        </div>
        {stage === "price" ? (traded ? <PriceStage c={c} steps={steps} order={order} /> : <CurveStage c={c} order={order} />) : (traded && curved) ? (
          <div className="market-pond open"><CurveStage c={c} order={order} /><button className="btn btn-ghost btn-sm market-replay" onClick={() => setCurved(false)}>Pond</button></div>
        ) : (
          <div className="market-pond">
            <Pond view={view} handle={pond} top={36} bottom={26} loud label={view.ladder.sold > 0 ? `The opening: one price, ${price(view.ladder.price)} USDC, for ${view.ladder.sold} coins.` : "The opening had no winning bid."}>
              {bids.length > 0 && <button className="btn btn-ghost btn-sm market-replay" onClick={() => pond.current?.play()}><Icon d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" size={16} stroke={2.6} /> Replay</button>}
              {traded && <button className="btn btn-ghost btn-sm market-replay to-curve" onClick={() => setCurved(true)}>Curve</button>}
            </Pond>
          </div>
        )}
      </section>
      <aside className="market-side">
        {bid && (!bid.claimed || owed === c.id) && <div className="card"><Result c={c} bids={bids} bid={bid} onDone={onDone} /></div>}
        <Trading c={c} bal={bal} onDone={onDone} onOrder={setOrder} onDeal={setDeal} />
        {practice && <StartOpening label="Play another launch" className="btn btn-ghost btn-block" />}
      </aside>
    </div>
  );
}

function Trading({ c, bal, onDone, onOrder, onDeal }: { c: CoinView; bal: bigint; onDone: () => void; onOrder: (coins: number) => void; onDeal: (deal: { side: "buy" | "sell"; qty: number }) => void }) {
  const w = useWallet();
  const a = useAction();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [qty, setQty] = useState(5);
  const [quote, setQuote] = useState<bigint | null>(null);
  const [parts, setParts] = useState<BuyQuote | null>(null);
  // How a sale goes out: over the curve or from the floor, whichever pays more.
  const [exit, setExit] = useState<Exit["via"] | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  useEffect(() => {
    setQuote(null);
    setParts(null);
    setExit(null);
    setQErr(null);
    const has = side === "sell" && !!w.address && bal >= BigInt(qty);
    if (side === "sell" && !has && qty > c.state.curve_sold) return;
    let off = false;
    const t = setTimeout(async () => {
      try {
        if (side === "sell") {
          const out = has ? await bestExit(c.id, w.address!, qty) : { via: null, pays: await quoteSell(c.id, qty) };
          if (off) return;
          setExit(out.via);
          setQuote(out.pays);
          return;
        }
        const q = await quoteBuy(c.id, qty);
        if (off) return;
        setQuote(q.total);
        setParts(q);
      } catch (e) {
        if (!off) setQErr((e as Error).message);
      }
    }, 300);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [c.id, side, qty, bal, w.address, c.state.trades]);
  const viaFloor = side === "sell" && exit === "redeem";
  useEffect(() => onOrder(side === "buy" ? qty : viaFloor || bal === 0n ? 0 : -qty), [side, qty, viaFloor, bal, onOrder]);
  useEffect(() => onDeal({ side, qty }), [side, qty, onDeal]);
  useEffect(() => {
    if (side === "sell") setQty((q) => Math.min(q, Math.max(1, Number(bal))));
  }, [side, bal]);
  const isCreator = w.address === c.state.creator;
  const short = side === "buy" && !!w.balances && quote !== null && toUnits(w.balances.usdc || "0") < quote;

  return (
    <>
      <section className="card trade" data-side={side}>
        <div className="seg seg-wide" role="group" aria-label="Side">
          <button aria-pressed={side === "buy"} onClick={() => setSide("buy")}>Buy</button>
          <button aria-pressed={side === "sell"} onClick={() => setSide("sell")}>Sell</button>
        </div>
        <label className="field">
          <span className="qty">Coins <b>{qty}</b></span>
          <Slider max={side === "sell" ? Math.max(1, Number(bal)) : 50} value={qty} onChange={setQty} label="Coins" />
        </label>
        <div className="paywell">
          <span>{side === "buy" ? "Total" : "You get"}</span>
          <b>{quote !== null ? `${usd(quote, 4)} USDC` : qErr ? "—" : "…"}</b>
          {side === "buy" && parts && (
            <dl className="parts">
              {([["Price", parts.price], ["Into the floor", parts.floor], ["Fee", parts.fee], ["Sold back right now", parts.back]] as const).map(([what, v]) => (
                <div key={what}><dt>{what}</dt><dd>{usd(v, 4)}</dd></div>
              ))}
            </dl>
          )}
          {side === "sell" && exit && <small>{viaFloor ? "From the floor: it pays more than the curve." : "From the curve: it pays more than the floor."}</small>}
        </div>
        {qErr && <ErrorBox error={qErr} />}
        <ErrorBox error={a.err} />
        {!w.address ? (
          <button className="btn btn-lime btn-block btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make a wallet"}</button>
        ) : short && !a.busy ? (
          <GetUsdc tone="lime" />
        ) : (
          <button
            className={`btn btn-block btn-huge ${side === "buy" ? "btn-buy" : "btn-sell"}`}
            disabled={!!a.busy || quote === null || (side === "sell" && bal < BigInt(qty))}
            onClick={async () => {
              const ok = await a.run(side === "buy" ? "Buying" : "Selling", () =>
                viaFloor ? redeem(w.signer!, c.id, BigInt(qty)) : side === "buy" ? buy(w.signer!, c.id, qty, (quote! * 102n) / 100n) : sell(w.signer!, c.id, qty, (quote! * 98n) / 100n), onDone);
              if (ok) sound.collect();
              else sound.refused();
            }}
          >
            {a.busy ? <Spinner label={a.busy} /> : side === "buy" ? `Buy ${qty} ${ticker(c.meta.slug)}` : bal === 0n ? "Nothing to sell" : `Sell ${qty} ${ticker(c.meta.slug)}`}
          </button>
        )}
        {side === "buy" && <p className="risk">Price can fall to the floor.</p>}
        <Tx hash={a.tx} />
      </section>

      {w.address && (bal > 0n || (isCreator && c.state.creator_earnings > 0n)) && (
        <section className="card you-card">
          {bal > 0n && (
            <div className="you-row">
              <div><b>{String(bal)} coins</b><span className="muted">{usd(c.floor * bal)} USDC at the floor</span></div>
            </div>
          )}
          {isCreator && c.state.creator_earnings > 0n && (
            <button className="btn btn-lime btn-block" disabled={!!a.busy} onClick={() => a.run("Withdrawing", () => withdrawEarnings(w.signer!, c.id), onDone)}>
              Withdraw {usd(c.state.creator_earnings)} USDC earned
            </button>
          )}
        </section>
      )}
    </>
  );
}

/* ---------- everything else there is to know ---------- */
function About({ c, bids, me, moment, run, label }: { c: CoinView; bids: Bid[]; me: string | null; moment: Moment | null; run: HouseRun | null; label: string | null }) {
  const settled = c.state.settled;
  return (
    <div className="about">
      <div className="about-who">
        {moment && <InlineVideo m={moment} className="about-clip" />}
        <div>
          <span className="coin-by"><KitAvatar address={c.state.creator} size={36} /> {nameOf(c.state.creator, me)}</span>
          <div className="coin-chips">
            {label && <span className="chip chip-lilac">{label}</span>}
            {c.state.verified_did && <span className="chip chip-lilac"><Icon d={I.bsky} size={14} /> Bluesky verified</span>}
            <a className="chip chip-tall" href={acctUrl(c.id)} target="_blank" rel="noreferrer">On chain <Icon d={I.ext} size={15} /></a>
          </div>
        </div>
      </div>
      <div className="stat-row four">
        {settled ? (
          <>
            <div><b>{String(c.state.supply)}</b><span>coins out</span></div>
            <div><b>{usd(c.state.floor_vault)}</b><span>floor vault</span></div>
            <div><b>{usd(c.state.volume)}</b><span>volume</span></div>
            <div><b>{c.state.trades}</b><span>trades</span></div>
          </>
        ) : (
          <>
            <div><b>{c.config.auction_units}</b><span>on offer</span></div>
            <div><b>{price(c.config.base_price)}</b><span>lowest bid</span></div>
            <div><b>{c.state.bids}</b><span>bids</span></div>
            <div><b>{c.state.revealed}</b><span>opened</span></div>
          </>
        )}
      </div>
      {settled && bids.length > 0 && <More label="Who paid what"><OpeningResult view={c} bids={bids} me={me} /></More>}
      {!!run?.steps.length && <More label="Sample bidders"><Steps run={run} /></More>}
    </div>
  );
}

/** The transactions of the sample bidders in this opening, as they land. */
function Steps({ run }: { run: HouseRun }) {
  return (
    <ol className="steps-list">
      {[...run.steps].reverse().map((s, i) => (
        <li key={`${s.at}-${i}`} className={s.kind === "error" ? "neg" : ""}>
          <b>{s.who}</b> <span>{s.text}</span>
          {s.txHash && <a href={txUrl(s.txHash)} target="_blank" rel="noreferrer">transaction <Icon d={I.ext} size={14} /></a>}
        </li>
      ))}
    </ol>
  );
}
