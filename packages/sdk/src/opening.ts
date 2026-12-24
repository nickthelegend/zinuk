/**
 * The sealed-bid opening, worked out from bids exactly as the coin contract's
 * `settle` does it: opened bids sorted by the most each would pay (earlier
 * commits win ties), filled until the coins run out, and everyone who got coins
 * pays the last filled bid's price. The apps draw the result from this, so the
 * picture and the contract can be checked against each other.
 */
import type { Bid } from "./coin.js";

export interface LadderRow {
  bidder: string;
  /** Place in the commit order, from 0. */
  index: number;
  amount: number;
  maxPrice: bigint;
  escrow: bigint;
  /** Where this bid sits on the coins line: `from` to `to` (past the supply when it missed out). */
  from: number;
  to: number;
  won: number;
  /** What the winner pays in total, at the one price. */
  pays: bigint;
  /** Escrow that comes back. */
  back: bigint;
  /** won in full, won in part, outbid. */
  result: "won" | "part" | "outbid";
}
export interface Ladder {
  rows: LadderRow[];
  /** The one price; 0 when nothing was sold. */
  price: bigint;
  sold: number;
  units: number;
  /** Coins asked for across the opened bids. */
  wanted: number;
  /** Bids still sealed (nothing is known about them but the escrow). */
  sealed: number;
}

/**
 * What comes back for a bid that never opened: all but 1%, rounded like the coin does it.
 * The bid's own `refund` says this only until it is claimed, then the coin sets it to 0.
 */
export const unopenedBack = (escrow: bigint) => escrow - (escrow * 100n) / 10_000n;

export function ladder(bids: Bid[], units: number): Ladder {
  const opened = bids.map((b, index) => ({ b, index })).filter((x) => x.b.revealed);
  opened.sort((x, y) => (x.b.max_price === y.b.max_price ? x.index - y.index : x.b.max_price > y.b.max_price ? -1 : 1));
  let left = units;
  let at = 0;
  let price = 0n;
  const takes = opened.map(({ b }) => {
    const take = Math.min(b.amount, left);
    if (take > 0) {
      price = b.max_price;
      left -= take;
    }
    return take;
  });
  const rows = opened.map(({ b, index }, i): LadderRow => {
    const won = takes[i]!;
    const pays = BigInt(won) * price;
    const row: LadderRow = {
      bidder: b.bidder, index, amount: b.amount, maxPrice: b.max_price, escrow: b.escrow,
      from: at, to: at + b.amount, won, pays, back: b.escrow - pays,
      result: won === 0 ? "outbid" : won < b.amount ? "part" : "won",
    };
    at = row.to;
    return row;
  });
  return { rows, price, sold: units - left, units, wanted: at, sealed: bids.length - opened.length };
}
