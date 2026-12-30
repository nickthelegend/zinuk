/**
 * Attacks our own contracts on testnet, for real: a coin, a raise, a gift and a tip of our own, and everything a cheater could try
 * on them. Each attempt is a transaction in a ledger that failed, and the contract's own error decides what is printed. Fresh
 * Friendbot accounts, made here and kept nowhere. The page about it is docs/ATTACKS.md.
 *
 *   pnpm attacks             everything, about seven minutes
 *   pnpm attacks coin        one part: coin, raise, gift, tip
 *   pnpm attacks --write     everything, and the list goes to deployments/attacks.json
 *
 * It ends with 1 if anything was let through, or was refused for another reason than the page says.
 */
import { writeFileSync } from "node:fs";
import { Address, Asset, Keypair, nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import {
  TESTNET, buy, buyUsdc, claimGift, claimMilestone, claimRaise, claimRefund, coin, coinView, commitBid, commitPrivate, createRaise, draw, drand, ensureTrustline, enterSale, factory, friendbot,
  fromUnits, getRaise, gifts, issueSaft, keypairSigner, kol, launchMoment, launchpad, newClaimKey, proofArg, quoteBuy, quoteSell, refundVetoed, revealBid, revealPrivate, roundAt, roundTime, sealBid,
  sealTicket, sell, sendGift, settle, signClaim, tipBluesky, toUnits, veto, windows, withdrawEarnings, type ContractHandle, type Signer,
} from "../src/index.ts";
import { buildTestRepo, tid } from "../src/atproto-testrepo.ts";
import { attempt, entry, TOKEN_ERRORS, type Attack, type Call } from "../src/refused.ts";

const started = new Date().toISOString();
interface Row { part: string; attack: string; call: string; expected: string; answer: string; by?: string; tx: string; ledger: number }
const rows: Row[] = [], beside: { part: string; what: string; tx: string }[] = [], ids: Record<string, string | number> = {};
let wrong = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Ledger time trails the clock by a few seconds, so one ledger more. */
const until = (unix: number) => sleep(Math.max(0, unix * 1000 - Date.now() + 7000));

type Args = Record<string, unknown>;
const call = (h: ContractHandle, fn: string, args: Args = {}): Call => ({ contract: h.contractId, fn, args: h.client.spec.funcArgsToScVals(fn, args) });
const at = (a: string) => nativeToScVal(Address.fromString(a));
const token = (sac: string, fn: string, ...args: xdr.ScVal[]): Call => ({ contract: sac, fn, args });
const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });
const u32 = (v: number) => nativeToScVal(v, { type: "u32" });

/** `attack` says what the cheater does, `expected` what docs/ATTACKS.md says the contract answers. */
async function attack(part: string, attack: string, expected: string, who: Keypair, a: Attack) {
  const got = await attempt(who, a);
  const answer = got.refused ? (got.why?.name ?? "refused, no reason given") : "WENT THROUGH";
  if (answer !== expected) wrong++;
  rows.push({ part, attack, call: a.fn, expected, answer, by: got.why?.by, tx: got.hash, ledger: got.ledger });
  console.log(`${answer === expected ? "refused" : "WRONG  "}  ${part.padEnd(5)} ${attack}\n         ${answer}  ${got.hash}`);
}
/** What isn't an attack, but has to happen for one. */
async function step<T extends { txHash: string }>(part: string, what: string, run: Promise<T>): Promise<T> {
  const r = await run;
  beside.push({ part, what, tx: r.txHash });
  console.log(`         ${part.padEnd(5)} (${what})`);
  return r;
}

async function wallet(xlm = "60"): Promise<{ kp: Keypair; s: Signer; id: string }> {
  const kp = Keypair.random();
  await friendbot(kp.publicKey());
  await buyUsdc(kp, xlm);
  return { kp, s: keypairSigner(kp), id: kp.publicKey() };
}

