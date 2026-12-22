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
import { Art, ErrorBox, Skeleton, Spinner, State, Tx } from "../components/ui";
import { FeeChips, KitAvatar, RouteRow, UiArtImg } from "../components/kit";
import { api, type Moment } from "../lib/api";
import { useAsync } from "../lib/data";
import { acctUrl, short, usd } from "../lib/format";
import { createPasskey, loadPasskey, passkeysSupported, savePasskey, type StoredPasskey } from "../lib/passkey";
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
        setBusy("Creating your Stellar account (Juno pays the fee)…");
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

  if (gift.loading && !g) return <main className="claim"><div className="claim-card"><Skeleton h={320} /></div></main>;
  if (!g) {
    return (
      <main className="claim">
        <div className="claim-card"><State art="gift-piece" title="No gift here" body={gift.error ?? "This link doesn't point to a Juno gift on Stellar testnet."}><Link className="btn btn-lime" to="/">What is Juno?</Link></State></div>
      </main>
    );
  }

  const claimedByMe = g.status === 1 && pk?.accountId && g.claimed_by === pk.accountId;
  return (
    <main className="claim">
      <div className="claim-card">
        <div className="claim-top">
          <span className="chip chip-ink"><span className="dot" /> Juno · Stellar testnet</span>
          <span className="chip">from {short(g.from, 4)}</span>
        </div>
        <div className="claim-media">
          {moment.data ? <InlineVideo m={moment.data} controls /> : <div className="claim-noclip"><Art name="money-home" size={160} /></div>}
          <div className="claim-amt">
            <b>{usd(g.amount)}</b>
            <span>USDC</span>
          </div>
        </div>
        {moment.data && <p className="claim-cap"><b>{moment.data.title}.</b> {moment.data.caption}</p>}

        {claimedByMe || tx?.claim ? (
          <div className="claim-body">
            <div className="art-center"><UiArtImg name="gift-check" size={110} /></div>
            <Landed className="ok-box">It's yours. {usd(g.amount)} USDC is in your Stellar account, which only your passkey can move.</Landed>
            <div className="well" style={{ display: "flex", justifyContent: "space-between", fontWeight: 800 }}>
              <span>Balance</span>
              <span className="mono">{bal.data != null ? `${usd(bal.data)} USDC` : "…"}</span>
            </div>
            {pk?.accountId && <a className="txlink" href={acctUrl(pk.accountId)} target="_blank" rel="noreferrer">Your account · {short(pk.accountId, 6)}</a>}
            {tx?.deploy && <Tx hash={tx.deploy} label="Account created" />}
            {tx?.claim && <Tx hash={tx.claim} label="Claim" />}
            {cash ? (
              pk?.accountId && <CashOut who={{ kind: "passkey", pk: { ...pk, accountId: pk.accountId } }} max={bal.data ? Number(bal.data) / 1e7 : 0} />
            ) : (
              <button className="btn btn-lime btn-block" onClick={() => setCash(true)}>Cash out</button>
            )}
            <Link to="/app" className="btn btn-ghost btn-block">See more moments on Juno</Link>
          </div>
        ) : g.status === 1 ? (
          <div className="claim-body"><State media={<UiArtImg name="split-ticket" size={110} />} title="Already claimed" body={`Account ${short(g.claimed_by, 4)} claimed this already. If that wasn't you, ask the sender.`} /></div>
        ) : g.status === 2 ? (
          <div className="claim-body"><State media={<UiArtImg name="refund-coin" size={110} />} title="Returned to the sender" body="This gift expired and went back." /></div>
        ) : expired ? (
          <div className="claim-body"><State media={<UiArtImg name="alarm-clock" size={110} />} title="This gift expired" body="The sender can take it back now. Ask them to send a new link." /></div>
        ) : !secret || !keyOk ? (
          <div className="claim-body"><ErrorBox error={!secret ? "This link is missing its key (the part after #k=). Open the full link the sender shared." : "This link's key doesn't match the gift. Open the exact link the sender shared."} /></div>
        ) : (
          <div className="claim-body">
            <RouteRow
              from={{ label: "From", value: short(g.from, 4), art: <KitAvatar address={g.from} size={36} /> }}
              to={{ label: "To", value: pk?.accountId ? short(pk.accountId, 4) : "Your account", art: <img src="/art/kit/sticker-heart.png" width={40} height={40} alt="" /> }}
            />
            <FeeChips items={["No app", "No seed phrase", "Fees sponsored", `Gift #${String(g.id)}`]} />
            <p className="muted art-line" style={{ margin: 0 }}>
              <UiArtImg name="passkey" size={56} float={false} />
              <span>Claim it with a passkey (Face ID, Touch ID or your phone's screen lock). That creates your own Stellar account. No app, no seed phrase, no fees.</span>
            </p>
            {!passkeysSupported() && <div className="setup-box">This browser has no passkeys. Open the link in Safari, Chrome or Edge.</div>}
            <ErrorBox error={err} />
            <button className="btn btn-ink btn-huge btn-block" disabled={!!busy || !passkeysSupported()} onClick={claim}>
              {busy ? <Spinner label={busy} /> : <span className="lime">Claim {usd(g.amount)} USDC</span>}
            </button>
            <p className="faint" style={{ margin: 0, fontSize: 13, textAlign: "center" }}>
              Expires {new Date(Number(g.expires_at) * 1000).toLocaleString()} · gift #{String(g.id)}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
