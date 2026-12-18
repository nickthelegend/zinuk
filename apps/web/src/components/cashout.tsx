/**
 * Cash out USDC through a SEP-24 anchor (SDF's test anchor on testnet: it
 * pays out no real money). Classic wallets authenticate with SEP-10, passkey
 * accounts with SEP-45. The anchor's own page collects the person's details;
 * Juno opens it and never fills it in.
 */
import { useEffect, useRef, useState } from "react";
import { Asset, Horizon, Keypair, Memo, Operation, TransactionBuilder, nativeToScVal, Address, rpc } from "@stellar/stellar-sdk";
import { anchor, TESTNET, toUnits } from "@juno/sdk";
import { api } from "../lib/api";
import { b64, passkeySign, type StoredPasskey } from "../lib/passkey";
import { ErrorBox, Spinner, Tx } from "./ui";
import { UiArtImg } from "./kit";
import { Landed } from "./motion";

type Who = { kind: "classic"; keypair: Keypair } | { kind: "passkey"; pk: StoredPasskey & { accountId: string } };

async function payClassic(kp: Keypair, t: anchor.Sep24Tx) {
  const h = new Horizon.Server(TESTNET.horizonUrl);
  const src = await h.loadAccount(kp.publicKey());
  let memo: Memo = Memo.none();
  if (t.withdraw_memo) memo = t.withdraw_memo_type === "id" ? Memo.id(t.withdraw_memo) : t.withdraw_memo_type === "hash" ? Memo.hash(Buffer.from(t.withdraw_memo, "base64").toString("hex")) : Memo.text(t.withdraw_memo);
  const tx = new TransactionBuilder(src, { fee: "1000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.payment({ destination: t.withdraw_anchor_account!, asset: new Asset("USDC", TESTNET.usdcIssuer), amount: t.amount_in! }))
    .addMemo(memo)
    .setTimeout(120)
    .build();
  tx.sign(kp);
  return (await h.submitTransaction(tx)).hash;
}

async function payPasskey(pk: StoredPasskey & { accountId: string }, t: anchor.Sep24Tx) {
  const to = anchor.anchorDestination(t);
  const args = [nativeToScVal(Address.fromString(pk.accountId)), nativeToScVal(Address.fromString(to)), nativeToScVal(toUnits(t.amount_in!), { type: "i128" })].map((v) => v.toXDR("base64"));
  const prep = await api.prepare({ accountId: pk.accountId, publicKey: pk.publicKey, contract: TESTNET.usdcSac, fn: "transfer", args });
  const assertions = [];
  for (const s of prep.toSign) {
    const a = await passkeySign(pk.credentialId, new Uint8Array(Buffer.from(s.payload, "hex")));
    assertions.push({ authenticatorData: b64(a.authenticatorData), clientDataJSON: b64(a.clientDataJSON), signature: b64(a.signature) });
  }
  return (await api.submit(prep.id, assertions)).txHash;
}

export function CashOut({ who, max }: { who: Who; max: number }) {
  const [amount, setAmount] = useState("1");
  const [phase, setPhase] = useState<"idle" | "auth" | "form" | "paying" | "sent" | "done">("idle");
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [limits, setLimits] = useState<anchor.Sep24AssetLimits | null>(null);
  const job = useRef<{ a: anchor.AnchorInfo; jwt: string; id: string } | null>(null);

  useEffect(() => {
    anchor.loadAnchor().then((a) => anchor.sep24Limits(a, "USDC")).then(setLimits).catch((e) => setErr(`Anchor unreachable: ${(e as Error).message}`));
  }, []);

  async function start() {
    setErr(null);
    setPhase("auth");
    try {
      const a = await anchor.loadAnchor();
      let jwt: string;
      let account: string;
      if (who.kind === "classic") {
        jwt = await anchor.sep10Token(a, who.keypair);
        account = who.keypair.publicKey();
      } else {
        const latest = (await new rpc.Server(TESTNET.rpcUrl).getLatestLedger()).sequence;
        const ch = await anchor.sep45Challenge(a, who.pk.accountId, latest);
        const assertion = await passkeySign(who.pk.credentialId, new Uint8Array(Buffer.from(ch.payload, "hex")));
        jwt = await anchor.sep45Token(a, who.pk.accountId, new Uint8Array(Buffer.from(who.pk.publicKey, "hex")), ch, assertion);
        account = who.pk.accountId;
      }
      const w = await anchor.startWithdraw(a, jwt, { account, amount, assetCode: "USDC" });
      job.current = { a, jwt, id: w.id };
      window.open(w.url, "juno-anchor", "popup,width=480,height=760");
      setPhase("form");
      poll();
    } catch (e) {
      setErr((e as Error).message);
      setPhase("idle");
    }
  }

  async function poll() {
    const j = job.current;
    if (!j) return;
    try {
      const t = await anchor.getWithdraw(j.a, j.jwt, j.id);
      setStatus(t.status);
      if (t.status === "pending_user_transfer_start" && phaseRef.current === "form") {
        setPhase("paying");
        phaseRef.current = "paying";
        const h = who.kind === "classic" ? await payClassic(who.keypair, t) : await payPasskey(who.pk, t);
        setTx(h);
        setPhase("sent");
        phaseRef.current = "sent";
      }
      if (t.status === "completed") {
        setPhase("done");
        phaseRef.current = "done";
        return;
      }
      if (["error", "expired", "refunded"].includes(t.status)) throw new Error(`The anchor marked this withdrawal ${t.status}${t.message ? `: ${t.message}` : ""}.`);
    } catch (e) {
      setErr((e as Error).message);
      if (phaseRef.current === "paying") setPhase("form");
    }
    setTimeout(poll, 4000);
  }
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p className="muted art-line" style={{ margin: 0, fontSize: 14 }}>
        <UiArtImg name="anchor-bank" size={60} float={false} />
        <span>Through SDF's test anchor (testanchor.stellar.org). It runs the same SEP-24 flow as a real cash-out partner but pays out no real money.
        {limits && ` It takes ${limits.minAmount} to ${limits.maxAmount} USDC at a time.`}</span>
      </p>
      {phase === "idle" && (
        <>
          <label className="field">
            <span>Amount <em className="mono faint" style={{ fontStyle: "normal" }}>USDC</em></span>
            <input className="input mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} />
          </label>
          <button className="btn btn-lime btn-block" disabled={!Number(amount) || Number(amount) > max || (limits ? Number(amount) < limits.minAmount || Number(amount) > limits.maxAmount : true)} onClick={start}>
            Cash out {amount} USDC
          </button>
        </>
      )}
      {phase === "auth" && <Spinner label={who.kind === "passkey" ? "Sign in to the anchor with your passkey…" : "Signing in to the anchor…"} />}
      {phase === "form" && <div className="setup-box">Finish the anchor's form in the window that opened. Juno pays it as soon as the anchor is ready. {status && <span className="mono">({status})</span>}</div>}
      {phase === "paying" && <Spinner label="Sending the USDC to the anchor…" />}
      {(phase === "sent" || phase === "done") && <Landed className="ok-box">{phase === "done" ? "The anchor marked the withdrawal completed." : `Sent. The anchor's status: ${status}.`}</Landed>}
      <Tx hash={tx} label="Payment to the anchor" />
      <ErrorBox error={err} />
    </div>
  );
}
