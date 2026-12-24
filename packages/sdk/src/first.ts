/**
 * The bot that is first. Where coins are sold along a curve in the order of
 * arrival, whoever is fastest buys at the bottom, everybody after pays more, and
 * the fast one sells into that. `fromYou` works out what that would have been,
 * from two bids of a sealed launch and the coin's own curve. It is a
 * calculation, no trade: in the launch itself all winners pay one price, so
 * being first is worth nothing.
 */
import { buyTotal, rangeCost, redeemPayout, sellPayout, spot } from "./curve.js";
import type { CoinView } from "./coin.js";

interface Ask {
  amount: number;
  maxPrice: bigint;
}
export interface Taken {
  /** Coins the bot gets, and then you, each only up to their own top price. */
  bot: number;
  you: number;
  /** What the bot is left with after it sold everything right behind you, 1% fee on both of its trades. Never below 0. */
  gain: bigint;
  /** That gain as a part of what you pay there, along the curve and with the fee. 0 when you get nothing. */
  share: number;
}
export function fromYou(c: Pick<CoinView["config"], "base_price" | "curve_units">, first: Ask, then: Ask): Taken {
  const supply = BigInt(c.curve_units);
  const cost = (from: number, n: number, up: boolean) => (n > 0 ? rangeCost(c.base_price, supply, BigInt(from), BigInt(n), up)! : 0n);
  /** Coins somebody gets from `from` on, before the next one costs more than they said. */
  const take = (from: number, { amount, maxPrice }: Ask) => {
    let n = 0;
    while (n < amount && from + n < c.curve_units && cost(from + n, 1, true) <= maxPrice) n++;
    return n;
  };
  const bot = take(0, first), you = take(bot, then);
  const paid = cost(0, bot, true), got = cost(you, bot, false), yours = cost(bot, you, true);
  const left = got - got / 100n - paid - paid / 100n, gain = you > 0 && left > 0n ? left : 0n;
  return { bot, you, gain, share: you > 0 ? Number(gain) / Number(yours + yours / 100n) : 0 };
}

type Priced = Pick<CoinView, "config" | "state">;
const curveOf = ({ config, state }: Priced) => [BigInt(state.curve_base), BigInt(config.curve_units), BigInt(state.curve_sold)] as const;
/** What one coin costs when you buy `coins` now, with everything in it: the curve, the part for the floor, the fee. */
export function buyEach(c: Priced, coins = 1): bigint {
  const n = BigInt(coins);
  const q = buyTotal(...curveOf(c), n, BigInt(c.state.floor_vault), BigInt(c.state.supply));
  return q ? (q.total + n - 1n) / n : spot(...curveOf(c));
}
/** What one coin brings when you sell `coins` now: over the curve or from the floor, whichever pays more. */
export function sellEach(c: Priced, coins = 1): bigint {
  const n = BigInt(coins), vault = BigInt(c.state.floor_vault), out = BigInt(c.state.supply);
  const curve = sellPayout(...curveOf(c), n, vault, out)?.payout ?? 0n, floor = n <= out ? redeemPayout(vault, out, n) : 0n;
  return (curve > floor ? curve : floor) / n;
}
