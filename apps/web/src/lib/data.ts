import { useCallback, useEffect, useRef, useState } from "react";
import { addSampleAccounts, allCoins, coinViews, joinFeed, type FeedEntry } from "@juno/sdk";
import { api, type House, type Moment } from "./api";

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], every?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const ref = useRef(fn);
  ref.current = fn;
  const run = useCallback(async () => {
    try {
      const d = await ref.current();
      setData(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    setLoading(true);
    void run();
    if (!every) return;
    const t = setInterval(() => void run(), every);
    return () => clearInterval(t);
  }, [run, every]);
  return { data, error, loading, reload: run };
}

export type FeedItem = FeedEntry<Moment>;

/** Every coin the factory launched, with its moment from the API. The chain is the list; the API only adds clips and words. */
export async function loadFeed(): Promise<FeedItem[]> {
  const [moments, launched] = await Promise.all([api.moments().catch(() => [] as Moment[]), allCoins(), loadHouse()]);
  const views = await coinViews(launched.map((l) => l.coin));
  return joinFeed(moments, launched.flatMap((l) => views.get(l.coin) ?? []));
}
/** What the feed shows first: people's moments and Juno's samples, without practice openings and test coins. */
export const isPost = (x: FeedItem) => x.kind === "moment";
/** One post per clip, so a sample clip that several wallets posted shows once: yours first, then Juno's own. Every coin stays on Trade. */
export function onePerClip(posts: FeedItem[], me?: string | null): FeedItem[] {
  const rank = (x: FeedItem) => (me && x.moment?.author === me ? 2 : x.sample ? 1 : 0);
  const best = new Map<string, FeedItem>();
  for (const x of posts) {
    const clip = x.moment?.mediaHash;
    if (clip && (!best.has(clip) || rank(x) > rank(best.get(clip)!))) best.set(clip, x);
  }
  return posts.filter((x) => !x.moment || best.get(x.moment.mediaHash) === x);
}

/** The local API's sample bidders, so their addresses are labelled wherever they show. */
let house: Promise<House | null> | null = null;
export function loadHouse(): Promise<House | null> {
  house ??= api.house().then((h) => {
    addSampleAccounts(h.accounts);
    return h;
  }).catch(() => {
    house = null;
    return null;
  });
  return house;
}

/** Sealed bids are only revealable with their salt, so it lives here until the reveal. */
export interface SavedBid {
  coin: string;
  bidder: string;
  amount: number;
  maxPrice: string;
  salt: string;
  escrow: string;
  at: number;
}
const BIDS = "juno.bids.v1";
export const savedBids = (): SavedBid[] => {
  try {
    return JSON.parse(localStorage.getItem(BIDS) ?? "[]");
  } catch {
    return [];
  }
};
export const saveBid = (b: SavedBid) => localStorage.setItem(BIDS, JSON.stringify([...savedBids().filter((x) => !(x.coin === b.coin && x.bidder === b.bidder)), b]));
export const bidFor = (coin: string, bidder: string) => savedBids().find((b) => b.coin === coin && b.bidder === bidder) ?? null;
