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
import { CurveChart, GetUsdc, KitAvatar, More, PhaseStrip, QuickChips, Slider, UiArtImg } from "../components/kit";
import { nameOf, OpeningResult, OpeningStage, useOpening } from "../components/opening";
import { ShareButton } from "../components/share";
import { StartOpening } from "../components/start";
import { ErrorBox, I, Icon, Skeleton, Spinner, State, Tx } from "../components/ui";
import { api, type HouseRun, type Moment } from "../lib/api";
import { bidFor, loadHouse, saveBid, useAsync } from "../lib/data";
import { acctUrl, countdown, price, txUrl, usd } from "../lib/format";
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
          <a className="chip chip-tall" href={acctUrl(c.id)} target="_blank" rel="noreferrer">On chain <Icon d={I.ext} size={15} /></a>
        </div>
      </div>

      <div className={`coin-grid${step === 0 ? " bidding" : ""}${mine ? " mine" : ""}`}>
      <div className="coin-main">
      <section className="coin-hero">
        {moment.data ? <InlineVideo m={moment.data} className="coin-video" /> : <div className="coin-video coin-novideo"><UiArtImg name="coin-face" size={110} /></div>}
        <div className="coin-name">
          <div className="coin-chips">
            <span className="chip chip-lime mono">${c.meta.slug}</span>
            {kind === "practice" ? <span className="chip chip-lilac">practice opening</span>
              : kind === "test" ? <span className="chip">test coin</span>
              : sampleAccount(c.state.creator) && <span className="chip chip-lilac">Juno sample</span>}
          </div>
          <h1>{c.meta.title.replace(/ \(practice opening\)$/, "")}</h1>
          <span className="coin-by"><KitAvatar address={c.state.creator} size={36} /> {nameOf(c.state.creator, w.address)}</span>
          {c.state.verified_did && <span className="chip chip-lilac"><Icon d={I.bsky} size={14} /> Bluesky verified</span>}
        </div>
      </section>

      {step < 3 && (
        <PhaseStrip
          label="Where this coin is"
          now={step}
          cells={STEPS.map((s, i) => ({ label: s, sub: i === 0 && step === 0 ? countdown(win.commitLeft) : i === 1 && step === 1 ? countdown(win.revealLeft) : undefined }))}
        />
      )}
      <section className="ink-panel stage-card">
        <h2>{stageTitle(c, step)}</h2>
        <OpeningStage view={c} bids={bids} me={w.address} />
        {settled && bids.length > 0 && <More label="Who paid what"><OpeningResult view={c} bids={bids} me={w.address} /></More>}
      </section>
      </div>

      <div className="coin-side">
        {step < 3 ? (
          <Opening c={c} step={step} win={win} bid={mine} run={run.data} house={house.data?.state ?? null} onDone={refresh} />
        ) : (
          <>
            {mine && <YourResult c={c} bids={bids} bid={mine} practice={kind === "practice"} onDone={refresh} />}
            <Trading c={c} bal={bal.data ?? 0n} onDone={refresh} />
          </>
        )}
        {(step === 3 || !!run.data?.steps.length) && (
          <section className="card more-card">
            {step === 3 && (
              <More label="Numbers" start={window.matchMedia("(min-width: 1200px)").matches}>
                <CurveChart base={Number(c.state.curve_base) / 1e7} supply={c.config.curve_units} sold={c.state.curve_sold} fmt={(n) => n.toLocaleString("en-US", { maximumSignificantDigits: 3 })} />
                <div className="stat-row four">
                  <div><b>{String(c.state.supply)}</b><span>coins out</span></div>
                  <div><b>{usd(c.state.floor_vault)}</b><span>floor vault</span></div>
                  <div><b>{usd(c.state.volume)}</b><span>volume</span></div>
                  <div><b>{c.state.trades}</b><span>trades</span></div>
                </div>
              </More>
            )}
            {!!run.data?.steps.length && <More label="Sample bidders"><Steps run={run.data} /></More>}
          </section>
        )}
      </div>
      </div>
    </main>
  );
}

function stageTitle(c: CoinView, step: number) {
  const { bids, revealed } = c.state;
  if (step === 0) return bids === 0 ? "No bids yet" : `${bids} sealed ${bids === 1 ? "bid" : "bids"}`;
  if (step === 1) return `${revealed} of ${bids} envelopes open`;
  if (step === 2) return bids === 0 ? "Bidding is over" : "Next, one price";
  return c.state.auction_sold > 0 ? "Opened at one price" : "No winning bid";
}

