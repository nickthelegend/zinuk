/**
 * Posting, redone after the Nov 14 review (layout from Zora's create flow and
 * the m77 time strip): a step strip on top, the clip on the left with the
 * words and opening on the right on desktop, and one docked button. Flow: camera first (full-bleed, both cameras), then the words
 * (Claude Haiku drafts them from three frames; you edit), then the opening
 * (how long bids stay sealed), then one tap that stores the clip and launches
 * its coin on Stellar.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Buffer } from "buffer";
import { factory, launchMoment, practiceSlug, sampleAccount } from "@zinuk/sdk";
import { Recorder, framesOf, type Clip } from "../components/recorder";
import { Art, ErrorBox, Spinner, Tx } from "../components/ui";
import { More, PhaseStrip, StickyDock } from "../components/kit";
import { API, api, isPhoto, mediaUrl, type Moment } from "../lib/api";
import { useAsync } from "../lib/data";
import { notePosted } from "../lib/listed";
import { useWallet } from "../lib/wallet";
import { price } from "../lib/format";
import "./coin.css";

const WINDOWS: [number, string][] = [
  [60, "1 min"],
  [120, "2 min"],
  [600, "10 min"],
  [3600, "1 hour"],
  [86400, "1 day"],
];

type Words = { title: string; caption: string; summary: string; tags: string[]; ticker: string };

export default function Post() {
  const w = useWallet();
  const nav = useNavigate();
  const [clip, setClip] = useState<Clip | null>(null);
  const [frames, setFrames] = useState<string[]>([]);
  const [upload, setUpload] = useState<{ hash: string; url: string; bytes: number } | null>(null);
  const [words, setWords] = useState<Words | null>(null);
  const [writing, setWriting] = useState<"idle" | "busy" | "setup" | "error">("idle");
  const [writeErr, setWriteErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [win, setWin] = useState(600);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ coin: string; tx: string; waiting: boolean } | null>(null);
  const settings = useAsync(async () => (await factory()).read<{ auction_units: number; base_price: bigint; curve_units: number }>("settings"), []);
  const preview = useMemo(() => (clip ? URL.createObjectURL(clip.blob) : null), [clip]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const fileRef = useRef<HTMLInputElement>(null);
  const samples = useAsync(async () => (await api.moments()).filter((m) => !isPhoto(m) && !m.waiting && sampleAccount(m.author)).slice(0, 4), []);
  /** The words that came with a sample clip, used when there is no key for Haiku. */
  const fallback = useRef<Words | null>(null);
  async function takeSample(m: Moment) {
    setErr(null);
    setBusy("Fetching the sample clip…");
    try {
      const r = await fetch(mediaUrl(m));
      if (!r.ok) throw new Error(`The sample clip did not load (${r.status}).`);
      fallback.current = { title: m.title, caption: m.caption, summary: m.summary ?? "", tags: m.tags ?? [], ticker: practiceSlug(m.ticker).replace("-", "").slice(0, 12) };
      setNote("A sample clip, not my own");
      setWin(60);
      await take({ blob: new Blob([await r.arrayBuffer()], { type: m.mime }), seconds: m.seconds ?? 0, dual: false });
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  }

  async function take(c: Clip) {
    setClip(c);
    setErr(null);
    setWords(null);
    setUpload(null);
    try {
      const f = await framesOf(c.blob);
      setFrames(f.frames);
      setClip({ ...c, seconds: f.seconds });
      setBusy("Uploading the clip…");
      setUpload(await api.upload(c.blob));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function draft() {
    if (!clip || frames.length === 0) return;
    setWriting("busy");
    setWriteErr(null);
    try {
      const t = await api.write(frames, note, clip.seconds);
      setWords(t);
      setWriting("idle");
    } catch (e) {
      const m = (e as Error).message;
      setWriteErr(m);
      setWriting(m.startsWith("Setup required") ? "setup" : "error");
      if (!words) setWords(fallback.current ?? { title: "", caption: "", summary: "", tags: [], ticker: "" });
    }
  }
  useEffect(() => {
    if (frames.length && !words && writing === "idle") void draft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames]);

  async function launch() {
    if (!w.signer || !w.address || !upload || !words || !clip) return;
    setErr(null);
    try {
      const slug = words.ticker.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
      if (!slug) throw new Error("Give the coin a ticker (letters and digits).");
      if (!words.title.trim() || !words.caption.trim()) throw new Error("A moment needs a title and a caption.");
      setBusy("Saving the moment…");
      const m = await api.addMoment({
        mediaHash: upload.hash, mime: clip.blob.type, bytes: upload.bytes, seconds: clip.seconds, dual: clip.dual, author: w.address,
        note, title: words.title, caption: words.caption, summary: words.summary, tags: words.tags, ticker: slug, poster: frames[0],
      });
      notePosted(m.id);
      setBusy("Launching its coin on Stellar…");
      const r = await launchMoment(w.signer, { slug, title: words.title.slice(0, 60), media: `${API || location.origin}${upload.url}`, media_hash: Buffer.from(upload.hash, "hex"), kind: 0 }, win, win);
      notePosted(r.result);
      // Nobody else can find a launch this short in time, so the sample bidders come by themselves.
      if (win <= 120) void api.inviteBidders(r.result).catch(() => undefined);
      await api.linkCoin(m.id, r.result);
      setDone({ coin: r.result, tx: r.txHash, waiting: !!m.waiting });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const step = done ? 4 : !clip ? 1 : !words ? 2 : 3;
  const s = settings.data;

  return (
    <main className="page post">
      <div className="page-head">
        <h1>New launch</h1>
      </div>
      <PhaseStrip
        label="Steps"
        now={step - 1}
        cells={[
          { label: "Record" },
          { label: "Words" },
          { label: "Bids" },
          { label: "Live" },
        ]}
      />

      {!w.address && (
        <div className="topup on-paper">
          <span>A post needs a testnet wallet.</span>
          <button className="btn btn-ink btn-sm" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label="Making it…" /> : <span className="lime">Make one</span>}</button>
        </div>
      )}

      {!clip ? (
        <>
          <div className="rec-grid">
            <Recorder onClip={(c) => { fallback.current = null; void take(c); }} />
            <section className="card rec-side">
              <h2 className="sec-h">Or use a sample clip</h2>
              {samples.data?.length ? (
                <div className="rec-samples">
                  {samples.data.map((m) => (
                    <button key={m.id} type="button" disabled={!!busy} aria-label={m.title} onClick={() => void takeSample(m)}>
                      <img src={m.poster} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              ) : samples.error ? <ErrorBox error={samples.error} /> : <div className="skeleton" style={{ height: 180 }} />}
              <button className="btn btn-line" disabled={!!busy} onClick={() => fileRef.current?.click()}>Upload a clip</button>
              {busy && <Spinner label={busy} />}
            </section>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              fallback.current = null;
              if (f) void take({ blob: f, seconds: 0, dual: false });
            }}
          />
          <ErrorBox error={err} />
        </>
      ) : done ? (
        <section className="card sent-card">
          <video className="sent-clip" src={preview ?? undefined} autoPlay muted loop playsInline aria-label="Your clip" />
          <div>
            <h2>It takes bids now</h2>
            <p className="muted">Bids stay sealed for {WINDOWS.find((x) => x[0] === win)?.[1]}.{done.waiting && " Share the link: others find it in the lists once we've looked at it."}</p>
            <button className="btn btn-lime btn-huge btn-block" onClick={() => nav(`/app/coin/${done.coin}`)}>Open the launch</button>
            <Tx hash={done.tx} label="On chain" />
          </div>
        </section>
      ) : (
        <div className="post-grid">
          <div className="post-clip">
            <video src={preview ?? undefined} autoPlay muted loop playsInline aria-label="Your recorded clip" />
            <div className="post-clip-meta">
              <span className="chip reel-chip">{clip.dual ? "Both cameras" : "One camera"}{clip.seconds ? `, ${clip.seconds.toFixed(0)}s` : ""}</span>
              {busy && !upload && <span className="chip reel-chip">Uploading…</span>}
            </div>
            <button className="btn btn-sm post-retake" onClick={() => { setClip(null); setFrames([]); setWords(null); setUpload(null); setDone(null); setWriting("idle"); }}>
              Retake
            </button>
          </div>

          <div className="post-side">
          <section className="card" style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h2 className="sec-h">Words</h2>
              <span className="chip chip-lilac">{writing === "busy" ? "Claude Haiku is writing" : writing === "idle" && words ? "drafted by Claude Haiku" : fallback.current ? "from the sample clip" : "your own words"}</span>
            </div>
            {writing === "busy" && <div className="art-line"><Art name="quill" size={56} /><Spinner label="Looking at three frames…" /></div>}
            {writing === "setup" && <div className="setup-box art-line"><Art name="plug" size={52} float={false} /><span>{writeErr}{fallback.current ? "" : " Write your own below."}</span></div>}
            {writing === "error" && <ErrorBox error={writeErr} />}
            {words && (
              <>
                <label className="field">
                  <span>Title <em className="faint mono" style={{ fontStyle: "normal" }}>{words.title.length}/60</em></span>
                  <input className="input" value={words.title} maxLength={60} onChange={(e) => setWords({ ...words, title: e.target.value })} />
                </label>
                <label className="field">
                  <span>Caption <em className="faint mono" style={{ fontStyle: "normal" }}>{words.caption.length}/200</em></span>
                  <textarea className="textarea" value={words.caption} maxLength={200} onChange={(e) => setWords({ ...words, caption: e.target.value })} />
                </label>
                <label className="field">
                  <span>Ticker</span>
                  <div style={{ position: "relative" }}>
                    <span className="mono" style={{ position: "absolute", left: 16, top: 15, fontWeight: 600, color: "var(--pos)" }}>$</span>
                    <input className="input mono" style={{ paddingLeft: 30, textTransform: "uppercase" }} value={words.ticker} maxLength={12} onChange={(e) => setWords({ ...words, ticker: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
                  </div>
                </label>
              </>
            )}
            <div className="post-more">
              {words?.summary && <More label="Alt text"><p className="muted" style={{ margin: 0 }}>{words.summary}</p></More>}
              <More label="Ask Haiku again">
                <div style={{ display: "grid", gap: 10 }}>
                  <input className="input" value={note} maxLength={300} placeholder="Grandma's 80th, Lagos" aria-label="Anything Haiku should know" onChange={(e) => setNote(e.target.value)} />
                  <button className="btn btn-ink" onClick={draft} disabled={writing === "busy" || frames.length === 0}>Write it again</button>
                </div>
              </More>
            </div>
          </section>

          <section className="card" style={{ display: "grid", gap: 14 }}>
            <h2 className="sec-h">Bids stay sealed for</h2>
            <div className="seg seg-wide" role="group" aria-label="Sealed-bid window">
              {WINDOWS.map(([v, l]) => (
                <button key={v} aria-pressed={win === v} onClick={() => setWin(v)}>{l}</button>
              ))}
            </div>
            {s ? (
              <div className="stat-row two">
                <div><b>{s.auction_units}</b><span>coins</span></div>
                <div><b>{price(s.base_price)}</b><span>lowest bid</span></div>
              </div>
            ) : (
              <div className="skeleton" style={{ height: 70 }} />
            )}
          </section>
          <StickyDock>
            <ErrorBox error={err} />
            <button className="btn btn-ink btn-huge" disabled={!!busy || !upload || !words || !w.signer} onClick={launch}>
              {busy ? <Spinner label={busy} /> : <span className="lime">Post and open bids</span>}
            </button>
          </StickyDock>
          </div>
        </div>
      )}
    </main>
  );
}
