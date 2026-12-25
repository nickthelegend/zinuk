/**
 * Two roads to an open bid. The server holds it locked until the bell and opens
 * it then, so the tab may close. This browser opens it as well, as long as it is
 * there. Whoever comes second finds it open, and that is all.
 */
import { useEffect, useState } from "react";
import { bidOf, revealBid, timelock, type Signer, type windows } from "@zinuk/sdk";
import { Buffer } from "buffer";
import type { Keypair } from "@stellar/stellar-sdk";
import { api } from "./api";
import { bidFor, saveBid, type SavedBid } from "./data";
import { answered, keepIt, type Keeping } from "./keeping";

export type { Keeping };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What would happen to a bid sealed now. */
export const bellNow = (): Promise<Keeping> => api.bell().then((r) => (r.ready ? "kept" : "unable"), (e) => (answered(e) ? "unable" : "asleep"));
/**
 * Keeps a bid of yours in safe hands until the bell: hands it over once it is on
 * the chain, and asks from time to time whether it is still there (`keepIt`).
 * After the bell it is up to `openBid`.
 */
export function useKeeping(kp: Keypair | null, bid: SavedBid | null, on: boolean, { commitEnds }: Pick<ReturnType<typeof windows>, "commitEnds">): Keeping {
  const [state, setState] = useState<Keeping>("asking");
  useEffect(() => {
    if (!bid || !on) return;
    if (!kp) return setState("unable");
    // What was true for another bid says nothing about this one.
    setState("asking");
    let off = false;
    /** What this browser remembers of this very bid. Another bid of the same wallet has another salt. */
    const mine = () => { const b = bidFor(bid.coin, bid.bidder); return b?.salt === bid.salt ? b : null; };
    void keepIt({
      lock: async () => {
        const text = await timelock.lockBid({ amount: bid.amount, maxPrice: BigInt(bid.maxPrice), salt: Buffer.from(bid.salt, "hex") }, timelock.bellRound(commitEnds)), hash = timelock.textHash(text), b = mine();
        if (b) saveBid({ ...b, kept: hash });
        return { text, hash };
      },
      send: (text) => api.keepBid(kp, bid.coin, text),
      ask: () => api.keptBid(bid.coin, bid.bidder),
      left: () => timelock.bellTime(commitEnds) - Date.now() / 1000,
      wait, say: setState, off: () => off,
    }, mine()?.kept ?? null);
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kp, bid?.salt, on, commitEnds]);
  return state;
}

/**
 * Opens a bid from this browser, unless the server is at it already: then it
 * waits for the server first, so nobody pays for a call the coin refuses. `null`
 * means that somebody else opened it, which is just as good.
 */
export async function openBid(signer: Signer, b: SavedBid): Promise<string | null> {
  const open = () => bidOf(b.coin, b.bidder).then((x) => !!x?.revealed, () => false);
  const { yours } = await api.mayOpen(b.coin, b.bidder).catch(() => ({ yours: true }));
  for (let i = 0; !yours && i < 10; i++) {
    if (await open()) return null;
    await wait(2500);
  }
  try {
    return (await revealBid(signer, b.coin, b.bidder, b.amount, BigInt(b.maxPrice), Buffer.from(b.salt, "hex"), 40_000)).txHash;
  } catch (e) {
    if (await open()) return null;
    throw e;
  }
}
