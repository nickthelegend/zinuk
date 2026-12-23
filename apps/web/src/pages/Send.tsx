/**
 * Send money home with a video: pick a moment, put USDC on it, share a link.
 * The link's secret (after #, never sent to a server) is the only way to
 * claim, and it can only sign for the account that claims.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Buffer } from "buffer";
import { claimLink, getGift, newClaimKey, payInXlm, quoteXlmForUsdc, recentGifts, refundGift, sendGift, toUnits, type Gift } from "@juno/sdk";
import { ErrorBox, I, Icon, Spinner, Tx } from "../components/ui";
import { AmountWell, GetUsdc, MoneyFrame, QuickChips, RouteRow, UiArtImg } from "../components/kit";
import { isPost, loadFeed, onePerClip, useAsync } from "../lib/data";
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
  // One clip can stand behind several coins: list it once. Clips from our test runs stay out, unless a link asked for one.
  const moments = useMemo(() => [...new Map(onePerClip((feed.data ?? []).filter((x) => x.moment && (isPost(x) || x.moment.author === w.address)), w.address).concat((feed.data ?? []).filter((x) => x.moment && x.moment.id === asked)).map((x) => [x.moment!.id, x.moment!] as const)).values()] as Moment[], [feed.data, asked, w.address]);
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
    const t = setTimeout(() => quoteXlmForUsdc(amount).then((q) => setXlmQuote(q.xlm)).catch((e) => setErr(`No XLM to USDC route right now: ${(e as Error).message}`)), 300);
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
        setBusy("Converting XLM to USDC…");
        swapTx = (await payInXlm(w.keypair, w.address!, amount)).txHash;
      }
      setBusy("Putting USDC on your video…");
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
        <SendScene tall>
          <button className="btn btn-ink btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : <span className="lime">Make a wallet to send</span>}</button>
          <ErrorBox error={w.error} />
        </SendScene>
        <RecentGifts moments={moments} />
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
        <section className="card sent-card">
          {m && (isPhoto(m) ? <img className="sent-clip" src={mediaUrl(m)} alt="" /> : <video className="sent-clip" src={`${mediaUrl(m)}#t=0.5`} poster={m.poster} muted playsInline loop autoPlay aria-hidden="true" />)}
          <div>
            <h2>{amount} USDC is on its way</h2>
            <div className="well mono sent-link">{done.link}</div>
            <p className="muted">Whoever opens this link first gets it.</p>
            <div className="sent-actions">
              <button className="btn btn-lime btn-huge" onClick={async () => { await navigator.clipboard?.writeText(done.link); setCopied(true); }}>
                <Icon d={copied ? I.check : I.copy} size={18} /> {copied ? "Copied" : "Copy link"}
              </button>
              <button className="btn btn-ink btn-huge" onClick={() => navigator.share?.({ title: "Money with a video, on Zinuk", url: done.link }).catch(() => undefined)} disabled={!("share" in navigator)}>
                <Icon d={I.send} size={18} /> Share
              </button>
            </div>
            {done.swapTx && <Tx hash={done.swapTx} label="XLM to USDC" />}
            <Tx hash={done.tx} label="On chain" />
            <button className="btn btn-ghost" onClick={() => { setDone(null); setCopied(false); }}>Send another</button>
          </div>
        </section>
      ) : (
        <div className="send-grid">
          <section className="card" style={{ display: "grid", gap: 10, alignContent: "start" }}>
            <h2 className="sec-h">The video</h2>
            {feed.loading && !feed.data ? (
              <div className="skeleton" style={{ height: 120 }} />
            ) : moments.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>No moments yet.</p>
            ) : (
              <div className="pickrow" role="radiogroup" aria-label="Pick a moment">
                {moments.slice(0, 8).map((x) => (
                  <button key={x.id} role="radio" aria-checked={sel === x.id} aria-label={x.title} className="pick" onClick={() => setSel(x.id)}>
                    {isPhoto(x) ? <img src={mediaUrl(x)} alt="" aria-hidden="true" /> : <video src={`${mediaUrl(x)}#t=0.5`} poster={x.poster} muted playsInline preload="metadata" aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
            <Link to="/app/post" className="btn btn-ghost btn-sm" style={{ justifySelf: "start" }}><Icon d={I.cam} size={16} /> Record one</Link>
          </section>

          <MoneyFrame title="The money" right={<span className="chip chip-ink"><span className="dot" /> testnet</span>}>
            <AmountWell
              label="Amount in USDC"
              value={amount}
              onChange={setAmount}
              unit="USDC"
              sub={payWith === "usdc" ? `You have ${usd(toUnits(String(usdcBal || 0)))}` : xlmQuote ? `About ${Number(xlmQuote).toFixed(2)} XLM` : "Finding a rate…"}
              right={payWith === "usdc" && usdcBal > 0 ? <button type="button" className="linkbtn" onClick={() => setAmount(String(Math.floor(usdcBal * 100) / 100))}>Max</button> : undefined}
            />
            <QuickChips options={["5", "10", "25", "50"]} value={amount} onPick={setAmount} fmt={(v) => v} />
            <div className="seg seg-wide" role="group" aria-label="Pay with">
              <button aria-pressed={payWith === "usdc"} onClick={() => setPayWith("usdc")}>Pay USDC</button>
              <button aria-pressed={payWith === "xlm"} onClick={() => setPayWith("xlm")}>Pay XLM</button>
            </div>
            {payWith === "xlm" && xlmQuote && (
              <RouteRow
                from={{ label: "You pay", value: `${Number(xlmQuote).toFixed(2)} XLM`, art: <UiArtImg name="swap-coins" size={40} float={false} /> }}
                to={{ label: "They get", value: `${amount} USDC`, art: <img src="/art/kit/sticker-home.png" width={40} height={40} alt="" /> }}
              />
            )}
            <div className="expiry">
              <div className="seg seg-wide" role="group" aria-label="Time to claim">
                {[1, 7, 30].map((d) => (
                  <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 1 ? "1 day" : `${d} days`}</button>
                ))}
              </div>
              <p className="muted">Unclaimed after {days === 1 ? "1 day" : `${days} days`}, it comes back.</p>
            </div>
            <ErrorBox error={err} />
            {payWith === "usdc" && w.balances && Number(amount) > usdcBal && !busy ? <GetUsdc /> : (
              <button className="btn btn-ink btn-huge btn-block" disabled={!!busy || !m || !Number(amount)} onClick={send}>
                {busy ? <Spinner label={busy} /> : <span className="lime">Send {amount || 0} USDC</span>}
              </button>
            )}
          </MoneyFrame>
        </div>
      )}

      {sent.length > 0 && (
        <section className="card" style={{ display: "grid", gap: 8 }}>
          <h2 className="sec-h">Sent by you</h2>
          {sent.map((s, i) => {
            const g: Gift | undefined = statuses.data?.[i];
            const expired = g && Number(g.expires_at) * 1000 < Date.now();
            return (
              <div key={s.id} className="holding" style={{ gridTemplateColumns: "1fr auto" }}>
                <div style={{ minWidth: 0 }}>
                  <b className="ellipsis" style={{ display: "block" }}>{s.amount} USDC with {s.moment}</b>
                  <span className="muted" style={{ display: "block", fontSize: 14 }}>
                    {ago(new Date(s.at).toISOString())} ago, {g ? (g.status === 1 ? "claimed" : g.status === 2 ? "taken back" : expired ? "expired" : "waiting") : "…"}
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
      <RecentGifts moments={moments} />
    </main>
  );
}

function SendScene({ children, tall }: { children?: ReactNode; tall?: boolean }) {
  return (
    <section className={`scene scene-lilac send-scene${tall ? " send-tall" : " slim"}`}>
      <img src="/art/scenes/send-scene.webp" alt="" aria-hidden="true" />
      <div>
        <h2>Money home, inside a video.</h2>
        {children}
      </div>
    </section>
  );
}

/** The newest gifts on the contract, whoever sent them. Amounts and states only: the links stay private. */
/** The last few gifts on chain, each with the clip it travelled in. A clip from a test run stays out, so that gift shows an envelope. */
function RecentGifts({ moments }: { moments: Moment[] }) {
  const list = useAsync(() => recentGifts(5), [], 30_000);
  if (!list.data?.length) return null;
  return (
    <section className="card" style={{ display: "grid", gap: 14 }}>
      <div className="list-head"><h2 className="sec-h">Latest gifts</h2><span className="chip">mostly test runs</span></div>
      <ul className="giftrow">
        {list.data.map((g) => {
          const m = moments.find((x) => x.mediaHash === Buffer.from(g.media_hash).toString("hex"));
          const pic = m && (isPhoto(m) ? mediaUrl(m) : m.poster);
          return (
            <li key={String(g.id)}>
              <img className={pic ? "is-clip" : undefined} src={pic || `/art/ui/${g.status === 1 ? "open-envelope" : "sealed-envelope"}.webp`} alt="" loading="lazy" />
              <b>{usd(g.amount)} USDC</b>
              <span>{g.status === 1 ? "Claimed" : g.status === 2 ? "Taken back" : Number(g.expires_at) * 1000 < Date.now() ? "Expired" : "Waiting"}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
