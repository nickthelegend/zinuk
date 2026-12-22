/**
 * People bidding at the same moment, on Stellar testnet with fresh accounts.
 *
 * Every bid makes the coin's bidder list 44 bytes longer. A transaction declares
 * how much it will write, so bids that were simulated together used to fail with
 * `resource_limit_exceeded` for everyone but the first to land.
 */
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { TESTNET, buyUsdc, coinView, commitBid, escrowFor, friendbot, keypairSigner, launchMoment, sealBid } from "../../src/index.js";

const PEOPLE = 6;

it(`${PEOPLE} people bid at once and every first try lands`, async () => {
  const horizon = new Horizon.Server(TESTNET.horizonUrl);
  const people = Array.from({ length: PEOPLE }, () => Keypair.random());
  await Promise.all(people.map(async (k) => (await friendbot(k.publicKey()), await buyUsdc(k, "2"))));

  const hash = Buffer.from(Keypair.random().rawPublicKey());
  const slug = `E2E${hash.toString("hex").slice(0, 6).toUpperCase()}`;
  const { result: id } = await launchMoment(keypairSigner(people[0]!), { slug, title: "E2E same-ledger bids", media: "", media_hash: hash, kind: 0 }, 60, 60);
  const lot = (await coinView(id)).config.escrow_lot;

  const sent = await Promise.all(people.map((k) => {
    const bid = sealBid(k.publicKey(), 20, 20_000n);
    return commitBid(keypairSigner(k), id, bid.commitment, escrowFor(20, 20_000n, lot));
  }));
  const ledgers = await Promise.all(sent.map(async (s) => (await horizon.transactions().transaction(s.txHash).call()).ledger_attr));
  // At least two shared a ledger, or this run proved nothing.
  expect(new Set(ledgers).size).toBeLessThan(PEOPLE);
  for (const k of people) {
    const history = await horizon.transactions().forAccount(k.publicKey()).includeFailed(true).limit(50).call();
    expect(history.records.filter((t) => !t.successful)).toEqual([]);
  }
  expect((await coinView(id)).state.bids).toBe(PEOPLE);
}, 180_000);
