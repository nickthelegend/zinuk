/**
 * One account doing two things at once, and Horizon timing out, on Stellar testnet.
 *
 * The proxy below sits in front of the real Horizon and only spoils the first
 * answer to a submission, which is what a 504 from the public server does.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { TESTNET, balances, buyUsdc, friendbot, keypairSigner, launchMoment } from "../../src/index.js";

const horizon = new Horizon.Server(TESTNET.horizonUrl);
const history = async (k: Keypair) => (await horizon.transactions().forAccount(k.publicKey()).includeFailed(true).limit(20).call()).records.filter((t) => t.source_account === k.publicKey());

/** Answers the first submission with a 504. `delivered`: whether the real Horizon got it first. */
async function flaky(delivered: boolean) {
  let posts = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const spoil = req.method === "POST" && ++posts === 1;
    let status = 504;
    let body: string | Buffer = JSON.stringify({ title: "Timeout", status: 504 });
    if (!spoil || delivered) {
      const r = await fetch(TESTNET.horizonUrl + req.url, {
        method: req.method, headers: req.method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}, body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      });
      const real = Buffer.from(await r.arrayBuffer());
      if (!spoil) [status, body] = [r.status, real];
    }
    res.writeHead(status, { "content-type": "application/json" }).end(body);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { net: { ...TESTNET, horizonUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }, posts: () => posts, close: () => server.close() };
}

it("a coin launched while the wallet is still buying its USDC lands, and so does the purchase", async () => {
  const k = Keypair.random();
  await friendbot(k.publicKey());
  const buying = buyUsdc(k, "25");
  const hash = Buffer.from(Keypair.random().rawPublicKey());
  const launching = launchMoment(keypairSigner(k), { slug: `E2E${hash.toString("hex").slice(0, 6).toUpperCase()}`, title: "E2E one account", media: "", media_hash: hash, kind: 0 }, 60, 60);
  const [usdc, coin] = await Promise.all([buying, launching]);
  expect(Number(usdc.usdc)).toBeGreaterThan(0);
  expect(coin.result).toMatch(/^C[A-Z2-7]{55}$/);
  const txs = await history(k);
  expect(txs.map((t) => t.successful)).toEqual([true, true]);
}, 120_000);

it.each([["after the payment landed", true], ["before the payment was sent on", false]] as const)("Horizon times out %s: paid exactly once", async (_when, delivered) => {
  const k = Keypair.random();
  await friendbot(k.publicKey());
  const proxy = await flaky(delivered);
  try {
    const { txHash, usdc } = await buyUsdc(k, "2", proxy.net);
    const txs = await history(k);
    expect(txs.map((t) => [t.hash, t.successful])).toEqual([[txHash, true]]);
    expect((await balances(k.publicKey())).usdc).toBe(usdc);
    expect(proxy.posts()).toBe(delivered ? 1 : 2);
  } finally {
    proxy.close();
  }
}, 120_000);
