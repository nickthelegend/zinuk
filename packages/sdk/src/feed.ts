/** Joining what Zinuk's API stores (clips and words) to the coins on chain. Both apps use this. */
import type { CoinView } from "./coin.js";
import { coinKind, sampleAccount, type CoinKind } from "./labels.js";
import { bytesToHex } from "./bytes.js";

export interface StoredMoment {
  id: string;
  mediaHash: string;
  coin: string | null;
  author: string;
  ticker: string;
  /** Nobody at Zinuk has looked at it yet. */
  waiting?: boolean;
}

/** A coin's moment: the one linked to it, else one with the same media (a practice opening borrows a sample's clip). A post that still waits lends its words last. */
export function momentFor<M extends StoredMoment>(list: M[], coin: string, mediaHash: string): M | null {
  const same = list.filter((m) => m.mediaHash === mediaHash);
  return list.find((m) => m.coin === coin) ?? same.find((m) => !m.waiting) ?? same[0] ?? null;
}

/** What a coin is on this copy of Zinuk. A moment that belongs to another coin was only borrowed for its clip. */
export function kindOf(coin: Pick<CoinView, "id" | "meta">, moment: StoredMoment | null): CoinKind {
  const kind = coinKind(coin.meta);
  return kind === "moment" && moment?.coin && moment.coin !== coin.id ? "copy" : kind;
}

export interface FeedEntry<M> {
  moment: M | null;
  coin: CoinView | null;
  kind: CoinKind;
  /** Posted by an account Zinuk runs. */
  sample: boolean;
}

/** Every coin with its moment, newest first as given, then moments that have no coin yet. */
export function joinFeed<M extends StoredMoment>(moments: M[], coins: CoinView[]): FeedEntry<M>[] {
  const shown = new Set<string>();
  const out: FeedEntry<M>[] = coins.map((coin) => {
    const moment = momentFor(moments, coin.id, bytesToHex(coin.meta.media_hash));
    if (moment) shown.add(moment.id);
    return { moment, coin, kind: kindOf(coin, moment), sample: !!sampleAccount(coin.state.creator) };
  });
  for (const moment of moments) {
    if (shown.has(moment.id) || moment.coin) continue;
    out.push({ moment, coin: null, kind: coinKind({ slug: moment.ticker, media_hash: moment.mediaHash }), sample: !!sampleAccount(moment.author) });
  }
  return out;
}
