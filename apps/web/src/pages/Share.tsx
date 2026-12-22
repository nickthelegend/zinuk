/** A coin's share card: a picture to post, drawn from the coin contract and its bid book. */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { bidBook, bytesToHex, coinNow, momentFor } from "@juno/sdk";
import { ErrorBox, I, Icon, Skeleton, State } from "../components/ui";
import { api, type Moment } from "../lib/api";
import { drawCard } from "../lib/card";
import { loadHouse, useAsync } from "../lib/data";
import { acctUrl } from "../lib/format";

export default function Share() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const data = useAsync(async () => {
    const [view, moments] = await Promise.all([coinNow(id), api.moments().catch(() => [] as Moment[]), loadHouse()]);
    return { view, bids: await bidBook(view), moment: momentFor(moments, id, bytesToHex(view.meta.media_hash)) };
  }, [id]);
  const d = data.data;
  useEffect(() => {
    if (!d || !ref.current) return;
    drawCard(ref.current, d.view, d.bids, d.moment).then(() => setReady(true), (e) => setErr((e as Error).message));
  }, [d]);
  const file = () => new Promise<File>((ok, no) => ref.current!.toBlob((b) => (b ? ok(new File([b], `juno-${d!.view.meta.slug.toLowerCase()}.png`, { type: "image/png" })) : no(new Error("This browser could not make the picture."))), "image/png"));
  const link = `${location.origin}/app/coin/${id}`;
  const act = (f: () => Promise<string | null>) => () => void f().then((n) => n && setNote(n), (e) => (e as Error).name !== "AbortError" && setErr((e as Error).message));
  const save = act(async () => {
    const a = document.createElement("a");
    const f = await file();
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return "Saved to your downloads.";
  });
  const copy = act(async () => (await navigator.clipboard.writeText(link), "Link copied."));
  const send = act(async () => {
    await navigator.share({ files: [await file()], title: `$${d!.view.meta.slug} on Juno`, url: link });
    return null;
  });
  const canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "a.png", { type: "image/png" })] });

  return (
    <main className="page share">
      <div className="page-head">
        <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon d={I.back} /></button>
        <Link to="/app" className="chip chip-tall">Open Juno</Link>
      </div>
      {data.error && !d ? (
        <div className="card"><State art="safe-ticket" title="No coin to share" body={data.error}><Link className="btn btn-lime" to="/app/trade">All coins</Link></State></div>
      ) : (
        <div className="share-grid">
          <div className="share-card">
            {!ready && <Skeleton h={560} />}
            <canvas ref={ref} style={{ display: ready ? "block" : "none" }} role="img" aria-label={d ? `Share card for $${d.view.meta.slug}, ${d.view.meta.title}` : "Share card"} />
          </div>
          <div className="share-side">
            <h1>Share <span>${d?.view.meta.slug ?? "…"}</span></h1>
            <p className="muted">The price, the bids and the coins on this card are read from the coin's contract on Stellar testnet when you open the page.</p>
            <ErrorBox error={err} />
            <button className="btn btn-lime btn-huge" disabled={!ready} onClick={save}>Save the picture</button>
            <div className="share-row">
              <button className="btn btn-ink" onClick={copy}><Icon d={I.copy} size={18} /> Copy link</button>
              {canShare && <button className="btn btn-ink" disabled={!ready} onClick={send}><Icon d={I.send} size={18} /> Share</button>}
            </div>
            {note && <div className="ok-box" role="status">{note}</div>}
            <Link className="btn btn-line" to={`/app/coin/${id}`}>See the coin</Link>
            <a className="muted share-proof" href={acctUrl(id)} target="_blank" rel="noreferrer">Check it on stellar.expert <Icon d={I.ext} size={14} /></a>
          </div>
        </div>
      )}
    </main>
  );
}
