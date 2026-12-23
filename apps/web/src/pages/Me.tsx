/**
 * You: a garden. Every launch you joined is a plant in it, read from the
 * chain: a closed bud is a sealed bid, a bloom has coins to collect, a drop
 * holds money to take back, and a grown plant is a coin you hold.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { bidOf, coinBalances, payInXlm, quoteXlmForUsdc, toUnits, windows } from "@zinuk/sdk";
import { useNow } from "../components/feed";
import { AmountWell, faceOf, QuickChips, StickyDock } from "../components/kit";
import { CashOut } from "../components/cashout";
import { StartOpening } from "../components/start";
import { CountUp, MLink, reveal as enter, tap } from "../components/motion";
import { Scene } from "../components/scene";
import { Art, ErrorBox, I, Icon, Sheet, Spinner, Tx } from "../components/ui";
import { loadFeed, savedBids, useAsync } from "../lib/data";
import { isPhoto, mediaUrl } from "../lib/api";
import { acctUrl, short, ticker, usd } from "../lib/format";
import { plantOf, type Plant } from "../lib/garden";
import { loadPasskey } from "../lib/passkey";
import { useWallet } from "../lib/wallet";

const SWAP = "M7 4 3 8l4 4M3 8h13M17 20l4-4-4-4M21 16H8";

export default function Me() {
  const w = useWallet();
  const now = useNow(5000);
  const feed = useAsync(loadFeed, [], 30_000);
  const [sheet, setSheet] = useState<"cash" | "address" | "swap" | null>(null);
  const pk = loadPasskey();
  const coins = (feed.data ?? []).filter((x) => x.coin);
  /** What this wallet holds, and how its bids ended. A launch that isn't read yet is left out, never guessed. */
  const mineOnChain = useAsync(async () => {
    if (!w.address || !feed.data) return null;
    const settled = coins.filter((x) => x.coin!.state.settled);
    const bids = savedBids().filter((b) => b.bidder === w.address && settled.some((x) => x.coin!.id === b.coin));
    const [bals, ended] = await Promise.all([
      coinBalances(settled.map((x) => x.coin!.id), w.address),
      Promise.all(bids.map(async (b) => [b.coin, await bidOf(b.coin, w.address!).catch(() => undefined)] as const)),
    ]);
    return { bals, ended: new Map(ended) };
  }, [w.address, feed.data], 30_000);

  const saved = new Map(savedBids().filter((b) => b.bidder === w.address).map((b) => [b.coin, b]));
  const plants = coins
    .flatMap((x) => {
      const c = x.coin!;
      const bid = saved.get(c.id);
      const win = windows(c, now);
      const p = plantOf({ id: c.id, settled: c.state.settled, held: mineOnChain.data?.bals.get(c.id) ?? 0n, spot: c.spot, bid: !!bid, revealing: win.commitLeft <= 0 && win.revealLeft > 0, end: mineOnChain.data?.ended.get(c.id) });
      return p ? [{ ...p, id: c.id, name: ticker(c.meta.slug), x }] : [];
    })
    .sort((a, b) => a.rank - b.rank || Number(b.worth - a.worth));
  const mine = (feed.data ?? []).filter((x) => x.moment && x.moment.author === w.address);
  const worth = plants.reduce((s, p) => s + p.worth, 0n);
  const sentCount = (() => { try { return (JSON.parse(localStorage.getItem("juno.sent.v1") ?? "[]") as unknown[]).length; } catch { return 0; } })();
  const badges = [
    mine.length > 0 && { k: "first-launch", t: "Launched a coin" },
    sentCount > 0 && { k: "first-tip", t: "Sent money home" },
    plants.some((p) => p.worth > 0n) && { k: "top-coin", t: "Holds a coin" },
    !!pk?.accountId && { k: "verified", t: "Passkey account" },
  ].filter(Boolean) as { k: string; t: string }[];
  const usdc = w.balances?.usdc ?? null;
  const reading = !!w.address && (!feed.data || (coins.some((x) => x.coin!.state.settled) && !mineOnChain.data));

  if (!w.address) {
    return (
      <main className="page wide">
        <Scene name="pond" className="garden garden-new">
          <Art name="wallet" size={260} />
          <div className="garden-sum">
            <h1 className="garden-hi">Start your garden.</h1>
            <span>Test money only. The key stays here.</span>
          </div>
          <div className="garden-none">
            <button className="btn btn-lime btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make my wallet"}</button>
            <ErrorBox error={w.error} />
          </div>
        </Scene>
      </main>
    );
  }

  return (
    <main className="page wide">
      <Scene name="pond" className="garden" label="Your garden">
        <div className="garden-top">
          <button type="button" className="garden-me" onClick={() => setSheet("address")} aria-label="Show my address"><img src={faceOf(w.address)} width={40} height={40} alt="" /> {short(w.address, 4)}</button>
          <button type="button" className="btn btn-sm garden-get" disabled={!!w.creating} onClick={() => void w.topUp()}>{w.creating ? <Spinner label={w.creating} /> : "Get test USDC"}</button>
        </div>
        <div className="garden-sum">
          <h1>{usdc === null ? (w.balances ? "0.00" : "…") : <CountUp value={Number(toUnits(usdc))} format={(n) => usd(Math.round(n))} />} <small>USDC</small></h1>
          <span>{w.balances ? `${Number(w.balances.xlm).toLocaleString("en-US", { maximumFractionDigits: 0 })} XLM` : ""}{worth > 0n ? `, ${usd(worth)} USDC in coins` : ""}</span>
          <div className="garden-acts">
            <Link to="/app/send"><i><Icon d={I.gift} size={24} /></i>Send</Link>
            <button type="button" onClick={() => setSheet("swap")}><i><Icon d={SWAP} size={24} /></i>Swap</button>
            <Link to="/app/kol"><i><Icon d={I.bsky} size={24} /></i>Tip</Link>
            <button type="button" onClick={() => setSheet("cash")}><i><Icon d={I.bank} size={24} /></i>Cash out</button>
          </div>
          <ErrorBox error={w.error} />
        </div>
        {plants.length ? (
          <ul className="plants" aria-label="Launches you joined">
            {plants.slice(0, 14).map((p, i) => (
              <li key={p.id} className={p.kind}>
                <MLink {...enter(i)} {...tap} to={`/app/coin/${p.id}`}><img src={`/pond/${p.art}.webp`} alt="" /><b>{p.name}</b><em>{p.says}</em></MLink>
              </li>
            ))}
          </ul>
        ) : reading ? <div className="garden-none"><Spinner label="Reading your garden…" /></div> : (
          <div className="garden-none">
            <img src="/pond/bud-closed.webp" alt="" />
            <StartOpening label="Plant your first" />
          </div>
        )}
      </Scene>

      <div className={`you-lists${plants.length && mine.length ? " two" : ""}`}>
        {plants.length > 0 && (
          <section className="card me-coins">
            {plants.map((p) => (
              <Link key={p.id} to={`/app/coin/${p.id}`} className="holding me-coin">
                {p.x.moment ? (isPhoto(p.x.moment) ? <img src={mediaUrl(p.x.moment)} alt="" /> : <video src={`${mediaUrl(p.x.moment)}#t=0.5`} poster={p.x.moment.poster} muted playsInline preload="metadata" aria-hidden="true" />) : <img src="/pond/coin-face.webp" alt="" />}
                <span className="ellipsis"><b>{p.name}</b><em>{p.kind === "grown" ? `${p.held} coins` : p.kind === "won" ? "You won" : p.kind === "sunk" ? "Under the water" : "Your bid"}</em></span>
                <span>{p.kind === "grown" ? <><b>{usd(p.worth)}</b><em>USDC</em></> : <span className={`chip ${p.kind === "won" ? "chip-won" : "chip-lime"}`}>{p.says}</span>}</span>
              </Link>
            ))}
          </section>
        )}
        {(mine.length > 0 || plants.length > 0) && (
          <section className="card" style={{ display: "grid", gap: 14, alignContent: "start" }}>
            <h2 className="sec-h">Your clips</h2>
            <div className="you-posts">
              {mine.map((x) => (
                <Link key={x.moment!.id} to={x.coin ? `/app/coin/${x.coin.id}` : "/app/reels"} className="tile" aria-label={x.moment!.title}>
                  {isPhoto(x.moment!) ? <img src={mediaUrl(x.moment!)} alt="" /> : <video src={`${mediaUrl(x.moment!)}#t=0.5`} poster={x.moment!.poster} muted playsInline preload="metadata" />}
                  <span>{ticker(x.coin?.meta.slug ?? x.moment!.ticker)}</span>
                </Link>
              ))}
              <Link to="/app/post" className="tile tile-new" aria-label="Launch a clip"><Icon d={I.plus} size={28} stroke={2.8} /></Link>
            </div>
          </section>
        )}
      </div>

      <div className="you-foot">
        {badges.length > 0 && (
          <ul className="you-badges" aria-label="Badges earned">
            {badges.map((b) => <li key={b.k}><img src={`/pond/badge-${b.k}.webp`} width={44} height={44} alt="" />{b.t}</li>)}
          </ul>
        )}
        {pk?.accountId && <a className="txlink" href={acctUrl(pk.accountId)} target="_blank" rel="noreferrer">Passkey account <Icon d={I.ext} size={14} /></a>}
      </div>

      <Sheet open={sheet === "swap"} onClose={() => setSheet(null)} title="Swap" art={<Art name="drops-swap" size={52} float={false} />}>
        <Swap />
      </Sheet>
      <Sheet open={sheet === "cash"} onClose={() => setSheet(null)} title="Cash out">
        {w.keypair && <CashOut who={{ kind: "classic", keypair: w.keypair }} max={Number(usdc ?? 0)} />}
      </Sheet>
      <Sheet open={sheet === "address"} onClose={() => setSheet(null)} title="Your address" art={<Art name="key-vine" size={52} float={false} />}>
        <div style={{ display: "grid", gap: 12 }}>
          <div className="well mono" style={{ overflowWrap: "anywhere", fontSize: 14 }}>{w.address}</div>
          <button className="btn btn-lime" onClick={() => navigator.clipboard?.writeText(w.address!)}><Icon d={I.copy} size={18} /> Copy</button>
          <a className="btn btn-ghost" href={acctUrl(w.address)} target="_blank" rel="noreferrer">On chain</a>
          <button className="btn btn-ghost" onClick={() => confirm("Remove this wallet's key from this browser? Its testnet funds stay on chain but you lose access.") && w.forget()}>Remove wallet</button>
          <p className="muted" style={{ margin: 0 }}>Its key lives only in this browser.</p>
        </div>
      </Sheet>
    </main>
  );
}

