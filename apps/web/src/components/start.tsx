/**
 * "Start an opening": one tap makes a wallet if there isn't one, asks the API
 * to launch a practice coin on testnet, and goes to it. The wallet and the
 * launch run side by side, so the bidding window isn't spent waiting.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { isPost, loadFeed } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { ErrorBox, Spinner } from "./ui";

export function StartOpening({ label = "Start an opening", moment, className = "btn btn-lime btn-huge" }: { label?: string; moment?: string; className?: string }) {
  const nav = useNavigate();
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setErr(null);
    if (!w.address && !w.creating) void w.create();
    try {
      let id = moment;
      if (!id) {
        const pool = (await loadFeed()).filter((x) => isPost(x) && x.sample && x.moment);
        id = pool[Math.floor(Math.random() * pool.length)]?.moment?.id;
        if (!id) throw new Error("No sample moment to open. Check that Juno's API is running.");
      }
      const r = await api.openPractice(id);
      nav(`/app/coin/${r.coin}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={go}>{busy ? <Spinner label="Launching a coin on testnet…" /> : label}</button>
      <ErrorBox error={err} />
    </>
  );
}
