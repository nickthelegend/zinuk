/** A launch as the chain has it: one read of the coin and its whole bid book, the names in it, and who paid what. */
import { useMemo, useState } from "react";
import { bidBook, coinNow, ladder, sampleAccount, type Bid, type CoinView } from "@zinuk/sdk";
import { price, short, usd } from "../lib/format";
import { useAsync } from "../lib/data";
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
            <span className="oresult-num"><b>{r.won ? `${r.won} coins` : "Under water"}</b><span>{r.won ? `for ${usd(r.pays, 4)} USDC` : "pays nothing"}</span></span>
            <span className="oresult-num back"><b>{usd(r.back, 4)}</b><span>USDC back</span></span>
          </li>
        ))}
        {unopened.map((b) => (
          <li key={b.bidder} className="outbid">
            <KitAvatar address={b.bidder} size={36} />
            <span className="oresult-who"><b>{nameOf(b.bidder, me)}</b><span>never opened</span></span>
            <span className="oresult-num"><b>No coins</b><span>1% of escrow lost</span></span>
            <span className="oresult-num back"><b>{usd(b.refund, 4)}</b><span>USDC back</span></span>
          </li>
        ))}
      </ol>
    </div>
  );
}
