/**
 * What stands in the lists (Launches, Trade, Feed, the landing): coins that our
 * own accounts launched, and posts that don't wait. A stranger's clip or words
 * wait until somebody at Zinuk has looked at them. Their own page shows them to
 * anyone with the link, and the browser that posted them lists them.
 */
import type { FeedEntry, StoredMoment } from "@zinuk/sdk";

const POSTED = "zinuk.posted.v1";
/** The posts made in this browser, and their coins. */
export const postedHere = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(POSTED) ?? "[]") as string[];
  } catch {
    return [];
  }
};
export const notePosted = (id: string) => localStorage.setItem(POSTED, JSON.stringify([id, ...postedHere()].slice(0, 200)));

export function isListed({ coin, moment, sample }: Pick<FeedEntry<StoredMoment>, "moment" | "sample"> & { coin: { id: string } | null }, posted: string[]): boolean {
  if (coin && (sample || posted.includes(coin.id))) return true;
  // A coin only borrows a post that isn't linked to it: anybody can launch one with the same clip and any name.
  if (!moment || moment.coin !== (coin?.id ?? null)) return false;
  return !moment.waiting || posted.includes(moment.id);
}
