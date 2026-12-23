/**
 * One tap makes a wallet if there isn't one, asks the API
 * to launch a practice coin on testnet, and goes to it. The wallet and the
 * launch run side by side, so the bidding window isn't spent waiting.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { isPost, loadFeed } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { ErrorBox, Spinner } from "./ui";

export function StartOpening({ label = "Start a practice launch", moment, className = "btn btn-lime btn-huge", onBusy }: { label?: string; moment?: string; className?: string; onBusy?: (busy: boolean) => void }) {
  const nav = useNavigate();
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  /** Opens a practice launch. When every sample bidder is in one already, waits its turn and says how long. */
  async function open(id: string, here: () => boolean) {
    for (;;) {
      try {
        return await api.openPractice(id);
      } catch (e) {
        const secs = (e as { wait?: number }).wait;
        if (!secs) throw e;
        for (let s = secs; s > 0 && here(); s--) {
          setWait(s);
          await new Promise((r) => setTimeout(r, 1000));
        }
        setWait(0);
        if (!here()) return null;
      }
    }
  }
  async function go() {
    // Somebody who has gone to another page by then stays there.
    const from = window.location.pathname;
    const here = () => window.location.pathname === from;
    setBusy(true);
    onBusy?.(true);
    setErr(null);
    if (!w.address && !w.creating) void w.create();
    try {
      let id = moment;
      if (!id) {
        const pool = (await loadFeed()).filter((x) => isPost(x) && x.sample && x.moment);
        id = pool[Math.floor(Math.random() * pool.length)]?.moment?.id;
        if (!id) throw new Error("No sample moment to open. Check that the API is running.");
      }
      const r = await open(id, here);
      if (r && here()) nav(`/app/coin/${r.coin}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    } finally {
      onBusy?.(false);
    }
  }
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={go}>{busy ? <Spinner label={wait ? `Next one in ${wait} s` : "Launching a coin on testnet…"} /> : label}</button>
      <ErrorBox error={err} />
    </>
  );
}
