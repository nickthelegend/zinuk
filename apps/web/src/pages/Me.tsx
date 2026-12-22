/**
 * Me, redone after the Nov 14 review: a social profile header (ring avatar,
 * three real counts, earned badges only), the Venmo-style money card, then
 * one tabbed area for moments (3-column grid), coins held and sealed bids.
 */
import { useState } from "react";
import { CountUp, MLink, Pill, reveal as enter, tap } from "../components/motion";
import { Link } from "react-router-dom";
import { coinBalances, toUnits, windows } from "@juno/sdk";
import { useNow } from "../components/feed";
import { KitAvatar, ProfileHeader, UiArtImg } from "../components/kit";
import { CashOut } from "../components/cashout";
import { Art, ErrorBox, I, Icon, Sheet, Skeleton, Spinner, State } from "../components/ui";
import { loadFeed, savedBids, useAsync } from "../lib/data";
import { isPhoto, mediaUrl } from "../lib/api";
import { acctUrl, price, short, usd } from "../lib/format";
import { loadPasskey } from "../lib/passkey";
import { useWallet } from "../lib/wallet";

function Onboard() {
  const w = useWallet();
  return (
    <main className="page">
      <div className="page-head"><h1>Me</h1></div>
      <section className="card" style={{ display: "grid", gap: 14, justifyItems: "center", textAlign: "center", padding: "30px 22px" }}>
        <UiArtImg name="empty-wallet" size={150} />
        <h2 style={{ margin: 0, fontSize: 28, fontWeight: 900, letterSpacing: "-0.03em" }}>Make your Juno wallet</h2>
        <p className="muted" style={{ margin: 0, maxWidth: 36 + "ch" }}>
          A Stellar testnet account whose key stays in this browser. Juno asks friendbot for test XLM, then buys test USDC with some of it on the DEX. No real money.
        </p>
        <ErrorBox error={w.error} />
        <button className="btn btn-lime btn-block" style={{ minHeight: 56 }} disabled={!!w.creating} onClick={() => void w.create()}>
          {w.creating ? <Spinner label={w.creating} /> : "Make my wallet"}
        </button>
      </section>
      <HumanCard />
    </main>
  );
}

