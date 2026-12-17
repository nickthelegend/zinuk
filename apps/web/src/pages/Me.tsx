/**
 * Me, redesigned: a Venmo-style money card first (what you have, in USDC,
 * with Send home / Tip / Cash out), then what you hold and owe attention to
 * (bids to open, coins), then your moments, then identity.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { coinBalance, toUnits, windows } from "@juno/sdk";
import { Avatar, useNow } from "../components/feed";
import { CashOut } from "../components/cashout";
import { Art, ErrorBox, I, Icon, Sheet, Skeleton, Spinner, State } from "../components/ui";
import { loadFeed, savedBids, useAsync } from "../lib/data";
import { mediaUrl } from "../lib/api";
import { acctUrl, price, short, usd } from "../lib/format";
import { loadPasskey } from "../lib/passkey";
import { useWallet } from "../lib/wallet";

function Onboard() {
  const w = useWallet();
  return (
    <main className="page">
      <div className="page-head"><h1>Me</h1></div>
      <section className="card" style={{ display: "grid", gap: 14, justifyItems: "center", textAlign: "center", padding: "30px 22px" }}>
        <Art name="money-home" size={150} />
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
    const coins = feed.data.filter((x) => x.coin);
    const bals = await Promise.all(coins.map((x) => coinBalance(x.coin!.id, w.address!).catch(() => 0n)));
    return coins.map((x, i) => ({ it: x, bal: bals[i] })).filter((x) => x.bal > 0n);
  }, [w.address, feed.data]);
  const [sheet, setSheet] = useState<"cash" | "address" | null>(null);
  const pk = loadPasskey();
  if (!w.address) return <Onboard />;

  const usdc = w.balances?.usdc ?? null;
  const mine = (feed.data ?? []).filter((x) => x.moment?.author === w.address);
  const toOpen = savedBids()
    .filter((b) => b.bidder === w.address)
    .map((b) => ({ b, c: feed.data?.find((x) => x.coin?.id === b.coin)?.coin }))
    .filter((x) => x.c && !x.c.state.settled);
  const worth = (holdings.data ?? []).reduce((s, h) => s + h.it.coin!.spot * h.bal, 0n);

  return (
    <main className="page">
      <div className="page-head">
        <h1>Me</h1>
        <button className="chip" style={{ border: 0, cursor: "pointer", height: 36 }} onClick={() => setSheet("address")}>
          <Avatar address={w.address} size={22} /> <span className="mono">{short(w.address, 4)}</span>
        </button>
      </div>

      <section className="money">
        <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>Juno balance · Stellar testnet</span>
        <div className="money-amt">
          {usdc === null ? (w.balances ? "0.00" : <span className="skeleton" style={{ display: "inline-block", width: 160, height: 48 }} />) : usd(toUnits(usdc))}
          <small>USDC</small>
        </div>
        <span className="money-sub mono">{w.balances ? `${Number(w.balances.xlm).toLocaleString("en-US", { maximumFractionDigits: 2 })} XLM for fees` : "…"}{worth > 0n ? ` · coins worth ${usd(worth)} USDC` : ""}</span>
        <div className="money-actions">
          <Link to="/app/send" className="btn btn-lime"><Icon d={I.gift} size={18} /> Send home</Link>
          <Link to="/app/kol" className="btn money-ghost"><Icon d={I.bsky} size={18} /> Tip</Link>
          <button className="btn money-ghost" onClick={() => setSheet("cash")}>Cash out</button>
        </div>
      </section>

      {toOpen.length > 0 && (
        <section className="card" style={{ display: "grid", gap: 10 }}>
          <h2 className="sec-h">Your sealed bids</h2>
          {toOpen.map(({ b, c }) => {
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

      <section className="card" style={{ display: "grid", gap: 10 }}>
        <h2 className="sec-h">Coins you hold</h2>
        {holdings.loading && !holdings.data ? (
          <Skeleton h={60} />
        ) : (holdings.data ?? []).length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>None yet. Bid in an opening or buy on a curve from <Link to="/app/trade">Trade</Link>.</p>
        ) : (
          holdings.data!.map(({ it, bal }) => (
            <Link key={it.coin!.id} to={`/app/coin/${it.coin!.id}`} className="holding">
              <b>${it.coin!.meta.slug}</b>
              <span className="muted ellipsis">{it.coin!.meta.title}</span>
              <span className="mono" style={{ textAlign: "right" }}>{String(bal)} · {usd(it.coin!.spot * bal)} USDC</span>
            </Link>
          ))
        )}
      </section>

      <section className="card" style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 className="sec-h">Your moments</h2>
          <Link to="/app/post" className="btn btn-ghost btn-sm"><Icon d={I.plus} size={16} /> New</Link>
        </div>
        {mine.length === 0 ? (
          <State art="dual-cam" title="Nothing posted yet" body="Record with both cameras; Haiku writes the words; the moment opens with sealed bids." />
        ) : (
          <div className="grid3">
            {mine.map((x) => (
              <Link key={x.moment!.id} to={x.coin ? `/app/coin/${x.coin.id}` : "/app/reels"} className="tile" aria-label={x.moment!.title}>
                <video src={`${mediaUrl(x.moment!)}#t=0.5`} poster={x.moment!.poster} muted playsInline preload="metadata" />
                <span>${x.coin?.meta.slug ?? x.moment!.ticker}</span>
              </Link>
            ))}
          </div>
        )}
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

      <button className="btn btn-ghost btn-sm" style={{ justifySelf: "center" }} onClick={() => confirm("Remove this wallet's key from this browser? Its testnet funds stay on chain but you lose access.") && w.forget()}>
        Remove wallet from this browser
      </button>

      <Sheet open={sheet === "cash"} onClose={() => setSheet(null)} title="Cash out">
        {w.keypair && <CashOut who={{ kind: "classic", keypair: w.keypair }} max={Number(usdc ?? 0)} />}
      </Sheet>
      <Sheet open={sheet === "address"} onClose={() => setSheet(null)} title="Your address">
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
