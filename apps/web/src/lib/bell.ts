import { useEffect, useRef, useState } from "react";
import { timelock, type windows } from "@zinuk/sdk";
import { Buffer } from "buffer";
import type { Keypair } from "@stellar/stellar-sdk";
import { api } from "./api";
import { bidFor, saveBid, type SavedBid } from "./data";

/** Hands a sealed bid to the server, locked until the bell. Comes back only when the server has named that very text. */
export async function handOver(kp: Keypair, bid: SavedBid, commitEnds: number): Promise<string> {
  const text = await timelock.lockBid({ amount: bid.amount, maxPrice: BigInt(bid.maxPrice), salt: Buffer.from(bid.salt, "hex") }, timelock.bellRound(commitEnds));
  const { kept } = await api.keepBid(kp, bid.coin, text);
  if (kept !== timelock.textHash(text)) throw new Error("The server holds another text than the one sent.");
  // Its hash stays with the bid: after a reload the page can still tell whether the server has it.
  saveBid({ ...(bidFor(bid.coin, bid.bidder) ?? bid), kept });
  return kept;
}

/** asking: not confirmed yet. kept: the server has it, the tab may close. alone: the server doesn't answer, so this tab has to open the bid. */
export type Keeping = "asking" | "kept" | "alone";
/**
 * Keeps a bid of yours in safe hands until the bell: hands it over once it is on
 * the chain, tries again while the server doesn't answer, and asks from time to
 * time whether it is still there. The browser opens the bid itself in any case,
 * as long as the tab is open.
 */
export function useKeeping(kp: Keypair | null, bid: SavedBid | null, on: boolean, win: ReturnType<typeof windows>): Keeping {
  const [state, setState] = useState<Keeping>("asking");
  const now = useRef(win);
  now.current = win;
  const { commitEnds } = win;
  useEffect(() => {
    if (!kp || !bid || !on) return;
    let off = false;
    let hash = bid.kept ?? null;
    void (async () => {
      while (!off && Date.now() / 1000 < timelock.bellTime(commitEnds) - 1) {
        let ok = true;
        try {
          if (!hash || (await api.keptBid(bid.coin, bid.bidder)).kept !== hash) hash = await handOver(kp, bid, commitEnds);
        } catch {
          ok = false;
        }
        if (off) return;
        setState(ok ? "kept" : "alone");
        // Close to the bell it asks often, a day before it now and then.
        await new Promise((r) => setTimeout(r, !ok ? 3000 : now.current.commitLeft < 180 ? 8000 : 60_000));
      }
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kp, bid?.salt, on, commitEnds]);
  return state;
}
