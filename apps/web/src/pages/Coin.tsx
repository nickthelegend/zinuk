/**
 * A moment's coin, on Zora's coin-page layout (media and curve left, one
 * action card right). Redone opening (Nov 14 review): one stage that always says which of the
 * four steps the coin is in (sealed bids, reveal, one price, curve), a stack of
 * sealed envelopes for the bids (their contents are hashes, so the page can't
 * show them), and one composer for the action that step allows.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Buffer } from "buffer";
import {
  bidOf, buy, claimRefund, coinBalance, coinView, commitBid, escrowFor, quoteBuy, quoteSell, redeem, revealBid, sealBid, sell, settle, toUnits, windows,
  withdrawEarnings, type Bid, type CoinView,
} from "@juno/sdk";
import { InlineVideo, useNow } from "../components/feed";
import { CurveChart, KitAvatar, PhaseStrip, QuickChips, SegmentBar, UiArtImg } from "../components/kit";
import { Art, ErrorBox, I, Icon, Skeleton, Spinner, State, Tx } from "../components/ui";
import { api, type Moment } from "../lib/api";
import { bidFor, saveBid, useAsync } from "../lib/data";
import { acctUrl, countdown, price, short, usd } from "../lib/format";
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
  const view = useAsync(() => coinView(id), [id], 12_000);
  const moment = useAsync(async () => (await api.moments().catch(() => [] as Moment[])).find((m) => m.coin === id) ?? null, [id]);
  const mine = useAsync(async () => (w.address ? { bid: await bidOf(id, w.address), bal: await coinBalance(id, w.address) } : null), [id, w.address], 12_000);
  const c = view.data;

  if (view.loading && !c) return <main className="page"><Skeleton h={300} /><Skeleton h={220} /></main>;
  if (!c) return <main className="page"><div className="card"><State art="safe-ticket" title="Coin not found" body={view.error ?? "No Juno coin at this address on testnet."}><Link className="btn btn-lime" to="/app/trade">All coins</Link></State></div></main>;

  const win = windows(c, now);
  const step = c.state.settled ? 3 : win.commitLeft > 0 ? 0 : win.revealLeft > 0 ? 1 : 2;
  const refresh = () => { void view.reload(); void mine.reload(); void w.refresh(); };

  return (
    <main className="page coin wide">
      <div className="page-head">
        <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon d={I.back} /></button>
        <a className="chip" href={acctUrl(c.id)} target="_blank" rel="noreferrer"><span className="mono">{short(c.id, 5)}</span> <Icon d={I.ext} size={14} /></a>
      </div>

      <div className="coin-grid">
      <div className="coin-main">
      <section className="coin-hero">
        {moment.data ? <InlineVideo m={moment.data} className="coin-video" /> : <div className="coin-video coin-novideo"><UiArtImg name="coin-face" size={110} /></div>}
        <div style={{ minWidth: 0 }}>
          <span className="chip chip-lime mono">${c.meta.slug}</span>
          <h1>{c.meta.title}</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <KitAvatar address={c.state.creator} size={26} />
            <span className="muted" style={{ fontWeight: 700, fontSize: 14 }}>by {short(c.state.creator, 5)}</span>
          </div>
          {c.state.verified_did && <span className="chip chip-lilac" style={{ marginTop: 8 }}><Icon d={I.bsky} size={14} /> Bluesky-verified creator</span>}
          {moment.data && <p className="muted" style={{ margin: "8px 0 0" }}>{moment.data.caption}</p>}
        </div>
      </section>

      <PhaseStrip
        label="Where this coin is"
        now={step}
        cells={STEPS.map((s, i) => ({
          label: s,
          sub: i === 0 ? (step === 0 ? countdown(win.commitLeft) : `${c.state.bids} bids`) : i === 1 ? (step === 1 ? countdown(win.revealLeft) : `${c.state.revealed} opened`) : i === 2 ? (c.state.settled ? price(c.state.clearing_price) : "anyone settles") : `${c.state.trades} trades`,
        }))}
      />
      {step === 3 && (
        <section className="card" style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <h2 className="sec-h">Its curve</h2>
            <span className="muted" style={{ fontSize: 13, fontWeight: 700 }}>16 steps · up to 100x the opening price</span>
          </div>
          <CurveChart base={Number(c.state.curve_base) / 1e7} supply={c.config.curve_units} sold={c.state.curve_sold} fmt={(n) => n.toLocaleString("en-US", { maximumSignificantDigits: 3 })} />
        </section>
      )}
      </div>

      <div className="coin-side">
        {step < 3 ? <Opening c={c} step={step} win={win} bid={mine.data?.bid ?? null} onDone={refresh} /> : <Trading c={c} bal={mine.data?.bal ?? 0n} bid={mine.data?.bid ?? null} onDone={refresh} />}
      </div>
      </div>
    </main>
  );
}

function Envelopes({ n, opened }: { n: number; opened: number }) {
  const shown = Math.min(n, 12);
  return (
    <div className="envs" aria-label={`${n} sealed bids, ${opened} opened`}>
      {n === 0 ? (
        <span className="muted" style={{ fontWeight: 700 }}>No bids yet. The first one gets the same price as the last.</span>
      ) : (
        Array.from({ length: shown }).map((_, i) => (
          <span key={i} className={`env ${i < opened ? "open" : ""}`} style={{ transform: `rotate(${((i * 37) % 9) - 4}deg)` }} aria-hidden="true">
            <Icon d={i < opened ? I.check : I.lock} size={16} stroke={2.6} />
          </span>
        ))
      )}
      {n > shown && <span className="chip">+{n - shown}</span>}
    </div>
  );
}

function Opening({ c, step, win, bid, onDone }: { c: CoinView; step: number; win: ReturnType<typeof windows>; bid: Bid | null | undefined; onDone: () => void }) {
  const w = useWallet();
  const a = useAction();
  const [qty, setQty] = useState(20);
  const [max, setMax] = useState(() => (Number(c.config.base_price) / 1e7 * 2).toString());
  const maxUnits = (() => { try { return toUnits(max || "0"); } catch { return 0n; } })();
  const escrow = maxUnits > 0n ? escrowFor(qty, maxUnits, c.config.escrow_lot) : 0n;
  const saved = w.address ? bidFor(c.id, w.address) : null;
  const left = step === 0 ? win.commitLeft : step === 1 ? win.revealLeft : 0;

  return (
    <section className="ink-panel opening">
      <div className="opening-top">
        <div>
          <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>{step === 0 ? "Bids seal in" : step === 1 ? "Reveal closes in" : "Bidding is over"}</span>
          <div className="countdown mono">{step < 2 ? countdown(left) : "Settle"}</div>
        </div>
        <UiArtImg name={step === 0 ? "sealed-envelope" : step === 1 ? "open-envelope" : "balance-scale"} size={96} />
      </div>
      <Envelopes n={c.state.bids} opened={c.state.revealed} />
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
        {step === 0 && <>Each bid is a hash of how many coins, the most you'd pay and a secret. Nobody can read one until the reveal, so nobody can bid one cent over you.</>}
        {step === 1 && <>Bidders now open their envelopes. A bid that isn't opened in time loses 1% of its escrow to the creator.</>}
        {step === 2 && <>Anyone can settle: the contract sorts the opened bids and finds one price that fills the {c.config.auction_units} coins. Every winner pays that price.</>}
      </p>
      <div className="stat-row dark">
        <div><b>{c.config.auction_units}</b><span>coins on offer</span></div>
        <div><b>{price(c.config.base_price)}</b><span>USDC lowest bid</span></div>
        <div><b>{c.state.bids}/{c.config.max_bids}</b><span>bids</span></div>
      </div>

      {!w.address ? (
        <Link to="/app/me" className="btn btn-lime btn-block">Make a wallet to bid</Link>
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
            Escrow {usd(escrow, 4)} USDC, in lots of {usd(c.config.escrow_lot)} so the amount doesn't give your bid away. You get back whatever the clearing price doesn't use.
          </p>
          <ErrorBox error={a.err} />
          <button
            className="btn btn-lime btn-block"
            disabled={!!a.busy || maxUnits < c.config.base_price}
            onClick={() =>
              a.run("Sealing…", async () => {
                const s = sealBid(w.address!, qty, maxUnits);
                saveBid({ coin: c.id, bidder: w.address!, amount: qty, maxPrice: maxUnits.toString(), salt: Buffer.from(s.salt).toString("hex"), escrow: escrow.toString(), at: Date.now() });
                return commitBid(w.signer!, c.id, s.commitment, escrow);
              }, onDone)
            }
          >
            {a.busy ? <Spinner label={a.busy} /> : <><Icon d={I.lock} size={18} /> Seal my bid</>}
          </button>
          {maxUnits > 0n && maxUnits < c.config.base_price && <p className="opening-small">The lowest bid is {price(c.config.base_price)} USDC per coin.</p>}
        </div>
      ) : bid ? (
        <div className="composer">
          <div className="mybid">
            <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>Your bid</span>
            <b>{saved ? `${saved.amount} coins · up to ${price(saved.maxPrice)} USDC` : "Sealed from another browser"}</b>
            <span>{bid.revealed ? "Opened" : "Sealed"} · escrow {usd(bid.escrow, 4)} USDC</span>
          </div>
          {step === 1 && !bid.revealed && (
            saved ? (
              <button className="btn btn-lime btn-block" disabled={!!a.busy} onClick={() => a.run("Opening…", () => revealBid(w.signer!, c.id, w.address!, saved.amount, BigInt(saved.maxPrice), Buffer.from(saved.salt, "hex")), onDone)}>
                {a.busy ? <Spinner label={a.busy} /> : "Open my bid"}
              </button>
            ) : (
              <div className="error-box">This browser doesn't have the secret for your bid, so it can't open it.</div>
            )
          )}
          {step === 0 && <p className="opening-small">Keep this browser: your bid's secret is stored here, and you open it from here when the reveal starts.</p>}
          <ErrorBox error={a.err} />
        </div>
      ) : step === 1 ? (
        <p className="opening-small">You didn't bid on this one. Watch the envelopes open, then trade on the curve.</p>
      ) : null}

      {step === 2 && (
        <button className="btn btn-lime btn-block" disabled={!!a.busy} onClick={() => a.run("Settling…", () => settle(w.signer!, c.id), onDone)}>
          {a.busy ? <Spinner label={a.busy} /> : "Settle at one price"}
        </button>
      )}
      <Tx hash={a.tx} />
    </section>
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
    const t = setTimeout(async () => {
      try {
        setQuote(side === "buy" ? await quoteBuy(c.id, qty) : await quoteSell(c.id, qty));
      } catch (e) {
        setQErr((e as Error).message);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [c.id, side, qty, c.state.trades]);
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
          <div style={{ width: `${Math.max(floorPct, 3)}%` }} />
          <span>floor {price(c.floor)} USDC · any holder can redeem at this</span>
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
          <span className="mono">{quote !== null ? `${usd(quote, 4)} USDC` : qErr ? "—" : "…"}</span>
        </div>
        {side === "buy" && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Includes 20% into the floor vault and a 1% fee, half of which also goes to the floor.</p>}
        {qErr && <ErrorBox error={qErr} />}
        <ErrorBox error={a.err} />
        {!w.address ? (
          <Link to="/app/me" className="btn btn-lime btn-block">Make a wallet to trade</Link>
        ) : (
          <button
            className="btn btn-lime btn-block"
            disabled={!!a.busy || quote === null || (side === "sell" && bal < BigInt(qty))}
            onClick={() =>
              a.run(side === "buy" ? "Buying…" : "Selling…", () =>
                side === "buy" ? buy(w.signer!, c.id, qty, (quote! * 102n) / 100n) : sell(w.signer!, c.id, qty, (quote! * 98n) / 100n), onDone)
            }
          >
            {a.busy ? <Spinner label={a.busy} /> : side === "buy" ? `Buy ${qty} $${c.meta.slug}` : `Sell ${qty} $${c.meta.slug}`}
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
          {bid && !bid.claimed && (
            <button className="btn btn-ink btn-block" disabled={!!a.busy} onClick={() => a.run("Claiming…", () => claimRefund(w.signer!, c.id, w.address!), onDone)}>
              <span className="lime">Claim my coins and refund</span>
            </button>
          )}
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