async function theCoin() {
  const p = "coin";
  const [founder, fan, sniper, copycat] = await Promise.all([wallet(), wallet(), wallet(), wallet()]);
  const slug = `ATK${Date.now().toString(36).slice(-6).toUpperCase()}`;
  const meta = { slug, title: "A launch to attack", media: "", media_hash: Buffer.alloc(32), kind: 0 };
  const { result: id } = await step(p, "a founder launches a coin", launchMoment(founder.s, meta, 120, 75));
  ids.coin = id;
  const c = await coin(id), v = await coinView(id), w = windows(v), lot = v.config.escrow_lot;
  const state = call(c, "state"), bidOf = (who: string) => call(c, "bid_of", { bidder: who });
  const usdc = (who: string) => token(TESTNET.usdcSac, "balance", at(who));

  // While bids are coming in.
  const fans = sealBid(fan.id, 60, 30_000n);
  await step(p, "a fan seals a bid", commitBid(fan.s, id, fans.commitment, lot * 4n));
  const greedy = sealBid(sniper.id, 100, lot);
  await Promise.all([
    (async () => {
      await attack(p, "Buy before the opening is over", "NotSettled", sniper.kp, { ...call(c, "buy", { buyer: sniper.id, quantity: 100, max_cost: lot * 10n }), reads: [state] });
      await attack(p, "Bid without a deposit", "BadEscrow", sniper.kp, { ...call(c, "commit", { bidder: sniper.id, commitment: Buffer.from(greedy.commitment), escrow: 0n }), reads: [state, bidOf(sniper.id)] });
      const much = toUnits("100000");
      await attack(p, "Bid with money that isn't there", "BalanceError", sniper.kp, {
        ...call(c, "commit", { bidder: sniper.id, commitment: Buffer.from(greedy.commitment), escrow: much }),
        reads: [state, bidOf(sniper.id), usdc(sniper.id), usdc(id)],
        inner: [token(TESTNET.usdcSac, "transfer", at(sniper.id), at(id), i128(much))],
      });
      await step(p, "the sniper seals a bid far above its deposit", commitBid(sniper.s, id, greedy.commitment, lot));
      await attack(p, "Bid a second time from the same wallet", "DuplicateBid", sniper.kp, { ...call(c, "commit", { bidder: sniper.id, commitment: Buffer.from(greedy.commitment), escrow: lot }), reads: [state, bidOf(sniper.id)] });
    })(),
    attack(p, "Open a bid while others still bid", "RevealWindow", fan.kp, { ...call(c, "reveal", { bidder: fan.id, amount: 60, max_price: 30_000n, salt: Buffer.from(fans.salt) }), reads: [state, bidOf(fan.id)] }),
    step(p, "a copycat seals the fan's hash as its own bid", commitBid(copycat.s, id, fans.commitment, lot * 4n)),
    (async () => {
      const f = await factory();
      const launch = call(f, "launch", { creator: founder.id, meta, commit_secs: 60n, reveal_secs: 60n });
      await attack(p, "Launch a second coin under the same name", "SlugTaken", founder.kp, { ...launch, reads: [call(f, "settings"), call(f, "by_slug", { slug })] });
    })(),
  ]);

  // Bidding has ended, and the bids are being opened.
  await until(w.commitEnds);
  await attack(p, "Open somebody's bid with a guess", "HashMismatch", sniper.kp, { ...call(c, "reveal", { bidder: fan.id, amount: 60, max_price: 20_000n, salt: Buffer.alloc(32, 7) }), reads: [state, bidOf(fan.id)] });
  await Promise.all([
    (async () => {
      await attack(p, "End the opening while bids are still closed", "SettleWindow", sniper.kp, { ...call(c, "settle"), reads: [state] });
      await attack(p, "Open a bid higher than its deposit", "EscrowTooSmall", sniper.kp, { ...call(c, "reveal", { bidder: sniper.id, amount: 100, max_price: lot, salt: Buffer.from(greedy.salt) }), reads: [state, bidOf(sniper.id)] });
    })(),
    (async () => {
      await step(p, "the fan's bid is opened: now everybody can read it", revealBid(founder.s, id, fan.id, 60, 30_000n, fans.salt, 20_000));
      await Promise.all([
        attack(p, "Bid late, after reading an opened bid", "CommitClosed", founder.kp, { ...call(c, "commit", { bidder: founder.id, commitment: Buffer.from(greedy.commitment), escrow: lot }), reads: [state] }),
        attack(p, "Open a copied bid with the numbers of the original", "HashMismatch", copycat.kp, { ...call(c, "reveal", { bidder: copycat.id, amount: 60, max_price: 30_000n, salt: Buffer.from(fans.salt) }), reads: [state, bidOf(copycat.id)] }),
      ]);
    })(),
  ]);

  // The opening is over.
  await until(w.revealEnds);
  await attack(p, "Wait for everybody's price, then open a bid", "RevealWindow", sniper.kp, { ...call(c, "reveal", { bidder: sniper.id, amount: 1, max_price: 10_000n, salt: Buffer.from(greedy.salt) }), reads: [state, bidOf(sniper.id)] });
  const { result: price } = await step(p, "somebody settles the opening", settle(copycat.s, id, 20_000));
  await attack(p, "Settle again to change the result", "AlreadySettled", sniper.kp, { ...call(c, "settle"), reads: [state] });
  await step(p, `the fan collects what is left of the deposit (price ${fromUnits(price, 7, 4)} USDC)`, claimRefund(fan.s, id, fan.id));
  await Promise.all([
    attack(p, "Collect the same deposit twice", "NothingToClaim", fan.kp, { ...call(c, "claim", { bidder: fan.id }), reads: [state, bidOf(fan.id)] }),
    (async () => {
      const own = call(c, "balance", { id: sniper.id });
      await attack(p, "Take the founder's earnings", "Auth, InvalidAction", sniper.kp, { ...call(c, "withdraw_earnings"), reads: [state] });
      await attack(p, "Cash in coins at the floor without having any", "Balance", sniper.kp, { ...call(c, "redeem", { holder: sniper.id, quantity: 50n }), reads: [state, own] });
      await attack(p, "Move somebody else's coins", "Auth, InvalidAction", sniper.kp, { ...call(c, "transfer", { from: fan.id, to: sniper.id, amount: 60n }), reads: [state, call(c, "balance", { id: fan.id }), own] });
      // The honest way round costs money: that is what keeps the curve full.
      const { total } = await quoteBuy(id, 20);
      await step(p, `the sniper buys 20 coins for ${fromUnits(total, 7, 5)} USDC`, buy(sniper.s, id, 20, total));
      const back = await quoteSell(id, 20);
      await step(p, `and sells them right back for ${fromUnits(back, 7, 5)} USDC`, sell(sniper.s, id, 20, back));
      ids.roundTrip = `${fromUnits(total, 7, 5)} -> ${fromUnits(back, 7, 5)}`;
    })(),
  ]);
  await attack(p, "Sell the curve more than it ever sold", "BadQuantity", fan.kp, { ...call(c, "sell", { seller: fan.id, quantity: 60, min_out: 0n }), reads: [state, call(c, "balance", { id: fan.id })] });
  await step(p, "the founder takes their earnings", withdrawEarnings(founder.s, id));
  await attack(p, "Take the founder's earnings twice", "NothingToClaim", founder.kp, { ...call(c, "withdraw_earnings"), reads: [state] });
}

