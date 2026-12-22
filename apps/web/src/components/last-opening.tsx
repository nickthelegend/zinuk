/** The newest settled moment opening, replayed from its bid book. Home shows it beside the feed; the landing shows it large. */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { bidBook } from "@juno/sdk";
import { isPost, loadFeed, useAsync, type FeedItem } from "../lib/data";
import { OpeningStage } from "./opening";

export function LastOpening({ items, compact = false }: { items?: FeedItem[]; compact?: boolean }) {
  const it = items?.find((x) => x.coin?.state.settled && x.coin.state.revealed >= 3);
  const c = it?.coin;
  const bids = useAsync(async () => (c ? bidBook(c) : null), [c?.id]);
  if (!c || !bids.data) return null;
  return (
    <section className="ink-panel last-opening">
      <h2 className="sec-h"><Link to={`/app/coin/${c.id}`}>${c.meta.slug}</Link> opened at one price</h2>
      <OpeningStage view={c} bids={bids.data} compact={compact} />
    </section>
  );
}

/** The same thing with its own feed read, loaded after the landing's first paint. */
export default function LandingOpening() {
  const feed = useAsync(loadFeed, []);
  const items = useMemo(() => feed.data?.filter(isPost), [feed.data]);
  return <LastOpening items={items} />;
}
