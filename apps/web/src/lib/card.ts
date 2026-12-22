/**
 * The share card: one 1080 x 1350 picture of a coin, drawn in the browser from
 * the coin contract's numbers and its bid book. Nothing on it is typed in.
 */
import { ladder, sampleAccount, type Bid, type CoinView } from "@juno/sdk";
import { price, short } from "./format";
import { mediaUrl, isPhoto, type Moment } from "./api";

const W = 1080, H = 1350, P = 64;
const INK = "#12150e", LIME = "#d6ff3d", LILAC = "#c9b6ff", PAPER = "#f3f7ee";

const image = (src: string) => new Promise<HTMLImageElement | null>((ok) => {
  const im = new Image();
  im.crossOrigin = "anonymous";
  im.onload = () => ok(im);
  im.onerror = () => ok(null);
  im.src = src;
});
function round(x: CanvasRenderingContext2D, l: number, t: number, w: number, h: number, r: number) {
  x.beginPath();
  x.roundRect(l, t, w, h, r);
}
/** Shrinks a line until it fits, then cuts it with an ellipsis. */
function line(x: CanvasRenderingContext2D, text: string, at: [number, number], max: number, size: number, weight: number, min = 34) {
  let s = size;
  const font = () => (x.font = `${weight} ${s}px "Urbanist Variable", Urbanist, sans-serif`);
  font();
  while (x.measureText(text).width > max && s > min) { s -= 2; font(); }
  let t = text;
  while (x.measureText(t).width > max && t.length > 2) t = `${t.slice(0, -2).trimEnd()}…`;
  x.fillText(t, at[0], at[1]);
}

export async function drawCard(canvas: HTMLCanvasElement, v: CoinView, bids: Bid[], m: Moment | null) {
  canvas.width = W;
  canvas.height = H;
  const x = canvas.getContext("2d")!;
  await Promise.all([document.fonts.load('900 60px "Urbanist Variable"'), document.fonts.load('700 30px "Space Mono"')]).catch(() => undefined);
  const [pic, mark] = await Promise.all([m ? image(isPhoto(m) ? mediaUrl(m) : (m.poster ?? "")) : null, image("/art/juno-mark.webp")]);
  const l = ladder(bids, v.config.auction_units);
  const settled = v.state.settled;

  x.fillStyle = INK;
  x.fillRect(0, 0, W, H);
  // The clip's frame, across the top, fading into the ink.
  const top = 640;
  if (pic) {
    const k = Math.max(W / pic.width, top / pic.height);
    const w = pic.width * k, h = pic.height * k;
    x.drawImage(pic, (W - w) / 2, (top - h) * 0.42, w, h);
    x.fillStyle = INK;
    x.fillRect(0, top, W, H - top);
  } else {
    const g = x.createRadialGradient(W / 2, 260, 40, W / 2, 260, 620);
    g.addColorStop(0, "#4b3f86");
    g.addColorStop(1, INK);
    x.fillStyle = g;
    x.fillRect(0, 0, W, top);
  }
  const fade = x.createLinearGradient(0, top - 330, 0, top);
  fade.addColorStop(0, "rgba(18,21,14,0)");
  fade.addColorStop(1, INK);
  x.fillStyle = fade;
  x.fillRect(0, top - 330, W, 331);

  if (mark) {
    x.save();
    round(x, P, 48, 64, 64, 18);
    x.clip();
    x.drawImage(mark, P, 48, 64, 64);
    x.restore();
  }
  x.fillStyle = "#fff";
  x.shadowColor = "rgba(0,0,0,0.5)";
  x.shadowBlur = 14;
  x.font = '900 52px "Urbanist Variable", Urbanist, sans-serif';
  x.fillText("juno", P + 78, 98);
  x.shadowBlur = 0;

  x.font = '700 34px "Space Mono", monospace';
  const tag = `$${v.meta.slug}`;
  const tw = x.measureText(tag).width + 44;
  x.fillStyle = LIME;
  round(x, P, top - 118, tw, 60, 30);
  x.fill();
  x.fillStyle = INK;
  x.fillText(tag, P + 22, top - 76);
  if (sampleAccount(v.state.creator)) {
    x.font = '800 28px "Urbanist Variable", Urbanist, sans-serif';
    x.fillStyle = LILAC;
    round(x, P + tw + 14, top - 118, 186, 60, 30);
    x.fill();
    x.fillStyle = "#2f1b78";
    x.fillText("Juno sample", P + tw + 34, top - 78);
  }
  x.fillStyle = "#fff";
  line(x, v.meta.title.replace(/ \(practice opening\)$/, ""), [P, top + 28], W - 2 * P, 68, 900);

  // The one price, then the bids it cleared.
  x.fillStyle = "rgba(243,247,238,0.72)";
  x.font = '600 34px "Urbanist Variable", Urbanist, sans-serif';
  x.fillText(settled ? (l.sold ? "Everyone who won paid one price" : "Nobody bid in the opening") : v.phase === "bidding" ? "Sealed bids are open" : "The envelopes are opening", P, top + 104);
  x.fillStyle = LIME;
  x.font = '900 128px "Urbanist Variable", Urbanist, sans-serif';
  const big = settled ? (l.sold ? price(v.state.clearing_price) : "No sale") : `${v.state.bids} ${v.state.bids === 1 ? "bid" : "bids"}`;
  x.fillText(big, P - 4, top + 222);
  if (settled && l.sold) {
    const bw = x.measureText(big).width;
    x.font = '800 44px "Urbanist Variable", Urbanist, sans-serif';
    x.fillText("USDC a coin", P + bw + 20, top + 220);
  }

  const y0 = 1188, h0 = 220, gw = W - 2 * P;
  if (settled && l.rows.length) {
    const span = Math.max(l.wanted, l.units), max = Number(l.rows[0]!.maxPrice);
    for (const r of l.rows) {
      const a = P + (r.from / span) * gw, w = ((r.to - r.from) / span) * gw - 6, h = (Number(r.maxPrice) / max) * h0;
      x.fillStyle = r.result === "outbid" ? "rgba(255,255,255,0.12)" : "rgba(201,182,255,0.42)";
      round(x, a, y0 - h, w, h, 10);
      x.fill();
      if (r.won) {
        x.fillStyle = LIME;
        const ph = (Number(l.price) / max) * h0;
        round(x, a, y0 - ph, w * (r.won / r.amount), ph, 6);
        x.fill();
      }
    }
    const yl = y0 - (Number(l.price) / max) * h0;
    x.fillStyle = LIME;
    x.fillRect(P - 14, yl - 3, gw + 28, 6);
  }
  x.fillStyle = PAPER;
  x.font = '700 32px "Urbanist Variable", Urbanist, sans-serif';
  const foot = settled
    ? `${l.rows.length} sealed bids asked for ${l.wanted} coins, ${l.units} were on offer`
    : `${v.config.auction_units} coins, from ${price(v.config.base_price)} USDC each`;
  x.fillText(foot, P, 1250);
  x.fillStyle = "rgba(243,247,238,0.6)";
  x.font = '400 26px "Space Mono", monospace';
  x.fillText(`Stellar testnet  ${short(v.id, 8)}`, P, 1298);
}
