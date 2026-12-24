/** A launch as the chain has it: one read of the coin and its whole bid book, the names in it, and who paid what. */
import { useMemo, useState } from "react";
import { bidBook, coinNow, fromYou, ladder, sampleAccount, unopenedBack, type Bid, type CoinView } from "@zinuk/sdk";
import { pricesApart, short, usd } from "../lib/format";
import { useAsync } from "../lib/data";
import { tooLate } from "../pond/view";
import { KitAvatar } from "./kit";
import "./opening.css";

/** A coin and its whole bid book, read together: every 3 s during the opening, every 12 s after. */
export function useOpening(id: string) {
  const [settled, setSettled] = useState(false);
  const r = useAsync(async () => {
    const view = await coinNow(id);
    const bids = await bidBook(view);
    setSettled(view.state.settled);
    return { view, bids };
  }, [id], settled ? 12_000 : 3_000);
  return r;
}

export const nameOf = (address: string, me?: string | null) => (address === me ? "You" : (sampleAccount(address)?.name ?? short(address, 4)));

/** Who asked for what, who won, what comes back. */
export function OpeningResult({ view, bids, me }: { view: Pick<CoinView, "state" | "config">; bids: Bid[]; me?: string | null }) {
  const l = useMemo(() => ladder(bids, view.config.auction_units), [bids, view.config.auction_units]);
  if (!l.rows.length) return null;
  const unopened = bids.filter((b) => !b.revealed);
  const price = pricesApart([l.price, ...l.rows.map((r) => r.maxPrice)]);
  return (
    <div className="oresult">
      <ol>
        {l.rows.map((r) => (
          <li key={r.bidder} className={`${r.result}${r.bidder === me ? " me" : ""}`}>
            <KitAvatar address={r.bidder} size={36} />
            <span className="oresult-who">
              <b>{nameOf(r.bidder, me)}{sampleAccount(r.bidder) && <em className="sample">Sample</em>}</b>
              <span>{r.amount} coins, up to {price(r.maxPrice)}</span>
            </span>
            <span className="oresult-num"><b>{r.won ? `${r.won} coins` : "Under water"}</b><span>{r.won ? `for ${usd(r.pays, 4)} USDC` : tooLate(r, l) ? "same price, but later" : "pays nothing"}</span></span>
            <span className="oresult-num back"><b>{usd(r.back, 4)}</b><span>USDC back</span></span>
          </li>
        ))}
        {unopened.map((b) => (
          <li key={b.bidder} className="outbid">
            <KitAvatar address={b.bidder} size={36} />
            <span className="oresult-who"><b>{nameOf(b.bidder, me)}</b><span>never opened</span></span>
            <span className="oresult-num"><b>No coins</b><span>1% of escrow lost</span></span>
            <span className="oresult-num back"><b>{usd(unopenedBack(b.escrow), 4)}</b><span>USDC back</span></span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The bot that bid before you: what it would have made from you where coins go
 * to whoever is fastest, and here. Worked out from both bids on this coin's own
 * curve, and marked as such. Nothing to show when it would have made nothing.
 */
export function FirstBot({ view, bids, me }: { view: Pick<CoinView, "config">; bids: Bid[]; me: string }) {
  const [how, setHow] = useState(false);
  const rows = ladder(bids, view.config.auction_units).rows;
  const you = rows.find((r) => r.bidder === me);
  const bot = rows.filter((r) => sampleAccount(r.bidder)).sort((a, b) => a.index - b.index)[0];
  if (!you || !bot || bot.index > you.index) return null;
  const { gain, share, ...got } = fromYou(view.config, bot, you);
  if (!gain) return null;
  return (
    <div className="firstbot">
      <KitAvatar address={bot.bidder} size={36} />
      <b className="firstbot-who">Our bot bid first. Its profit from you:</b>
      <button type="button" className="firstbot-how" aria-expanded={how} onClick={() => setHow(!how)}>Calculated</button>
      <dl>
        <div><dt>Normal launchpad</dt><dd>{usd(gain, 3)} <small>USDC</small></dd></div>
        <div><dt>Here</dt><dd>0</dd></div>
      </dl>
      {how && <p>It buys {got.bot} coins, you {got.you}, and it sells at once: the same two bids on this coin's curve, 1% fee each way. That's {share < 0.01 ? "under 1" : Math.round(share * 100)}% of what you'd pay there.</p>}
    </div>
  );
}
