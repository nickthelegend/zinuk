/**
 * Zinuk's MCP server: lets an AI agent read Zinuk on Stellar testnet (coins,
 * raises, a Bluesky account's waiting tips) and pay a creator on Bluesky in
 * USDC. Reads need nothing. Paying needs ZINUK_AGENT_SECRET, a testnet secret
 * key the operator sets; without it the tool answers "Setup required" and
 * sends nothing. The key is never returned or logged.
 *
 * Zinuk was called Juno until Dec 23 2026: the old tool names and JUNO_AGENT_SECRET still work.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Keypair } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  atproto, balances, boundTo, coinView, getRaise, keypairSigner, pendingTips, raiseCount, recentCoins, tipBluesky, toUnits, RAISE_STATUS,
} from "@zinuk/sdk";

const EXPLORER = "https://stellar.expert/explorer/testnet";
const json = (v: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x instanceof Uint8Array ? Buffer.from(x).toString("hex") : x), 2) }],
});
const usdc = (u: bigint) => (Number(u) / 1e7).toString();

/** The agent's paying key, or null if the operator hasn't set one. */
function agentKey(env: NodeJS.ProcessEnv): Keypair | null {
  const s = (env.ZINUK_AGENT_SECRET ?? env.JUNO_AGENT_SECRET)?.trim();
  if (!s) return null;
  try {
    return Keypair.fromSecret(s);
  } catch {
    throw new Error("ZINUK_AGENT_SECRET is set but is not a valid Stellar secret key (S…).");
  }
}

export async function resolveDid(handleOrDid: string) {
  const h = handleOrDid.trim().replace(/^@/, "");
  return h.startsWith("did:") ? h : atproto.resolveHandle(h);
}

export function createServer(env: NodeJS.ProcessEnv = process.env) {
  const server = new McpServer({ name: "zinuk", version: "0.2.0" });
  /** Every tool also answers to the name it had while Zinuk was called Juno, so agents set up before keep working. */
  const tool: typeof server.registerTool = (name, config, run) => {
    server.registerTool(name.replace("zinuk_", "juno_"), { ...config, description: `Old name of ${name}. ${config.description ?? ""}` }, run);
    return server.registerTool(name, config, run);
  };

  tool("zinuk_coins", {
    description: "Moment coins on Zinuk (Stellar testnet), newest first: title, ticker, phase (sealed bids, reveal, settle, trading), spot price and floor in USDC, volume, trades and holders' floor vault. Read from the coin contracts.",
    inputSchema: { limit: z.number().int().min(1).max(30).optional().describe("How many coins, default 10") },
  }, async ({ limit }) => {
    const launched = await recentCoins(limit ?? 10);
    const views = await Promise.all(launched.map((l) => coinView(l.coin)));
    return json(views.map((v) => ({
      id: v.id, ticker: v.meta.slug, title: v.meta.title, creator: v.state.creator, phase: v.phase,
      spotUsdc: usdc(v.spot), floorUsdc: usdc(v.floor), volumeUsdc: usdc(v.state.volume), trades: v.state.trades,
      sealedBids: v.state.bids, verifiedBluesky: v.state.verified_did ?? null, explorer: `${EXPLORER}/contract/${v.id}`,
    })));
  });

  tool("zinuk_raises", {
    description: "Startup raises on Zinuk's launchpad: name, status, minimum and maximum, what was raised, investors, milestones and whether it uses the labelled demo timings. Read from the launchpad contract.",
    inputSchema: {},
  }, async () => {
    const n = await raiseCount();
    const all = await Promise.all(Array.from({ length: n }, (_, i) => getRaise(i + 1)));
    return json(all.filter(Boolean).map((r) => ({
      id: r!.id, name: r!.params.name, status: RAISE_STATUS[r!.status], demoTimings: r!.params.demo,
      minUsdc: usdc(r!.params.soft_cap), maxUsdc: usdc(r!.params.hard_cap), raisedUsdc: usdc(r!.private_accepted + r!.public_accepted),
      investors: r!.investors, milestones: r!.params.milestones.map((m, i) => ({ title: m.title, percent: m.bps / 100, released: r!.milestones[i]?.released ?? false })),
    })));
  });

  tool("zinuk_bluesky_tips", {
    description: "For a Bluesky handle or DID: the DID, the Stellar address it has proven it owns (if any), and the USDC tips waiting for it in Zinuk's Kol contract.",
    inputSchema: { account: z.string().describe("Bluesky handle (alice.bsky.social) or did:plc:…") },
  }, async ({ account }) => {
    const did = await resolveDid(account);
    const [pending, bound] = await Promise.all([pendingTips(did), boundTo(did)]);
    return json({ did, boundTo: bound ?? null, waiting: pending.length, waitingUsdc: usdc(pending.reduce((s, t) => s + BigInt(t.amount), 0n)) });
  });

  tool("zinuk_pay_bluesky", {
    description: "Pay a creator on Bluesky in USDC on Stellar testnet. The tip waits in Zinuk's Kol contract under their DID until they claim it with a post their own Bluesky server signed; unclaimed tips can be taken back after 30 days. Needs ZINUK_AGENT_SECRET (a testnet key with USDC); without it nothing is sent.",
    inputSchema: {
      account: z.string().describe("Bluesky handle or DID to pay"),
      amountUsdc: z.string().regex(/^\d+(\.\d{1,7})?$/).describe("Amount in USDC, e.g. \"1.5\""),
      note: z.string().max(200).optional().describe("Link or note stored with the tip, e.g. the post being tipped"),
    },
  }, async ({ account, amountUsdc, note }) => {
    const kp = agentKey(env);
    if (!kp) return { isError: true, content: [{ type: "text" as const, text: "Setup required: set ZINUK_AGENT_SECRET to a Stellar testnet secret key that holds USDC. Nothing was sent." }] };
    const amount = toUnits(amountUsdc);
    if (amount <= 0n) throw new Error("Amount must be more than 0.");
    const did = await resolveDid(account);
    const bal = await balances(kp.publicKey());
    if (Number(bal.usdc ?? 0) < Number(amountUsdc)) throw new Error(`The agent account ${kp.publicKey()} has ${bal.usdc ?? 0} USDC, less than ${amountUsdc}.`);
    const r = await tipBluesky(keypairSigner(kp), did, amount, note ?? (account.startsWith("did:") ? "" : `https://bsky.app/profile/${account.replace(/^@/, "")}`));
    return json({ sent: true, did, amountUsdc, from: kp.publicKey(), tipId: r.result, tx: r.txHash, explorer: `${EXPLORER}/tx/${r.txHash}` });
  });

  return server;
}