async function theRaise() {
  const p = "raise";
  const [founder, guest, buyer, stranger] = await Promise.all([wallet("90"), wallet(), wallet(), wallet()]);
  const code = `ATK${Date.now().toString(36).slice(-5).toUpperCase()}`;
  const saft = await issueSaft(founder.kp, code);
  const asset = new Asset(code, saft.issuer);
  await Promise.all([guest, buyer].map((w) => ensureTrustline(w.kp, asset)));
  const now = Math.floor(Date.now() / 1000);
  const params = {
    name: "A raise to attack", saft: saft.sac, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("3"), hard_cap: toUnits("5"), private_cap: toUnits("2"), private_lot: toUnits("1"),
    private_end: BigInt(now + 75), public_start: BigInt(now + 135), public_end: BigInt(now + 210), ticket_size: toUnits("1"), max_tickets: 3, lottery_round: BigInt(roundAt(now + 210) + 5),
    milestones: [{ bps: 5000, title: "Testnet beta" }, { bps: 5000, title: "Mainnet launch" }], veto_secs: 120n, veto_bps: 3000, refund_bonus: toUnits("0.5"), demo: true,
  };
  const lp = await launchpad();
  const stolen: Attack = { ...call(lp, "create", { founder: stranger.id, p: params, allowlist: [] }), reads: [call(lp, "count")], entries: [entry(TESTNET.launchpad, "Owner", at(saft.sac))] };
  const [{ result: id }] = await Promise.all([
    step(p, "a founder opens a raise", createRaise(founder.s, params, [guest.id])),
    attack(p, "Open a raise with somebody else's token", "SaftTaken", stranger.kp, stolen),
  ]);
  ids.raise = id;
  const raise = call(lp, "raise", { id }), pos = (who: string) => call(lp, "position", { id, investor: who });
  const ticket = sealTicket(guest.id, toUnits("2"));
  const enter = (who: string, tickets: number): Attack => ({ ...call(lp, "enter", { id, investor: who, tickets }), reads: [raise, pos(who)] });
  await Promise.all([
    step(p, "an invited guest seals a private bid", commitPrivate(guest.s, id, ticket.commitment, toUnits("2"))),
    attack(p, "Bid in the private round without an invitation", "NotAllowlisted", stranger.kp, {
      ...call(lp, "commit_private", { id, investor: stranger.id, commitment: Buffer.from(ticket.commitment), escrow: toUnits("1") }),
      reads: [raise, call(lp, "allowed", { id, who: stranger.id })],
    }),
    attack(p, "Buy before the public sale", "Window", buyer.kp, enter(buyer.id, 1)),
    attack(p, "As the founder, print more tokens", "Auth, InvalidAction", founder.kp, { ...token(saft.sac, "mint", at(founder.id), i128(toUnits("1000000"))), reads: [token(saft.sac, "admin")] }),
  ]);
  await until(now + 75);
  await step(p, "the guest's bid is opened", revealPrivate(guest.s, id, guest.id, toUnits("2"), ticket.salt));
  await until(now + 135);
  await attack(p, "Take more tickets than allowed", "TicketLimit", buyer.kp, enter(buyer.id, 4));
  await step(p, "a buyer takes three tickets", enterSale(buyer.s, id, 3));
  await step(p, "a second buyer takes two", enterSale(stranger.s, id, 2));
  const early = (index: number): Attack => ({ ...call(lp, "claim_milestone", { id, index, evidence: "" }), reads: [raise] });
  await Promise.all([
    attack(p, "As the founder, ask for money before the draw", "MilestoneState", founder.kp, early(0)),
    attack(p, "Draw the lottery before the sale ends", "Window", stranger.kp, { ...call(lp, "draw", { id }), reads: [raise] }),
  ]);
  await until(Math.max(now + 210, roundTime(Number(params.lottery_round))));
  await drand.submitRound(founder.s, Number(params.lottery_round));
  await step(p, "the lottery is drawn from the drand number named in advance", draw(founder.s, id));
  await attack(p, "Draw again for a better result", "AlreadyDrawn", stranger.kp, { ...call(lp, "draw", { id }), reads: [raise] });
  await step(p, "the guest collects: tokens, still frozen", claimRaise(guest.s, id, guest.id));
  await Promise.all([
    attack(p, "Collect twice", "AlreadyClaimed", guest.kp, { ...call(lp, "claim", { id, investor: guest.id }), reads: [raise, pos(guest.id)] }),
    attack(p, "As the founder, skip to the last step's money", "MilestoneState", founder.kp, early(1)),
    attack(p, "Report a step as done without being the founder", "Auth, InvalidAction", stranger.kp, early(0)),
  ]);
  await attack(p, "Sell the token before the launch", "BalanceDeauthorizedError", guest.kp, {
    ...token(saft.sac, "transfer", at(guest.id), at(buyer.id), i128(toUnits("1"))),
    reads: [token(saft.sac, "balance", at(guest.id)), token(saft.sac, "balance", at(buyer.id))],
    errors: TOKEN_ERRORS,
  });
  await step(p, "the founder says the first step is done", claimMilestone(founder.s, id, 0, "https://example.invalid/nothing"));
  const release = { ...call(lp, "release", { id, index: 0 }), reads: [raise] };
  const outsider = Keypair.random();
  await friendbot(outsider.publicKey());
  await Promise.all([
    attack(p, "As the founder, take the money at once", "Window", founder.kp, release),
    attack(p, "Vote without having invested", "NoWeight", outsider, {
      ...call(lp, "veto", { id, index: 0, holder: outsider.publicKey() }),
      reads: [raise, pos(outsider.publicKey())],
      entries: [entry(TESTNET.launchpad, "Voted", u32(id), u32(0), at(outsider.publicKey()))],
    }),
  ]);
  await step(p, "the guest stops the raise", veto(guest.s, id, 0));
  await Promise.all([
    attack(p, "As the founder, take the money of a stopped raise", "Vetoed", founder.kp, release),
    (async () => {
      const { result } = await step(p, "the guest gets their share back", refundVetoed(guest.s, id));
      ids.refund = fromUnits(result, 7, 2);
      await attack(p, "Take the money back twice", "NothingToClaim", guest.kp, { ...call(lp, "refund_vetoed", { id, holder: guest.id }), reads: [raise, pos(guest.id)] });
    })(),
  ]);
  ids.releasedToFounder = String((await getRaise(id))?.released);
}

