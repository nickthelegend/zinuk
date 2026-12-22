/**
 * Send money home with a video: pick a moment, put USDC on it, share a link.
 * The link's secret (after #, never sent to a server) is the only way to
 * claim, and it can only sign for the account that claims.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Buffer } from "buffer";
import { claimLink, getGift, newClaimKey, payInXlm, quoteXlmForUsdc, recentGifts, refundGift, sendGift, toUnits, type Gift } from "@juno/sdk";
import { nameOf } from "../components/opening";
import { Art, ErrorBox, I, Icon, Spinner, Tx } from "../components/ui";
import { AmountWell, FeeChips, KitAvatar, MoneyFrame, QuickChips, RouteRow, UiArtImg } from "../components/kit";
import { loadFeed, useAsync } from "../lib/data";
import { isPhoto, mediaUrl, type Moment } from "../lib/api";
import { useWallet } from "../lib/wallet";
import { ago, usd } from "../lib/format";

const SENT = "juno.sent.v1";
type SentGift = { id: string; link: string; amount: string; moment: string; at: number };
const loadSent = (): SentGift[] => { try { return JSON.parse(localStorage.getItem(SENT) ?? "[]"); } catch { return []; } };

export default function Send() {
  const w = useWallet();
  const [params] = useSearchParams();
  const feed = useAsync(loadFeed, []);
  const asked = params.get("moment");
  const [sel, setSel] = useState<string | null>(asked);
  // A practice coin borrows its sample's clip, so one clip can stand behind several coins: list it once.
  // Clips from our test runs stay out, unless a link asked for one.
  const moments = useMemo(() => [...new Map((feed.data ?? []).flatMap((x) => (x.moment && (x.kind !== "test" || x.moment.id === asked) ? [[x.moment.id, x.moment] as const] : []))).values()] as Moment[], [feed.data, asked]);
  const [amount, setAmount] = useState("10");
  const [payWith, setPayWith] = useState<"usdc" | "xlm">("usdc");
  const [days, setDays] = useState(7);
  const [xlmQuote, setXlmQuote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ link: string; tx: string; swapTx?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState<SentGift[]>(loadSent);
  const statuses = useAsync(async () => Promise.all(sent.map((s) => getGift(BigInt(s.id)).catch(() => undefined))), [sent.length]);

  useEffect(() => {
    if (!sel && moments.length) setSel((moments.find((m) => m.author === w.address) ?? moments[0]).id);
  }, [moments, sel, w.address]);
  useEffect(() => {
    if (payWith !== "xlm" || !Number(amount)) return setXlmQuote(null);
    const t = setTimeout(() => quoteXlmForUsdc(amount).then((q) => setXlmQuote(q.xlm)).catch((e) => setErr(`No XLM→USDC path on the DEX right now: ${(e as Error).message}`)), 300);
    return () => clearTimeout(t);
  }, [payWith, amount]);

  const m = moments.find((x) => x.id === sel) ?? null;
  const usdcBal = Number(w.balances?.usdc ?? 0);

  async function send() {
    if (!w.signer || !w.keypair || !m) return;
    setErr(null);
    try {
      let swapTx: string | undefined;
      if (payWith === "xlm") {
        setBusy("Converting XLM to exact USDC on the DEX…");
        swapTx = (await payInXlm(w.keypair, w.address!, amount)).txHash;
      }
      setBusy("Putting the USDC on your moment…");
      const key = newClaimKey();
      const r = await sendGift(w.signer, { amount: toUnits(amount), claimKey: key.publicKey, moment: m.id, mediaHash: Buffer.from(m.mediaHash, "hex"), expiresIn: days * 86_400 });
      const link = claimLink(location.origin, r.result, key.secret);
      const next = [{ id: String(r.result), link, amount, moment: m.title, at: Date.now() }, ...sent];
      localStorage.setItem(SENT, JSON.stringify(next));
      setSent(next);
      setDone({ link, tx: r.txHash, swapTx });
      void w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!w.address) {
    return (
      <main className="page wide">
        <div className="page-head"><h1>Send home</h1></div>
        <SendScene>
          <button className="btn btn-ink btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : <span className="lime">Make a wallet and send some</span>}</button>
          <ErrorBox error={w.error} />
        </SendScene>
        <RecentGifts />
      </main>
    );
  }

  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Send home</h1>
      </div>
      {!done && <SendScene />}

      {done ? (
        <section className="card" style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <Art name="gift-piece" size={76} />
            <div>
              <h2 className="sec-h">{amount} USDC is on its way</h2>
              <p className="muted" style={{ margin: 0 }}>Send this link to them. Whoever opens it first claims it, so send it privately.</p>
            </div>
          </div>
          <div className="well mono" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{done.link}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button className="btn btn-lime" onClick={async () => { await navigator.clipboard?.writeText(done.link); setCopied(true); }}>
              <Icon d={copied ? I.check : I.copy} size={18} /> {copied ? "Copied" : "Copy link"}
            </button>
            <button className="btn btn-ink" onClick={() => navigator.share?.({ title: "Money with a video, on Juno", url: done.link }).catch(() => undefined)} disabled={!("share" in navigator)}>
              <Icon d={I.send} size={18} /> Share
            </button>
          </div>
          {done.swapTx && <Tx hash={done.swapTx} label="XLM → USDC path payment" />}
          <Tx hash={done.tx} label="Gift transaction" />
          <button className="btn btn-ghost" onClick={() => { setDone(null); setCopied(false); }}>Send another</button>
        </section>
      ) : (
        <div className="send-grid">
          <section className="card" style={{ display: "grid", gap: 10, alignContent: "start" }}>
            <h2 className="sec-h">1 · The video</h2>
            {feed.loading && !feed.data ? (
              <div className="skeleton" style={{ height: 120 }} />
            ) : moments.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>No moments yet. <Link to="/app/post">Record one</Link> to send with your money.</p>
            ) : (
              <div className="pickrow" role="radiogroup" aria-label="Pick a moment">
                {moments.slice(0, 12).map((x) => (
                  <button key={x.id} role="radio" aria-checked={sel === x.id} className="pick" onClick={() => setSel(x.id)}>
                    {isPhoto(x) ? <img src={mediaUrl(x)} alt="" aria-hidden="true" /> : <video src={`${mediaUrl(x)}#t=0.5`} poster={x.poster} muted playsInline preload="metadata" aria-hidden="true" />}
                    <span className="ellipsis">{x.title}</span>
                  </button>
                ))}
              </div>
            )}
            <Link to="/app/post" className="btn btn-ghost btn-sm" style={{ justifySelf: "start" }}><Icon d={I.cam} size={16} /> Record a new one</Link>
          </section>

          <MoneyFrame title="2 · The money" right={<span className="chip chip-ink"><span className="dot" /> testnet USDC</span>}>
            <AmountWell
              label="Amount in USDC"
              value={amount}
              onChange={setAmount}
              unit="USDC"
              sub={payWith === "usdc" ? `You have ${usd(toUnits(String(usdcBal || 0)))} USDC` : xlmQuote ? `≈ ${Number(xlmQuote).toFixed(2)} XLM on the DEX` : "Finding an XLM → USDC path…"}
              right={payWith === "usdc" && usdcBal > 0 ? <button type="button" className="linkbtn" onClick={() => setAmount(String(Math.floor(usdcBal * 100) / 100))}>Max</button> : undefined}
            />
            <QuickChips options={["5", "10", "25", "50"]} value={amount} onPick={setAmount} fmt={(v) => v} />
            <RouteRow
              from={{ label: "You pay", value: payWith === "usdc" ? "USDC" : "XLM", art: payWith === "xlm" ? <UiArtImg name="swap-coins" size={40} float={false} /> : <KitAvatar address={w.address} size={36} /> }}
              to={{ label: "They get", value: "USDC", art: <img src="/art/kit/sticker-home.png" width={40} height={40} alt="" /> }}
            />
            <div className="seg" role="group" aria-label="Pay with">
              <button aria-pressed={payWith === "usdc"} onClick={() => setPayWith("usdc")}>Pay with USDC</button>
              <button aria-pressed={payWith === "xlm"} onClick={() => setPayWith("xlm")}>Pay with XLM</button>
            </div>
            <div className="seg" role="group" aria-label="Expires after" style={{ flexWrap: "wrap" }}>
              {[1, 7, 30].map((d) => (
                <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 1 ? "Expires in 1 day" : `${d} days`}</button>
              ))}
            </div>
            <FeeChips items={[payWith === "xlm" ? "XLM → exact USDC path payment" : "Straight USDC", "Their claim fee is sponsored", `Unclaimed after ${days === 1 ? "1 day" : `${days} days`}? Take it back`]} />
            <ErrorBox error={err} />
            <button className="btn btn-ink btn-huge btn-block" disabled={!!busy || !m || !Number(amount) || (payWith === "usdc" && Number(amount) > usdcBal)} onClick={send}>
              {busy ? <Spinner label={busy} /> : <span className="lime">Send {amount || 0} USDC with this video</span>}
            </button>
          </MoneyFrame>
        </div>
      )}

      {sent.length > 0 && (
        <section className="card" style={{ display: "grid", gap: 8 }}>
          <h2 className="sec-h">Sent from this browser</h2>
          {sent.map((s, i) => {
            const g: Gift | undefined = statuses.data?.[i];
            const expired = g && Number(g.expires_at) * 1000 < Date.now();
            return (
              <div key={s.id} className="holding" style={{ gridTemplateColumns: "1fr auto" }}>
                <div style={{ minWidth: 0 }}>
                  <b>{s.amount} USDC · {s.moment}</b>
                  <span className="muted" style={{ display: "block", fontSize: 13 }}>
                    #{s.id} · {ago(new Date(s.at).toISOString())} ago · {g ? (g.status === 1 ? "claimed" : g.status === 2 ? "refunded" : expired ? "expired, not claimed" : "waiting to be claimed") : "…"}
                  </span>
                </div>
                {g?.status === 0 && expired && (
                  <button className="btn btn-ghost btn-sm" onClick={() => w.signer && refundGift(w.signer, BigInt(s.id)).then(() => statuses.reload()).catch((e) => setErr((e as Error).message))}>Take back</button>
                )}
              </div>
            );
          })}
        </section>
      )}
      <RecentGifts />
    </main>
  );
}

function SendScene({ children }: { children?: ReactNode }) {
  return (
    <section className={`scene scene-lilac${children ? "" : " slim"}`}>
      <img src="/art/scenes/send-scene.webp" alt="" aria-hidden="true" />
      <div>
        <h2>Money home, inside a video.</h2>
        <p>They open a link, watch it and keep the USDC. No app, no fee, no wallet to set up first. Unclaimed money comes back to you.</p>
        {children}
      </div>
    </section>
  );
}

/** The newest gifts on the contract, whoever sent them. Amounts and states only: the links stay private. */
function RecentGifts() {
  const list = useAsync(() => recentGifts(5), [], 30_000);
  if (!list.data?.length) return null;
  return (
    <section className="card" style={{ display: "grid", gap: 4 }}>
      <h2 className="sec-h">Latest gifts on Stellar testnet</h2>
      {list.data.map((g) => (
        <div key={String(g.id)} className="holding" style={{ gridTemplateColumns: "1fr auto" }}>
          <div style={{ minWidth: 0 }}>
            <b>{usd(g.amount)} USDC</b>
            <span className="muted ellipsis" style={{ display: "block", fontSize: 14 }}>Gift #{String(g.id)} from {nameOf(g.from)}</span>
          </div>
          <span className={`chip ${g.status === 1 ? "chip-pos" : ""}`}>{g.status === 1 ? "Claimed" : g.status === 2 ? "Taken back" : Number(g.expires_at) * 1000 < Date.now() ? "Expired" : "Waiting"}</span>
        </div>
      ))}
      <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>Most of these came from our own test runs.</p>
    </section>
  );
}
