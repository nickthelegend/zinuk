/**
 * Tip any Bluesky account. Tips wait in the Kol contract under the account's
 * DID; the author claims by posting `juno:<address>`, which the contract
 * verifies (PLC log, signed repo commit, Merkle path) on chain.
 */
import { useState } from "react";
import { atproto, tipBluesky, toUnits } from "@juno/sdk";
const claimText = atproto.claimText;
import { Art, ErrorBox, I, Icon, Spinner, Tx } from "../components/ui";
import { AmountWell, GetUsdc, MoneyFrame, QuickChips, UiArtImg } from "../components/kit";
import { api } from "../lib/api";
import { usd, short } from "../lib/format";
import { useAsync } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { Landed } from "../components/motion";

type Prof = Awaited<ReturnType<typeof api.kolProfile>>;

export default function Kol() {
  const w = useWallet();
  const [tab, setTab] = useState<"tip" | "claim">("tip");
  const [handle, setHandle] = useState("");
  const [prof, setProf] = useState<Prof | null>(null);
  const [amount, setAmount] = useState("2");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [post, setPost] = useState("");
  const [claimed, setClaimed] = useState<Awaited<ReturnType<typeof api.kolClaim>> | null>(null);
  const [copied, setCopied] = useState(false);

  /** A real account with tips waiting, so there is something to look at before you type a handle. */
  const known = useAsync(() => api.kolProfile("bsky.app"), [], 60_000);

  async function lookup(name = handle) {
    setErr(null);
    setProf(null);
    setTx(null);
    setBusy("Looking up…");
    try {
      setProf(await api.kolProfile(name.trim().replace(/^@/, "")));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function sendTip() {
    if (!w.signer || !prof) return;
    setErr(null);
    setBusy("Sending the tip…");
    try {
      const r = await tipBluesky(w.signer, prof.did, toUnits(amount), `https://bsky.app/profile/${prof.handle}`);
      setTx(r.txHash);
      setProf(await api.kolProfile(prof.handle));
      void w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function claim() {
    if (!w.address) return;
    setErr(null);
    setBusy("Checking your post on chain…");
    try {
      setClaimed(await api.kolClaim(post.trim(), w.address));
      void w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const pendingTotal = prof ? prof.pending.reduce((s, t) => s + BigInt(t.amount), 0n) : 0n;

  const makeWallet = (
    <button className="btn btn-ink btn-huge btn-block" disabled={!!w.creating} onClick={() => void w.create()}>
      {w.creating ? <Spinner label={w.creating} /> : <span className="lime">Make a wallet</span>}
    </button>
  );

  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Bluesky tips</h1>
        <div className="seg on-sage" role="group" aria-label="Mode">
          <button aria-pressed={tab === "tip"} onClick={() => setTab("tip")}>Tip</button>
          <button aria-pressed={tab === "claim"} onClick={() => setTab("claim")}>Claim</button>
        </div>
      </div>

      <div className="kol-grid">
        {tab === "tip" ? (
          <MoneyFrame title="Tip any account" right={<span className="chip chip-ink"><span className="dot" /> testnet</span>}>
            <form className="find" onSubmit={(e) => { e.preventDefault(); void lookup(); }}>
              <input className="input" placeholder="@handle.bsky.social" value={handle} onChange={(e) => setHandle(e.target.value)} aria-label="Bluesky handle" autoCapitalize="none" autoCorrect="off" />
              <button className="btn btn-ink" disabled={!handle.trim() || !!busy}>Find</button>
            </form>
            {prof && (
              <div className="found">
                {prof.avatar ? <img src={prof.avatar} width={56} height={56} alt="" /> : <Icon d={I.bsky} size={32} />}
                <div>
                  <b className="ellipsis">{prof.displayName || prof.handle}</b>
                  <span className={prof.bound ? "pos" : "muted"}>{prof.bound ? `Claims to ${short(prof.bound, 4)}` : `${usd(pendingTotal)} USDC waiting`}</span>
                </div>
              </div>
            )}
            <AmountWell label="Tip amount in USDC" value={amount} onChange={setAmount} unit="USDC" sub={w.balances ? `You have ${usd(toUnits(w.balances.usdc || "0"))}` : undefined} />
            <QuickChips options={["1", "2", "5", "10"]} value={amount} onPick={setAmount} fmt={(v) => v} />
            <ErrorBox error={err ?? (w.address ? null : w.error)} />
            {!w.address ? makeWallet : w.balances && Number(amount) > Number(w.balances.usdc || 0) && !busy ? <GetUsdc /> : (
              <button className="btn btn-ink btn-huge btn-block" disabled={!!busy || !w.signer || !prof || !Number(amount)} onClick={sendTip}>
                {busy ? <Spinner label={busy} /> : <span className="lime ellipsis">{prof ? `Tip @${prof.handle} ${amount} USDC` : `Tip ${amount || 0} USDC`}</span>}
              </button>
            )}
            <p className="muted fine">Unclaimed tips can come back after 30 days.</p>
            {tx && <Landed className="ok-box">Sent. It waits for @{prof?.handle}.</Landed>}
            <Tx hash={tx} />
          </MoneyFrame>
        ) : (
          <MoneyFrame title="Claim my tips" right={<span className="chip chip-ink"><span className="dot" /> testnet</span>}>
            {!w.address ? (
              <>
                <div className="kol-jar"><UiArtImg name="tip-jar" size={260} /></div>
                <ErrorBox error={w.error} />
                {makeWallet}
              </>
            ) : claimed ? (
              <>
                <div className="kol-jar"><UiArtImg name="tip-jar" size={220} /></div>
                <Landed className="ok-box">{claimed.claimTx ? `${usd(claimed.claimed)} USDC is yours.` : "Linked. No tips were waiting yet."}</Landed>
                <Tx hash={claimed.bindTx} label="On-chain proof check" />
                <Tx hash={claimed.claimTx} label="Tips paid out" />
              </>
            ) : (
              <>
                <div className="field">
                  <span>1. Post this line</span>
                  <div className="well mono kol-line">{claimText(w.address)}</div>
                  <div className="sent-actions">
                    <button className="btn btn-ghost" onClick={async () => { await navigator.clipboard?.writeText(claimText(w.address!)); setCopied(true); }}>
                      <Icon d={copied ? I.check : I.copy} size={18} /> {copied ? "Copied" : "Copy"}
                    </button>
                    <a className="btn btn-ghost" href={`https://bsky.app/intent/compose?text=${encodeURIComponent(claimText(w.address))}`} target="_blank" rel="noreferrer">Open Bluesky</a>
                  </div>
                </div>
                <label className="field">
                  <span>2. Paste its link</span>
                  <input className="input" placeholder="https://bsky.app/profile/…" value={post} onChange={(e) => setPost(e.target.value)} aria-label="Bluesky post link" />
                </label>
                <ErrorBox error={err} />
                <button className="btn btn-ink btn-huge btn-block" disabled={!!busy || !post.trim()} onClick={claim}>
                  {busy ? <Spinner label={busy} /> : <span className="lime">Claim my tips</span>}
                </button>
              </>
            )}
          </MoneyFrame>
        )}

        <section className="kol-wait" aria-label="Tips waiting for @bsky.app">
          <Art name="bluesky-tip" size={420} />
          {known.data && (
            <div>
              <div className="bigprice">{usd(known.data.pending.reduce((n, t) => n + BigInt(t.amount), 0n))} <small>USDC</small></div>
              <span>waiting for @bsky.app</span>
              <span className="chip">test tips</span>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
