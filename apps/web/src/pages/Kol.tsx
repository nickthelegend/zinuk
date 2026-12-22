/**
 * Tip any Bluesky account. Tips wait in the Kol contract under the account's
 * DID; the author claims by posting `juno:<address>`, which the contract
 * verifies (PLC log, signed repo commit, Merkle path) on chain.
 */
import { useState } from "react";
import { atproto, tipBluesky, toUnits } from "@juno/sdk";
const claimText = atproto.claimText;
import { Art, ErrorBox, I, Icon, Spinner, Tx } from "../components/ui";
import { AmountWell, FeeChips, MoneyFrame, QuickChips, UiArtImg } from "../components/kit";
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
    setBusy("Reading your post from your PDS and verifying it on chain…");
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

  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Bluesky tips</h1>
        <Art name="bluesky-tip" size={64} />
      </div>
      <div className="seg" role="group" aria-label="Mode">
        <button aria-pressed={tab === "tip"} onClick={() => setTab("tip")}>Tip someone</button>
        <button aria-pressed={tab === "claim"} onClick={() => setTab("claim")}>Claim my tips</button>
      </div>
      {!w.address && (
        <div className="topup on-paper">
          <span>You need a Juno wallet for both. It's a testnet account in this browser.</span>
          <button className="btn btn-ink btn-sm" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label="Making it…" /> : <span className="lime">Make one</span>}</button>
        </div>
      )}

      <div className="duo">
        <div className="duo-main">
      {tab === "tip" ? (
        <MoneyFrame title="Tip a Bluesky account" right={<span className="chip chip-lilac"><Icon d={I.bsky} size={14} /> ATProto</span>}>
          <p className="muted" style={{ margin: 0 }}>Any Bluesky account, even one that has never heard of Juno. The tip waits for them on chain; if they don't claim it in 30 days, you can take it back.</p>
          <form onSubmit={(e) => { e.preventDefault(); void lookup(); }} style={{ display: "flex", gap: 8 }}>
            <input className="input" placeholder="@handle.bsky.social" value={handle} onChange={(e) => setHandle(e.target.value)} aria-label="Bluesky handle" autoCapitalize="none" autoCorrect="off" />
            <button className="btn btn-ink" disabled={!handle.trim() || !!busy}>Find</button>
          </form>
          {prof && (
            <div className="well" style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {prof.avatar ? <img src={prof.avatar} width={48} height={48} alt="" style={{ borderRadius: 99 }} /> : <Icon d={I.bsky} size={32} />}
              <div style={{ minWidth: 0, flex: 1 }}>
                <b className="ellipsis" style={{ display: "block" }}>{prof.displayName || prof.handle}</b>
                <span className="muted mono ellipsis" style={{ display: "block", fontSize: 13 }}>@{prof.handle} · {prof.did}</span>
                <span style={{ fontSize: 13, fontWeight: 700 }} className={prof.bound ? "pos" : "muted"}>
                  {prof.bound ? `Claims to ${short(prof.bound, 4)}` : `${prof.pending.length} tip${prof.pending.length === 1 ? "" : "s"} waiting · ${usd(pendingTotal)} USDC`}
                </span>
              </div>
            </div>
          )}
          {prof && (
            <>
              <AmountWell label="Tip amount in USDC" value={amount} onChange={setAmount} unit="USDC" sub={w.balances ? `You have ${usd(toUnits(w.balances.usdc || "0"))} USDC` : undefined} />
              <QuickChips options={["1", "2", "5", "10"]} value={amount} onPick={setAmount} fmt={(v) => v} />
              <FeeChips items={["Waits on chain under their DID", "Claimed with a signed post", "Unclaimed in 30 days? Take it back"]} />
              <button className="btn btn-ink btn-huge btn-block" disabled={!!busy || !w.signer || !Number(amount)} onClick={sendTip}>
                {busy ? <Spinner label={busy} /> : <span className="lime ellipsis">Tip @{prof.handle} {amount} USDC</span>}
              </button>
            </>
          )}
          <ErrorBox error={err} />
          {tx && <Landed className="ok-box">Tip sent. It waits in the contract until @{prof?.handle} claims it.</Landed>}
          <Tx hash={tx} />
        </MoneyFrame>
      ) : (
        <section className="card" style={{ display: "grid", gap: 12 }}>
          <div className="art-center"><UiArtImg name="tip-jar" size={104} /></div>
          <ol className="kol-steps">
            <li>
              <b>Post this from your Bluesky account</b>
              <div className="well mono" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{w.address ? claimText(w.address) : "Make a wallet to get your line"}</div>
              {w.address && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-ghost btn-sm" onClick={async () => { await navigator.clipboard?.writeText(claimText(w.address!)); setCopied(true); }}>
                    <Icon d={copied ? I.check : I.copy} size={16} /> {copied ? "Copied" : "Copy"}
                  </button>
                  <a className="btn btn-ink btn-sm" href={`https://bsky.app/intent/compose?text=${encodeURIComponent(claimText(w.address))}`} target="_blank" rel="noreferrer">Open Bluesky</a>
                </div>
              )}
            </li>
            <li>
              <b>Paste the post's link</b>
              <input className="input" placeholder="https://bsky.app/profile/you.bsky.social/post/…" value={post} onChange={(e) => setPost(e.target.value)} aria-label="Bluesky post link" />
            </li>
          </ol>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Juno fetches the post's proof from your PDS. The contract re-derives your DID from its PLC log, checks the repo's signature and the Merkle path to the post, and that the post names your address. Then every tip waiting for you is paid out.
          </p>
          <ErrorBox error={err} />
          {claimed ? (
            <>
              <Landed className="ok-box">Bound {claimed.did} to your address{claimed.claimTx ? ` and claimed ${usd(claimed.claimed)} USDC` : ". No tips were waiting yet"}.</Landed>
              <Tx hash={claimed.bindTx} label="On-chain proof check" />
              <Tx hash={claimed.claimTx} label="Tips paid out" />
            </>
          ) : (
            <button className="btn btn-lime btn-block" disabled={!!busy || !post.trim() || !w.address} onClick={claim}>
              {busy ? <Spinner label={busy} /> : "Verify on chain and claim"}
            </button>
          )}
        </section>
      )}
        </div>
        <div className="duo-side">
          {known.data && (
            <section className="ink-panel" style={{ display: "grid", gap: 12 }}>
              <span className="muted-on-ink" style={{ fontSize: 15, fontWeight: 600 }}>Waiting on chain for @bsky.app right now</span>
              <div className="bigprice">{usd(known.data.pending.reduce((n, t) => n + BigInt(t.amount), 0n))} <small>USDC</small></div>
              <p style={{ margin: 0, fontSize: 15 }}>{known.data.pending.length} test tips from our runs. Bluesky's own account never signed up for Juno; only a post from it can claim them.</p>
              <button className="btn btn-lime" disabled={!!busy} onClick={() => { setTab("tip"); setHandle("bsky.app"); void lookup("bsky.app"); }}>Tip @bsky.app</button>
            </section>
          )}
          <section className="card" style={{ display: "grid", gap: 16 }}>
            <h2 className="sec-h">How a tip reaches them</h2>
            <ol className="steps-num">
              <li><div><b>You tip a handle</b><span>The USDC waits in Juno's contract under that account's permanent ID.</span></div></li>
              <li><div><b>They post one line</b><span>It names the Stellar address they want paid. No sign-up and no password.</span></div></li>
              <li><div><b>The contract checks the post</b><span>It verifies Bluesky's own signatures on chain, then pays out. Juno can't redirect it.</span></div></li>
            </ol>
          </section>
        </div>
      </div>
    </main>
  );
}