function HumanCard() {
  return (
    <section className="card" style={{ display: "flex", gap: 14, alignItems: "center" }}>
      <Art name="human-badge" size={64} float={false} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <b style={{ fontSize: 17 }}>Verified human</b>
        <p className="muted" style={{ margin: "2px 0 0", fontSize: 14 }}>
          Setup required: no proof-of-personhood credential can be checked by a Soroban contract on testnet yet, so Juno shows no badge instead of a fake one.
        </p>
      </div>
    </section>
  );
}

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
  const [tab, setTab] = useState<"moments" | "coins" | "bids">("moments");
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
  const badges = [
    mine.length > 0 && { k: "first-post", t: "Posted a moment" },
    sentCount > 0 && { k: "first-tip", t: "Sent money home" },
    held.length > 0 && { k: "top-coin", t: "Holds a moment coin" },
    !!pk?.accountId && { k: "verified", t: "Passkey account" },
  ].filter(Boolean) as { k: string; t: string }[];

  return (
    <main className="page wide me">
      <div className="page-head">
        <h1>Me</h1>
        <button className="chip" style={{ border: 0, cursor: "pointer", height: 44 }} onClick={() => setSheet("address")} aria-label="Show my address">
          <KitAvatar address={w.address} size={24} /> <span className="mono">{short(w.address, 4)}</span>
        </button>
      </div>

      <div className="me-left">
      <ProfileHeader
        address={w.address}
        stats={[
          { v: mine.length, l: "moments" },
          { v: holdings.loading && !holdings.data ? "…" : held.length, l: "coins held" },
          { v: toOpen.length, l: "sealed bids" },
        ]}
        actions={
          badges.length > 0 ? (
            <ul className="badges" aria-label="Badges earned">
              {badges.map((b) => <li key={b.k} title={b.t}><img src={`/art/kit/badge-${b.k}.png`} width={40} height={40} alt="" /><span>{b.t}</span></li>)}
            </ul>
          ) : (
            <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Badges show up as you post, send and hold. None are given away.</span>
          )
        }
      />

      <section className="money">
        <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>Juno balance · Stellar testnet</span>
        <div className="money-amt">
          {usdc === null ? (w.balances ? "0.00" : <span className="skeleton" style={{ display: "inline-block", width: 160, height: 48 }} />) : <CountUp value={Number(toUnits(usdc))} format={(n) => usd(Math.round(n))} />}
          <small>USDC</small>
        </div>
        <span className="money-sub mono">{w.balances ? `${Number(w.balances.xlm).toLocaleString("en-US", { maximumFractionDigits: 2 })} XLM for fees` : "…"}{worth > 0n ? ` · coins worth ${usd(worth)} USDC` : ""}</span>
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
            <a className="txlink ellipsis" style={{ display: "block" }} href={acctUrl(pk.accountId)} target="_blank" rel="noreferrer">{pk.accountId}</a>
          </div>
        </section>
      )}

      <HumanCard />
      </div>

      <div className="me-right">

      <div className="seg me-tabs has-pill" role="tablist" aria-label="Your things">
        {([["moments", `Moments ${mine.length}`], ["coins", `Coins ${held.length}`], ["bids", `Bids ${toOpen.length}`]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>{tab === k && <Pill id="me-seg" />}{l}</button>
        ))}
      </div>

      {tab === "moments" && (
        mine.length === 0 ? (
          <div className="card"><State media={<UiArtImg name="empty-stage" size={120} />} title="Nothing posted yet" body="Record with both cameras; Haiku writes the words; the moment opens with sealed bids."><Link to="/app/post" className="btn btn-lime">Post a moment</Link></State></div>
        ) : (
          <div className="grid3">
            {mine.map((x, i) => (
              <MLink {...enter(i)} {...tap} key={x.moment!.id} to={x.coin ? `/app/coin/${x.coin.id}` : "/app/reels"} className="tile" aria-label={x.moment!.title}>
                {isPhoto(x.moment!) ? <img src={mediaUrl(x.moment!)} alt="" /> : <video src={`${mediaUrl(x.moment!)}#t=0.5`} poster={x.moment!.poster} muted playsInline preload="metadata" />}
                <span>${x.coin?.meta.slug ?? x.moment!.ticker}</span>
              </MLink>
            ))}
            <Link to="/app/post" className="tile tile-new" aria-label="Post a moment"><Icon d={I.plus} size={28} stroke={2.8} /></Link>
          </div>
        )
      )}

      {tab === "coins" && (
        <section className="card" style={{ display: "grid", gap: 4 }}>
          {holdings.loading && !holdings.data ? (
            <Skeleton h={60} />
          ) : held.length === 0 ? (
            <State media={<UiArtImg name="coin-stack" size={120} />} title="No coins yet" body="Bid in an opening or buy on a curve."><Link to="/app/trade" className="btn btn-lime">Find a coin</Link></State>
          ) : (
            held.map(({ it, bal }, i) => (
              <MLink {...enter(i)} {...tap} key={it.coin!.id} to={`/app/coin/${it.coin!.id}`} className="holding">
                <b>${it.coin!.meta.slug}</b>
                <span className="muted ellipsis">{it.coin!.meta.title}</span>
                <span className="mono" style={{ textAlign: "right" }}>{String(bal)} · {usd(it.coin!.spot * bal)} USDC</span>
              </MLink>
            ))
          )}
        </section>
      )}

      {tab === "bids" && (
        <section className="card" style={{ display: "grid", gap: 10 }}>
          {toOpen.length === 0 ? (
            <State media={<UiArtImg name="sealed-envelope" size={120} />} title="No sealed bids" body="When you seal a bid in an opening, it waits here until you open it."></State>
          ) : toOpen.map(({ b, c }) => {
            const win = windows(c!, now);
            const reveal = win.commitLeft <= 0 && win.revealLeft > 0;
            return (
              <Link key={b.coin} to={`/app/coin/${b.coin}`} className="well" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none" }}>
                <Icon d={I.lock} size={20} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b className="ellipsis" style={{ display: "block" }}>${c!.meta.slug} · {b.amount} coins up to {price(b.maxPrice)}</b>
                  <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>{reveal ? "Open it now, before the reveal closes" : win.commitLeft > 0 ? "Sealed. Reveal starts when bids close." : "Waiting for someone to settle"}</span>
                </div>
                {reveal && <span className="chip chip-lime">Open</span>}
              </Link>
            );
          })}
        </section>
      )}

      </div>

      <button className="btn btn-ghost btn-sm me-forget" style={{ justifySelf: "center" }} onClick={() => confirm("Remove this wallet's key from this browser? Its testnet funds stay on chain but you lose access.") && w.forget()}>
        Remove wallet from this browser
      </button>

      <Sheet open={sheet === "cash"} onClose={() => setSheet(null)} title="Cash out">
        {w.keypair && <CashOut who={{ kind: "classic", keypair: w.keypair }} max={Number(usdc ?? 0)} />}
      </Sheet>
      <Sheet open={sheet === "address"} onClose={() => setSheet(null)} title="Your address" art={<UiArtImg name="key-ring" size={52} float={false} />}>
        <div style={{ display: "grid", gap: 12 }}>
          <div className="well mono" style={{ overflowWrap: "anywhere", fontSize: 14 }}>{w.address}</div>
          <button className="btn btn-lime" onClick={() => navigator.clipboard?.writeText(w.address!)}><Icon d={I.copy} size={18} /> Copy</button>
          <a className="btn btn-ghost" href={acctUrl(w.address)} target="_blank" rel="noreferrer">Open on stellar.expert</a>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Stellar testnet. The key is stored in this browser only.</p>
        </div>
      </Sheet>
    </main>
  );
}
