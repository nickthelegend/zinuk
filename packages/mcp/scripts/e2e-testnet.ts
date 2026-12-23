/**
 * Live run: a fresh testnet agent account (friendbot, then USDC bought on the
 * DEX) starts the real juno-mcp binary over stdio and pays a Bluesky account
 * 1 USDC through zinuk_pay_bluesky. The secret goes only into the child's env.
 * Writes the tx hashes to deployments/e2e/<time>-mcp.json.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, friendbot } from "@zinuk/sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const who = process.argv[2] ?? "bsky.app";
const agent = Keypair.random();
await friendbot(agent.publicKey());
const fund = await buyUsdc(agent, "300");
const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", "--conditions=source", fileURLToPath(new URL("../src/main.ts", import.meta.url))],
  env: { ...process.env, ZINUK_AGENT_SECRET: agent.secret() } as Record<string, string>,
  stderr: "inherit",
});
const client = new Client({ name: "juno-e2e", version: "0" });
await client.connect(transport);
const tools = (await client.listTools()).tools.map((t) => t.name);
const before = JSON.parse(((await client.callTool({ name: "zinuk_bluesky_tips", arguments: { account: who } })) as any).content[0].text);
const paid: any = await client.callTool({ name: "zinuk_pay_bluesky", arguments: { account: who, amountUsdc: "1", note: `https://bsky.app/profile/${who}` } });
if (paid.isError) throw new Error(paid.content[0].text);
const pay = JSON.parse(paid.content[0].text);
const after = JSON.parse(((await client.callTool({ name: "zinuk_bluesky_tips", arguments: { account: who } })) as any).content[0].text);
await client.close();
if (after.waiting !== before.waiting + 1) throw new Error(`Expected one more waiting tip (${before.waiting} -> ${after.waiting}).`);
const out = {
  at: new Date().toISOString(), which: "mcp", agent: agent.publicKey(), tools,
  txs: [
    { label: "agent buys USDC with XLM on the DEX (path payment)", tx: fund.txHash, note: `${fund.usdc} USDC` },
    { label: `zinuk_pay_bluesky: agent tips @${who} 1 USDC through the MCP server`, tx: pay.tx, note: pay.did },
  ],
  facts: { did: pay.did, waitingBefore: before.waiting, waitingAfter: after.waiting },
};
const dir = fileURLToPath(new URL("../../../deployments/e2e/", import.meta.url));
mkdirSync(dir, { recursive: true });
const file = `${dir}${out.at.replace(/[:.]/g, "-")}-mcp.json`;
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ file, ...out }, null, 2));
