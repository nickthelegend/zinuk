/** The network cost of a contract call, shown after simulation and before the wallet signs. */
import { useEffect, useRef } from "react";
import { feeText, type NetworkFee } from "@zinuk/sdk";
import { AnimatePresence, m } from "./motion";
import { Sheet } from "./ui";

export function FeeSheet({ fee, onAnswer }: { fee: NetworkFee | null; onAnswer: (ok: boolean) => void }) {
  // Escape answers this sheet only, not the one it may be sitting on.
  const answer = useRef(onAnswer);
  answer.current = onAnswer;
  useEffect(() => {
    if (!fee) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      answer.current(false);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [fee]);
  return (
    <Sheet open={!!fee} onClose={() => onAnswer(false)} title={fee?.again ? "Others were quicker. Sign once more." : "Network cost"}>
      {fee && (
        <div className="fee-ask">
          <div className="fee-now">
            <div className="bigprice">{feeText(fee.simulated).replace(" XLM", "")} <small>XLM</small></div>
            <span className="muted">At most {feeText(fee.most).replace(" XLM", "")}</span>
          </div>
          <div className="fee-act">
            <button className="btn btn-ghost btn-huge" onClick={() => onAnswer(false)}>Cancel</button>
            <button className="btn btn-lime btn-huge" autoFocus onClick={() => onAnswer(true)}>Approve</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export function FeeLine({ text }: { text: string | null }) {
  return (
    <div className="fee-line" role="status">
      <AnimatePresence>
        {text && (
          <m.span key={text} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.18 } }} exit={{ opacity: 0, transition: { duration: 0.16 } }}>{text}</m.span>
        )}
      </AnimatePresence>
    </div>
  );
}