/** The transactions of Juno's own sample bidders in this opening, as they land. */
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

/** Your side of a settled opening: what you won, what it cost, what comes back. */
function YourResult({ c, bids, bid, practice, onDone }: { c: CoinView; bids: Bid[]; bid: Bid; practice: boolean; onDone: () => void }) {
  const w = useWallet();
  const a = useAction();
  const row = ladder(bids, c.config.auction_units).rows.find((r) => r.bidder === bid.bidder);
  const won = row?.won ?? 0;
  const back = row?.back ?? bid.refund;
  return (
    <section className="card yours">
      <h2>{won ? <>You won <b>{won} coins</b></> : bid.revealed ? "Outbid this time" : "Your bid was never opened"}</h2>
      {bid.revealed ? (
        <div className="stat-row">
          <div><b>{price(bid.max_price)}</b><span>your top price</span></div>
          <div><b>{price(c.state.clearing_price)}</b><span>{won ? "paid each" : "one price"}</span></div>
          <div><b>{usd(back, 4)}</b><span>USDC back</span></div>
        </div>
      ) : <p className="muted">It lost 1% of its escrow.</p>}
      <ErrorBox error={a.err} />
      {!bid.claimed ? (
        <button className="btn btn-lime btn-block btn-huge" disabled={!!a.busy} onClick={() => a.run("Collecting…", () => claimRefund(w.signer!, c.id, w.address!), onDone)}>
          {a.busy ? <Spinner label={a.busy} /> : `Collect ${usd(back, 4)} USDC`}
        </button>
      ) : (
        <div className="ok-box">Refund collected</div>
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
      {step === 1 && <p className="opening-copy">Bids left sealed lose 1%.</p>}
      <div className="stat-row dark two">
        <div><b>{c.config.auction_units}</b><span>on offer</span></div>
        <div><b>{price(c.config.base_price)}</b><span>lowest bid</span></div>
      </div>

      {!w.address && !w.creating && step < 2 ? (
        <>
          <button className="btn btn-lime btn-block btn-huge" onClick={() => void w.create()}>Make a wallet to bid</button>
          <p className="opening-small">Free test USDC included.</p>
          <ErrorBox error={w.error} />
        </>
      ) : step === 0 && !bid ? (
        <div className="composer">
          <label className="field">
            <span className="qty">Coins <b>{qty}</b></span>
            <QuickChips options={[...new Set([1, 5, 10, 20, c.config.auction_units].filter((n) => n <= c.config.auction_units))]} value={qty} onPick={setQty} fmt={(n) => (n === c.config.auction_units ? `All ${n}` : String(n))} />
            <Slider max={c.config.auction_units} value={qty} onChange={setQty} label="How many coins" />
          </label>
          <label className="field">
            <span>Top price, USDC each</span>
            <QuickChips options={[1, 2, 5]} value={Number(max) / (Number(c.config.base_price) / 1e7)} onPick={(m) => setMax(String((Number(c.config.base_price) / 1e7) * m))} fmt={(m) => (m === 1 ? "Lowest" : `${m}x`)} />
            <input className="input mono" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Most you'd pay per coin, USDC" />
          </label>
          <p className="opening-small">Locks {usd(escrow, 4)} USDC. What's unused comes back.</p>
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
            <span>{bid.revealed ? "Opened" : "Sealed"}, {usd(bid.escrow, 4)} USDC locked</span>
          </div>
          {step === 1 && !bid.revealed && (
            saved ? (
              <button className="btn btn-lime btn-block" disabled={!!a.busy} onClick={() => void open()}>
                {a.busy ? <Spinner label={a.busy} /> : "Open my bid"}
              </button>
            ) : (
              <div className="error-box">Another browser holds this bid's secret.</div>
            )
          )}
          {step === 0 && <p className="opening-small">Keep this page open. It holds your bid's secret.</p>}
          <ErrorBox error={a.err} />
        </div>
      ) : step === 1 ? (
        <p className="opening-small">You didn't bid on this one.</p>
      ) : null}

      {step === 0 && !run && house && win.commitLeft > 30 && (
        <button className="btn btn-block panel-ghost" disabled={!!invite.busy} onClick={() => invite.run("Sending them in…", async () => { await api.inviteBidders(c.id); return { txHash: "" }; }, onDone)}>
          {invite.busy ? <Spinner label={invite.busy} /> : "Invite Juno's sample bidders"}
        </button>
      )}
      <ErrorBox error={invite.err} />

      {step === 2 && run && !run.done && <p className="opening-small"><Spinner label="Settling…" /></p>}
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

function Trading({ c, bal, onDone }: { c: CoinView; bal: bigint; onDone: () => void }) {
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
  useEffect(() => {
    if (side === "sell") setQty((q) => Math.min(q, Math.max(1, Number(bal))));
  }, [side, bal]);
  const shown = viaFloor ? c.floor * BigInt(qty) : quote;
  const isCreator = w.address === c.state.creator;
  const short = side === "buy" && !!w.balances && shown !== null && toUnits(w.balances.usdc || "0") < shown;
  const floorPct = c.spot > 0n ? Math.min(100, Number((c.floor * 100n) / c.spot)) : 0;

  return (
    <>
      <section className="card trade">
        <div className="trade-nums">
          <div><span className="label">Price</span><div className="bigprice">{price(c.spot)} <small>USDC</small></div></div>
          <div><span className="label">Floor</span><b>{price(c.floor)}</b></div>
        </div>
        <div className="floorbar" role="img" aria-label={`Floor is ${floorPct}% of the price`}><i><div style={{ width: `${Math.max(floorPct, 3)}%` }} /></i></div>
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
          <b>{shown !== null ? `${usd(shown, 4)} USDC` : qErr ? "—" : "…"}</b>
          {side === "buy" ? <small>20% to floor, 1% fee</small> : viaFloor && <small>Paid from the floor.</small>}
        </div>
        {qErr && <ErrorBox error={qErr} />}
        <ErrorBox error={a.err} />
        {!w.address ? (
          <button className="btn btn-lime btn-block btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make a wallet"}</button>
        ) : short && !a.busy ? (
          <GetUsdc tone="lime" />
        ) : (
          <button
            className="btn btn-lime btn-block btn-huge"
            disabled={!!a.busy || shown === null || (side === "sell" && bal < BigInt(qty))}
            onClick={() =>
              a.run(side === "buy" ? "Buying…" : viaFloor ? "Redeeming…" : "Selling…", () =>
                viaFloor ? redeem(w.signer!, c.id, BigInt(qty)) : side === "buy" ? buy(w.signer!, c.id, qty, (quote! * 102n) / 100n) : sell(w.signer!, c.id, qty, (quote! * 98n) / 100n), onDone)
            }
          >
            {a.busy ? <Spinner label={a.busy} /> : side === "buy" ? `Buy ${qty} $${c.meta.slug}` : bal === 0n ? "Nothing to sell" : viaFloor ? `Redeem ${qty} at the floor` : `Sell ${qty} $${c.meta.slug}`}
          </button>
        )}
        {side === "buy" && <p className="risk">Price can fall to the floor.</p>}
        <Tx hash={a.tx} />
      </section>

      {w.address && (bal > 0n || (isCreator && c.state.creator_earnings > 0n)) && (
        <section className="card you-card">
          {bal > 0n && (
            <div className="you-row">
              <UiArtImg name="flame-vault" size={64} float={false} />
              <div><b>{String(bal)} ${c.meta.slug}</b><span className="muted">{usd(c.floor * bal)} USDC at the floor</span></div>
            </div>
          )}
          {bal > 0n && (
            <button className="btn btn-ghost btn-block" disabled={!!a.busy} onClick={() => a.run("Redeeming…", () => redeem(w.signer!, c.id, bal < 5n ? bal : 5n), onDone)}>
              Redeem {String(bal < 5n ? bal : 5n)} at the floor
            </button>
          )}
          {isCreator && c.state.creator_earnings > 0n && (
            <button className="btn btn-lime btn-block" disabled={!!a.busy} onClick={() => a.run("Withdrawing…", () => withdrawEarnings(w.signer!, c.id), onDone)}>
              Withdraw {usd(c.state.creator_earnings)} USDC earned
            </button>
          )}
        </section>
      )}
    </>
  );
}
