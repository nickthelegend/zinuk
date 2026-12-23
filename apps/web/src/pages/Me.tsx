/**
 * You: a social profile header (ring avatar,
 * three real counts, earned badges only), the Venmo-style money card, then
 * one tabbed area for moments (3-column grid), coins held and sealed bids.
 */
import { useState } from "react";
import { CountUp, MLink, Pill, reveal as enter, tap } from "../components/motion";
import { Link } from "react-router-dom";
import { coinBalances, toUnits, windows } from "@juno/sdk";
import { useNow } from "../components/feed";
import { ProfileHeader, UiArtImg } from "../components/kit";
import { CashOut } from "../components/cashout";
import { Art, ErrorBox, I, Icon, Sheet, Skeleton, Spinner } from "../components/ui";
import { loadFeed, savedBids, useAsync } from "../lib/data";
import { isPhoto, mediaUrl } from "../lib/api";
import { acctUrl, price, ticker, usd } from "../lib/format";
import { loadPasskey } from "../lib/passkey";
import { useWallet } from "../lib/wallet";

function Onboard() {
  const w = useWallet();
  return (
    <main className="page wide">
      <div className="page-head"><h1>You</h1></div>
      <section className="scene scene-lilac scene-tall">
        <img className="scene-obj" src="/art/3d/juno-3d-wallet.webp" alt="" aria-hidden="true" />
        <div>
          <h2>Your wallet, one tap away.</h2>
          <button className="btn btn-ink btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>
            {w.creating ? <Spinner label={w.creating} /> : <span className="lime">Make my wallet</span>}
          </button>
          <p>Test money only. The key stays here.</p>
          <ErrorBox error={w.error} />
        </div>
      </section>
    </main>
  );
}

type Tab = "moments" | "coins" | "bids";

