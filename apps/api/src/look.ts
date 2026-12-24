/**
 * Strangers' clips wait until somebody has looked at them. While the server runs:
 *
 *   pnpm --filter @zinuk/api waiting                              what waits
 *   pnpm --filter @zinuk/api letin <coin address | post id>       show it in everybody's lists
 *   pnpm --filter @zinuk/api takedown <coin address | post id>    or delete it, for good
 */
import { coinView } from "@zinuk/sdk";
import { letIn, waitingPosts } from "./store.js";

const page = process.env.ZINUK_ORIGIN ?? "";
const [what] = process.argv.slice(2);
if (what) {
  try {
    const m = letIn(what);
    console.log(`Listed for everybody: ${JSON.stringify(m.title)} (${m.id})`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
} else {
  const posts = waitingPosts();
  console.log(posts.length ? `${posts.length} waiting, newest first` : "Nothing is waiting.");
  for (const m of posts) {
    console.log(`\n${m.id}  ${m.createdAt.slice(0, 16).replace("T", " ")} UTC  ${m.mime}, ${Math.round(m.seconds)} s  by ${m.author}`);
    // In quotes, so that nothing a stranger typed can steer the terminal.
    for (const [k, v] of Object.entries({ Title: m.title, Ticker: m.ticker, Caption: m.caption, Summary: m.summary, Tags: m.tags.join(", "), Note: m.note })) if (v) console.log(`  ${(k + ":").padEnd(8)} ${JSON.stringify(v)}`);
    if (!m.coin) {
      console.log("  No coin yet, so no page.");
      continue;
    }
    console.log(`  Look:    ${page}/app/coin/${m.coin}`);
    // The coin carries its own name, which its creator could have made a different one.
    const chain = await coinView(m.coin).then((v) => v.meta, () => null);
    if (!chain) console.log("  Testnet didn't say how the coin is called there.");
    else if (chain.title !== m.title.slice(0, 60) || chain.slug !== m.ticker) console.log(`  ON CHAIN IT IS CALLED: ${JSON.stringify(chain.title)} (${JSON.stringify(chain.slug)})`);
  }
}
