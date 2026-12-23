// Talks to the MCP server through a real MCP client and reads live Stellar testnet. No mocks.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.ts";

async function connect(env: NodeJS.ProcessEnv = {}) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([createServer(env).connect(a), client.connect(b)]);
  return client;
}
const body = (r: any) => JSON.parse(r.content[0].text);

describe("juno mcp", () => {
  it("lists the four tools", async () => {
    const c = await connect();
    const names = (await c.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(["juno_bluesky_tips", "juno_coins", "juno_pay_bluesky", "juno_raises", "zinuk_bluesky_tips", "zinuk_coins", "zinuk_pay_bluesky", "zinuk_raises"]);
  });

  it("reads coins from the testnet factory", async () => {
    const coins = body(await (await connect()).callTool({ name: "zinuk_coins", arguments: { limit: 5 } }));
    expect(coins.length).toBeGreaterThan(0);
    expect(coins[0].id).toMatch(/^C[A-Z2-7]{55}$/);
    expect(["bidding", "revealing", "settling", "trading"]).toContain(coins[0].phase);
  });

  it("reads raises from the testnet launchpad", async () => {
    const raises = body(await (await connect()).callTool({ name: "zinuk_raises", arguments: {} }));
    // Our sample raise, whose whole life is in deployments/samples.json.
    const { raises: samples } = JSON.parse(readFileSync(new URL("../../../deployments/samples.json", import.meta.url), "utf8"));
    const boats = raises.find((r: any) => r.id === samples.find((x: any) => x.code === "PBOAT").id);
    expect(boats.status).toBe("Launched");
    expect(boats.demoTimings).toBe(true);
  });

  it("resolves a real Bluesky handle and reads its waiting tips", async () => {
    const r = body(await (await connect()).callTool({ name: "zinuk_bluesky_tips", arguments: { account: "bsky.app" } }));
    expect(r.did).toBe("did:plc:z72i7hdynmk6r22z27h6tvur");
    expect(r.waiting).toBeGreaterThan(0);
  });

  it("refuses to pay without ZINUK_AGENT_SECRET and sends nothing", async () => {
    const r: any = await (await connect({})).callTool({ name: "zinuk_pay_bluesky", arguments: { account: "bsky.app", amountUsdc: "1" } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/^Setup required/);
  });

  it("rejects a malformed secret without echoing it", async () => {
    const r: any = await (await connect({ ZINUK_AGENT_SECRET: "not-a-key" })).callTool({ name: "zinuk_pay_bluesky", arguments: { account: "bsky.app", amountUsdc: "1" } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("not-a-key");
  });

  it("still answers to the names it had as Juno, the key's included", async () => {
    const none: any = await (await connect({})).callTool({ name: "juno_pay_bluesky", arguments: { account: "bsky.app", amountUsdc: "1" } });
    expect(none.isError).toBe(true);
    expect(none.content[0].text).toMatch(/Setup required/);
    const bad: any = await (await connect({ JUNO_AGENT_SECRET: "not-a-key" })).callTool({ name: "juno_pay_bluesky", arguments: { account: "bsky.app", amountUsdc: "1" } });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toMatch(/not a valid Stellar secret key/);
  });
});
