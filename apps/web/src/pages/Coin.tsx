/**
 * A moment's coin, on Zora's coin-page layout (media and curve left, one
 * action card right). Redone opening (Nov 14 review): one stage that always says which of the
 * four steps the coin is in (sealed bids, reveal, one price, curve), a sealed
 * envelope for each bid (its contents are a hash, so the page can't show them),
 * and one composer for the action that step allows. Once it settles, the same
 * stage shows how the bids cleared at one price.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Buffer } from "buffer";
import {
  bytesToHex, buy, claimRefund, coinBalance, coinKind, commitBid, escrowFor, ladder, momentFor, phaseAt, quoteBuy, quoteSell, redeem, revealBid, sampleAccount, sealBid, sell, settle,
  toUnits, windows, withdrawEarnings, type Bid, type CoinView,
} from "@juno/sdk";
import { InlineVideo, useNow } from "../components/feed";
import { CurveChart, KitAvatar, PhaseStrip, QuickChips, SegmentBar, UiArtImg } from "../components/kit";
import { nameOf, OpeningResult, OpeningStage, useOpening } from "../components/opening";
import { ShareButton } from "../components/share";
import { StartOpening } from "../components/start";
import { ErrorBox, I, Icon, Skeleton, Spinner, State, Tx } from "../components/ui";
import { api, type HouseRun, type Moment } from "../lib/api";
import { bidFor, loadHouse, saveBid, useAsync } from "../lib/data";
import { acctUrl, countdown, price, short, txUrl, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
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
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return { busy, err, tx, run };
}

const STEPS = ["Sealed bids", "Reveal", "One price", "Curve"];

export default function Coin() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const w = useWallet();
  const now = useNow();
  const opening = useOpening(id);
  const c = opening.data?.view;
  const bids = opening.data?.bids ?? [];
  const settled = !!c?.state.settled;
  const hash = c ? bytesToHex(c.meta.media_hash) : "";
  const moment = useAsync(async () => (hash ? momentFor(await api.moments().catch(() => [] as Moment[]), id, hash) : null), [id, hash]);
  const bal = useAsync(async () => (w.address && settled ? coinBalance(id, w.address) : 0n), [id, w.address, settled], 12_000);
  const house = useAsync(loadHouse, []);
  const run = useAsync(() => api.houseRun(id).catch(() => null), [id], settled ? 15_000 : 3_000);

  if (opening.loading && !c) return <main className="page wide"><Skeleton h={300} /><Skeleton h={220} /></main>;
  if (!c) return <main className="page"><div className="card"><State art="safe-ticket" title="Coin not found" body={opening.error ?? "No Juno coin at this address on testnet."}><Link className="btn btn-lime" to="/app/trade">All coins</Link></State></div></main>;

  const win = windows(c, now);
  const step = { bidding: 0, revealing: 1, settling: 2, trading: 3 }[phaseAt(c, now)];
  const kind = coinKind(c.meta);
  const mine = w.address ? (bids.find((b) => b.bidder === w.address) ?? null) : null;
  const refresh = () => { void opening.reload(); void bal.reload(); void run.reload(); void w.refresh(); };

  return (
    <main className="page coin wide">
      <div className="page-head">
        <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon d={I.back} /></button>
        <div style={{ display: "flex", gap: 8 }}>
          <ShareButton id={c.id} />
          <a className="chip chip-tall" href={acctUrl(c.id)} target="_blank" rel="noreferrer">Contract <Icon d={I.ext} size={15} /></a>
        </div>
      </div>

      <div className={`coin-grid${step === 0 ? " bidding" : ""}`}>
      <div className="coin-main">
      <section className="coin-hero">
        {moment.data ? <InlineVideo m={moment.data} className="coin-video" /> : <div className="coin-video coin-novideo"><UiArtImg name="coin-face" size={110} /></div>}
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span className="chip chip-lime mono">${c.meta.slug}</span>
            {kind === "practice" && <span className="chip chip-lilac">practice opening</span>}
            {kind === "test" && <span className="chip">test coin</span>}
          </div>
          <h1>{c.meta.title.replace(/ \(practice opening\)$/, "")}</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <KitAvatar address={c.state.creator} size={30} />
            <span className="muted" style={{ fontWeight: 700, fontSize: 15 }}>by {nameOf(c.state.creator, w.address)}</span>
            {sampleAccount(c.state.creator) && <span className="chip chip-lilac">Juno sample</span>}
          </div>
          {c.state.verified_did && <span className="chip chip-lilac" style={{ marginTop: 8 }}><Icon d={I.bsky} size={14} /> Bluesky-verified creator</span>}
          {moment.data && <p className="muted" style={{ margin: "10px 0 0", fontSize: 16 }}>{moment.data.caption}</p>}
        </div>
      </section>

      <PhaseStrip
        label="Where this coin is"
        now={step}
        cells={STEPS.map((s, i) => ({
          label: s,
          sub: i === 0 ? (step === 0 ? countdown(win.commitLeft) : `${c.state.bids} bids`) : i === 1 ? (step === 1 ? countdown(win.revealLeft) : `${c.state.revealed} opened`) : i === 2 ? (settled ? price(c.state.clearing_price) : "anyone settles") : `${c.state.trades} trades`,
        }))}
      />
      <section className="ink-panel stage-card">
        <h2>{stageTitle(c, step)}</h2>
        <OpeningStage view={c} bids={bids} me={w.address} />
        {settled && <OpeningResult view={c} bids={bids} me={w.address} />}
      </section>
      <Steps run={run.data} />
      {step === 3 && (
        <section className="card" style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <h2 className="sec-h">Its curve</h2>
            <span className="muted" style={{ fontSize: 14, fontWeight: 600 }}>16 steps, up to 100x the opening price</span>
          </div>
          <CurveChart base={Number(c.state.curve_base) / 1e7} supply={c.config.curve_units} sold={c.state.curve_sold} fmt={(n) => n.toLocaleString("en-US", { maximumSignificantDigits: 3 })} />
        </section>
      )}
      </div>

      <div className="coin-side">
        {step < 3 ? (
          <Opening c={c} step={step} win={win} bid={mine} run={run.data} house={house.data?.state ?? null} onDone={refresh} />
        ) : (
          <>
            {mine && <YourResult c={c} bids={bids} bid={mine} bal={bal.data ?? 0n} practice={kind === "practice"} onDone={refresh} />}
            <Trading c={c} bal={bal.data ?? 0n} bid={mine} onDone={refresh} />
          </>
        )}
      </div>
      </div>
    </main>
  );
}

function stageTitle(c: CoinView, step: number) {
  const { bids, revealed } = c.state;
  if (step === 0) return bids === 0 ? "Sealed bids are open" : `${bids} sealed ${bids === 1 ? "bid" : "bids"}. Nobody can read them yet`;
  if (step === 1) return `${revealed} of ${bids} envelopes open`;
  if (step === 2) return bids === 0 ? "Bidding is over" : "Every envelope is in. Next, one price";
  return c.state.auction_sold > 0 ? `Opened at one price: ${price(c.state.clearing_price)} USDC` : "This opening had no winning bid";
}

/** The house's transactions for this opening, as they land. */
function Steps({ run }: { run: HouseRun | null }) {
  if (!run || run.steps.length === 0) return null;
  return (
    <section className="card steps-card">
      <h2 className="sec-h">Juno's sample bidders, on Stellar</h2>
      <p className="muted" style={{ margin: 0 }}>Accounts we run so you can try an opening alone. They bid at random and can't read your bid either.</p>
      <ol>
        {[...run.steps].reverse().map((s, i) => (
          <li key={`${s.at}-${i}`} className={s.kind === "error" ? "neg" : ""}>
            <b>{s.who}</b> <span>{s.text}</span>
            {s.txHash && <a href={txUrl(s.txHash)} target="_blank" rel="noreferrer">transaction <Icon d={I.ext} size={14} /></a>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Your side of a settled opening: what you won, what it cost, what comes back. */
function YourResult({ c, bids, bid, bal, practice, onDone }: { c: CoinView; bids: Bid[]; bid: Bid; bal: bigint; practice: boolean; onDone: () => void }) {
  const w = useWallet();
  const a = useAction();
  const row = ladder(bids, c.config.auction_units).rows.find((r) => r.bidder === bid.bidder);
  const won = row?.won ?? 0;
  const back = row?.back ?? bid.refund;
  return (
    <section className="card yours">
      <h2>{won ? <>You won <b>{won} coins</b></> : bid.revealed ? "Outbid this time" : "Your bid was never opened"}</h2>
      <p className="muted">
        {won ? <>You were ready to pay {price(bid.max_price)} each. You paid <b>{price(c.state.clearing_price)}</b>, the same as every winner.</>
          : bid.revealed ? <>Your {price(bid.max_price)} was under the one price of {price(c.state.clearing_price)}. You pay nothing.</>
          : "Bids that stay sealed lose 1% of their escrow to the creator."}
      </p>
      <div className="stat-row">
        <div><b>{usd(row?.pays ?? 0n, 4)}</b><span>USDC paid</span></div>
        <div><b>{usd(back, 4)}</b><span>USDC back</span></div>
        <div><b>{String(bal)}</b><span>coins held</span></div>
      </div>
      <ErrorBox error={a.err} />
      {!bid.claimed ? (
        <button className="btn btn-lime btn-block btn-huge" disabled={!!a.busy} onClick={() => a.run("Collecting…", () => claimRefund(w.signer!, c.id, w.address!), onDone)}>
          {a.busy ? <Spinner label={a.busy} /> : `Collect ${usd(back, 4)} USDC`}
        </button>
      ) : (
        <div className="ok-box">Refund collected. {won ? "Your coins trade on the curve below." : ""}</div>
      )}
      <Tx hash={a.tx} />
      {practice && bid.claimed && <StartOpening label="Run another opening" className="btn btn-ghost btn-block" />}
    </section>
  );
}

function Opening({ c, step, win, bid, run, house, onDone }: { c: CoinView; step: number; win: ReturnType<typeof windows>; bid: Bid | null; run: HouseRun | null; house: string | null; onDone: () => void }) {
  const w = useWallet();
  const a = useAction();
  const invite = useAction();
  const [qty, setQty] = useState(60);
  const [max, setMax] = useState(() => (Number(c.config.base_price) / 1e7 * 6).toString());
  const maxUnits = (() => { try { return toUnits(max || "0"); } catch { return 0n; } })();
  const escrow = maxUnits > 0n ? escrowFor(qty, maxUnits, c.config.escrow_lot) : 0n;
  const saved = w.address ? bidFor(c.id, w.address) : null;
  const left = step === 0 ? win.commitLeft : step === 1 ? win.revealLeft : 0;
  const funds = w.balances?.usdc ? toUnits(w.balances.usdc) : 0n;
  const open = () => a.run("Opening your envelope…", () => revealBid(w.signer!, c.id, w.address!, saved!.amount, BigInt(saved!.maxPrice), Buffer.from(saved!.salt, "hex"), 40_000), onDone);
  // Your envelope opens itself once bidding closes, if this browser holds its secret. The button stays for a retry.
  const tried = useRef(false);
  const mustOpen = step === 1 && !!bid && !bid.revealed && !!saved && !!w.signer;
  useEffect(() => {
    if (!mustOpen || tried.current) return;
    tried.current = true;
    void open();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mustOpen]);

  return (
    <section className="ink-panel opening">
      <div className="opening-top">
        <div>
          <span className="opening-lead">{step === 0 ? "Bidding closes in" : step === 1 ? "Reveal closes in" : "Bidding is over"}</span>
          <div className="countdown mono">{step < 2 ? countdown(left) : run && !run.done ? "Settling" : "Settle"}</div>
        </div>
        <UiArtImg name={step === 0 ? "sealed-envelope" : step === 1 ? "open-envelope" : "balance-scale"} size={96} />
      </div>
      <SegmentBar
        count={Math.min(48, Math.max(12, c.config.max_bids))}
        total={c.config.max_bids}
        parts={[
          { value: c.state.revealed, tone: "lime", label: `${c.state.revealed} opened` },
          { value: c.state.bids - c.state.revealed, tone: "lilac", label: `${c.state.bids - c.state.revealed} sealed` },
        ]}
        marks={[]}
      />
      <p className="opening-copy">
        {step === 0 && <>Your bid goes on Stellar as a hash. Nobody can read it until bidding closes, so nobody can bid one cent over you.</>}
        {step === 1 && <>Every bidder opens their envelope now. As soon as the last one is open, the price is set. A bid left sealed loses 1% of its escrow.</>}
        {step === 2 && <>Anyone can settle: the contract sorts the opened bids and finds one price that fills the {c.config.auction_units} coins. Every winner pays that price.</>}
      </p>
      <div className="stat-row dark">
        <div><b>{c.config.auction_units}</b><span>coins on offer</span></div>
        <div><b>{price(c.config.base_price)}</b><span>USDC lowest bid</span></div>
        <div><b>{c.state.bids}/{c.config.max_bids}</b><span>bids</span></div>
      </div>

      {!w.address && !w.creating && step < 2 ? (
        <>
          <button className="btn btn-lime btn-block btn-huge" onClick={() => void w.create()}>Make a wallet to bid</button>
          <p className="opening-small">A testnet account in this browser, with free test USDC. About 10 seconds.</p>
          <ErrorBox error={w.error} />
        </>
      ) : step === 0 && !bid ? (
        <div className="composer">
          <label className="field">
            <span>Coins <b className="mono">{qty}</b></span>
            <QuickChips options={[...new Set([1, 5, 10, 20, c.config.auction_units].filter((n) => n <= c.config.auction_units))]} value={qty} onPick={setQty} fmt={(n) => (n === c.config.auction_units ? `All ${n}` : String(n))} />
            <input type="range" min={1} max={c.config.auction_units} value={qty} onChange={(e) => setQty(Number(e.target.value))} aria-label="How many coins" />
          </label>
          <label className="field">
            <span>Most you'd pay per coin <em className="mono" style={{ fontStyle: "normal", opacity: 0.6 }}>USDC</em></span>
            <QuickChips options={[1, 2, 5]} value={Number(max) / (Number(c.config.base_price) / 1e7)} onPick={(m) => setMax(String((Number(c.config.base_price) / 1e7) * m))} fmt={(m) => (m === 1 ? "Lowest" : `${m}x lowest`)} />
            <input className="input mono" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Most you'd pay per coin, USDC" />
          </label>
          <p className="opening-small">
            Locks {usd(escrow, 4)} USDC, in lots of {usd(c.config.escrow_lot)} so the amount doesn't give your bid away. Whatever the one price doesn't use comes back.
          </p>
          <ErrorBox error={a.err ?? w.error} />
          <button
            className="btn btn-lime btn-block btn-huge"
            disabled={!!a.busy || !w.signer || !!w.creating || funds < escrow || maxUnits < c.config.base_price}
            onClick={() =>
              a.run("Sealing…", async () => {
                const s = sealBid(w.address!, qty, maxUnits);
                saveBid({ coin: c.id, bidder: w.address!, amount: qty, maxPrice: maxUnits.toString(), salt: Buffer.from(s.salt).toString("hex"), escrow: escrow.toString(), at: Date.now() });
                return commitBid(w.signer!, c.id, s.commitment, escrow);
              }, onDone)
            }
          >
            {a.busy ? <Spinner label={a.busy} /> : w.creating ? <Spinner label="Getting your test USDC…" /> : <><Icon d={I.lock} size={18} /> Seal my bid</>}
          </button>
          {!w.creating && w.balances && funds < escrow && <TopUp need={escrow} />}
          {maxUnits > 0n && maxUnits < c.config.base_price && <p className="opening-small">The lowest bid is {price(c.config.base_price)} USDC per coin.</p>}
        </div>
      ) : bid ? (
        <div className="composer">
          <div className="mybid">
            <span>Your bid</span>
            <b>{saved ? `${saved.amount} coins · up to ${price(saved.maxPrice)} USDC` : "Sealed from another browser"}</b>
            <span>{bid.revealed ? "Opened" : "Sealed"} · escrow {usd(bid.escrow, 4)} USDC</span>
          </div>
          {step === 1 && !bid.revealed && (
            saved ? (
              <button className="btn btn-lime btn-block" disabled={!!a.busy} onClick={() => void open()}>
                {a.busy ? <Spinner label={a.busy} /> : "Open my bid"}
              </button>
            ) : (
              <div className="error-box">This browser doesn't have the secret for your bid, so it can't open it.</div>
            )
          )}
          {step === 0 && <p className="opening-small">Keep this page open. Your bid's secret is stored in this browser, and your envelope opens itself when bidding closes.</p>}
          <ErrorBox error={a.err} />
        </div>
      ) : step === 1 ? (
        <p className="opening-small">You didn't bid on this one. Watch the envelopes open, then trade on the curve.</p>
      ) : null}

      {step === 0 && !run && house && win.commitLeft > 30 && (
        <button className="btn btn-block panel-ghost" disabled={!!invite.busy} onClick={() => invite.run("Sending them in…", async () => { await api.inviteBidders(c.id); return { txHash: "" }; }, onDone)}>
          {invite.busy ? <Spinner label={invite.busy} /> : "Invite Juno's sample bidders"}
        </button>
      )}
      <ErrorBox error={invite.err} />

      {step === 2 && run && !run.done && <p className="opening-small"><Spinner label="Juno's host is settling it. Anyone could." /></p>}
      {step === 2 && !(run && !run.done) && (w.signer ? (
        <button className="btn btn-lime btn-block btn-huge" disabled={!!a.busy} onClick={() => a.run("Settling…", () => settle(w.signer!, c.id, 20_000), onDone)}>
          {a.busy ? <Spinner label={a.busy} /> : "Settle at one price"}
        </button>
      ) : (
        <button className="btn btn-lime btn-block" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make a wallet to settle it"}</button>
      ))}
      <Tx hash={a.tx} />
    </section>
  );
}

/** Shown when the wallet can't cover the escrow, with the one tap that fixes it. */
function TopUp({ need }: { need: bigint }) {
  const w = useWallet();
  return (
    <div className="topup">
      <span>You need {usd(need, 4)} USDC and have {w.balances?.usdc ? usd(toUnits(w.balances.usdc)) : "0.00"}.</span>
      <button className="btn btn-sm btn-lime" disabled={!!w.creating} onClick={() => void w.topUp()}>Get test USDC</button>
    </div>
  );
}

function Trading({ c, bal, bid, onDone }: { c: CoinView; bal: bigint; bid: Bid | null | undefined; onDone: () => void }) {
  const w = useWallet();
  const a = useAction();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [qty, setQty] = useState(5);
  const [quote, setQuote] = useState<bigint | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  useEffect(() => {
    setQuote(null);
    setQErr(null);
    if (side === "sell" && qty > c.state.curve_sold) return;
    const t = setTimeout(async () => {
      try {
        setQuote(side === "buy" ? await quoteBuy(c.id, qty) : await quoteSell(c.id, qty));
      } catch (e) {
        setQErr((e as Error).message);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [c.id, side, qty, c.state.trades]);
  // The curve buys back at most what it has sold. Past that (coins won in the opening), the floor vault pays.
  const viaFloor = side === "sell" && qty > c.state.curve_sold;
  const shown = viaFloor ? c.floor * BigInt(qty) : quote;
  const isCreator = w.address === c.state.creator;
  const floorPct = c.spot > 0n ? Math.min(100, Number((c.floor * 100n) / c.spot)) : 0;

  return (
    <>
      <section className="card trade">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 10 }}>
          <div>
            <span className="label">Price now</span>
            <div className="bigprice">{price(c.spot)} <small>USDC</small></div>
            <span className="muted" style={{ fontWeight: 700, fontSize: 14 }}>opened at {price(c.state.clearing_price)} · {c.state.trades} trades</span>
          </div>
          <span className="chip chip-pos">Trading</span>
        </div>
        <div className="floorbar" aria-label={`Floor is ${floorPct}% of the price`}>
          <i><div style={{ width: `${Math.max(floorPct, 3)}%` }} /></i>
          <span>Floor {price(c.floor)} USDC · any holder can redeem at this</span>
        </div>
        <div className="stat-row">
          <div><b>{String(c.state.supply)}</b><span>coins out</span></div>
          <div><b>{usd(c.state.floor_vault)}</b><span>USDC in floor vault</span></div>
          <div><b>{usd(c.state.volume)}</b><span>USDC volume</span></div>
        </div>
      </section>

      <section className="card" style={{ display: "grid", gap: 12 }}>
        <div className="seg" role="group" aria-label="Side">
          <button aria-pressed={side === "buy"} onClick={() => setSide("buy")}>Buy</button>
          <button aria-pressed={side === "sell"} onClick={() => setSide("sell")}>Sell</button>
        </div>
        <label className="field">
          <span>Coins <b className="mono">{qty}</b></span>
          <QuickChips options={side === "sell" ? [...new Set([1, 5, Math.max(1, Number(bal))])] : [1, 5, 10, 25]} value={qty} onPick={setQty} fmt={(n) => (side === "sell" && n === Number(bal) && n > 1 ? `All ${n}` : String(n))} />
          <input type="range" min={1} max={side === "sell" ? Math.max(1, Number(bal)) : 50} value={qty} onChange={(e) => setQty(Number(e.target.value))} aria-label="Coins" />
        </label>
        <div className="well" style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
          <span>{side === "buy" ? "You pay" : "You get"}</span>
          <span className="mono">{shown !== null ? `${usd(shown, 4)} USDC` : qErr ? "—" : "…"}</span>
        </div>
        {side === "buy" && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Includes 20% into the floor vault and a 1% fee, half of which also goes to the floor.</p>}
        {viaFloor && (
          <p className="muted" style={{ margin: 0 }}>
            {c.state.curve_sold === 0 ? "Nobody has bought on the curve yet, so it can't buy coins back." : `The curve has sold ${c.state.curve_sold} coins, so it can buy back that many at most.`} The floor vault pays {price(c.floor)} USDC a coin right now.
          </p>
        )}
        {qErr && <ErrorBox error={qErr} />}
        <ErrorBox error={a.err} />
        {!w.address ? (
          <button className="btn btn-lime btn-block" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make a wallet to trade"}</button>
        ) : (
          <button
            className="btn btn-lime btn-block"
            disabled={!!a.busy || shown === null || (side === "sell" && bal < BigInt(qty))}
            onClick={() =>
              a.run(side === "buy" ? "Buying…" : viaFloor ? "Redeeming…" : "Selling…", () =>
                viaFloor ? redeem(w.signer!, c.id, BigInt(qty)) : side === "buy" ? buy(w.signer!, c.id, qty, (quote! * 102n) / 100n) : sell(w.signer!, c.id, qty, (quote! * 98n) / 100n), onDone)
            }
          >
            {a.busy ? <Spinner label={a.busy} /> : side === "buy" ? `Buy ${qty} $${c.meta.slug}` : viaFloor ? `Redeem ${qty} at the floor` : `Sell ${qty} $${c.meta.slug}`}
          </button>
        )}
        <Tx hash={a.tx} />
      </section>

      {w.address && (
        <section className="card" style={{ display: "grid", gap: 10 }}>
          <div className="art-line" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>You</h2>
            <UiArtImg name="flame-vault" size={52} float={false} />
          </div>
          <div className="stat-row">
            <div><b>{String(bal)}</b><span>${c.meta.slug} held</span></div>
            <div><b>{usd(c.floor * bal)}</b><span>USDC at floor</span></div>
            <div><b>{bid ? (bid.revealed ? `${bid.allocated} won` : "unopened") : "—"}</b><span>{bid ? (bid.claimed ? "claimed" : "opening bid") : "opening bid"}</span></div>
          </div>
          {bal > 0n && (
            <button className="btn btn-ghost btn-block" disabled={!!a.busy} onClick={() => a.run("Redeeming…", () => redeem(w.signer!, c.id, bal < 5n ? bal : 5n), onDone)}>
              Redeem {String(bal < 5n ? bal : 5n)} against the floor
            </button>
          )}
          {isCreator && c.state.creator_earnings > 0n && (
            <button className="btn btn-lime btn-block" disabled={!!a.busy} onClick={() => a.run("Withdrawing…", () => withdrawEarnings(w.signer!, c.id), onDone)}>
              Withdraw {usd(c.state.creator_earnings)} USDC creator earnings
            </button>
          )}
        </section>
      )}
    </>
  );
}
