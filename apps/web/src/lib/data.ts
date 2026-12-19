import { useCallback, useEffect, useRef, useState } from "react";
import { coinView, recentCoins, type CoinView } from "@juno/sdk";
import { api, type Moment } from "./api";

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

export interface FeedItem {
  moment: Moment | null;
  coin: CoinView | null;
}

/** Moments from the API joined with their coins on chain, plus coins launched without a stored clip. */
export async function loadFeed(): Promise<FeedItem[]> {
  const [moments, launched] = await Promise.all([api.moments().catch(() => [] as Moment[]), recentCoins(30)]);
  const views = await Promise.all(launched.map((l) => coinView(l.coin).catch(() => null)));
  const byHash = new Map(views.filter(Boolean).map((v) => [Buffer.from(v!.meta.media_hash).toString("hex"), v!]));
  // A moment linked to its coin shows that coin only. An unlinked moment may take the
  // coin with its media hash, unless another moment already has it (many test coins
  // share one TEST FILE hash, and a coin is listed once).
  const used = new Set<string>(moments.flatMap((m) => (m.coin ? [m.coin] : [])));
  const items: FeedItem[] = moments.map((m) => {
    const byMedia = byHash.get(m.mediaHash);
    const c = m.coin ? (views.find((v) => v?.id === m.coin) ?? null) : byMedia && !used.has(byMedia.id) ? byMedia : null;
    if (c) used.add(c.id);
    return { moment: m, coin: c };
  });
  for (const v of views) if (v && !used.has(v.id)) items.push({ moment: null, coin: v });
  return items;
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
