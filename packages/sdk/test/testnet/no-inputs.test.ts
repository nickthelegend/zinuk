/** The two coin calls that take no arguments, settle and withdraw_earnings, on Stellar testnet. */
import { Keypair } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { buyUsdc, claimRefund, commitBid, escrowFor, friendbot, coinView, keypairSigner, launchMoment, revealBid, sealBid, settle, withdrawEarnings } from "../../src/index.js";

it("a launch with one bid settles, and its creator takes the earnings", async () => {
  const k = Keypair.random();
  const me = keypairSigner(k);
  await friendbot(k.publicKey());
  await buyUsdc(k, "5");
  const hash = Buffer.from(Keypair.random().rawPublicKey());
  const { result: id } = await launchMoment(me, { slug: `E2E${hash.toString("hex").slice(0, 6).toUpperCase()}`, title: "E2E no inputs", media: "", media_hash: hash, kind: 0 }, 60, 60);
  const { config } = await coinView(id);
  const bid = sealBid(me.publicKey, 40, config.base_price * 3n);
  await commitBid(me, id, bid.commitment, escrowFor(40, bid.maxPrice, config.escrow_lot));
  await revealBid(me, id, me.publicKey, 40, bid.maxPrice, bid.salt, 90_000);
  const settled = await settle(me, id, 90_000);
  expect(settled.txHash).toMatch(/^[0-9a-f]{64}$/);
  expect((await coinView(id)).state.settled).toBe(true);
  await claimRefund(me, id, me.publicKey);
  const earned = await withdrawEarnings(me, id);
  expect(earned.txHash).toMatch(/^[0-9a-f]{64}$/);
  console.log(`coin ${id}\nsettled ${settled.txHash}\nearnings ${earned.txHash}`);
}, 300_000);
