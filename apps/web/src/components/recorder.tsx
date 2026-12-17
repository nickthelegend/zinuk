/**
 * Dual-camera recorder. Opens the back and the front camera at the same time
 * where the browser allows it, draws both onto one canvas (front camera as a
 * rounded inset), and records the canvas with the microphone. Falls back to
 * one camera and says so; never pretends a second camera exists.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { I, Icon } from "./ui";

export interface Clip {
  blob: Blob;
  seconds: number;
  dual: boolean;
}

const MAX_SECS = 30;
const W = 720, H = 1280;

function pickMime() {
  for (const t of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]) if (MediaRecorder.isTypeSupported?.(t)) return t;
  return "";
}

function drawCover(ctx: CanvasRenderingContext2D, v: HTMLVideoElement, x: number, y: number, w: number, h: number, mirror = false) {
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return;
  const s = Math.max(w / vw, h / vh);
  const dw = vw * s, dh = vh * s;
  ctx.save();
  if (mirror) {
    ctx.translate(x + w, y);
    ctx.scale(-1, 1);
    ctx.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } else ctx.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

export function Recorder({ onClip }: { onClip: (c: Clip) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const back = useRef<HTMLVideoElement>(null);
  const front = useRef<HTMLVideoElement>(null);
  const streams = useRef<MediaStream[]>([]);
  const rec = useRef<MediaRecorder | null>(null);
  const raf = useRef(0);
  const [status, setStatus] = useState<"idle" | "starting" | "live" | "recording">("idle");
  const [dual, setDual] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [secs, setSecs] = useState(0);
  const [swap, setSwapState] = useState(false);
  const swapRef = useRef(false);
  const setSwap = (v: boolean) => { swapRef.current = v; setSwapState(v); };

  const stopAll = useCallback(() => {
    cancelAnimationFrame(raf.current);
    for (const s of streams.current) s.getTracks().forEach((t) => t.stop());
    streams.current = [];
  }, []);
  useEffect(() => stopAll, [stopAll]);

  async function start() {
    setErr(null);
    setStatus("starting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't open a camera here (it needs HTTPS or localhost).");
      const main = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true });
      streams.current.push(main);
      back.current!.srcObject = main;
      await back.current!.play();
      // Second camera: only if the device has another one and the browser lets both run.
      let second: MediaStream | null = null;
      try {
        const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
        const mainId = main.getVideoTracks()[0]?.getSettings().deviceId;
        const other = devs.find((d) => d.deviceId && d.deviceId !== mainId);
        if (other) second = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: other.deviceId } }, audio: false });
      } catch {
        second = null;
      }
      if (second) {
        streams.current.push(second);
        front.current!.srcObject = second;
        await front.current!.play();
        setDual(true);
        setNote(null);
      } else {
        setDual(false);
        setNote("One camera here: this device or browser won't run two at once, so the clip uses one.");
      }
      const ctx = canvas.current!.getContext("2d")!;
      const loop = () => {
        ctx.fillStyle = "#07080a";
        ctx.fillRect(0, 0, W, H);
        const sw = swapRef.current && !!second;
        const big = sw ? front.current! : back.current!;
        const small = sw ? back.current! : front.current!;
        drawCover(ctx, big, 0, 0, W, H, sw);
        if (second) {
          const pw = 220, ph = 300, px = 28, py = 28;
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 28);
          ctx.clip();
          drawCover(ctx, small, px, py, pw, ph, !sw);
          ctx.restore();
          ctx.lineWidth = 6;
          ctx.strokeStyle = "#D6FF3D";
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 28);
          ctx.stroke();
        }
        raf.current = requestAnimationFrame(loop);
      };
      loop();
      setStatus("live");
    } catch (e) {
      stopAll();
      setStatus("idle");
      const name = (e as Error).name;
      setErr(name === "NotAllowedError" ? "Camera permission was refused. Allow it in the browser, or upload a clip instead." : name === "NotFoundError" ? "No camera found on this device. Upload a clip instead." : (e as Error).message);
    }
  }

  function record() {
    const mime = pickMime();
    if (!mime) return setErr("This browser can't record video (no MediaRecorder support). Upload a clip instead.");
    const out = canvas.current!.captureStream(30);
    const audio = streams.current[0]?.getAudioTracks()[0];
    if (audio) out.addTrack(audio);
    const chunks: Blob[] = [];
    const r = new MediaRecorder(out, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const t0 = Date.now();
    r.onstop = () => {
      const seconds = (Date.now() - t0) / 1000;
      stopAll();
      setStatus("idle");
      onClip({ blob: new Blob(chunks, { type: mime.split(";")[0] }), seconds, dual });
    };
    rec.current = r;
    r.start(250);
    setStatus("recording");
    setSecs(0);
    const tick = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      setSecs(s);
      if (s >= MAX_SECS || r.state !== "recording") {
        clearInterval(tick);
        if (r.state === "recording") r.stop();
      }
    }, 200);
  }

  return (
    <div className="rec">
      <canvas ref={canvas} width={W} height={H} className="rec-canvas" aria-label="Camera preview" />
      <video ref={back} muted playsInline hidden />
      <video ref={front} muted playsInline hidden />
      {status === "idle" && (
        <div className="rec-idle">
          <img src="/art/new/dual-cam.png" width={150} height={150} alt="A camera next to a mirror showing its other side" className="float" />
          <h2>Record a moment</h2>
          <p>Both cameras at once where your phone allows it. Up to {MAX_SECS} seconds.</p>
          {err && <div className="error-box" role="alert" style={{ textAlign: "left" }}>{err}</div>}
          <button className="btn btn-lime" onClick={start}>
            <Icon d={I.cam} size={20} /> Open camera
          </button>
        </div>
      )}
      {status === "starting" && <div className="rec-idle"><p>Opening the camera…</p></div>}
      {(status === "live" || status === "recording") && (
        <>
          <div className="rec-top">
            <span className="chip reel-chip">{dual ? "Both cameras" : "One camera"}</span>
            {status === "recording" && <span className="chip chip-neg" style={{ background: "#d92d20", color: "#fff" }}>● {secs.toFixed(0)}s / {MAX_SECS}s</span>}
          </div>
          {note && <p className="rec-note">{note}</p>}
          <div className="rec-controls">
            {dual && status === "live" ? (
              <button className="icon-btn" style={{ background: "rgba(255,255,255,0.16)", color: "#fff" }} onClick={() => setSwap(!swap)} aria-label="Swap cameras">
                <Icon d={I.flip} />
              </button>
            ) : (
              <span style={{ width: 44 }} />
            )}
            <button className={`rec-shutter ${status === "recording" ? "on" : ""}`} onClick={() => (status === "recording" ? rec.current?.stop() : record())} aria-label={status === "recording" ? "Stop recording" : "Start recording"}>
              <span />
            </button>
            <button className="icon-btn" style={{ background: "rgba(255,255,255,0.16)", color: "#fff" }} onClick={() => { stopAll(); setStatus("idle"); }} aria-label="Close camera">
              <Icon d={I.close} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Three JPEG frames (15%, 50%, 85%) and a poster from a clip, for Haiku and the feed. */
export async function framesOf(blob: Blob): Promise<{ frames: string[]; seconds: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.src = url;
    await new Promise<void>((res, rej) => {
      v.onloadedmetadata = () => res();
      v.onerror = () => rej(new Error("This clip can't be decoded by the browser."));
    });
    // MediaRecorder webm has no duration until it is read to the end.
    if (!isFinite(v.duration)) {
      v.currentTime = 1e9;
      await new Promise((r) => (v.ontimeupdate = r));
    }
    const d = isFinite(v.duration) ? v.duration : 1;
    const c = document.createElement("canvas");
    const scale = 512 / Math.max(v.videoWidth, v.videoHeight);
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const ctx = c.getContext("2d")!;
    const frames: string[] = [];
    for (const f of [0.15, 0.5, 0.85]) {
      v.currentTime = Math.min(d * f, Math.max(0, d - 0.05));
      await new Promise((r) => (v.onseeked = r));
      ctx.drawImage(v, 0, 0, c.width, c.height);
      frames.push(c.toDataURL("image/jpeg", 0.8));
    }
    return { frames, seconds: d };
  } finally {
    URL.revokeObjectURL(url);
  }
}
