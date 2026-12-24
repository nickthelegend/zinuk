/** One launch in a wall of them: the clip, the name, what a coin costs now, and the curve it sits on. Every number is the coin contract's own. */
import { Link } from "react-router-dom";
import { buyEach, phaseAt, sampleAccount, windows } from "@zinuk/sdk";
import { isPhoto, mediaUrl } from "../lib/api";
import type { FeedItem } from "../lib/data";
import { countdown, price } from "../lib/format";
import { useNow } from "./feed";
import { KitAvatar, MiniCurve } from "./kit";
import { m, reveal } from "./motion";

export function CoinCard({ it, index = 0, label = false }: { it: FeedItem; index?: number; label?: boolean }) {
  const now = useNow();
  const c = it.coin!;
  const ph = phaseAt(c, now);
  const left = windows(c, now).commitLeft;
  return (
    <m.article className="cc" {...reveal(index)}>
      <Link to={`/app/coin/${c.id}`} aria-label={`${c.meta.title}, ${ph === "trading" ? `${price(buyEach(c))} USDC` : ph === "bidding" ? `takes bids for ${countdown(left)}` : "opening"}`}>
        <span className="cc-pic">
          {!it.moment ? <KitAvatar address={c.state.creator} size={96} />
            : isPhoto(it.moment) ? <img src={mediaUrl(it.moment)} alt="" loading="lazy" />
            : <video src={`${mediaUrl(it.moment)}#t=0.5`} poster={it.moment.poster} muted playsInline preload="metadata" aria-hidden="true" />}
          {ph !== "trading" && <span className="chip chip-lime">{ph === "bidding" ? `${countdown(left)} to bid` : "Opening"}</span>}
          {label && sampleAccount(c.state.creator) && <span className="chip cc-sample">Sample</span>}
        </span>
        <b className="ellipsis">{c.meta.title}</b>
        <span className="cc-foot">
          <span className="mono">{price(c.state.settled ? buyEach(c) : c.config.base_price)}</span>
          {c.state.settled && <MiniCurve base={Number(c.state.curve_base)} supply={c.config.curve_units} sold={c.state.curve_sold} w={56} h={24} />}
        </span>
      </Link>
    </m.article>
  );
}
