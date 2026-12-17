import type { AuctionSnapshot, Coin, TxStep } from "./api";
import { juno } from "./api";

/**
 * What a bidder can still do once the opening auction is over. On Stellar the
 * coins reach every winner at settlement; what is left to claim is the
 * escrow a bid did not spend (`claim` on the coin contract).
 */
export const LIFECYCLE_METHODS = ["claim_refund"] as const;
export type LifecycleMethod = (typeof LIFECYCLE_METHODS)[number];
export type Eligibility = { eligible: boolean; reason: string };
const gate = (reason: string): Eligibility => ({ eligible: !reason, reason });

/** Eligibility is read from the coin contract's own bid record, never a local marker. */
export function lifecycleOptions(s: AuctionSnapshot): Record<LifecycleMethod, Eligibility> {
  const connected = s.accountId ? "" : "Sign in to continue.";
  const mine = s.mine;
  return {
    claim_refund: gate(
      !s.settled
        ? "Refunds open after the auction settles."
        : connected || (!mine ? "This account did not bid in this auction." : mine.claimed || mine.refund === 0n ? "No unclaimed auction refund for this account." : ""),
    ),
  };
}

export function buildLifecycle(coin: Coin, snapshot: AuctionSnapshot, method: LifecycleMethod): TxStep {
  const allowed = lifecycleOptions(snapshot)[method];
  if (!allowed.eligible) throw Error(allowed.reason || "Unknown lifecycle action.");
  return juno.buildRefund(coin, snapshot.accountId!, Number(snapshot.mine!.refund) / 1e7);
}