/** XLM into USDC on Stellar's own exchange: you name what you get, the quote says what it takes. */
function Swap() {
  const w = useWallet();
  const [amount, setAmount] = useState("5");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const quote = useAsync(async () => (Number(amount) > 0 ? (await quoteXlmForUsdc(amount)).xlm : null), [amount]);
  const have = Number(w.balances?.xlm ?? 0);
  // An account must keep a little XLM on Stellar.
  const short = quote.data !== null && Number(quote.data) > have - 5;
  async function go() {
    setBusy(true);
    setErr(null);
    setTx(null);
    try {
      setTx((await payInXlm(w.keypair!, w.address!, amount)).txHash);
      void w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="swap">
      <AmountWell label="USDC you get" value={amount} onChange={setAmount} unit="USDC" sub="You get" />
      <QuickChips options={["1", "5", "10", "25"]} value={amount} onPick={setAmount} fmt={(v) => v} />
      <AmountWell label="XLM you pay" value={quote.data ? Number(quote.data).toFixed(2) : "…"} unit="XLM" sub={`You have ${have.toLocaleString("en-US", { maximumFractionDigits: 0 })}`} />
      <ErrorBox error={err ?? (quote.error ? `No rate right now: ${quote.error}` : short ? "Not enough XLM for that." : null)} />
      <StickyDock><button className="btn btn-lime btn-huge btn-block" disabled={busy || !quote.data || short} onClick={() => void go()}>{busy ? <Spinner label="Swapping…" /> : "Swap"}</button></StickyDock>
      <Tx hash={tx} />
    </div>
  );
}