async function theGift() {
  const p = "gift";
  const [sender, friend, thief] = await Promise.all([wallet(), wallet(), wallet()]);
  const link = newClaimKey(), g = await gifts();
  const { result: id } = await step(p, "somebody puts 0.5 USDC in a link", sendGift(sender.s, { amount: toUnits("0.5"), claimKey: link.publicKey, moment: "", mediaHash: new Uint8Array(32), expiresIn: 86_400 }));
  ids.gift = String(id);
  const signed = signClaim(link.keypair, id, friend.id), read = call(g, "gift", { id });
  await Promise.all([
    attack(p, "Copy a friend's claim and point it at oneself", "Crypto, InvalidInput", thief.kp, { ...call(g, "claim", { id, to: thief.id, signature: Buffer.from(signed) }), reads: [read] }),
    attack(p, "As the sender, take the money back while the link is good", "NotExpired", sender.kp, { ...call(g, "refund", { id }), reads: [read] }),
  ]);
  await step(p, "the friend claims it", claimGift(friend.s, id, friend.id, signed));
  await attack(p, "Claim the same link twice", "NotOpen", friend.kp, { ...call(g, "claim", { id, to: friend.id, signature: Buffer.from(signed) }), reads: [read] });
}

async function theTip() {
  const p = "tip";
  const [tipper, author, thief] = await Promise.all([wallet(), wallet(), wallet()]);
  const one = () => 1 + Math.floor(Math.random() * 250);
  // A test identity of our own: a real key history, a signed commit and a post, under made-up names.
  const seeds: [number, number, number] = [one(), one(), one()], rev = tid(Date.now()), rkey = tid(Date.now() - 1000);
  const post = buildTestRepo(author.id, { rotate: true, seeds, rev, rkey }), theirs = buildTestRepo(thief.id, { rotate: true, seeds, rev, rkey });
  const k = await kol(), bound = call(k, "bound_to", { did: post.did });
  const { result: tip } = await step(p, "somebody tips an account that has claimed nothing", tipBluesky(tipper.s, post.did, toUnits("0.1")));
  ids.tip = String(tip);
  await attack(p, "Take tips of an account nobody has linked", "NotBound", thief.kp, { ...call(k, "claim", { did: post.did, ids: [tip] }), reads: [bound] });
  await attack(p, "Claim an account with a post that names somebody else", "NoClaimText", thief.kp, { ...call(k, "bind", { did: post.did, claimant: thief.id, proof: proofArg(post) }), reads: [bound], work: 200_000_000 });
  await attack(p, "Change the post so that it names oneself", "BadRecord", thief.kp, {
    ...call(k, "bind", { did: post.did, claimant: thief.id, proof: proofArg({ ...post, record: theirs.record }) }),
    reads: [bound],
    work: 200_000_000,
  });
  await attack(p, "Take a tip back before its 30 days are over", "TooEarly", tipper.kp, { ...call(k, "refund", { id: tip }), reads: [call(k, "get_tip", { id: tip })] });
}

