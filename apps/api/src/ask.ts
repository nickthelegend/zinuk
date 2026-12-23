/**
 * Ask Zinuk about one coin. Claude Haiku answers from live reads only: the
 * coin's contract state from Soroban RPC and its indexed events, both passed
 * in the prompt and returned to the client as the reads it was given.
 * Without a key it fails with "Setup required"; nothing is answered locally.
 */
import { coinView, fromUnits } from "@zinuk/sdk";
import { anthropicKey, MODEL } from "./env.js";
import { market } from "./indexer.js";

export const askReady = () => (anthropicKey() ? null : "Setup required: ANTHROPIC_API_KEY (Claude Haiku answers questions about a coin).");

const usdc = (v: bigint | string | number) => `${fromUnits(BigInt(v), 7, 7).replace(/\.?0+$/, "")} USDC`;

export async function ask(coin: string, question: string): Promise<{ answer: string; reads: { label: string; value: string }[] }> {
  const key = anthropicKey();
  if (!key) throw new Error(askReady()!);
  const [v, m] = await Promise.all([coinView(coin), market(coin)]);
  const ev = m.events;
  const trades = ev.filter((e) => ["auction", "buy", "sell", "redeem"].includes(e.kind));
  const holders = new Map<string, bigint>();
  const add = (w: string | undefined, q: bigint) => w && holders.set(w, (holders.get(w) ?? 0n) + q);
  for (const e of ev) {
    const q = BigInt(e.quantity ?? e.amount ?? "0");
    if (e.kind === "auction" || e.kind === "buy") add(e.who, q);
    else if (e.kind === "sell" || e.kind === "redeem" || e.kind === "burn") add(e.who, -q);
    else if (e.kind === "transfer") {
      add(e.who, -q);
      add(e.to, q);
    }
  }
  const top = [...holders].filter(([, b]) => b > 0n).sort((a, b) => (b[1] > a[1] ? 1 : -1)).slice(0, 5);
  const reads = [
    { label: "Coin", value: `$${v.meta.slug} (${v.meta.title || "untitled"}) ${coin}` },
    { label: "Phase", value: v.phase },
    { label: "Spot price", value: usdc(v.spot) },
    { label: "Floor per coin", value: usdc(v.floor) },
    { label: "Floor vault", value: usdc(v.state.floor_vault) },
    { label: "Supply", value: `${v.state.supply} coins (${v.state.auction_sold} from the auction, ${v.state.curve_sold} of ${v.config.curve_units} on the curve)` },
    { label: "Opening auction", value: `${v.state.bids} sealed bids, ${v.state.revealed} revealed, ${v.state.settled ? `cleared at ${usdc(v.state.clearing_price)}` : "not settled"}` },
    { label: "Volume", value: `${usdc(v.state.volume)} over ${v.state.trades} trades` },
    { label: "Creator earnings unclaimed", value: usdc(v.state.creator_earnings) },
    { label: "Top holders", value: top.length ? top.map(([w, b]) => `${w.slice(0, 4)}…${w.slice(-4)}: ${b}`).join(", ") : "none" },
    {
      label: "Last trades",
      value: trades.length
        ? trades.slice(-8).map((t) => `${t.kind} ${t.quantity} for ${usdc(t.value ?? "0")} at ${t.at}`).join("; ")
        : "none",
    },
  ];
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 400,
      system:
        "You explain one Zinuk moment coin on Stellar testnet. Zinuk coins open with a sealed-bid auction (all winners pay one clearing price), then trade on a bonding curve in USDC; part of each buy (at least 20% of the curve price) goes to a floor vault any holder can redeem against. Answer in at most 4 short plain sentences, using ONLY the live reads given. If the reads don't answer the question, say so. Never give financial advice or predictions; this is testnet with no real money.",
      messages: [{ role: "user", content: `Live reads:\n${reads.map((x) => `- ${x.label}: ${x.value}`).join("\n")}\n\nQuestion: ${question.slice(0, 400)}` }],
    }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Claude answered ${r.status}: ${j?.error?.message ?? "no detail"}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const answer = (j.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
  if (!answer) throw new Error("Claude returned no answer.");
  return { answer, reads };
}
