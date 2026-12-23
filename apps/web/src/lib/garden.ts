/** Which plant stands in the garden for a launch, from what the chain says about it. */
import type { ArtName } from "../components/ui";

export type Kind = "won" | "sunk" | "ask" | "bud" | "grown";
export interface Plant { kind: Kind; art: ArtName; says: string; worth: bigint; held: bigint; rank: number }
const GROWN = ["plant-bell", "plant-fern", "plant-moonlily", "plant-mushroom", "plant-orchid", "plant-reed"] as const;
/** The same coin always grows the same plant. */
export const speciesOf = (id: string): ArtName => GROWN[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % GROWN.length]!;
const money = (v: bigint) => `${(Number(v) / 1e7).toFixed(2)} USDC`;

export function plantOf(l: {
  id: string; settled: boolean; held: bigint; spot: bigint; bid: boolean; revealing: boolean;
  /** How the bid ended, once it is read. */
  end?: { allocated: number; refund: bigint; claimed: boolean };
}): Plant | null {
  if (!l.settled) {
    if (!l.bid) return null;
    return l.revealing ? { kind: "ask", art: "bud-closed", says: "Open it", worth: 0n, held: 0n, rank: 1 } : { kind: "bud", art: "bud-closed", says: "Sealed", worth: 0n, held: 0n, rank: 3 };
  }
  if (l.end && !l.end.claimed) {
    if (l.end.allocated > 0) return { kind: "won", art: "bud-bloom", says: `Collect ${l.end.allocated}`, worth: 0n, held: 0n, rank: 0 };
    if (l.end.refund > 0n) return { kind: "sunk", art: "bud-under", says: "Take it back", worth: 0n, held: 0n, rank: 2 };
  }
  if (l.held > 0n) return { kind: "grown", art: speciesOf(l.id), says: money(l.spot * l.held), worth: l.spot * l.held, held: l.held, rank: 4 };
  return null;
}