const parts = { coin: theCoin, raise: theRaise, gift: theGift, tip: theTip };
const write = process.argv.includes("--write"), asked = process.argv.slice(2).find((a) => a !== "--write" && a !== "--");
if (asked && !(asked in parts)) throw new Error(`There is no part called ${asked}. There are: ${Object.keys(parts).join(", ")}.`);
console.log(`Attacking our own contracts on Stellar testnet. ${asked ? "" : "This takes about seven minutes."}\n`);
const results = await Promise.allSettled(Object.entries(parts).filter(([n]) => !asked || n === asked).map(([, run]) => run()));
for (const r of results) if (r.status === "rejected") console.error("\nThis part stopped:", r.reason);
const broke = results.some((r) => r.status === "rejected");
if (write && !asked && !broke) writeFileSync(new URL("../../../deployments/attacks.json", import.meta.url), `${JSON.stringify({ started, finished: new Date().toISOString(), contracts: { factory: TESTNET.factory, launchpad: TESTNET.launchpad, gifts: TESTNET.gifts, kol: TESTNET.kol }, ids, attacks: rows, beside }, null, 2)}\n`);
console.log(`\n${rows.length - wrong} of ${rows.length} attacks refused for the reason docs/ATTACKS.md gives.${broke ? " Not every part finished." : ""}`);
process.exit(wrong || broke ? 1 : 0);
