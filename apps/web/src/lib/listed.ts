/**
 * What stands in the lists (Launches, Trade, Feed, the landing). A clip that a
 * stranger uploaded waits until somebody at Zinuk has looked at it. Its own
 * page shows it to anyone with the link, and the browser that posted it lists it.
 */
import type { FeedEntry, StoredMoment } from "@zinuk/sdk";

const POSTED = "zinuk.posted.v1";
/** The ids of the posts made in this browser. */
export const postedHere = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(POSTED) ?? "[]") as string[];
  } catch {
    return [];
  }
};
export const notePosted = (id: string) => localStorage.setItem(POSTED, JSON.stringify([id, ...postedHere()].slice(0, 200)));

export function isListed(x: Pick<FeedEntry<StoredMoment & { waiting?: boolean }>, "moment" | "kind" | "sample">, posted: string[]): boolean {
  if (x.moment) return !x.moment.waiting || posted.includes(x.moment.id);
  // A launch that this copy of Zinuk has no post of: made somewhere else, or taken down. Ours are known by their accounts.
  return x.sample || x.kind !== "moment";
}
