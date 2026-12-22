/**
 * Posting, redone after the Nov 14 review (layout from Zora's create flow and
 * the m77 time strip): a step strip on top, the clip on the left with the
 * words and opening on the right on desktop, and one docked button. Flow: camera first (full-bleed, both cameras), then the words
 * (Claude Haiku drafts them from three frames; you edit), then the opening
 * (how long bids stay sealed), then one tap that stores the clip and launches
 * its coin on Stellar.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Buffer } from "buffer";
import { factory, launchMoment, practiceSlug, sampleAccount } from "@juno/sdk";
import { Recorder, framesOf, type Clip } from "../components/recorder";
import { ErrorBox, Spinner, Tx } from "../components/ui";
import { PhaseStrip, StickyDock, UiArtImg } from "../components/kit";
import { api, isPhoto, mediaUrl, type Moment } from "../lib/api";
import { useAsync } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { price } from "../lib/format";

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
  const [done, setDone] = useState<{ coin: string; tx: string } | null>(null);
  const settings = useAsync(async () => (await factory()).read<{ auction_units: number; base_price: bigint; curve_units: number }>("settings"), []);
  const preview = useMemo(() => (clip ? URL.createObjectURL(clip.blob) : null), [clip]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const fileRef = useRef<HTMLInputElement>(null);
  const samples = useAsync(async () => (await api.moments()).filter((m) => !isPhoto(m) && sampleAccount(m.author)).slice(0, 4), []);
  /** The words that came with a sample clip, used when there is no key for Haiku. */
  const fallback = useRef<Words | null>(null);
  async function takeSample(m: Moment) {
    setErr(null);
    setBusy("Fetching the sample clip…");
    try {
      const r = await fetch(mediaUrl(m));
      if (!r.ok) throw new Error(`The sample clip did not load (${r.status}).`);
      fallback.current = { title: m.title, caption: m.caption, summary: m.summary ?? "", tags: m.tags ?? [], ticker: practiceSlug(m.ticker).replace("-", "").slice(0, 12) };
      setNote("A Juno sample clip, not my own");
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
      setBusy("Launching its coin on Stellar…");
      const r = await launchMoment(w.signer, { slug, title: words.title.slice(0, 60), media: `${location.origin}${upload.url}`, media_hash: Buffer.from(upload.hash, "hex"), kind: 0 }, win, win);
      await api.linkCoin(m.id, r.result);
      setDone({ coin: r.result, tx: r.txHash });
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
        <h1>New moment</h1>
        <span className="chip chip-ink">launches its own coin</span>
      </div>
      <PhaseStrip
        label="Steps"
        now={step - 1}
        cells={[
          { label: "Record", sub: clip ? `${clip.dual ? "2 cams" : "1 cam"} · ${clip.seconds ? clip.seconds.toFixed(0) + "s" : "…"}` : "both cameras" },
          { label: "Words", sub: !words ? "Claude Haiku" : writing === "idle" ? "drafted" : "ready" },
          { label: "Opening", sub: WINDOWS.find((x) => x[0] === win)?.[1] },
          { label: "Live", sub: done ? "on Stellar" : "its own coin" },
        ]}
      />

      {!w.address && (
        <div className="topup on-paper">
          <span>You need a Juno wallet to launch a coin. It's a testnet account in this browser.</span>
          <button className="btn btn-ink btn-sm" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label="Making it…" /> : <span className="lime">Make one</span>}</button>
        </div>
      )}

      {!clip ? (
        <>
          <div className="rec-grid">
            <Recorder onClip={(c) => { fallback.current = null; void take(c); }} />
            <section className="card rec-side">
              <h2 className="sec-h">No camera here?</h2>
              <p className="muted" style={{ margin: 0 }}>Post one of our sample clips from your own wallet. Its coin and its opening are real, on testnet.</p>
              {samples.data?.length ? (
                <div className="rec-samples">
                  {samples.data.map((m) => (
                    <button key={m.id} type="button" disabled={!!busy} onClick={() => void takeSample(m)}>
                      <img src={m.poster} alt="" loading="lazy" />
                      <span>{m.title}</span>
                    </button>
                  ))}
                </div>
              ) : samples.error ? <ErrorBox error={samples.error} /> : <div className="skeleton" style={{ height: 180 }} />}
              <button className="btn btn-line" disabled={!!busy} onClick={() => fileRef.current?.click()}>Upload your own clip</button>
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
        <div className="card" style={{ display: "grid", gap: 12, justifyItems: "center", textAlign: "center" }}>
          <UiArtImg name="coin-face" size={130} />
          <h2 style={{ margin: 0, fontSize: 26, fontWeight: 900, letterSpacing: "-0.03em" }}>Your moment is live</h2>
          <p className="muted" style={{ margin: 0 }}>
            Sealed bids are open for {WINDOWS.find((x) => x[0] === win)?.[1]}. Nobody can see a bid until the reveal. Posting alone? Invite Juno's sample bidders from the coin page.
          </p>
          <Tx hash={done.tx} label="Launch transaction" />
          <button className="btn btn-lime btn-block" onClick={() => nav(`/app/coin/${done.coin}`)}>Open the coin</button>
        </div>
      ) : (
        <div className="post-grid">
          <div className="post-clip">
            <video src={preview ?? undefined} autoPlay muted loop playsInline aria-label="Your recorded clip" />
            <div className="post-clip-meta">
              <span className="chip reel-chip">{clip.dual ? "Both cameras" : "One camera"} · {clip.seconds ? `${clip.seconds.toFixed(0)}s` : "…"}</span>
              <span className="chip reel-chip">{busy && !upload ? "Uploading…" : upload ? `Stored · ${(upload.bytes / 1e6).toFixed(1)} MB` : ""}</span>
            </div>
            <button className="btn btn-sm post-retake" onClick={() => { setClip(null); setFrames([]); setWords(null); setUpload(null); setDone(null); setWriting("idle"); }}>
              Retake
            </button>
          </div>

          <div className="post-side">
          <section className="card" style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, letterSpacing: "-0.02em" }}>Words</h2>
              <span className="chip chip-lilac">{writing === "busy" ? "Claude Haiku is writing" : writing === "idle" && words ? "drafted by Claude Haiku" : fallback.current ? "from the sample clip" : "your own words"}</span>
            </div>
            <label className="field">
              <span>Anything Haiku should know? <em className="faint" style={{ fontStyle: "normal" }}>optional</em></span>
              <input className="input" value={note} maxLength={300} placeholder="Grandma's 80th, Lagos" onChange={(e) => setNote(e.target.value)} />
            </label>
            {writing === "busy" && <div className="art-line"><UiArtImg name="pencil-sparkle" size={56} /><Spinner label="Haiku is looking at three frames…" /></div>}
            {writing === "setup" && <div className="setup-box art-line"><UiArtImg name="setup-plug" size={52} float={false} /><span>{writeErr} {fallback.current ? "The words below came with the sample clip. Change them as you like." : "Write them yourself below."}</span></div>}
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
                    <span className="mono" style={{ position: "absolute", left: 16, top: 15, fontWeight: 700, color: "var(--pos)" }}>$</span>
                    <input className="input mono" style={{ paddingLeft: 30, textTransform: "uppercase" }} value={words.ticker} maxLength={12} onChange={(e) => setWords({ ...words, ticker: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
                  </div>
                </label>
                {words.summary && <p className="muted" style={{ margin: 0, fontSize: 15 }}>Alt text: {words.summary}</p>}
              </>
            )}
            <button className="btn btn-ghost btn-sm" style={{ justifySelf: "start" }} onClick={draft} disabled={writing === "busy" || frames.length === 0}>
              Ask Haiku again
            </button>
          </section>

          <section className="card" style={{ display: "grid", gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, letterSpacing: "-0.02em" }}>Opening</h2>
            <p className="muted" style={{ margin: 0 }}>Bids stay sealed for this long, then everyone has the same time to open theirs. All winners pay one price.</p>
            <div className="seg" role="group" aria-label="Sealed-bid window" style={{ flexWrap: "wrap" }}>
              {WINDOWS.map(([v, l]) => (
                <button key={v} aria-pressed={win === v} onClick={() => setWin(v)}>{l}</button>
              ))}
            </div>
            <PhaseStrip
              label="What happens after you post"
              now={-1}
              cells={[
                { label: "Sealed bids", sub: WINDOWS.find((x) => x[0] === win)?.[1] },
                { label: "Reveal", sub: WINDOWS.find((x) => x[0] === win)?.[1] },
                { label: "One price", sub: "anyone settles" },
                { label: "Curve", sub: "+ floor vault" },
              ]}
            />
            {s ? (
              <div className="stat-row">
                <div><b>{s.auction_units}</b><span>coins in the opening</span></div>
                <div><b>{price(s.base_price)}</b><span>USDC lowest bid</span></div>
                <div><b>{s.curve_units}</b><span>more on the curve</span></div>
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