export default function Me() {
  const w = useWallet();
  const now = useNow(5000);
  const feed = useAsync(loadFeed, [], 30_000);
  const holdings = useAsync(async () => {
    if (!w.address || !feed.data) return [];
    const coins = feed.data.filter((x) => x.coin?.state.settled);
    const bals = await coinBalances(coins.map((x) => x.coin!.id), w.address);
    return coins.map((x) => ({ it: x, bal: bals.get(x.coin!.id) ?? 0n })).filter((x) => x.bal > 0n);
  }, [w.address, feed.data]);
  const [sheet, setSheet] = useState<"cash" | "address" | null>(null);
  const [picked, setPicked] = useState<Tab | null>(null);
  const pk = loadPasskey();
  if (!w.address) return <Onboard />;

  const usdc = w.balances?.usdc ?? null;
  const mine = (feed.data ?? []).filter((x) => x.moment?.author === w.address);
  const toOpen = savedBids()
    .filter((b) => b.bidder === w.address)
    .map((b) => ({ b, c: feed.data?.find((x) => x.coin?.id === b.coin)?.coin }))
    .filter((x) => x.c && !x.c.state.settled);
  const worth = (holdings.data ?? []).reduce((s, h) => s + h.it.coin!.spot * h.bal, 0n);

  const sentCount = (() => { try { return (JSON.parse(localStorage.getItem("juno.sent.v1") ?? "[]") as unknown[]).length; } catch { return 0; } })();
  const held = holdings.data ?? [];
  // Only what this wallet really has gets a tab.
  const tabs = ([["moments", mine.length], ["coins", held.length], ["bids", toOpen.length]] as [Tab, number][]).filter(([, n]) => n > 0).map(([k, n]) => [k, `${k[0].toUpperCase()}${k.slice(1)} ${n}`] as const);
  const tab = tabs.some(([k]) => k === picked) ? picked : (tabs[0]?.[0] ?? null);
  const badges = [
    mine.length > 0 && { k: "first-post", t: "Posted a moment" },
    sentCount > 0 && { k: "first-tip", t: "Sent money home" },
    held.length > 0 && { k: "top-coin", t: "Holds a moment coin" },
    !!pk?.accountId && { k: "verified", t: "Passkey account" },
  ].filter(Boolean) as { k: string; t: string }[];

  return (
    <main className="page wide me">
      <div className="page-head">
        <h1>You</h1>
        <button className="btn btn-ghost btn-sm" onClick={() => confirm("Remove this wallet's key from this browser? Its testnet funds stay on chain but you lose access.") && w.forget()}>
          Remove wallet
        </button>
      </div>

      <div className="me-left">
      <ProfileHeader
        address={w.address}
        onAddress={() => setSheet("address")}
        stats={[
          { v: mine.length, l: "moments" },
          { v: holdings.loading && !holdings.data ? "…" : held.length, l: "coins" },
          { v: toOpen.length, l: "bids" },
        ]}
        actions={
          badges.length > 0 && (
            <ul className="badges" aria-label="Badges earned">
              {badges.map((b) => <li key={b.k} title={b.t}><img src={`/art/kit/badge-${b.k}.png`} width={40} height={40} alt="" /><span>{b.t}</span></li>)}
            </ul>
          )
        }
      />

      <section className="money">
        <span className="money-head"><span className="label">Balance</span><span className="chip chip-ink"><span className="dot" /> testnet</span></span>
        <div className="money-amt">
          {usdc === null ? (w.balances ? "0.00" : <span className="skeleton" style={{ display: "inline-block", width: 160, height: 48 }} />) : <CountUp value={Number(toUnits(usdc))} format={(n) => usd(Math.round(n))} />}
          <small>USDC</small>
        </div>
        <span className="money-sub">{w.balances ? `${Number(w.balances.xlm).toLocaleString("en-US", { maximumFractionDigits: 0 })} XLM` : "…"}{worth > 0n ? `, ${usd(worth)} USDC in coins` : ""}</span>
        <div className="money-actions">
          <Link to="/app/send" className="btn btn-lime"><Icon d={I.gift} size={18} /> Send home</Link>
          <Link to="/app/kol" className="btn money-ghost"><Icon d={I.bsky} size={18} /> Tip</Link>
          <button className="btn money-ghost" onClick={() => setSheet("cash")}>Cash out</button>
        </div>
        <button className="btn money-ghost" disabled={!!w.creating} onClick={() => void w.topUp()}>{w.creating ? <Spinner label={w.creating} /> : "Get test USDC"}</button>
        <ErrorBox error={w.error} />
      </section>

      {pk?.accountId && (
        <section className="card" style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Art name="gift-piece" size={56} float={false} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>Passkey account</b>
            <a className="txlink ellipsis" style={{ display: "block" }} href={acctUrl(pk.accountId)} target="_blank" rel="noreferrer">On chain</a>
          </div>
        </section>
      )}
      </div>

      <div className="me-right">
        {tabs.length === 0 ? (
          feed.data ? (
            <section className="scene scene-ink scene-stack">
              <img className="scene-obj" src="/art/new/dual-cam.png" alt="" aria-hidden="true" />
              <div>
                <h2>Post your first moment.</h2>
                <Link to="/app/post" className="btn btn-lime btn-huge">Open camera</Link>
              </div>
            </section>
          ) : <Skeleton h={420} />
        ) : tabs.length === 1 ? (
          <h2 className="sec-h me-one">{tabs[0]![1]}</h2>
        ) : (
          <div className="seg me-tabs has-pill" role="tablist" aria-label="Your things">
            {tabs.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setPicked(k)}>{tab === k && <Pill id="me-seg" />}{l}</button>
            ))}
          </div>
        )}

        {tab === "moments" && (
          <div className="grid3">
            {mine.map((x, i) => (
              <MLink {...enter(i)} {...tap} key={x.moment!.id} to={x.coin ? `/app/coin/${x.coin.id}` : "/app/reels"} className="tile" aria-label={x.moment!.title}>
                {isPhoto(x.moment!) ? <img src={mediaUrl(x.moment!)} alt="" /> : <video src={`${mediaUrl(x.moment!)}#t=0.5`} poster={x.moment!.poster} muted playsInline preload="metadata" />}
                <span>{ticker(x.coin?.meta.slug ?? x.moment!.ticker)}</span>
              </MLink>
            ))}
            <Link to="/app/post" className="tile tile-new" aria-label="Post a moment"><Icon d={I.plus} size={28} stroke={2.8} /></Link>
          </div>
        )}

        {tab === "coins" && (
          <section className="card me-coins">
            {held.map(({ it, bal }, i) => (
              <MLink {...enter(i)} {...tap} key={it.coin!.id} to={`/app/coin/${it.coin!.id}`} className="holding me-coin">
                {it.moment && (isPhoto(it.moment) ? <img src={mediaUrl(it.moment)} alt="" /> : <video src={`${mediaUrl(it.moment)}#t=0.5`} poster={it.moment.poster} muted playsInline preload="metadata" aria-hidden="true" />)}
                <span className="ellipsis"><b>{ticker(it.coin!.meta.slug)}</b><em>{String(bal)} coins</em></span>
                <span><b>{usd(it.coin!.spot * bal)}</b><em>USDC</em></span>
              </MLink>
            ))}
          </section>
        )}

        {tab === "bids" && (
          <section className="card" style={{ display: "grid", gap: 10 }}>
            {toOpen.map(({ b, c }) => {
              const win = windows(c!, now);
              const reveal = win.commitLeft <= 0 && win.revealLeft > 0;
              return (
                <Link key={b.coin} to={`/app/coin/${b.coin}`} className="well me-bid">
                  <Icon d={I.lock} size={20} />
                  <div>
                    <b className="ellipsis">{ticker(c!.meta.slug)}, {b.amount} coins</b>
                    <span className="muted">up to {price(b.maxPrice)} USDC</span>
                  </div>
                  <span className={`chip ${reveal ? "chip-lime" : "chip-ink"}`}>{reveal ? "Open it now" : win.commitLeft > 0 ? "Sealed" : "Settling"}</span>
                </Link>
              );
            })}
          </section>
        )}

        {tabs.length > 0 && mine.length === 0 && (
          <section className="scene scene-ink me-first">
            <img src="/art/new/dual-cam.png" alt="" aria-hidden="true" />
            <div>
              <h2>Post your first moment.</h2>
              <Link to="/app/post" className="btn btn-lime">Open camera</Link>
            </div>
          </section>
        )}
      </div>

      <Sheet open={sheet === "cash"} onClose={() => setSheet(null)} title="Cash out">
        {w.keypair && <CashOut who={{ kind: "classic", keypair: w.keypair }} max={Number(usdc ?? 0)} />}
      </Sheet>
      <Sheet open={sheet === "address"} onClose={() => setSheet(null)} title="Your address" art={<UiArtImg name="key-ring" size={52} float={false} />}>
        <div style={{ display: "grid", gap: 12 }}>
          <div className="well mono" style={{ overflowWrap: "anywhere", fontSize: 14 }}>{w.address}</div>
          <button className="btn btn-lime" onClick={() => navigator.clipboard?.writeText(w.address!)}><Icon d={I.copy} size={18} /> Copy</button>
          <a className="btn btn-ghost" href={acctUrl(w.address)} target="_blank" rel="noreferrer">On chain</a>
          <p className="muted" style={{ margin: 0 }}>Its key lives only in this browser.</p>
        </div>
      </Sheet>
    </main>
  );
}
