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

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Hands a sealed bid to the server, locked until the bell. Comes back only when the server has named that very text. */
async function handOver(kp: Keypair, bid: SavedBid, commitEnds: number) {
  const text = await timelock.lockBid({ amount: bid.amount, maxPrice: BigInt(bid.maxPrice), salt: Buffer.from(bid.salt, "hex") }, timelock.bellRound(commitEnds));
  const { kept, ready } = await api.keepBid(kp, bid.coin, text);
  if (kept !== timelock.textHash(text)) throw Object.assign(new Error("The server holds another text than the one sent."), { answered: true });
  // Its hash stays with the bid: after a reload the page can still tell whether the server has it.
  saveBid({ ...(bidFor(bid.coin, bid.bidder) ?? bid), kept });
  return { kept, ready };
}

/**
 * asking: not confirmed yet. kept: the server has it and could open it, the tab
 * may close. asleep: it doesn't answer. unable: it answers, but can't take the
 * bid, or drand is late. In the last two only this browser can open the bid.
 */
export type Keeping = "asking" | "kept" | "asleep" | "unable";
const failing = (e: unknown): Keeping => ((e as { answered?: boolean }).answered ? "unable" : "asleep");
/** What would happen to a bid sealed now. */
export const bellNow = (): Promise<Keeping> => api.bell().then((r) => (r.ready ? "kept" : "unable"), failing);
/**
 * Keeps a bid of yours in safe hands until the bell: hands it over once it is on
 * the chain, tries again after a refusal, and asks from time to time whether it
 * is still there. After the bell it is up to `openBid`.
 */
export function useKeeping(kp: Keypair | null, bid: SavedBid | null, on: boolean, { commitEnds }: Pick<ReturnType<typeof windows>, "commitEnds">): Keeping {
  const [state, setState] = useState<Keeping>("asking");
  useEffect(() => {
    if (!bid || !on) return;
    if (!kp) return setState("unable");
    let off = false, misses = 0;
    let hash = bid.kept ?? null;
    void (async () => {
      for (let left = Infinity; !off && (left = timelock.bellTime(commitEnds) - Date.now() / 1000) > 1; ) {
        const near = left < 180;
        try {
          let held = hash ? await api.keptBid(bid.coin, bid.bidder) : null;
          if (!held || held.kept !== hash) held = await handOver(kp, bid, commitEnds);
          hash = held.kept;
          if (off) return;
          misses = 0;
          setState(held.ready ? "kept" : "unable");
          // Near the bell it asks often, a day before it now and then.
          await wait(!held.ready ? 3000 : near ? 8000 : 60_000);
        } catch (e) {
          if (off) return;
          // One lost answer is not yet news. The second one is.
          if (++misses > 1) setState(failing(e));
          await wait(Math.min(1500 * 2 ** misses, near ? 12_000 : 60_000));
        }
      }
    })();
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
