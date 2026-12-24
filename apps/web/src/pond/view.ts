/** From what the chain says to what the pond shows. Nothing is added: a bud that isn't on the chain yet is marked as yours. */
import { ladder, type Bid, type CoinView, type Ladder, type LadderRow } from "@zinuk/sdk";
import type { BudView, PondView } from "./engine";

export interface Mine {
  /** The bid being drawn, or the one just sent. */
  price: bigint;
  amount: number;
  state: "draft" | "sending" | "sealed";
}
export function pondView(c: Pick<CoinView, "config" | "state">, bids: Bid[], me: string | null, name: (address: string) => string, mine: Mine | null): PondView {
  const buds = bids.map((b): BudView => {
    const own = b.bidder === me;
    return {
      id: b.bidder,
      name: name(b.bidder),
      me: own,
      state: b.revealed ? "opened" : "sealed",
      price: b.revealed ? b.max_price : own && mine ? mine.price : null,
      amount: b.revealed ? b.amount : own && mine ? mine.amount : null,
    };
  });
  if (mine && !c.state.settled && !buds.some((b) => b.me)) {
    buds.push({ id: me ?? "me", name: "You", me: true, state: mine.state, price: mine.price, amount: mine.amount });
  }
  return { base: c.config.base_price, units: c.config.auction_units, settled: c.state.settled, buds, ladder: ladder(bids, c.config.auction_units) };
}
/** Bid exactly the one price and won nothing: of equal bids the coin serves the earlier one first. */
export const tooLate = (r: LadderRow, l: Ladder) => !r.won && l.sold > 0 && r.maxPrice === l.price;
