import { useCallback, useEffect, useRef, useState } from "react";
import { addSampleAccounts, allCoins, coinViews, joinFeed, type FeedEntry } from "@zinuk/sdk";
import { api, type House, type Moment } from "./api";
import { isListed, postedHere } from "./listed";
import { isSilent, setWaiting } from "./quiet";

/**
 * Reads something, and reads it again `every` so often. While testnet doesn't
 * answer it keeps asking and stays `loading` (or keeps what it had): an answer
 * that never came is no error, and doesn't mean that there is nothing.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], every?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const ref = useRef(fn);
  ref.current = fn;
  const me = useRef({ on: false, running: 0, again: 0 }).current;
  const run = useCallback(async () => {
    me.running++;
    let quiet = false;
    try {
      const d = await ref.current();
      if (!me.on) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (!me.on) return;
      const { message } = e as Error;
      quiet = isSilent(message);
      setError(quiet ? null : message);
    } finally {
      me.running--;
    }
    setWaiting(me, quiet);
    if (!quiet) return setLoading(false);
    clearTimeout(me.again);
    if (!every) me.again = window.setTimeout(() => void run(), 8000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    me.on = true;
    setLoading(true);
    void run();
    // A slow answer is waited for: asking on top of it only makes it slower.
    const t = every ? setInterval(() => me.running || void run(), every) : 0;
    return () => {
      me.on = false;
      clearInterval(t);
      clearTimeout(me.again);
      setWaiting(me, false);
    };
  }, [run, every, me]);
  return { data, error, loading, reload: run };
}

export type FeedItem = FeedEntry<Moment>;

/** Every coin the factory launched, with its moment from the API. The chain is the list; the API only adds clips and words. */
export async function loadAll(): Promise<FeedItem[]> {
  const [moments, launched] = await Promise.all([api.moments().catch(() => [] as Moment[]), allCoins(), loadHouse()]);
  const views = await coinViews(launched.map((l) => l.coin));
  return joinFeed(moments, launched.flatMap((l) => views.get(l.coin) ?? []));
}
/** The same for a list: without strangers' clips that nobody has looked at yet. `asked` is the post a link named. */
export async function loadFeed(asked?: string | null): Promise<FeedItem[]> {
  const mine = [...postedHere(), ...(asked ? [asked] : [])];
  return (await loadAll()).filter((x) => isListed(x, mine));
}
/** What the feed shows first: people's moments and Zinuk's samples, without practice openings and test coins. */
export const isPost = (x: FeedItem) => x.kind === "moment";
/** One post per clip, so a sample clip that several wallets posted shows once: yours first, then Zinuk's own. Every coin stays on Trade. */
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
  /** The hash of its locked text, written down before the text goes to the server: after a reload the page can ask whether it arrived. */
  kept?: string;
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
