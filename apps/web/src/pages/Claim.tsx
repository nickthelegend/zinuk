/**
 * The page a gift link opens. No wallet, no app, no XLM: make a passkey, Juno
 * deploys a Stellar smart account for it (fee sponsored), and the link's key
 * signs the claim for that account only.
 */
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ContractHandle, claimKeyFromSecret, getGift, signClaim, TESTNET } from "@juno/sdk";
import { Buffer } from "buffer";
import { InlineVideo } from "../components/feed";
import { CashOut } from "../components/cashout";
import { nameOf } from "../components/opening";
import { Art, ErrorBox, I, Icon, Skeleton, Spinner, Tx } from "../components/ui";
import { KitAvatar, UiArtImg, type UiArt } from "../components/kit";
import { api, type Moment } from "../lib/api";
import { useAsync } from "../lib/data";
import { acctUrl, usd } from "../lib/format";
import { createPasskey, loadPasskey, passkeysSupported, savePasskey, type StoredPasskey } from "../lib/passkey";
import { Lost } from "./NotFound";
import "./coin.css";
import "./claim.css";
import { Landed } from "../components/motion";

async function usdcOf(id: string) {
  const c = await ContractHandle.connect(TESTNET.usdcSac, {});
  return c.read<bigint>("balance", { id });
}

export default function Claim() {
  const { id = "" } = useParams();
  const secret = new URLSearchParams(location.hash.slice(1)).get("k");
  const gift = useAsync(async () => (/^\d+$/.test(id) ? (await getGift(BigInt(id))) ?? null : null), [id]);
  const moment = useAsync(async () => {
    if (!gift.data) return null;
    return (await api.moments().catch(() => [] as Moment[])).find((m) => m.id === gift.data!.moment) ?? null;
  }, [gift.data?.moment]);
  const [pk, setPk] = useState<StoredPasskey | null>(loadPasskey);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<{ deploy?: string; claim?: string } | null>(null);
  const bal = useAsync(async () => (pk?.accountId ? usdcOf(pk.accountId) : null), [pk?.accountId, tx?.claim]);
  const [cash, setCash] = useState(false);

  const g = gift.data;
  const expired = g ? Number(g.expires_at) * 1000 < Date.now() : false;
  const keyOk = (() => {
    if (!secret || !g) return false;
    try {
      return Buffer.from(claimKeyFromSecret(secret).rawPublicKey()).equals(Buffer.from(g.claim_key));
    } catch {
      return false;
    }
  })();

  async function claim() {
    if (!g || !secret) return;
    setErr(null);
    try {
      let p = pk;
      if (!p) {
        setBusy("Making your passkey…");
        p = await createPasskey(`Juno ${new Date().toLocaleDateString()}`);
        savePasskey(p);
        setPk(p);
      }
      let deployTx: string | undefined;
      if (!p.accountId) {
        setBusy("Making your account…");
        const d = await api.deployAccount(p.publicKey);
        p = { ...p, accountId: d.contractId };
        savePasskey(p);
        setPk(p);
        deployTx = d.txHash || undefined;
      }
      setBusy("Claiming…");
      const sig = signClaim(claimKeyFromSecret(secret), g.id, p.accountId!);
      const r = await api.claimGift(id, p.accountId!, Buffer.from(sig).toString("hex"));
      setTx({ deploy: deployTx, claim: r.txHash });
      void gift.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (gift.loading && !g) return <main className="claim"><Mark /><div className="claim-card"><Skeleton h={520} /></div></main>;
  if (!g) return <Lost title="No gift here." to="/" label="What is Juno?" />;

  const claimedByMe = g.status === 1 && pk?.accountId && g.claimed_by === pk.accountId;
  const badLink = !secret ? "This link lost its key. Open the full link." : !keyOk ? "This link's key belongs to another gift." : null;
  return (
    <main className="claim">
      <Mark />
      <div className="claim-card">
        <div className="claim-media">
          {moment.data ? <InlineVideo m={moment.data} controls /> : <div className="claim-noclip"><Art name="money-home" size={380} /></div>}
        </div>
        <div className="claim-body">
          <span className="chip chip-ink"><span className="dot" /> testnet</span>
          <h1 className="claim-amt">{usd(g.amount)} <small>USDC</small></h1>
          <span className="claim-from"><KitAvatar address={g.from} size={40} /> from {nameOf(g.from)}</span>

          {claimedByMe || tx?.claim ? (
            <>
              <Landed className="ok-box">It's yours. Only your passkey moves it.</Landed>
              <div className="paywell"><span>Balance</span><b>{bal.data != null ? `${usd(bal.data)} USDC` : "…"}</b></div>
              {cash ? (
                pk?.accountId && <CashOut who={{ kind: "passkey", pk: { ...pk, accountId: pk.accountId } }} max={bal.data ? Number(bal.data) / 1e7 : 0} />
              ) : (
                <button className="btn btn-lime btn-huge btn-block" onClick={() => setCash(true)}>Cash out</button>
              )}
              <Link to="/app" className="btn btn-ghost btn-block">See more moments</Link>
              {tx?.claim ? <Tx hash={tx.claim} label="On chain" /> : pk?.accountId && <a className="txlink" href={acctUrl(pk.accountId)} target="_blank" rel="noreferrer">On chain <Icon d={I.ext} size={14} /></a>}
            </>
          ) : g.status === 1 ? (
            <Ended art="split-ticket" title="Already claimed" line={`By ${nameOf(g.claimed_by ?? "")}. Not you? Ask the sender.`} />
          ) : g.status === 2 ? (
            <Ended art="refund-coin" title="Back with the sender" />
          ) : expired ? (
            <Ended art="alarm-clock" title="This gift expired" line="Ask for a new link." />
          ) : badLink ? (
            <ErrorBox error={badLink} />
          ) : (
            <>
              {!passkeysSupported() && <div className="setup-box">No passkeys here. Try Safari, Chrome or Edge.</div>}
              <ErrorBox error={err} />
              <button className="btn btn-ink btn-huge btn-block" disabled={!!busy || !passkeysSupported()} onClick={claim}>
                {busy ? <Spinner label={busy} /> : <span className="lime">Claim {usd(g.amount)} USDC</span>}
              </button>
              <p className="muted">Uses a passkey. No fees. Ends {new Date(Number(g.expires_at) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

const Mark = () => <Link to="/" className="lost-logo" aria-label="Juno home page"><img src="/art/juno-mark.webp" width={52} height={52} alt="" /></Link>;

function Ended({ art, title, line }: { art: UiArt; title: string; line?: string }) {
  return (
    <div className="claim-ended">
      <UiArtImg name={art} size={120} />
      <div><h2>{title}</h2>{line && <p>{line}</p>}</div>
    </div>
  );
}
