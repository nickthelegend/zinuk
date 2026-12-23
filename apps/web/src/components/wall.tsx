/** The newest coins on testnet, for the landing. It has its own feed read, so it loads after the first paint. */
import { useMemo } from "react";
import { sampleAccount } from "@juno/sdk";
import { isPost, loadFeed, onePerClip, useAsync } from "../lib/data";
import { CoinCard } from "./coin-card";
import { ErrorBox, Skeleton } from "./ui";
import "../pages/launches.css";

export default function Wall() {
  const feed = useAsync(loadFeed, []);
  const coins = useMemo(() => onePerClip((feed.data ?? []).filter((x) => isPost(x) && x.coin)).sort((a, b) => Number(b.coin!.state.opened_at - a.coin!.state.opened_at)).slice(0, 5), [feed.data]);
  if (feed.error) return <ErrorBox error={feed.error} />;
  if (!feed.data) return <div className="cc-grid">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={280} />)}</div>;
  return <div className="cc-grid">{coins.map((it, i) => <CoinCard key={it.coin!.id} it={it} index={i} label={!!sampleAccount(it.coin!.state.creator)} />)}</div>;
}
