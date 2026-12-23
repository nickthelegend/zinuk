/**
 * Tip any Bluesky account. Tips wait in the Kol contract under the account's
 * DID; the author claims by posting `zinuk:<address>`, which the contract
 * verifies (PLC log, signed repo commit, Merkle path) on chain.
 */
import { useState } from "react";
import { atproto, MIN_TIP, refundableAt, refundTip, tipBluesky, tipsFrom, toUnits, waitingTips, type KolTip } from "@zinuk/sdk";
const claimText = atproto.claimText;
import { Art, ErrorBox, I, Icon, Spinner, Tx } from "../components/ui";
import { AmountWell, GetUsdc, MoneyFrame, QuickChips } from "../components/kit";
import { Scene } from "../components/scene";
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

  /** What waits in the contract for everybody together. No account is shown here unasked. */
  const all = useAsync(() => waitingTips(), [], 30_000);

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
      void all.reload();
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
      // The server pays the tips in groups. A long list takes more than one call, so ask until nothing is left.
      let sum = 0n;
      for (;;) {
        const r = await api.kolClaim(post.trim(), w.address);
        sum += BigInt(r.claimed);
        setClaimed((was) => ({ ...r, bindTx: r.bindTx ?? was?.bindTx ?? null, claimTxs: [...(was?.claimTxs ?? []), ...r.claimTxs], claimed: String(sum) }));
        if (!r.left || !r.claimTxs.length) break;
      }
      void all.reload();
      void w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const mode = (
    <div className="seg" role="group" aria-label="Mode">
      <button aria-pressed={tab === "tip"} onClick={() => setTab("tip")}>Tip</button>
      <button aria-pressed={tab === "claim"} onClick={() => setTab("claim")}>Claim</button>
    </div>
  );
  const makeWallet = (
    <button className="btn btn-lime btn-huge btn-block" disabled={!!w.creating} onClick={() => void w.create()}>
      {w.creating ? <Spinner label={w.creating} /> : "Make a wallet"}
    </button>
  );

  return (
    <main className="page wide">
      <h1 className="sr-only">Bluesky tips</h1>
      <div className="halves tips">
        {tab === "tip" ? (
          <MoneyFrame title="Tip any Bluesky account" right={mode}>
            <form className="find" onSubmit={(e) => { e.preventDefault(); void lookup(); }}>
              <input className="input" placeholder="@handle.bsky.social" value={handle} onChange={(e) => setHandle(e.target.value)} aria-label="Bluesky handle" autoCapitalize="none" autoCorrect="off" />
              <button className="btn btn-ink" disabled={!handle.trim() || !!busy}>Find</button>
            </form>
            {prof && (
              <div className="found">
                {prof.avatar ? <img src={prof.avatar} width={56} height={56} alt="" /> : <Icon d={I.bsky} size={32} />}
                <div>
                  <b className="ellipsis">{prof.displayName || prof.handle}</b>
                  <span className={prof.bound ? "pos" : "muted"}>{prof.bound ? `Claims to ${short(prof.bound, 4)}` : `${usd(prof.waiting.amount)} USDC waiting`}</span>
                </div>
              </div>
            )}
            {prof?.early && <p className="muted fine">This account is from Bluesky's first months and can't claim yet. Tip another one for now.</p>}
            <AmountWell label="Tip amount in USDC" value={amount} onChange={setAmount} unit="USDC" sub={w.balances ? `You have ${usd(toUnits(w.balances.usdc || "0"))}` : undefined} />
            <QuickChips options={["1", "2", "5", "10"]} value={amount} onPick={setAmount} fmt={(v) => v} />
            <ErrorBox error={err ?? (w.address ? null : w.error)} />
            {!w.address ? makeWallet : w.balances && Number(amount) > Number(w.balances.usdc || 0) && !busy ? <GetUsdc tone="lime" /> : (
              <button className="btn btn-lime btn-huge btn-block" disabled={!!busy || !w.signer || !prof || prof.early || !Number(amount) || toUnits(amount) < MIN_TIP} onClick={sendTip}>
                {busy ? <Spinner label={busy} /> : <span className="ellipsis">{prof ? `Tip @${prof.handle} ${amount} USDC` : `Tip ${amount || 0} USDC`}</span>}
              </button>
            )}
            {Number(amount) > 0 && toUnits(amount) < MIN_TIP && <p className="muted fine">The smallest tip is 0.10 USDC.</p>}
            {tx && <Landed className="ok-box">Sent. It waits for @{prof?.handle}.</Landed>}
            <Tx hash={tx} />
            {w.address && w.signer && <SentTips key={tx} address={w.address} back={async (id) => (await refundTip(w.signer!, id)).txHash} onBack={() => { void all.reload(); void w.refresh(); }} />}
          </MoneyFrame>
        ) : (
          <MoneyFrame title="Claim my tips" right={mode}>
            {!w.address ? (
              <>
                <div className="kol-jar"><Art name="tip-bird" size={260} /></div>
                <ErrorBox error={w.error} />
                {makeWallet}
              </>
            ) : claimed ? (
              <>
                <div className="kol-jar"><Art name="tip-bird" size={220} /></div>
                <Landed className="ok-box">{claimed.claimTxs.length ? `${usd(claimed.claimed)} USDC is yours.` : "Linked. No tips were waiting yet."}</Landed>
                <Tx hash={claimed.bindTx} label="On-chain proof check" />
                <Tx hash={claimed.claimTxs.at(-1) ?? null} label="Tips paid out" />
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
                <button className="btn btn-lime btn-huge btn-block" disabled={!!busy || !post.trim()} onClick={claim}>
                  {busy ? <Spinner label={busy} /> : "Claim my tips"}
                </button>
              </>
            )}
          </MoneyFrame>
        )}

        <Scene name="pond" className="tip-pond" label="Tips waiting to be claimed">
          <Art name="tip-bird" size={440} />
          {all.data !== null && (
            <div className="tip-wait">
              <b>{usd(all.data)} <small>USDC</small></b>
              <span>waiting to be claimed</span>
              <span className="chip chip-lilac">Test money</span>
            </div>
          )}
        </Scene>
      </div>
    </main>
  );
}

/** Your own tips that nobody has claimed yet. After 30 days they can come back. */
function SentTips({ address, back, onBack }: { address: string; back: (id: bigint) => Promise<string>; onBack: () => void }) {
  const sent = useAsync(() => tipsFrom(address), [address], 60_000);
  const [busy, setBusy] = useState<bigint | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const tips = sent.data ?? [];
  if (!tips.length) return <Tx hash={tx} label="Tip came back" />;
  const now = Date.now() / 1000;
  const take = async (t: KolTip) => {
    setErr(null);
    setBusy(t.id);
    try {
      setTx(await back(t.id));
      sent.reload();
      onBack();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="sent-tips">
      <h2>Not claimed yet</h2>
      <ul>
        {tips.slice(0, 5).map((t) => (
          <li key={String(t.id)}>
            <span className="ellipsis">{/bsky\.app\/profile\/([^/]+)/.exec(t.uri)?.[1] ?? short(t.did, 6)}</span>
            <b>{usd(t.amount)} USDC</b>
            {now >= refundableAt(t) ? (
              <button className="btn btn-ghost" disabled={busy !== null} onClick={() => void take(t)}>{busy === t.id ? <Spinner label="Coming back…" /> : "Take it back"}</button>
            ) : (
              <span className="muted">Back from {new Date(refundableAt(t) * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
            )}
          </li>
        ))}
      </ul>
      <ErrorBox error={err} />
      <Tx hash={tx} label="Tip came back" />
    </section>
  );
}
